const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

const FQFont = require('../extension/font-map.js');
const FQDecoder = require('../extension/decoder.js');
const FQSpeech = require('../extension/speech.js');
const FQApp = require('../extension/app.js');

const SETTINGS_KEY = 'fq-tts-settings-v1';
const VOICE_A = { name: 'Microsoft Huihui', lang: 'zh-CN', voiceURI: 'huihui', localService: true };
const VOICE_B = { name: 'Microsoft Xiaoxiao', lang: 'zh-CN', voiceURI: 'xiaoxiao', localService: false };
const VOICE_EN = { name: 'Microsoft Zira', lang: 'en-US', voiceURI: 'zira', localService: true };

const DEFAULT_BATCH_TEXT =
  '第 1 章 试读。神器方舟：苍穹誓言号。沿途海兽潜伏，根本不敢触其锋芒。夜幕领众人懵逼。';
const DEFAULT_OFFSETS = { title: 0, p1: 9, p2: 20, p3: 36 };

class FakeUtterance {
  constructor(text) {
    this.text = text;
    this.lang = '';
    this.rate = 1;
    this.voice = null;
    this.onstart = null;
    this.onboundary = null;
    this.onend = null;
    this.onerror = null;
  }
}

class FakeSynth {
  constructor(voices) {
    this._voices = voices || [];
    this._listeners = {};
    this.spoken = [];
    this.queue = [];
    this.cancelCount = 0;
    this.autoStart = true;
  }

  speak(utterance) {
    this.spoken.push(utterance);
    this.queue.push(utterance);
    if (this.autoStart && utterance.onstart) utterance.onstart({});
  }

  cancel() {
    this.cancelCount++;
    this.queue = [];
  }

  getVoices() {
    return this._voices;
  }

  addEventListener(type, listener) {
    (this._listeners[type] = this._listeners[type] || []).push(listener);
  }

  removeEventListener(type, listener) {
    const list = this._listeners[type] || [];
    this._listeners[type] = list.filter((item) => item !== listener);
  }

  setVoices(voices) {
    this._voices = voices;
    for (const listener of this._listeners.voiceschanged || []) listener({ type: 'voiceschanged' });
  }

  start() {
    const utterance = this.queue[0] || null;
    if (!utterance) throw new Error('nothing queued to start');
    if (utterance.onstart) utterance.onstart({});
    return utterance;
  }

  finish() {
    const utterance = this.queue.shift();
    if (!utterance) throw new Error('nothing queued to finish');
    if (utterance.onend) utterance.onend({});
    return utterance;
  }

  boundary(charIndex) {
    const utterance = this.queue[0] || null;
    if (!utterance) throw new Error('nothing queued to boundary');
    if (utterance.onboundary) utterance.onboundary({ charIndex, name: 'word' });
    return utterance;
  }

  fail(error) {
    const utterance = this.queue.shift();
    if (!utterance) throw new Error('nothing queued to fail');
    if (utterance.onerror) utterance.onerror({ error });
    return utterance;
  }
}

function readerHtml(options = {}) {
  const {
    title = '第 1 章 试读',
    paragraphs = [
      '\uE522器\uE54B舟：苍穹誓言号。',
      '沿途\ue559兽潜伏，根\ue4ba\ue52a敢触\ue4ef锋芒。',
      '夜幕领众\uE4C2懵逼。',
    ],
    fontStyle = `font-family: ${FQFont.EXPECTED_FAMILY}, -apple-system, 'Microsoft YaHei', sans-serif;`,
    fontClass = `font-${FQFont.EXPECTED_FAMILY}`,
    withNext = true,
  } = options;
  const nextButton = withNext
    ? '<div class="chapter-btn next"><button type="button"><span>下一章</span></button></div>'
    : '';
  const fontFace = `<style>@font-face{font-family:${FQFont.EXPECTED_FAMILY};src:url(https://lf6-awef.bytetos.com/obj/awesome-font/c/${FQFont.FONT_HASH}.woff2)format("woff2");font-weight:400;}</style>`;
  return `<!doctype html><html><head><meta charset="utf-8">${fontFace}</head><body><div id="app"><div class="muye-reader">
    <div class="muye-reader-nav"><h1 class="muye-reader-nav-title">测试小说</h1></div>
    <div class="muye-reader-box ${fontClass}" style="${fontStyle}">
      <div class="muye-reader-box-header"><h1 class="muye-reader-title">${title}</h1></div>
      <div class="muye-reader-content noselect"><div>${paragraphs.map((p) => `<p>${p}</p>`).join('')}</div></div>
      <div class="muye-reader-btns">${nextButton}</div>
    </div>
  </div></div></body></html>`;
}

