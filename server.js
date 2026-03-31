const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const dotenv = require('dotenv');
const express = require('express');
const multer = require('multer');

const { readDocxBuffer, buildTranslatedDocumentXml, buildTranslatedDocxBuffer } = require('./src/services/docxService');
const { buildSegments } = require('./src/services/segmentService');
const { buildTimestamp } = require('./src/services/filenameService');
const { CancellationError, translateSegments } = require('./src/services/translateService');
const { TMP_ROOT, createTempPreviewDocx, renderDocxToImages, removeDirSafe } = require('./src/services/renderService');

dotenv.config({ path: path.join(process.cwd(), '.env') });

const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 20 * 1024 * 1024
  }
});

const defaultModel = process.env.DASHSCOPE_MODEL || 'qwen-plus';
const docStore = new Map();
const translationTasks = new Map();
const previewArtifacts = new Map();

function buildId() {
  return crypto.randomUUID();
}

function clearPreviewArtifacts(docId) {
  const artifact = previewArtifacts.get(docId);
  if (!artifact) {
    return;
  }

  removeDirSafe(artifact.previewDir);
  removeDirSafe(artifact.renderDir);
  previewArtifacts.delete(docId);
}

function normalizePreviewUrl(filePath) {
  const relativePath = path.relative(TMP_ROOT, filePath);
  if (!relativePath || relativePath.startsWith('..')) {
    throw new Error('Preview asset path escaped temp directory');
  }
  return `/preview-assets/${relativePath.split(path.sep).join('/')}`;
}

function buildDownloadName(sourcePath) {
  const parsed = path.parse(sourcePath || 'document.docx');
  return `${parsed.name}_${buildTimestamp()}_en.docx`;
}

function scheduleTaskCleanup(taskId) {
  setTimeout(() => {
    translationTasks.delete(taskId);
  }, 15 * 60 * 1000).unref();
}

app.disable('x-powered-by');
app.use(express.json({ limit: '20mb' }));
app.use('/preview-assets', express.static(TMP_ROOT, { fallthrough: false, index: false }));
app.use(express.static(path.join(process.cwd(), 'src', 'renderer')));

app.get('/healthz', (_req, res) => {
  res.json({ ok: true });
});

app.post('/api/docx/open', upload.single('file'), (req, res, next) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Missing DOCX file upload' });
      return;
    }

    if (!req.file.originalname.toLowerCase().endsWith('.docx')) {
      res.status(400).json({ error: 'Only .docx files are supported' });
      return;
    }

    const doc = readDocxBuffer(req.file.buffer, req.file.originalname);
    const segments = buildSegments(doc.textNodes);
    const docId = buildId();

    docStore.set(docId, doc);
    clearPreviewArtifacts(docId);

    res.json({
      docId,
      filePath: req.file.originalname,
      model: defaultModel,
      segmentCount: segments.length,
      segments
    });
  } catch (error) {
    next(error);
  }
});

app.post('/api/translate-tasks', (req, res) => {
  const { docId, segments, options = {} } = req.body || {};
  if (!docStore.has(docId)) {
    res.status(404).json({ error: 'Unknown document id' });
    return;
  }

  if (!Array.isArray(segments) || segments.length === 0) {
    res.status(400).json({ error: 'No segments to translate' });
    return;
  }

  const taskId = buildId();
  const taskState = {
    status: 'running',
    progress: {
      stage: 'segment_start',
      current: 0,
      total: segments.length,
      percent: 0
    },
    result: null,
    error: null,
    cancelled: false,
    abortController: null
  };

  translationTasks.set(taskId, taskState);

  void translateSegments(segments, {
    ...options,
    model: options.model || defaultModel,
    isCancelled: () => taskState.cancelled,
    registerAbortController: (controller) => {
      taskState.abortController = controller;
    },
    onProgress: (payload) => {
      taskState.progress = payload;
    }
  }).then((translated) => {
    taskState.status = 'completed';
    taskState.result = translated;
    taskState.progress = {
      stage: 'segment_done',
      current: segments.length,
      total: segments.length,
      percent: 100
    };
    scheduleTaskCleanup(taskId);
  }).catch((error) => {
    if (error instanceof CancellationError) {
      taskState.status = 'cancelled';
      taskState.error = error.message;
    } else {
      taskState.status = 'failed';
      taskState.error = error.message;
    }
    scheduleTaskCleanup(taskId);
  });

  res.status(202).json({ taskId });
});

