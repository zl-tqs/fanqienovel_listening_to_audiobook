const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const EXT_DIR = path.join(__dirname, '..', 'extension');

test('manifest is a minimal MV3 extension scoped to the reader page', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, 'manifest.json'), 'utf8'));

  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.permissions, undefined);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.background, undefined);
  assert.equal(manifest.content_scripts.length, 1);

  const script = manifest.content_scripts[0];
  assert.deepEqual(script.matches, ['https://fanqienovel.com/reader/*']);
  assert.equal(script.run_at, 'document_idle');
  assert.deepEqual(script.js, ['font-map.js', 'decoder.js', 'speech.js', 'app.js', 'content.js']);
  assert.deepEqual(script.css, ['content.css']);

  for (const file of [...script.js, ...script.css, ...Object.values(manifest.icons || {})]) {
    assert.ok(fs.existsSync(path.join(EXT_DIR, file)), `missing extension file: ${file}`);
  }
});

test('extension scripts parse and do not contain networking or cookie access', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, 'manifest.json'), 'utf8'));
  for (const file of manifest.content_scripts[0].js) {
    const source = fs.readFileSync(path.join(EXT_DIR, file), 'utf8');
    assert.doesNotThrow(() => new vm.Script(source, { filename: file }), `${file} should parse`);
    assert.equal(/\bfetch\s*\(|XMLHttpRequest|sendBeacon/.test(source), false, `${file} must not perform network I/O`);
    assert.equal(/document\.cookie|chrome\.cookies|\bbrowser\.cookies/.test(source), false, `${file} must not read cookies`);
    assert.equal(/https?:\/\//.test(source), false, `${file} must not embed remote endpoints`);
  }
});