function mountApp(options = {}) {
  const dom = new JSDOM(options.html || readerHtml(options), {
    url: 'https://fanqienovel.com/reader/7624908896989102654',
    pretendToBeVisual: true,
  });
  const win = dom.window;
  const doc = win.document;
  let synth = null;
  if (options.withSpeech !== false) {
    synth = new FakeSynth(options.voices || [VOICE_A, VOICE_B, VOICE_EN]);
    win.speechSynthesis = synth;
    win.SpeechSynthesisUtterance = FakeUtterance;
  }
  if (options.settings !== undefined) {
    win.localStorage.setItem(SETTINGS_KEY, JSON.stringify(options.settings));
  }
  const app = FQApp.mount(doc, win, {
    font: FQFont,
    decoder: FQDecoder,
    speech: FQSpeech,
    speechDefer: (fn) => fn(),
    scanDelay: 5,
    nextTimeout: 80,
    noticeDuration: 150,
    ...options.deps,
  });

  const host = () => doc.querySelector('#fq-tts-root');
  const shadow = () => host().shadowRoot;
  const q = (selector) => shadow().querySelector(selector);
  const click = (selector) => {
    const el = q(selector);
    assert.ok(el, `missing element ${selector}`);
    el.click();
  };
  const setSelect = (selector, value) => {
    const el = q(selector);
    el.value = value;
    el.dispatchEvent(new win.Event('change', { bubbles: true }));
  };
  const setChecked = (selector, checked) => {
    const el = q(selector);
    el.checked = checked;
    el.dispatchEvent(new win.Event('change', { bubbles: true }));
  };
  const cleanup = () => {
    try {
      app.destroy();
    } catch (err) {
      // ignore cleanup failures
    }
    try {
      dom.window.close();
    } catch (err) {
      // ignore cleanup failures
    }
  };
  return { dom, win, doc, synth, app, host, shadow, q, click, setSelect, setChecked, cleanup };
}

const wait = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

test('mount decodes the page, builds the shadow UI and opens/closes the panel', (t) => {
  const h = mountApp();
  t.after(h.cleanup);

  const content = h.doc.querySelector('.muye-reader-content');
  assert.equal(/[\uE000-\uF8FF]/.test(content.textContent), false);
  assert.equal(content.querySelector('p').textContent, '神器方舟：苍穹誓言号。');
  assert.equal(content.querySelectorAll('p')[2].textContent, '夜幕领众人懵逼。');

  assert.ok(h.host());
  assert.equal(h.host().dataset.open, 'false');
  assert.equal(h.q('.fq-title').textContent, '第 1 章 试读');
  assert.match(h.q('.fq-count').textContent, /3 段/);
  assert.match(h.q('.fq-count').textContent, /字/);
  assert.equal(h.q('.fq-status').textContent, '准备就绪');
  assert.equal(h.q('.fq-preview-text').textContent, '第 1 章 试读');
  assert.equal(h.q('.fq-play').disabled, false);
  assert.equal(h.q('.fq-warning').hidden, true);
  assert.equal(h.q('.fq-warn-pill').hidden, true);
  assert.equal(h.q('.fq-ok-chip').hidden, false);
  assert.equal(h.q('.fq-autonext').checked, true);
  assert.equal(h.q('.fq-voice').value, 'huihui');

  h.click('.fq-fab');
  assert.equal(h.host().dataset.open, 'true');
  h.click('.fq-collapse');
  assert.equal(h.host().dataset.open, 'false');
});

