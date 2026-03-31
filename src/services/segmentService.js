function normalizeSegmentText(value) {
  return value.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function buildSegments(textNodes) {
  const byParagraph = new Map();

  for (const node of textNodes) {
    if (!byParagraph.has(node.paragraphIndex)) {
      byParagraph.set(node.paragraphIndex, []);
    }
    byParagraph.get(node.paragraphIndex).push(node);
  }

  const segments = [];
  const sortedParagraphIndexes = [...byParagraph.keys()].sort((a, b) => a - b);

  for (const paragraphIndex of sortedParagraphIndexes) {
    const nodes = byParagraph.get(paragraphIndex);
    const joined = nodes.map((node) => node.originalText).join('');
    const source = normalizeSegmentText(joined);

    if (!source) {
      continue;
    }

    segments.push({
      id: `seg-${segments.length}`,
      source,
      translated: '',
      nodeIds: nodes.map((node) => node.id)
    });
  }

  return segments;
}

module.exports = {
  buildSegments
};
