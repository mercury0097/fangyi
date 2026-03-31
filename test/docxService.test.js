const test = require('node:test');
const assert = require('node:assert/strict');
const {
  extractTextNodes,
  buildTranslatedDocumentXml
} = require('../src/services/docxService');
const { buildSegments } = require('../src/services/segmentService');

const SAMPLE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:r><w:t>姓    名：马晨</w:t></w:r>
      <w:r><w:t>阳</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>电话：13887566988</w:t></w:r>
    </w:p>
  </w:body>
</w:document>`;

test('extractTextNodes gets all w:t nodes with paragraph mapping', () => {
  const nodes = extractTextNodes(SAMPLE_XML);
  assert.equal(nodes.length, 3);
  assert.equal(nodes[0].paragraphIndex, 0);
  assert.equal(nodes[1].paragraphIndex, 0);
  assert.equal(nodes[2].paragraphIndex, 1);
});

test('buildSegments merges runs by paragraph', () => {
  const nodes = extractTextNodes(SAMPLE_XML);
  const segments = buildSegments(nodes);
  assert.equal(segments.length, 2);
  assert.equal(segments[0].source, '姓 名：马晨阳');
  assert.equal(segments[0].nodeIds.length, 2);
});

test('buildTranslatedDocumentXml mutates only text content', () => {
  const nodes = extractTextNodes(SAMPLE_XML);
  const segments = buildSegments(nodes);

  const translated = segments.map((seg) => ({
    ...seg,
    translated: seg.id === 'seg-0' ? 'Name: Chenyang Ma' : 'Phone: 13887566988'
  }));

  const output = buildTranslatedDocumentXml(SAMPLE_XML, nodes, translated);

  assert.match(output, /Name: Chenyang M/);
  assert.match(output, /<w:t>a<\/w:t>/);
  assert.match(output, /<w:t>Phone: 13887566988<\/w:t>/);
  assert.match(output, /<w:document/);
  assert.match(output, /<w:body>/);
});