test('fallback player reads title and decoded paragraphs with highlight, pause and resume', (t) => {
  const h = mountApp({ settings: { rate: 1, voiceKey: '', autoNext: false } });
  t.after(h.cleanup);

  let nextClicks = 0;
  h.doc.querySelector('.chapter-btn.next button').addEventListener('click', () => nextClicks++);

  h.click('.fq-fab');
  h.click('.fq-play');
  assert.equal(h.synth.spoken.length, 1);
  assert.equal(h.synth.spoken[0].text, DEFAULT_BATCH_TEXT);
  assert.equal(h.q('.fq-status').textContent, '正在朗读 1 / 4');
  assert.equal(h.q('.fq-play').dataset.playing, 'true');
  assert.equal(h.q('.fq-preview-text').textContent, '第 1 章 试读');
  assert.ok(h.doc.querySelector('.muye-reader-title').classList.contains('fq-tts-current'));

  h.synth.boundary(DEFAULT_OFFSETS.p1);
  assert.equal(h.synth.spoken.length, 1);
  assert.equal(h.q('.fq-status').textContent, '正在朗读 2 / 4');
  const firstPara = h.doc.querySelectorAll('.muye-reader-content p')[0];
  assert.ok(firstPara.classList.contains('fq-tts-current'));
  assert.equal(h.doc.querySelector('.muye-reader-title').classList.contains('fq-tts-current'), false);
  assert.equal(h.q('.fq-preview-text').textContent, '神器方舟：苍穹誓言号。');

  h.click('.fq-play');
  assert.equal(h.q('.fq-status').textContent, '已暂停 · 2 / 4');
  assert.equal(h.q('.fq-play').dataset.playing, 'false');
  assert.ok(firstPara.classList.contains('fq-tts-current'));

  h.click('.fq-play');
  assert.equal(h.q('.fq-status').textContent, '正在朗读 2 / 4');
  assert.equal(h.synth.spoken.length, 2);
  assert.equal(
    h.synth.spoken.at(-1).text,
    '神器方舟：苍穹誓言号。沿途海兽潜伏，根本不敢触其锋芒。夜幕领众人懵逼。'
  );

  h.synth.boundary(11);
  assert.equal(h.q('.fq-status').textContent, '正在朗读 3 / 4');
  assert.equal(h.q('.fq-preview-text').textContent, '沿途海兽潜伏，根本不敢触其锋芒。');
  h.synth.boundary(27);
  assert.equal(h.q('.fq-status').textContent, '正在朗读 4 / 4');
  assert.equal(h.q('.fq-preview-text').textContent, '夜幕领众人懵逼。');
  h.synth.finish();

  assert.equal(h.q('.fq-status').textContent, '本章已读完');
  assert.equal(h.q('.fq-play').dataset.playing, 'false');
  assert.equal(h.doc.querySelectorAll('.fq-tts-current').length, 0);
  assert.equal(h.q('.fq-progress-bar').style.width, '100%');
  assert.equal(nextClicks, 0);

  h.click('.fq-play');
  assert.equal(h.synth.spoken.at(-1).text, DEFAULT_BATCH_TEXT);
  assert.equal(h.q('.fq-status').textContent, '正在朗读 1 / 4');
});

test('shows a synthesizing status while waiting for the utterance to start', (t) => {
  const h = mountApp({ settings: { rate: 1, voiceKey: '', autoNext: false } });
  t.after(h.cleanup);
  h.synth.autoStart = false;

  h.click('.fq-fab');
  h.click('.fq-play');
  assert.equal(h.q('.fq-status').textContent, '正在合成语音…');
  assert.equal(h.q('.fq-play').dataset.playing, 'true');
  assert.equal(h.synth.spoken.length, 1);

  h.synth.start();
  assert.equal(h.q('.fq-status').textContent, '正在朗读 1 / 4');
  assert.equal(h.q('.fq-play').dataset.playing, 'true');

  h.synth.boundary(DEFAULT_OFFSETS.p1);
  assert.equal(h.q('.fq-status').textContent, '正在朗读 2 / 4');

  h.click('.fq-play');
  assert.equal(h.q('.fq-status').textContent, '已暂停 · 2 / 4');
  h.click('.fq-play');
  assert.equal(h.q('.fq-status').textContent, '正在合成语音…');
  h.synth.start();
  assert.equal(h.q('.fq-status').textContent, '正在朗读 2 / 4');
});

