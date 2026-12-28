const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const FQFont = require('../extension/font-map.js');
const HTML_FIXTURE_CANDIDATES = [
  path.join(__dirname, '..', 'HTML.txt'),
  path.join(__dirname, '..', 'novel_txt', 'HTML.txt'),
];
const HTML_FIXTURE = HTML_FIXTURE_CANDIDATES.find((file) => fs.existsSync(file)) || HTML_FIXTURE_CANDIDATES[0];
const HAS_HTML_FIXTURE = fs.existsSync(HTML_FIXTURE);
let decoder;

function loadDecoder() {
  if (!decoder) decoder = require('../extension/decoder.js');
  return decoder;
}

function makeDom(body) {
  return new JSDOM(`<!doctype html><html><body>${body}</body></html>`, {
    url: 'https://fanqienovel.com/reader/test',
  });
}

const EXPECTED_BOX_STYLE = `style="font-family: ${FQFont.EXPECTED_FAMILY}, -apple-system, 'Microsoft YaHei', sans-serif;"`;

test('decodeText replaces mapped PUA characters and leaves normal text alone', () => {
  const { decodeText } = loadDecoder();
  const input = '神器\uE54B舟，撕裂\uE422流！ABC 123';
  assert.equal(decodeText(input, FQFont.CHARS), '神器方舟，撕裂气流！ABC 123');
  assert.equal(decodeText('没有乱码', FQFont.CHARS), '没有乱码');
  assert.equal(decodeText('', FQFont.CHARS), '');
});

test('decodeTextWithStats counts mapped and unknown PUA occurrences', () => {
  const { decodeTextWithStats } = loadDecoder();
  const result = decodeTextWithStats('神\uE522\uE3E9\uE000\uE000器', FQFont.CHARS);

  assert.equal(result.text, '神神在\uE000\uE000器');
  assert.equal(result.mapped, 2);
  assert.equal(result.unknown, 2);
});

test('decodeElement decodes nested text nodes but skips scripts, styles and the player host', () => {
  const { decodeElement } = loadDecoder();
  const dom = makeDom(`
    <div class="muye-reader-box" ${EXPECTED_BOX_STYLE}>
      <header><h1>第 1608章 \uE522器</h1></header>
      <div class="muye-reader-content"><p>\uE3E9\uE522器</p><p>正常</p></div>
      <script>const x = "\uE3E9";</script>
      <style>.x::before { content: "\uE3E9"; }</style>
    </div>
    <div id="fq-tts-root"><span>\uE3E9\uE522</span></div>
  `);
  const box = dom.window.document.querySelector('.muye-reader-box');
  const stats = decodeElement(box, FQFont.CHARS);

  assert.deepEqual(stats, { mapped: 3, unknown: 0 });
  assert.equal(box.querySelector('h1').textContent, '第 1608章 神器');
  assert.equal(box.querySelectorAll('p')[0].textContent, '在神器');
  assert.equal(dom.window.document.querySelector('script').textContent, 'const x = "\uE3E9";');
  assert.equal(dom.window.document.querySelector('style').textContent, '.x::before { content: "\uE3E9"; }');
  assert.equal(dom.window.document.querySelector('#fq-tts-root').textContent, '\uE3E9\uE522');
});

test('detectReaderFont reads computed font and falls back to the font class', () => {
  const { detectReaderFont } = loadDecoder();
  const domA = makeDom(`<div class="muye-reader-box" ${EXPECTED_BOX_STYLE}><div class="muye-reader-content"><p>x</p></div></div>`);
  assert.equal(detectReaderFont(domA.window.document), FQFont.EXPECTED_FAMILY);

  const domB = makeDom(`<div class="muye-reader-box font-OtherFont"><div class="muye-reader-content"><p>x</p></div></div>`);
  assert.equal(detectReaderFont(domB.window.document), 'OtherFont');

  const domC = makeDom(`<div><p>x</p></div>`);
  assert.equal(detectReaderFont(domC.window.document), null);
});

