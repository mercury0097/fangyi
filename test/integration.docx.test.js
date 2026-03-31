const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  readDocx,
  readDocxBuffer,
  buildTranslatedDocumentXml,
  buildTranslatedDocxBuffer,
  writeTranslatedDocx
} = require('../src/services/docxService');
const { buildSegments } = require('../src/services/segmentService');

const FIXTURE = '/Users/machenyang/Desktop/桌面整理/文档表格/apple.docx';

test('integration: read and export real docx while preserving package structure', { skip: !fs.existsSync(FIXTURE) }, () => {
  const doc = readDocx(FIXTURE);
  const segments = buildSegments(doc.textNodes);
  assert.ok(segments.length > 0);

  const translated = segments.map((segment) => ({ ...segment, translated: segment.source }));
  const xml = buildTranslatedDocumentXml(doc.documentXml, doc.textNodes, translated);

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'docx-translator-'));
  const outputPath = path.join(tempDir, 'apple_en.docx');
  writeTranslatedDocx(doc.buffer, xml, outputPath);

  assert.ok(fs.existsSync(outputPath));
  const exported = readDocx(outputPath);
  assert.equal(exported.textNodes.length, doc.textNodes.length);
});

test('integration: read and export from in-memory buffer', { skip: !fs.existsSync(FIXTURE) }, () => {
  const input = fs.readFileSync(FIXTURE);
  const doc = readDocxBuffer(input, 'apple.docx');
  const segments = buildSegments(doc.textNodes);
  assert.ok(segments.length > 0);

  const translated = segments.map((segment) => ({ ...segment, translated: segment.source }));
  const xml = buildTranslatedDocumentXml(doc.documentXml, doc.textNodes, translated);
  const output = buildTranslatedDocxBuffer(doc.buffer, xml);

  assert.ok(Buffer.isBuffer(output));

  const exported = readDocxBuffer(output, 'apple_en.docx');
  assert.equal(exported.textNodes.length, doc.textNodes.length);
});