test('prev and next controls move between paragraphs and disable at bounds', (t) => {
  const h = mountApp({ settings: { rate: 1, voiceKey: '', autoNext: false } });
  t.after(h.cleanup);

  h.click('.fq-fab');
  assert.equal(h.q('.fq-prev').disabled, true);
  assert.equal(h.q('.fq-next').disabled, false);

  h.click('.fq-next');
  assert.equal(h.q('.fq-preview-text').textContent, '神器方舟：苍穹誓言号。');
  assert.equal(h.q('.fq-prev').disabled, false);
  h.click('.fq-prev');
  assert.equal(h.q('.fq-preview-text').textContent, '第 1 章 试读');
  assert.equal(h.q('.fq-prev').disabled, true);

  h.click('.fq-play');
  assert.equal(h.synth.spoken.at(-1).text, DEFAULT_BATCH_TEXT);
  assert.equal(h.q('.fq-status').textContent, '正在朗读 1 / 4');
  h.click('.fq-next');
  assert.equal(
    h.synth.spoken.at(-1).text,
    '神器方舟：苍穹誓言号。沿途海兽潜伏，根本不敢触其锋芒。夜幕领众人懵逼。'
  );
  assert.equal(h.q('.fq-status').textContent, '正在朗读 2 / 4');
  assert.ok(h.doc.querySelectorAll('.muye-reader-content p')[0].classList.contains('fq-tts-current'));

  h.click('.fq-prev');
  assert.equal(h.synth.spoken.at(-1).text, DEFAULT_BATCH_TEXT);
  assert.equal(h.q('.fq-status').textContent, '正在朗读 1 / 4');
  assert.equal(h.q('.fq-prev').disabled, true);
});

test('active paragraph is revealed above the open panel and rapid seeks coalesce', async (t) => {
  const h = mountApp({ settings: { rate: 1, voiceKey: '', autoNext: false } });
  t.after(h.cleanup);

  Object.defineProperty(h.win, 'innerHeight', { value: 900, configurable: true });
  const panel = h.q('.fq-panel');
  panel.getBoundingClientRect = () => ({
    top: 400, bottom: 780, height: 380, left: 946, right: 1318, width: 372, x: 946, y: 400,
  });

  const title = h.doc.querySelector('.muye-reader-title');
  title.getBoundingClientRect = () => ({ top: 100, bottom: 132 });
  const scrollCalls = [];
  title.scrollIntoView = (options) => scrollCalls.push({ el: title, options });

  const paragraphs = [...h.doc.querySelectorAll('.muye-reader-content p')];
  const firstPara = paragraphs[0];
  let paraRect = { top: 430, bottom: 480 };
  firstPara.getBoundingClientRect = () => paraRect;
  firstPara.scrollIntoView = (options) => {
    scrollCalls.push({ el: firstPara, options });
    paraRect = { top: 88, bottom: 138 };
  };
  for (const paragraph of paragraphs.slice(1)) {
    paragraph.getBoundingClientRect = () => ({ top: 430, bottom: 480 });
    paragraph.scrollIntoView = (options) => scrollCalls.push({ el: paragraph, options });
  }

  h.click('.fq-fab');
  h.click('.fq-play');
  await wait(45);
  assert.equal(scrollCalls.length, 0);

  h.synth.boundary(DEFAULT_OFFSETS.p1);
  await wait(45);
  assert.equal(scrollCalls.length, 1);
  assert.equal(scrollCalls[0].el, firstPara);
  assert.equal(scrollCalls[0].options.block, 'start');
  assert.equal(scrollCalls[0].options.behavior, 'smooth');

  h.click('.fq-next');
  h.click('.fq-next');
  await wait(45);
  assert.equal(scrollCalls.length, 2);
  assert.equal(scrollCalls[1].el, paragraphs[2]);

  h.click('.fq-fab');
  await wait(45);
  assert.equal(scrollCalls.length, 2);
});

