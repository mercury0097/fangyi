const test = require('node:test');
const assert = require('node:assert/strict');
const { protectEntities, restoreEntities, hasChinese } = require('../src/services/entityGuard');

test('protect and restore entities', () => {
  const input = '邮箱 test@example.com 电话 13887566988 使用 ESP32';
  const { output, tokens } = protectEntities(input);
  assert.match(output, /__ENTITY_0__/);
  assert.match(output, /__ENTITY_1__/);
  const restored = restoreEntities(output, tokens);
  assert.equal(restored, input);
});

test('hasChinese detects chinese text', () => {
  assert.equal(hasChinese('hello'), false);
  assert.equal(hasChinese('你好hello'), true);
});
