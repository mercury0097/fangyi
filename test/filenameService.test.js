const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTimestamp, buildOutputPath } = require('../src/services/filenameService');

test('buildTimestamp returns expected fixed format', () => {
  const date = new Date('2026-03-13T08:09:10');
  assert.equal(buildTimestamp(date), '20260313_080910');
});

test('buildOutputPath appends timestamp and _en suffix', () => {
  const date = new Date('2026-03-13T08:09:10');
  const output = buildOutputPath('/tmp/apple.docx', '/tmp/out', date);
  assert.equal(output, '/tmp/out/apple_20260313_080910_en.docx');
});