test('settings are restored from localStorage and rate, voice, auto-next changes persist', (t) => {
  const h = mountApp({ settings: { rate: 1.5, voiceKey: 'xiaoxiao', autoNext: false } });
  t.after(h.cleanup);

  const voiceOptions = [...h.q('.fq-voice').options].map((option) => option.value);
  assert.deepEqual(voiceOptions, ['huihui', 'xiaoxiao']);
  assert.equal(h.q('.fq-rate').value, '1.5');
  assert.equal(h.q('.fq-voice').value, 'xiaoxiao');
  assert.equal(h.q('.fq-autonext').checked, false);

  h.click('.fq-fab');
  h.click('.fq-play');
  assert.equal(h.synth.spoken.at(-1).rate, 1.5);
  assert.deepEqual(h.synth.spoken.at(-1).voice, VOICE_B);

  h.setSelect('.fq-rate', '0.75');
  assert.equal(h.synth.spoken.at(-1).rate, 0.75);
  assert.equal(JSON.parse(h.win.localStorage.getItem(SETTINGS_KEY)).rate, 0.75);

  h.setSelect('.fq-voice', 'huihui');
  assert.deepEqual(h.synth.spoken.at(-1).voice, VOICE_A);
  const saved = JSON.parse(h.win.localStorage.getItem(SETTINGS_KEY));
  assert.equal(saved.voiceKey, 'huihui');
  assert.equal(saved.rate, 0.75);
  assert.equal(saved.autoNext, false);

  h.setChecked('.fq-autonext', true);
  assert.equal(JSON.parse(h.win.localStorage.getItem(SETTINGS_KEY)).autoNext, true);
});

test('voice list refreshes when the browser loads voices asynchronously', (t) => {
  const h = mountApp({ voices: [], settings: { rate: 1, voiceKey: '', autoNext: false } });
  t.after(h.cleanup);

  assert.equal(h.q('.fq-voice').disabled, true);
  assert.deepEqual([...h.q('.fq-voice').options].map((option) => option.value), ['']);
  assert.match(h.q('.fq-voice').options[0].textContent, /系统默认/);

  h.synth.setVoices([VOICE_EN, VOICE_B, VOICE_A]);
  assert.equal(h.q('.fq-voice').disabled, false);
  assert.deepEqual([...h.q('.fq-voice').options].map((option) => option.value), ['huihui', 'xiaoxiao']);
  assert.equal(h.q('.fq-voice').value, 'huihui');

  h.click('.fq-play');
  assert.deepEqual(h.synth.spoken.at(-1).voice, VOICE_A);
});

test('auto-continues to the next chapter and reads newly decoded content', async (t) => {
  const h = mountApp({ settings: { rate: 1, voiceKey: '', autoNext: true } });
  t.after(h.cleanup);

  let nextClicks = 0;
  h.doc.querySelector('.chapter-btn.next button').addEventListener('click', () => {
    nextClicks++;
    h.doc.querySelector('.muye-reader-title').textContent = '第 2 章 新的旅程';
    h.doc.querySelector('.muye-reader-content').innerHTML =
      '<p>\uE3E9\uE522\uE54B新的正文。</p><p>\uE522\uE54B结束。</p>';
  });

  h.click('.fq-fab');
  h.click('.fq-play');
  assert.equal(h.synth.spoken.at(-1).text, DEFAULT_BATCH_TEXT);

  h.synth.finish();
  assert.equal(nextClicks, 1);
  assert.match(h.q('.fq-notice').textContent, /正在进入下一章/);

  await wait(30);
  const content = h.doc.querySelector('.muye-reader-content');
  assert.equal(/[\uE000-\uF8FF]/.test(content.textContent), false);
  assert.equal(content.querySelector('p').textContent, '在神方新的正文。');
  assert.equal(h.q('.fq-title').textContent, '第 2 章 新的旅程');
  assert.equal(h.synth.spoken.at(-1).text, '第 2 章 新的旅程。在神方新的正文。神方结束。');
  assert.equal(h.q('.fq-status').textContent, '正在朗读 1 / 3');
  assert.ok(h.doc.querySelector('.muye-reader-title').classList.contains('fq-tts-current'));
});