app.get('/api/translate-tasks/:taskId', (req, res) => {
  const task = translationTasks.get(req.params.taskId);
  if (!task) {
    res.status(404).json({ error: 'Unknown translation task id' });
    return;
  }

  res.json({
    status: task.status,
    progress: task.progress,
    result: task.status === 'completed' ? task.result : null,
    error: task.status === 'failed' || task.status === 'cancelled' ? task.error : null
  });
});

app.post('/api/translate-tasks/:taskId/cancel', (req, res) => {
  const task = translationTasks.get(req.params.taskId);
  if (!task) {
    res.status(404).json({ error: 'Unknown translation task id' });
    return;
  }

  task.cancelled = true;
  if (task.abortController) {
    task.abortController.abort();
  }

  res.json({ cancelled: true });
});

app.post('/api/preview', async (req, res, next) => {
  try {
    const { docId, translatedSegments } = req.body || {};
    const doc = docStore.get(docId);
    if (!doc) {
      res.status(404).json({ error: 'Unknown document id' });
      return;
    }

    if (!Array.isArray(translatedSegments) || translatedSegments.length === 0) {
      res.status(400).json({ error: 'No translated segments provided' });
      return;
    }

    clearPreviewArtifacts(docId);

    const translatedDocumentXml = buildTranslatedDocumentXml(doc.documentXml, doc.textNodes, translatedSegments);
    const previewDoc = createTempPreviewDocx(doc.sourcePath, doc.buffer, translatedDocumentXml, docId);

    try {
      const previewResult = await renderDocxToImages(previewDoc.previewPath, { prefix: `preview-${docId}` });

      if (!previewResult.available) {
        removeDirSafe(previewDoc.workDir);
        res.json({
          mode: 'fallback',
          available: false,
          missing: previewResult.missing,
          reason: previewResult.reason
        });
        return;
      }

      previewArtifacts.set(docId, {
        previewDir: previewDoc.workDir,
        renderDir: previewResult.workDir
      });

      res.json({
        mode: 'rendered',
        available: true,
        pageImages: previewResult.pageImages.map(normalizePreviewUrl),
        pdfPath: normalizePreviewUrl(previewResult.pdfPath)
      });
    } catch (error) {
      removeDirSafe(previewDoc.workDir);
      throw error;
    }
  } catch (error) {
    next(error);
  }
});

app.post('/api/export', (req, res, next) => {
  try {
    const { docId, translatedSegments } = req.body || {};
    const doc = docStore.get(docId);
    if (!doc) {
      res.status(404).json({ error: 'Unknown document id' });
      return;
    }

    if (!Array.isArray(translatedSegments) || translatedSegments.length === 0) {
      res.status(400).json({ error: 'No translated segments provided' });
      return;
    }

    const translatedDocumentXml = buildTranslatedDocumentXml(doc.documentXml, doc.textNodes, translatedSegments);
    const outputBuffer = buildTranslatedDocxBuffer(doc.buffer, translatedDocumentXml);
    const outputName = buildDownloadName(doc.sourcePath);

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(outputName)}"`);
    res.send(outputBuffer);
  } catch (error) {
    next(error);
  }
});

app.use((error, _req, res, _next) => {
  const status = error && error.code === 'LIMIT_FILE_SIZE' ? 413 : 500;
  const message = status === 413
    ? 'Uploaded file is too large'
    : (error && error.message) || 'Unexpected server error';
  res.status(status).json({ error: message });
});

const port = Number(process.env.PORT || 3000);
const server = app.listen(port, () => {
  console.log(`DOCX translator web server listening on http://0.0.0.0:${port}`);
});

function shutdown() {
  for (const docId of previewArtifacts.keys()) {
    clearPreviewArtifacts(docId);
  }

  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