test(
  'collectReaderSnapshot decodes the real saved chapter completely',
  { skip: HAS_HTML_FIXTURE ? false : '本地未提供 HTML.txt（含真实账号信息，不随仓库分发），跳过整章回归' },
  () => {
    const { collectReaderSnapshot } = loadDecoder();
    const html = fs.readFileSync(HTML_FIXTURE, 'utf8');
    const dom = new JSDOM(html, { url: 'https://fanqienovel.com/reader/7624908896989102654' });
    const doc = dom.window.document;

    const snapshot = collectReaderSnapshot(doc, {
      map: FQFont.CHARS,
      expectedFamily: FQFont.EXPECTED_FAMILY,
      expectedHash: FQFont.FONT_HASH,
    });

    assert.equal(snapshot.hasContent, true);
    assert.equal(snapshot.fontFamily, FQFont.EXPECTED_FAMILY);
    assert.equal(snapshot.fontHash, 'dc027189e0ba4cd');
    assert.equal(snapshot.title, '第 1608章 勇者降临！');
    assert.equal(snapshot.paragraphs.length, 75);
    assert.equal(snapshot.items.length, 76);
    assert.equal(snapshot.items[0].text, '第 1608章 勇者降临！');
    assert.equal(snapshot.paragraphs[0].text, '神器方舟：苍穹誓言号，撕裂气流，划过一望无际的蓝色海面，朝着夜幕领的方向急速驶来。');
    assert.equal(snapshot.paragraphs.at(-1).text, '夜幕领众人懵逼。');
    assert.equal(snapshot.mapped, 923);
    assert.equal(snapshot.unknown, 0);
    assert.equal(snapshot.charCount, 2065);
    assert.equal(snapshot.warning, null);
    assert.equal(snapshot.blocked, false);
    assert.equal(/[\uE000-\uF8FF]/.test(snapshot.paragraphs.map((p) => p.text).join('')), false);
    assert.match(doc.querySelector('.muye-reader-content').textContent, /神器方舟：苍穹誓言号/);
    assert.equal(/[\uE000-\uF8FF]/.test(doc.querySelector('.muye-reader-content').textContent), false);
  }
);

test('collectReaderSnapshot decodes a synthetic multi-paragraph chapter with bundled assets', () => {
  const { collectReaderSnapshot } = loadDecoder();
  const paragraphs = Array.from(
    { length: 28 },
    (_, index) => `第${index + 1}节：\uE3E9\uE522\uE54B与\uE3EC\uE3ED。`
  );
  const html = `<!doctype html><html><head>
    <style>@font-face{font-family:${FQFont.EXPECTED_FAMILY};src:url(https://lf6-awef.bytetos.com/obj/awesome-font/c/${FQFont.FONT_HASH}.woff2)format("woff2");font-weight:400;}</style>
  </head><body>
    <div class="muye-reader-box font-${FQFont.EXPECTED_FAMILY}" style="font-family: ${FQFont.EXPECTED_FAMILY}, sans-serif;">
      <h1 class="muye-reader-title">合成测试章节</h1>
      <div class="muye-reader-content"><div>${paragraphs.map((p) => `<p>${p}</p>`).join('')}</div></div>
    </div>
  </body></html>`;
  const snapshot = collectReaderSnapshot(new JSDOM(html).window.document, {
    map: FQFont.CHARS,
    expectedFamily: FQFont.EXPECTED_FAMILY,
    expectedHash: FQFont.FONT_HASH,
  });

  assert.equal(snapshot.hasContent, true);
  assert.equal(snapshot.title, '合成测试章节');
  assert.equal(snapshot.paragraphs.length, 28);
  assert.equal(snapshot.items.length, 29);
  assert.equal(snapshot.paragraphs[0].text, '第1节：在神方与家军。');
  assert.equal(snapshot.paragraphs.at(-1).text, '第28节：在神方与家军。');
  assert.equal(snapshot.mapped, 140);
  assert.equal(snapshot.unknown, 0);
  assert.equal(snapshot.warning, null);
  assert.equal(snapshot.blocked, false);
});

test('collectReaderSnapshot warns when unknown encrypted characters remain', () => {
  const { collectReaderSnapshot } = loadDecoder();
  const dom = makeDom(`
    <div class="muye-reader-box" ${EXPECTED_BOX_STYLE}>
      <h1 class="muye-reader-title">第 1 章</h1>
      <div class="muye-reader-content"><p>已知\uE3E9未知\uE000</p></div>
    </div>
  `);
  const doc = dom.window.document;
  const snapshot = collectReaderSnapshot(doc, {
    map: FQFont.CHARS,
    expectedFamily: FQFont.EXPECTED_FAMILY,
  });

  assert.equal(snapshot.mapped, 1);
  assert.equal(snapshot.unknown, 1);
  assert.equal(snapshot.blocked, false);
  assert.equal(snapshot.warning.code, 'unknown-chars');
  assert.match(snapshot.warning.message, /1 个未识别字符/);
  assert.equal(snapshot.paragraphs[0].text, '已知在未知\uE000');
});

