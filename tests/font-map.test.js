const test = require('node:test');
const assert = require('node:assert/strict');

test('font map exposes the expected family and all 362 glyph mappings', () => {
  const font = require('../extension/font-map.js');

  assert.equal(font.EXPECTED_FAMILY, 'DNMrHsV173Pd4pgy');
  assert.equal(font.FONT_HASH, 'dc027189e0ba4cd');

  const keys = Object.keys(font.CHARS).map(Number);
  assert.equal(keys.length, 362);
  assert.equal(Math.min(...keys), 0xe3e8);
  assert.equal(Math.max(...keys), 0xe55b);

  for (const key of keys) {
    assert.ok(key >= 0xe000 && key <= 0xf8ff, `0x${key.toString(16)} should be a PUA codepoint`);
    const value = font.CHARS[key];
    assert.equal(typeof value, 'string');
    assert.equal([...value].length, 1, `0x${key.toString(16)} should map to a single character`);
    assert.ok(value.codePointAt(0) < 0xe000 || value.codePointAt(0) > 0xf8ff, 'mapping must not point at PUA');
  }
});

test('font map decodes representative encrypted characters correctly', () => {
  const { CHARS } = require('../extension/font-map.js');

  assert.equal(CHARS[0xe3e9], '在');
  assert.equal(CHARS[0xe522], '神');
  assert.equal(CHARS[0xe54b], '方');
  assert.equal(CHARS[0xe55a], '们');
  assert.equal(CHARS[0xe3ec], '家');
});