test('manual chapter changes are decoded; playing continues while paused stays idle', async (t) => {
  const h = mountApp({ settings: { rate: 1, voiceKey: '', autoNext: false } });
  t.after(h.cleanup);

  h.click('.fq-fab');
  h.click('.fq-play');
  h.synth.boundary(DEFAULT_OFFSETS.p1);
  assert.equal(h.q('.fq-status').textContent, '正在朗读 2 / 4');

  h.doc.querySelector('.muye-reader-title').textContent = '第 3 章 手动翻章';
  h.doc.querySelector('.muye-reader-content').innerHTML = '<p>\uE522\uE54B新章。</p><p>第二段。</p>';
  await wait(30);

  assert.equal(h.doc.querySelector('.muye-reader-content p').textContent, '神方新章。');
  assert.equal(h.q('.fq-title').textContent, '第 3 章 手动翻章');
  assert.equal(h.q('.fq-status').textContent, '正在朗读 1 / 3');
  assert.equal(h.synth.spoken.at(-1).text, '第 3 章 手动翻章。神方新章。第二段。');

  h.click('.fq-play');
  assert.equal(h.q('.fq-status').textContent, '已暂停 · 1 / 3');
  const spokenBefore = h.synth.spoken.length;

  h.doc.querySelector('.muye-reader-title').textContent = '第 4 章 暂停时翻章';
  h.doc.querySelector('.muye-reader-content').innerHTML = '<p>\uE54B新章。</p>';
  await wait(30);

  assert.equal(h.doc.querySelector('.muye-reader-content p').textContent, '方新章。');
  assert.equal(h.synth.spoken.length, spokenBefore);
  assert.equal(h.q('.fq-preview-text').textContent, '第 4 章 暂停时翻章');
  assert.equal(h.q('.fq-status').textContent, '准备就绪');
  assert.equal(h.doc.querySelectorAll('.fq-tts-current').length, 0);
});

test('font change warning blocks decoding and gives the panel a way to open', (t) => {
  const html = readerHtml({
    fontClass: 'font-OtherFont',
    fontStyle: 'font-family: OtherFont, sans-serif;',
    paragraphs: ['\uE3E9\uE522\uE54B'],
  });
  const h = mountApp({ html });
  t.after(h.cleanup);

  const p = h.doc.querySelector('.muye-reader-content p');
  assert.equal(p.textContent, '\uE3E9\uE522\uE54B');
  assert.equal(h.q('.fq-warn-pill').hidden, false);
  assert.match(h.q('.fq-warn-pill').textContent, /字体已更新/);
  assert.equal(h.q('.fq-warning').hidden, false);
  assert.match(h.q('.fq-warning-text').textContent, /OtherFont/);
  assert.equal(h.q('.fq-play').disabled, true);
  assert.match(h.q('.fq-status').textContent, /字体已更新/);
  assert.equal(h.q('.fq-ok-chip').hidden, true);

  h.click('.fq-warn-pill');
  assert.equal(h.host().dataset.open, 'true');
});

test('unknown encrypted characters show a warning but keep the player usable', (t) => {
  const html = readerHtml({ paragraphs: ['\uE3E9\uE522器\uE000'] });
  const h = mountApp({ html });
  t.after(h.cleanup);

  assert.equal(h.doc.querySelector('.muye-reader-content p').textContent, '在神器\uE000');
  assert.equal(h.q('.fq-warning').hidden, false);
  assert.match(h.q('.fq-warning-text').textContent, /1 个未识别字符/);
  assert.match(h.q('.fq-warn-pill').textContent, /未识别/);
  assert.equal(h.q('.fq-play').disabled, false);
});

test('missing font verification pauses decoding and explains the failure', (t) => {
  const html = readerHtml().replace(/<style>[\s\S]*?<\/style>/, '');
  const h = mountApp({ html });
  t.after(h.cleanup);

  assert.equal(h.doc.querySelector('.muye-reader-content p').textContent, '\uE522器\uE54B舟：苍穹誓言号。');
  assert.equal(h.q('.fq-warning').hidden, false);
  assert.match(h.q('.fq-warning-text').textContent, /无法校验字体文件/);
  assert.match(h.q('.fq-warn-pill').textContent, /字体校验失败/);
  assert.match(h.q('.fq-status').textContent, /字体校验失败/);
  assert.equal(h.q('.fq-play').disabled, true);
  assert.equal(h.q('.fq-ok-chip').hidden, true);
});

