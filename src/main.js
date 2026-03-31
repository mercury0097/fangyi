const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const dotenv = require('dotenv');
const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const { readDocx, buildTranslatedDocumentXml, writeTranslatedDocx } = require('./services/docxService');
const { buildSegments } = require('./services/segmentService');
const { CancellationError, translateSegments } = require('./services/translateService');
const { buildOutputPath } = require('./services/filenameService');
const { createTempPreviewDocx, renderDocxToImages, removeDirSafe } = require('./services/renderService');

function loadEnvironment() {
  const candidates = app.isPackaged
    ? [
        path.join(process.resourcesPath, '.env'),
        path.join(app.getPath('userData'), '.env')
      ]
    : [
        path.join(__dirname, '..', '.env'),
        path.join(process.cwd(), '.env')
      ];

  for (const envPath of candidates) {
    if (!envPath || !fs.existsSync(envPath)) {
      continue;
    }
    dotenv.config({ path: envPath });
    return envPath;
  }

  return null;
}

loadEnvironment();
const defaultModel = process.env.DASHSCOPE_MODEL || 'qwen-plus';

const docStore = new Map();
const translationTasks = new Map();
const previewArtifacts = new Map();

function clearPreviewArtifacts(docId) {
  const artifact = previewArtifacts.get(docId);
  if (!artifact) {
    return;
  }

  removeDirSafe(artifact.previewDir);
  removeDirSafe(artifact.renderDir);
  previewArtifacts.delete(docId);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 820,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  for (const docId of previewArtifacts.keys()) {
    clearPreviewArtifacts(docId);
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

ipcMain.handle('resume:pickDocx', async () => {
  const result = await dialog.showOpenDialog({
    title: 'Select a DOCX resume',
    properties: ['openFile'],
    filters: [{ name: 'DOCX Files', extensions: ['docx'] }]
  });

  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }

  return result.filePaths[0];
});

ipcMain.handle('resume:openDocx', async (_event, filePath) => {
  if (!filePath) {
    throw new Error('Missing file path');
  }

  const doc = readDocx(filePath);
  const segments = buildSegments(doc.textNodes);
  const docId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  docStore.set(docId, doc);

  return {
    docId,
    filePath: doc.sourcePath,
    model: defaultModel,
    segmentCount: segments.length,
    segments
  };
});

ipcMain.handle('resume:translate', async (_event, docId, segments, options = {}) => {
  if (!docStore.has(docId)) {
    throw new Error('Unknown document id');
  }

  if (!Array.isArray(segments) || segments.length === 0) {
    throw new Error('No segments to translate');
  }

  const taskState = {
    cancelled: false,
    abortController: null
  };

  translationTasks.set(docId, taskState);

  try {
    return await translateSegments(segments, {
      ...options,
      model: options.model || defaultModel,
      isCancelled: () => taskState.cancelled,
      registerAbortController: (controller) => {
        taskState.abortController = controller;
      },
      onProgress: (payload) => {
        _event.sender.send('resume:translate-progress', payload);
      }
    });
  } catch (error) {
    if (error instanceof CancellationError) {
      _event.sender.send('resume:translate-cancelled', { docId });
      throw error;
    }
    throw error;
  } finally {
    translationTasks.delete(docId);
  }
});

ipcMain.handle('resume:cancelTranslate', async (_event, docId) => {
  const task = translationTasks.get(docId);
  if (!task) {
    return { cancelled: false };
  }

  task.cancelled = true;
  if (task.abortController) {
    task.abortController.abort();
  }

  return { cancelled: true };
});

ipcMain.handle('resume:export', async (_event, docId, translatedSegments, outputDir) => {
  const doc = docStore.get(docId);
  if (!doc) {
    throw new Error('Unknown document id');
  }

  if (!Array.isArray(translatedSegments) || translatedSegments.length === 0) {
    throw new Error('No translated segments provided');
  }

  const translatedDocumentXml = buildTranslatedDocumentXml(doc.documentXml, doc.textNodes, translatedSegments);
  const outputPath = buildOutputPath(doc.sourcePath, outputDir || undefined);

  writeTranslatedDocx(doc.buffer, translatedDocumentXml, outputPath);

  return { outputPath };
});

ipcMain.handle('resume:previewDocx', async (_event, docId, translatedSegments) => {
  const doc = docStore.get(docId);
  if (!doc) {
    throw new Error('Unknown document id');
  }

  if (!Array.isArray(translatedSegments) || translatedSegments.length === 0) {
    throw new Error('No translated segments provided');
  }

  clearPreviewArtifacts(docId);

  const translatedDocumentXml = buildTranslatedDocumentXml(doc.documentXml, doc.textNodes, translatedSegments);
  const previewDoc = createTempPreviewDocx(doc.sourcePath, doc.buffer, translatedDocumentXml, docId);

  try {
    const previewResult = await renderDocxToImages(previewDoc.previewPath, { prefix: `preview-${docId}` });

    if (!previewResult.available) {
      removeDirSafe(previewDoc.workDir);
      return {
        mode: 'fallback',
        available: false,
        missing: previewResult.missing,
        reason: previewResult.reason
      };
    }

    previewArtifacts.set(docId, {
      previewDir: previewDoc.workDir,
      renderDir: previewResult.workDir
    });

    return {
      mode: 'rendered',
      available: true,
      pageImages: previewResult.pageImages.map((filePath) => pathToFileURL(filePath).href),
      pdfPath: pathToFileURL(previewResult.pdfPath).href
    };
  } catch (error) {
    removeDirSafe(previewDoc.workDir);
    throw error;
  }
});
