const ENTITY_PATTERNS = [
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  /https?:\/\/[\w./?%&=+#:-]+/g,
  /\+?\d[\d\s-]{7,}\d/g,
  /\b\d{4}[./-]\d{1,2}[./-]\d{1,2}\b/g,
  /\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/g,
  /\b[A-Z][A-Z0-9-]{1,}\b/g
];

function protectEntities(input) {
  let output = input;
  const tokens = [];

  for (const pattern of ENTITY_PATTERNS) {
    output = output.replace(pattern, (match) => {
      const token = `__ENTITY_${tokens.length}__`;
      tokens.push(match);
      return token;
    });
  }

  return { output, tokens };
}

function restoreEntities(input, tokens) {
  let output = input;

  for (let i = 0; i < tokens.length; i += 1) {
    const token = `__ENTITY_${i}__`;
    output = output.split(token).join(tokens[i]);
  }

  return output;
}

function hasChinese(input) {
  return /[\u4e00-\u9fff]/.test(input);
}

module.exports = {
  protectEntities,
  restoreEntities,
  hasChinese
};
