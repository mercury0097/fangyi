const path = require('node:path');

function buildTimestamp(now = new Date()) {
  const yyyy = String(now.getFullYear());
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mi = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${yyyy}${mm}${dd}_${hh}${mi}${ss}`;
}

function buildOutputPath(sourcePath, outputDir, now = new Date()) {
  const parsed = path.parse(sourcePath);
  const timestamp = buildTimestamp(now);
  const fileName = `${parsed.name}_${timestamp}_en.docx`;
  return path.join(outputDir || parsed.dir, fileName);
}

module.exports = {
  buildTimestamp,
  buildOutputPath
};