test('mid-chapter font change pauses playback even when the text signature is unchanged', async (t) => {
  const h = mountApp({
    paragraphs: ['\uE522\uE54B正常\uE000'],
    settings: { rate: 1, voiceKey: '', autoNext: false },
  });
  t.after(h.cleanup);

  assert.equal(h.doc.querySelector('.muye-reader-content p').textContent, '神方正常\uE000');
  assert.match(h.q('.fq-warning-text').textContent, /1 个未识别字符/);

  h.click('.fq-fab');
  h.click('.fq-play');
  h.synth.boundary(9);
  assert.equal(h.q('.fq-status').textContent, '正在朗读 2 / 2');
  assert.ok(h.doc.querySelector('.muye-reader-content p').classList.contains('fq-tts-current'));
  assert.equal(h.synth.queue.length, 1);
  const spokenBefore = h.synth.spoken.length;

  const box = h.doc.querySelector('.muye-reader-box');
  box.setAttribute('style', 'font-family: OtherFont, sans-serif;');
  box.className = 'muye-reader-box font-OtherFont';
  await wait(40);

  assert.equal(h.q('.fq-warning').hidden, false);
  assert.match(h.q('.fq-warning-text').textContent, /OtherFont/);
  assert.match(h.q('.fq-status').textContent, /字体已更新/);
  assert.equal(h.q('.fq-play').disabled, true);
  assert.equal(h.doc.querySelectorAll('.fq-tts-current').length, 0);
  assert.equal(h.synth.queue.length, 0);
  assert.equal(h.synth.spoken.length, spokenBefore);
});

test('content disappearing while playing stops speech and resumes when the chapter returns', async (t) => {
  const h = mountApp({ settings: { rate: 1, voiceKey: '', autoNext: false } });
  t.after(h.cleanup);

  h.click('.fq-fab');
  h.click('.fq-play');
  h.synth.boundary(DEFAULT_OFFSETS.p1);
  assert.equal(h.q('.fq-status').textContent, '正在朗读 2 / 4');
  assert.equal(h.synth.queue.length, 1);

  const content = h.doc.querySelector('.muye-reader-content');
  const parent = content.parentNode;
  const placeholder = h.doc.createComment('loading');
  parent.replaceChild(placeholder, content);
  await wait(35);

  assert.equal(h.q('.fq-status').textContent, '等待正文加载…');
  assert.equal(h.q('.fq-play').disabled, true);
  assert.equal(h.synth.queue.length, 0);
  assert.equal(h.doc.querySelectorAll('.fq-tts-current').length, 0);

  const newContent = h.doc.createElement('div');
  newContent.className = 'muye-reader-content noselect';
  newContent.innerHTML = '<div><p>\uE522\uE54B新章。</p><p>第二段。</p></div>';
  parent.replaceChild(newContent, placeholder);
  await wait(40);

  assert.equal(newContent.querySelector('p').textContent, '神方新章。');
  assert.equal(h.q('.fq-status').textContent, '正在朗读 1 / 3');
  assert.equal(h.synth.spoken.at(-1).text, '第 1 章 试读。神方新章。第二段。');
  assert.ok(h.doc.querySelector('.muye-reader-title').classList.contains('fq-tts-current'));
});