test('collectReaderSnapshot pauses decoding when the site switches to a different font', () => {
  const { collectReaderSnapshot } = loadDecoder();
  const dom = makeDom(`
    <div class="muye-reader-box font-OtherFont" style="font-family: OtherFont, sans-serif;">
      <h1 class="muye-reader-title">第 2 章</h1>
      <div class="muye-reader-content"><p>\uE3E9\uE522\uE54B</p></div>
    </div>
  `);
  const doc = dom.window.document;
  const snapshot = collectReaderSnapshot(doc, {
    map: FQFont.CHARS,
    expectedFamily: FQFont.EXPECTED_FAMILY,
  });

  assert.equal(snapshot.fontFamily, 'OtherFont');
  assert.equal(snapshot.mapped, 0);
  assert.equal(snapshot.unknown, 3);
  assert.equal(snapshot.blocked, true);
  assert.equal(snapshot.warning.code, 'font-changed');
  assert.match(snapshot.warning.message, /OtherFont/);
  assert.equal(doc.querySelector('.muye-reader-content p').textContent, '\uE3E9\uE522\uE54B');
  assert.equal(snapshot.paragraphs[0].text, '\uE3E9\uE522\uE54B');
});

test('collectReaderSnapshot does not warn when a different font has no encrypted characters', () => {
  const { collectReaderSnapshot } = loadDecoder();
  const dom = makeDom(`
    <div class="muye-reader-box" style="font-family: 'Microsoft YaHei', sans-serif;">
      <div class="muye-reader-content"><p>这是正常正文。</p></div>
    </div>
  `);
  const snapshot = collectReaderSnapshot(dom.window.document, {
    map: FQFont.CHARS,
    expectedFamily: FQFont.EXPECTED_FAMILY,
    expectedHash: FQFont.FONT_HASH,
  });

  assert.equal(snapshot.fontFamily, 'Microsoft YaHei');
  assert.equal(snapshot.warning, null);
  assert.equal(snapshot.blocked, false);
  assert.equal(snapshot.paragraphs[0].text, '这是正常正文。');
});

test('collectReaderSnapshot verifies every @font-face weight and pauses when any file changes', () => {
  const { collectReaderSnapshot } = loadDecoder();
  const makeHtml = (hash400, hash500) => `<!doctype html><html><head>
    <style>
      @font-face{font-family:${FQFont.EXPECTED_FAMILY};src:url(https://lf6-awef.bytetos.com/obj/awesome-font/c/${hash400}.woff2)format("woff2");font-weight:400;}
      @font-face{font-family:${FQFont.EXPECTED_FAMILY};src:url(https://lf6-awef.bytetos.com/obj/awesome-font/c/${hash500}-500.woff2)format("woff2");font-weight:500;}
    </style>
  </head><body>
    <div class="muye-reader-box font-${FQFont.EXPECTED_FAMILY}" style="font-family: ${FQFont.EXPECTED_FAMILY}, sans-serif;">
      <h1 class="muye-reader-title">第 3 章</h1>
      <div class="muye-reader-content"><p>\uE3E9\uE522</p></div>
    </div>
  </body></html>`;
  const opts = {
    map: FQFont.CHARS,
    expectedFamily: FQFont.EXPECTED_FAMILY,
    expectedHash: FQFont.FONT_HASH,
  };

  const sameDoc = new JSDOM(makeHtml(FQFont.FONT_HASH, FQFont.FONT_HASH)).window.document;
  const same = collectReaderSnapshot(sameDoc, opts);
  assert.equal(same.fontHash, FQFont.FONT_HASH);
  assert.equal(same.warning, null);
  assert.equal(same.blocked, false);
  assert.equal(sameDoc.querySelector('.muye-reader-content p').textContent, '在神');

  const changedDoc = new JSDOM(makeHtml('newfont0001', 'newfont0001')).window.document;
  const changed = collectReaderSnapshot(changedDoc, opts);
  assert.equal(changed.fontHash, 'newfont0001');
  assert.equal(changed.blocked, true);
  assert.equal(changed.mapped, 0);
  assert.equal(changed.unknown, 2);
  assert.equal(changed.warning.code, 'font-changed');
  assert.match(changed.warning.message, /字体文件已更新/);
  assert.equal(changedDoc.querySelector('.muye-reader-content p').textContent, '\uE3E9\uE522');

  const mixedDoc = new JSDOM(makeHtml(FQFont.FONT_HASH, 'newfont0001')).window.document;
  const mixed = collectReaderSnapshot(mixedDoc, opts);
  assert.equal(mixed.fontHash, 'newfont0001');
  assert.equal(mixed.blocked, true);
  assert.equal(mixed.warning.code, 'font-changed');
  assert.match(mixed.warning.message, /newfont0001/);
  assert.equal(mixedDoc.querySelector('.muye-reader-content p').textContent, '\uE3E9\uE522');
});

