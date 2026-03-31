const fs = require('node:fs');
const path = require('node:path');
const AdmZip = require('adm-zip');

function decodeXmlText(value) {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function encodeXmlText(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function extractParagraphRanges(documentXml) {
  const ranges = [];
  const regex = /<w:p\b[\s\S]*?<\/w:p>/g;
  let match;

  while ((match = regex.exec(documentXml)) !== null) {
    ranges.push({
      start: match.index,
      end: match.index + match[0].length
    });
  }

  return ranges;
}

function paragraphIndexForOffset(ranges, offset) {
  for (let i = 0; i < ranges.length; i += 1) {
    const range = ranges[i];
    if (offset >= range.start && offset <= range.end) {
      return i;
    }
  }
  return -1;
}

function extractTextNodes(documentXml) {
  const paragraphRanges = extractParagraphRanges(documentXml);
  const textRegex = /<w:t\b[^>]*>[\s\S]*?<\/w:t>/g;
  const nodes = [];
  let match;

  while ((match = textRegex.exec(documentXml)) !== null) {
    const fullMatch = match[0];
    const fullStart = match.index;
    const openTagEndOffset = fullMatch.indexOf('>');
    const closeTagOffset = fullMatch.lastIndexOf('</w:t>');
    const innerStart = fullStart + openTagEndOffset + 1;
    const innerEnd = fullStart + closeTagOffset;
    const rawText = fullMatch.slice(openTagEndOffset + 1, closeTagOffset);

    nodes.push({
      id: `node-${nodes.length}`,
      rawText,
      originalText: decodeXmlText(rawText),
      innerStart,
      innerEnd,
      paragraphIndex: paragraphIndexForOffset(paragraphRanges, fullStart),
      pathHint: `paragraph-${paragraphIndexForOffset(paragraphRanges, fullStart)}`
    });
  }

  return nodes;
}

function readDocx(filePath) {
  const absolutePath = path.resolve(filePath);
  const buffer = fs.readFileSync(absolutePath);
  return readDocxBuffer(buffer, absolutePath);
}

function readDocxBuffer(buffer, sourcePath = 'document.docx') {
  const zip = new AdmZip(buffer);
  const entry = zip.getEntry('word/document.xml');

  if (!entry) {
    throw new Error('Invalid DOCX: missing word/document.xml');
  }

  const documentXml = entry.getData().toString('utf8');
  const textNodes = extractTextNodes(documentXml);

  return {
    sourcePath,
    buffer,
    documentXml,
    textNodes
  };
}

function splitByWeights(value, weights) {
  if (weights.length === 1) {
    return [value];
  }

  const total = weights.reduce((acc, item) => acc + item, 0) || weights.length;
  const counts = weights.map((weight) => Math.floor((value.length * weight) / total));
  let assigned = counts.reduce((acc, item) => acc + item, 0);

  for (let i = 0; assigned < value.length; i = (i + 1) % counts.length) {
    counts[i] += 1;
    assigned += 1;
  }

  const chunks = [];
  let cursor = 0;
  for (const count of counts) {
    chunks.push(value.slice(cursor, cursor + count));
    cursor += count;
  }

  return chunks;
}

function buildTranslatedDocumentXml(documentXml, textNodes, translatedSegments) {
  const nodeMap = new Map(textNodes.map((node) => [node.id, node]));
  const replacements = new Map();

  for (const segment of translatedSegments) {
    if (!segment || !segment.id || !Array.isArray(segment.nodeIds) || segment.nodeIds.length === 0) {
      throw new Error('Invalid translated segment payload');
    }

    const targetText = typeof segment.translated === 'string' && segment.translated.length > 0
      ? segment.translated
      : segment.source;

    const nodes = segment.nodeIds.map((id) => {
      const node = nodeMap.get(id);
      if (!node) {
        throw new Error(`Segment references unknown node id: ${id}`);
      }
      return node;
    });

    const weights = nodes.map((node) => Math.max(node.originalText.length, 1));
    const split = splitByWeights(targetText, weights);

    for (let i = 0; i < nodes.length; i += 1) {
      replacements.set(nodes[i].id, encodeXmlText(split[i] || ''));
    }
  }

  let output = documentXml;
  const sortedNodes = [...textNodes].sort((a, b) => b.innerStart - a.innerStart);

  for (const node of sortedNodes) {
    const replacement = replacements.has(node.id) ? replacements.get(node.id) : node.rawText;
    output = output.slice(0, node.innerStart) + replacement + output.slice(node.innerEnd);
  }

  return output;
}

function buildTranslatedDocxBuffer(originalBuffer, translatedDocumentXml) {
  const zip = new AdmZip(originalBuffer);
  zip.updateFile('word/document.xml', Buffer.from(translatedDocumentXml, 'utf8'));
  return zip.toBuffer();
}

function writeTranslatedDocx(originalBuffer, translatedDocumentXml, outputPath) {
  const buffer = buildTranslatedDocxBuffer(originalBuffer, translatedDocumentXml);
  fs.writeFileSync(outputPath, buffer);
}

module.exports = {
  readDocx,
  readDocxBuffer,
  buildTranslatedDocumentXml,
  buildTranslatedDocxBuffer,
  writeTranslatedDocx,
  extractTextNodes,
  decodeXmlText,
  encodeXmlText
};