test('re-rendering identical markup updates paragraph elements without restarting speech', async (t) => {
  const baseParagraphs = [
    '\uE522器\uE54B舟：苍穹誓言号。',
    '沿途\ue559兽潜伏，根\ue4ba\ue52a敢触\ue4ef锋芒。',
    '夜幕领众\uE4C2懵逼。',
  ];
  const h = mountApp({
    paragraphs: baseParagraphs,
    settings: { rate: 1, voiceKey: '', autoNext: false },
  });
  t.after(h.cleanup);

  h.click('.fq-fab');
  h.click('.fq-play');
  h.synth.boundary(DEFAULT_OFFSETS.p1);
  assert.equal(h.q('.fq-status').textContent, '正在朗读 2 / 4');
  const spokenBefore = h.synth.spoken.length;

  const content = h.doc.querySelector('.muye-reader-content');
  content.innerHTML = `<div>${baseParagraphs.map((p) => `<p>${p}</p>`).join('')}</div>`;
  await wait(40);

  const newParas = [...content.querySelectorAll('p')];
  assert.equal(newParas[0].textContent, '神器方舟：苍穹誓言号。');
  assert.equal(h.q('.fq-status').textContent, '正在朗读 2 / 4');
  assert.equal(h.synth.spoken.length, spokenBefore);
  assert.ok(newParas[0].classList.contains('fq-tts-current'));

  h.synth.boundary(DEFAULT_OFFSETS.p2);
  assert.equal(h.q('.fq-status').textContent, '正在朗读 3 / 4');
  assert.ok(newParas[1].classList.contains('fq-tts-current'));
  assert.equal(newParas[0].classList.contains('fq-tts-current'), false);
});

test('falls back to a local voice when an online voice fails, then pauses if the local voice fails too', (t) => {
  const remoteNatural = {
    name: 'Microsoft 晓晓 Online (Natural) - Chinese (Mandarin, Simplified)',
    lang: 'zh-CN',
    voiceURI: 'xiaoxiao-natural',
    localService: false,
  };
  const h = mountApp({
    voices: [VOICE_EN, VOICE_A, remoteNatural],
    settings: { rate: 1, voiceKey: '', autoNext: false },
  });
  t.after(h.cleanup);

  assert.equal(h.q('.fq-voice').value, 'xiaoxiao-natural');
  h.click('.fq-play');
  assert.deepEqual(h.synth.spoken.at(-1).voice, remoteNatural);
  assert.equal(h.q('.fq-status').textContent, '正在朗读 1 / 4');

  h.synth.fail('synthesis-failed');
  assert.equal(h.q('.fq-status').textContent, '正在朗读 1 / 4');
  assert.equal(h.q('.fq-play').dataset.playing, 'true');
  assert.equal(h.q('.fq-voice').value, 'huihui');
  assert.deepEqual(h.synth.spoken.at(-1).voice, VOICE_A);
  assert.match(h.q('.fq-notice').textContent, /已自动切换/);
  assert.equal(JSON.parse(h.win.localStorage.getItem(SETTINGS_KEY)).voiceKey, 'huihui');

  h.synth.fail('synthesis-failed');
  assert.match(h.q('.fq-status').textContent, /已暂停/);
  assert.equal(h.q('.fq-play').dataset.playing, 'false');
  assert.match(h.q('.fq-notice').textContent, /朗读失败/);
  assert.match(h.q('.fq-notice').textContent, /synthesis-failed/);
});

test('degrades gracefully when Web Speech is unavailable', (t) => {
  const h = mountApp({ withSpeech: false, settings: { rate: 1, voiceKey: '', autoNext: true } });
  t.after(h.cleanup);

  assert.equal(/[\uE000-\uF8FF]/.test(h.doc.querySelector('.muye-reader-content').textContent), false);
  assert.equal(h.q('.fq-play').disabled, true);
  assert.equal(h.q('.fq-status').textContent, '当前浏览器不支持语音朗读');
  assert.equal(h.q('.fq-autonext').disabled, true);

  h.click('.fq-fab');
  assert.equal(h.host().dataset.open, 'true');
  h.click('.fq-next');
  h.click('.fq-play');
  assert.equal(h.q('.fq-status').textContent, '当前浏览器不支持语音朗读');
});

test('destroy removes the player, clears highlights and stops decoding new DOM', async (t) => {
  const h = mountApp();
  t.after(h.cleanup);

  h.click('.fq-play');
  assert.ok(h.doc.querySelector('.fq-tts-current'));
  h.app.destroy();

  assert.equal(h.host(), null);
  assert.equal(h.doc.querySelectorAll('.fq-tts-current').length, 0);

  h.doc.querySelector('.muye-reader-content').innerHTML = '<p>\uE522\uE54B</p>';
  await wait(30);
  assert.equal(h.doc.querySelector('.muye-reader-content p').textContent, '\uE522\uE54B');
});
