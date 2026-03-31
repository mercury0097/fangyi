const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
const TMP_ROOT = path.join(process.cwd(), 'tmp', 'docs');

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function removeDirSafe(dirPath) {
  if (!dirPath) {
    return;
  }
  fs.rmSync(dirPath, { recursive: true, force: true });
}

function buildWorkDir(prefix) {
  ensureDir(TMP_ROOT);
  return fs.mkdtempSync(path.join(TMP_ROOT, `${prefix}-`));
}

function sanitizeBaseName(filePath) {
  return path.parse(filePath).name.replace(/[^a-zA-Z0-9._-]+/g, '_') || 'document';
}

async function canRun(command, args = ['--version']) {
  try {
    await execFileAsync(command, args, { timeout: 15000 });
    return true;
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.killed)) {
      return false;
    }
    return true;
  }
}

async function resolveRenderingSupport() {
  const missing = [];

  if (!(await canRun('soffice'))) {
    missing.push('soffice');
  }

  if (!(await canRun('pdftoppm'))) {
    missing.push('pdftoppm');
  }

  return {
    available: missing.length === 0,
    missing
  };
}

async function renderDocxToImages(docxPath, options = {}) {
  const support = await resolveRenderingSupport();
  if (!support.available) {
    return {
      available: false,
      missing: support.missing,
      reason: `Missing rendering dependency: ${support.missing.join(', ')}`
    };
  }

  const absoluteDocxPath = path.resolve(docxPath);
  const baseName = sanitizeBaseName(absoluteDocxPath);
  const workDir = buildWorkDir(options.prefix || 'render');
  const pdfDir = path.join(workDir, 'pdf');
  const pagesDir = path.join(workDir, 'pages');
  const profileDir = path.join(workDir, 'lo-profile');

  ensureDir(pdfDir);
  ensureDir(pagesDir);
  ensureDir(profileDir);

  try {
    await execFileAsync(
      'soffice',
      [
        `-env:UserInstallation=file://${profileDir}`,
        '--headless',
        '--convert-to',
        'pdf',
        '--outdir',
        pdfDir,
        absoluteDocxPath
      ],
      { timeout: 180000 }
    );

    const pdfPath = path.join(pdfDir, `${baseName}.pdf`);
    if (!fs.existsSync(pdfPath)) {
      throw new Error(`Expected rendered PDF not found: ${pdfPath}`);
    }

    const outputPrefix = path.join(pagesDir, baseName);
    await execFileAsync(
      'pdftoppm',
      ['-png', pdfPath, outputPrefix],
      { timeout: 180000 }
    );

    const pageImages = fs.readdirSync(pagesDir)
      .filter((fileName) => fileName.startsWith(`${baseName}-`) && fileName.endsWith('.png'))
      .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
      .map((fileName) => path.join(pagesDir, fileName));

    if (pageImages.length === 0) {
      throw new Error('PDF rendered successfully but no preview images were produced');
    }

    return {
      available: true,
      pageImages,
      pdfPath,
      workDir
    };
  } catch (error) {
    removeDirSafe(workDir);
    throw new Error(`Failed to render DOCX preview: ${error.message}`);
  }
}

function createTempPreviewDocx(sourcePath, buffer, translatedDocumentXml, docId) {
  const workDir = buildWorkDir(`preview-${docId}`);
  const previewPath = path.join(workDir, `${sanitizeBaseName(sourcePath)}_preview.docx`);
  const AdmZip = require('adm-zip');
  const zip = new AdmZip(buffer);
  zip.updateFile('word/document.xml', Buffer.from(translatedDocumentXml, 'utf8'));
  zip.writeZip(previewPath);
  return {
    previewPath,
    workDir
  };
}

module.exports = {
  TMP_ROOT,
  removeDirSafe,
  renderDocxToImages,
  createTempPreviewDocx
};