test('font verification fails closed when font signals are missing or conflicting', () => {
  const { collectReaderSnapshot } = loadDecoder();
  const opts = {
    map: FQFont.CHARS,
    expectedFamily: FQFont.EXPECTED_FAMILY,
    expectedHash: FQFont.FONT_HASH,
  };
  const fontFace = `<style>@font-face{font-family:${FQFont.EXPECTED_FAMILY};src:url(https://lf6-awef.bytetos.com/obj/awesome-font/c/${FQFont.FONT_HASH}.woff2)format("woff2");font-weight:400;}</style>`;

  const noStyleDoc = new JSDOM(`<!doctype html><html><body>
    <div class="muye-reader-box font-${FQFont.EXPECTED_FAMILY}" style="font-family: ${FQFont.EXPECTED_FAMILY}, sans-serif;">
      <div class="muye-reader-content"><p>\uE3E9\uE522</p></div>
    </div>
  </body></html>`).window.document;
  const noStyle = collectReaderSnapshot(noStyleDoc, opts);
  assert.equal(noStyle.fontHash, null);
  assert.equal(noStyle.blocked, true);
  assert.equal(noStyle.mapped, 0);
  assert.equal(noStyle.warning.code, 'font-unverified');
  assert.match(noStyle.warning.message, /无法校验字体文件/);
  assert.equal(noStyleDoc.querySelector('.muye-reader-content p').textContent, '\uE3E9\uE522');

  const noFamilyDoc = new JSDOM(`<!doctype html><html><head>${fontFace}</head><body>
    <div class="muye-reader-box"><div class="muye-reader-content"><p>\uE3E9\uE522</p></div></div>
  </body></html>`).window.document;
  const noFamily = collectReaderSnapshot(noFamilyDoc, opts);
  assert.equal(noFamily.fontFamily, null);
  assert.equal(noFamily.blocked, true);
  assert.equal(noFamily.warning.code, 'font-unverified');
  assert.match(noFamily.warning.message, /无法确认当前正文字体/);
  assert.equal(noFamilyDoc.querySelector('.muye-reader-content p').textContent, '\uE3E9\uE522');

  const conflictDoc = new JSDOM(`<!doctype html><html><head>${fontFace}</head><body>
    <div class="muye-reader-box font-${FQFont.EXPECTED_FAMILY}" style="font-family: ${FQFont.EXPECTED_FAMILY}, sans-serif;">
      <div class="muye-reader-content" style="font-family: NewFont, sans-serif;"><p>\uE3E9\uE522</p></div>
    </div>
  </body></html>`).window.document;
  const conflict = collectReaderSnapshot(conflictDoc, opts);
  assert.equal(conflict.fontFamily, 'NewFont');
  assert.equal(conflict.blocked, true);
  assert.equal(conflict.warning.code, 'font-changed');
  assert.match(conflict.warning.message, /NewFont/);
  assert.equal(conflictDoc.querySelector('.muye-reader-content p').textContent, '\uE3E9\uE522');
});

test('collectReaderSnapshot reports missing content without throwing', () => {
  const { collectReaderSnapshot } = loadDecoder();
  const dom = makeDom('<div class="muye-reader-nav">加载中</div>');
  const snapshot = collectReaderSnapshot(dom.window.document, {
    map: FQFont.CHARS,
    expectedFamily: FQFont.EXPECTED_FAMILY,
  });

  assert.equal(snapshot.hasContent, false);
  assert.deepEqual(snapshot.paragraphs, []);
  assert.deepEqual(snapshot.items, []);
  assert.equal(snapshot.warning, null);
  assert.equal(snapshot.signature, '');
});

test('snapshot signature changes when chapter content changes', () => {
  const { collectReaderSnapshot } = loadDecoder();
  const dom = makeDom(`
    <div class="muye-reader-box" ${EXPECTED_BOX_STYLE}>
      <h1 class="muye-reader-title">第 1 章</h1>
      <div class="muye-reader-content"><p>\uE3E9\uE522器</p></div>
    </div>
  `);
  const doc = dom.window.document;
  const opts = { map: FQFont.CHARS, expectedFamily: FQFont.EXPECTED_FAMILY };
  const a = collectReaderSnapshot(doc, opts);
  const b = collectReaderSnapshot(doc, opts);
  assert.equal(a.signature, b.signature);
  assert.equal(a.mapped, 2);
  assert.equal(b.mapped, 0);

  doc.querySelector('.muye-reader-content p').textContent = '\uE3EC\uE54B';
  const c = collectReaderSnapshot(doc, opts);
  assert.notEqual(c.signature, a.signature);
  assert.equal(c.paragraphs[0].text, '家方');
});

test('getChapterTitle falls back to nav title then document title', () => {
  const { getChapterTitle } = loadDecoder();
  const domA = makeDom('<h1 class="muye-reader-nav-title">书名</h1>');
  assert.equal(getChapterTitle(domA.window.document).text, '书名');
  const domB = new JSDOM('<html><head><title>备用标题</title></head><body><div class="muye-reader-content"><p>x</p></div></body></html>');
  assert.equal(getChapterTitle(domB.window.document).text, '备用标题');
});
