const test = require('node:test');
const assert = require('node:assert/strict');
const { CancellationError, translateSegments } = require('../src/services/translateService');

test('translateSegments throws CancellationError when cancelled before work starts', async () => {
  await assert.rejects(
    translateSegments(
      [{ id: 'seg-0', source: '中文内容', translated: '', nodeIds: ['node-0'] }],
      { isCancelled: () => true }
    ),
    (error) => error instanceof CancellationError
  );
});
