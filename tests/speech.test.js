const test = require('node:test');
const assert = require('node:assert/strict');

const { Speaker, splitForSpeech, filterChineseVoices, voiceKey, voiceLabel } = require('../extension/speech.js');

class FakeUtterance {
  constructor(text) {
    this.text = text;
    this.lang = '';
    this.rate = 1;
    this.voice = null;
    this.onstart = null;
    this.onend = null;
    this.onerror = null;
  }
}

class FakeSynth {
  constructor() {
    this.spoken = [];
    this.current = null;
    this.queue = [];
    this.cancelCount = 0;
  }

  speak(utterance) {
    this.spoken.push(utterance);
    this.queue.push(utterance);
    this.current = utterance;
  }

  cancel() {
    this.cancelCount++;
    this.queue = [];
    this.current = null;
  }

  start() {
    const utterance = this.queue[0] || null;
    if (!utterance) throw new Error('nothing queued to start');
    if (utterance.onstart) utterance.onstart({});
    return utterance;
  }

  boundary(charIndex) {
    const utterance = this.queue[0] || null;
    if (!utterance) throw new Error('nothing queued to boundary');
    if (utterance.onboundary) utterance.onboundary({ charIndex, name: 'word' });
    return utterance;
  }

  finish() {
    const utterance = this.queue.shift() || null;
    if (!utterance) throw new Error('nothing queued to finish');
    this.current = this.queue[this.queue.length - 1] || null;
    if (utterance.onend) utterance.onend({});
    return utterance;
  }

  fail(error) {
    const utterance = this.queue.shift() || null;
    if (!utterance) throw new Error('nothing queued to fail');
    this.current = this.queue[this.queue.length - 1] || null;
    if (utterance.onerror) utterance.onerror({ error });
    return utterance;
  }
}

function createHarness(paragraphs, options = {}) {
  const synth = new FakeSynth();
  const changes = [];
  const errors = [];
  let completed = 0;
  const speaker = new Speaker({
    synth,
    Utterance: FakeUtterance,
    defer: (fn) => fn(),
    mergeParagraphs: false,
    maxSegmentLength: 60,
    onChange: (state) => changes.push(state),
    onComplete: () => completed++,
    onError: (error) => errors.push(error),
    ...options,
  });
  if (paragraphs) speaker.load(paragraphs);
  return {
    speaker,
    synth,
    changes,
    errors,
    get completed() {
      return completed;
    },
    lastChange() {
      return changes[changes.length - 1];
    },
  };
}

test('splitForSpeech returns empty for blank text and keeps short text intact', () => {
  assert.deepEqual(splitForSpeech('', 60), []);
  assert.deepEqual(splitForSpeech('   \n  ', 60), []);
  assert.deepEqual(splitForSpeech('  你好。  ', 60), ['你好。']);
  assert.deepEqual(splitForSpeech('第一句。第二句！', 60), ['第一句。第二句！']);
});

test('splitForSpeech splits long text at sentence boundaries without losing characters', () => {
  const input = '第一句话比较长一些。第二句话也不短。第三句话终于结束了！';
  const chunks = splitForSpeech(input, 16);

  assert.ok(chunks.length > 1);
  assert.equal(chunks.join(''), input);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 16, `chunk too long: ${chunk}`);
    assert.match(chunk, /[。！]$/);
  }
});

test('splitForSpeech prefers commas inside an oversized sentence', () => {
  const input = '前面是一段很长的铺垫，中间还有更多的描述，最后才把话说完。';
  const chunks = splitForSpeech(input, 18);

  assert.ok(chunks.length > 1);
  assert.equal(chunks.join(''), input);
  for (const chunk of chunks) assert.ok(chunk.length <= 18, `chunk too long: ${chunk}`);
  assert.ok(chunks.some((chunk) => chunk.endsWith('，')));
});

test('splitForSpeech hard-splits text with no punctuation', () => {
  const input = '甲'.repeat(100);
  const chunks = splitForSpeech(input, 30);

  assert.deepEqual(chunks.map((chunk) => chunk.length), [30, 30, 30, 10]);
  assert.equal(chunks.join(''), input);
});

test('filterChineseVoices keeps Chinese voices, ranks zh-CN first and avoids duplicates', () => {
  const voices = [
    { name: 'Microsoft Zira', lang: 'en-US', voiceURI: 'zira', localService: true },
    { name: 'Microsoft Xiaoxiao', lang: 'zh-CN', voiceURI: 'xiaoxiao', localService: false },
    { name: 'Microsoft Huihui', lang: 'zh-CN', voiceURI: 'huihui', localService: true },
    { name: 'Microsoft Hanhan', lang: 'zh-TW', voiceURI: 'hanhan', localService: true },
    { name: 'Microsoft Huihui', lang: 'zh-CN', voiceURI: 'huihui', localService: true },
  ];
  const result = filterChineseVoices(voices);

  assert.deepEqual(result.map(voiceKey), ['huihui', 'xiaoxiao', 'hanhan']);
  assert.equal(voiceKey(voices[0]), 'zira');
});

test('filterChineseVoices prefers standard Mandarin natural voices over regional and local ones', () => {
  const voices = [
    { name: 'Microsoft Huihui - Chinese (Simplified, PRC)', lang: 'zh-CN', voiceURI: 'huihui', localService: true },
    { name: 'Microsoft 晓北 Online (Natural) - Chinese (Northeastern Mandarin, Simplified)', lang: 'zh-CN-liaoning', voiceURI: 'xiaobei', localService: false },
    { name: 'Microsoft 晓晓 Online (Natural) - Chinese (Mandarin, Simplified)', lang: 'zh-CN', voiceURI: 'xiaoxiao-natural', localService: false },
    { name: 'Microsoft 曉雨 Online (Natural) - Chinese (Taiwanese Mandarin, Traditional)', lang: 'zh-TW', voiceURI: 'xiaoyu', localService: false },
  ];
  const result = filterChineseVoices(voices);

  assert.deepEqual(result.map(voiceKey), ['xiaoxiao-natural', 'huihui', 'xiaobei', 'xiaoyu']);
});

test('voiceLabel trims the redundant Chinese suffix for compact dropdowns', () => {
  assert.equal(
    voiceLabel({ name: 'Microsoft 晓晓 Online (Natural) - Chinese (Mandarin, Simplified)', lang: 'zh-CN' }),
    '晓晓 (Natural) · zh-CN'
  );
  assert.equal(voiceLabel({ name: 'Microsoft Huihui - Chinese (Simplified, PRC)', lang: 'zh-CN' }), 'Huihui · zh-CN');
  assert.equal(voiceLabel({ name: 'Local Voice', lang: 'zh-CN' }), 'Local Voice · zh-CN');
  assert.equal(voiceLabel({ name: '', lang: '' }), '未命名语音');
  assert.equal(voiceLabel(null), '未命名语音');
});

test('Speaker.load normalizes input and play starts the first paragraph', () => {
  const h = createHarness(['  第一段。 ', '', { text: '第二段。' }, null]);

  assert.deepEqual(h.speaker.getState(), { status: 'idle', index: 0, total: 2 });
  h.speaker.play();

  assert.equal(h.synth.spoken.length, 1);
  assert.equal(h.synth.spoken[0].text, '第一段。');
  assert.equal(h.synth.spoken[0].lang, 'zh-CN');
  assert.equal(h.synth.spoken[0].rate, 1);
  assert.equal(h.lastChange().status, 'playing');
  assert.equal(h.lastChange().total, 2);
});

test('Speaker advances paragraphs on end and completes once at the end', () => {
  const h = createHarness(['第一段。', '第二段。']);
  h.speaker.play();
  const first = h.synth.queue[0];

  h.synth.finish();
  assert.deepEqual(h.speaker.getState(), { status: 'playing', index: 1, total: 2 });
  assert.equal(h.synth.spoken.length, 2);
  assert.equal(h.synth.spoken[1].text, '第二段。');

  h.synth.finish();
  assert.deepEqual(h.speaker.getState(), { status: 'idle', index: 0, total: 2 });
  assert.equal(h.completed, 1);

  first.onend({});
  assert.equal(h.completed, 1);
  assert.equal(h.synth.spoken.length, 2);
});

test('Speaker calls onStart once per utterance when speech actually begins', () => {
  const started = [];
  const h = createHarness(['第一段。', '第二段。'], {
    onStart: (info) => started.push(info),
  });
  h.speaker.play();
  assert.deepEqual(started, []);
  h.synth.start();
  assert.deepEqual(started.map((info) => info.index), [0]);
  h.synth.start();
  assert.deepEqual(started.map((info) => info.index), [0]);
  h.synth.finish();
  h.synth.start();
  assert.deepEqual(started.map((info) => info.index), [0, 1]);
  h.synth.finish();
});

test('Speaker queues the next paragraph on start and does not cancel between natural paragraphs', () => {
  const h = createHarness(['第一段。', '第二段。', '第三段。']);
  h.speaker.play();
  assert.equal(h.synth.spoken.length, 1);
  const cancelsAfterPlay = h.synth.cancelCount;

  h.synth.start();
  assert.equal(h.synth.spoken.length, 2);
  assert.equal(h.synth.spoken[1].text, '第二段。');
  assert.deepEqual(h.synth.queue.map((item) => item.text), ['第一段。', '第二段。']);

  h.synth.finish();
  assert.deepEqual(h.speaker.getState(), { status: 'playing', index: 1, total: 3 });
  assert.equal(h.synth.cancelCount, cancelsAfterPlay);
  assert.equal(h.synth.spoken.length, 2);
  assert.deepEqual(h.synth.queue.map((item) => item.text), ['第二段。']);

  h.synth.start();
  assert.equal(h.synth.spoken.length, 3);
  assert.equal(h.synth.spoken[2].text, '第三段。');
  h.synth.finish();
  assert.deepEqual(h.speaker.getState(), { status: 'playing', index: 2, total: 3 });
  assert.equal(h.synth.cancelCount, cancelsAfterPlay);

  h.synth.finish();
  assert.deepEqual(h.speaker.getState(), { status: 'idle', index: 0, total: 3 });
  assert.equal(h.completed, 1);
  assert.equal(h.synth.cancelCount, cancelsAfterPlay);
});

test('Speaker prefetches the next chunk of a long paragraph without canceling between chunks', () => {
  const input = '甲'.repeat(100);
  const h = createHarness([input], { maxSegmentLength: 30 });
  h.speaker.play();
  const cancelsAfterPlay = h.synth.cancelCount;
  h.changes.length = 0;

  h.synth.start();
  assert.equal(h.synth.spoken.length, 2);
  assert.equal(h.synth.spoken[1].text.length, 30);

  h.synth.finish();
  assert.deepEqual(h.speaker.getState(), { status: 'playing', index: 0, total: 1 });
  assert.equal(h.synth.cancelCount, cancelsAfterPlay);
  assert.equal(h.synth.spoken.length, 2);

  h.synth.start();
  assert.equal(h.synth.spoken.length, 3);
  h.synth.finish();
  assert.equal(h.changes.length, 0);

  h.synth.start();
  assert.equal(h.synth.spoken.length, 4);
  h.synth.finish();
  assert.deepEqual(h.speaker.getState(), { status: 'playing', index: 0, total: 1 });
  assert.equal(h.synth.cancelCount, cancelsAfterPlay);

  h.synth.finish();
  assert.deepEqual(h.speaker.getState(), { status: 'idle', index: 0, total: 1 });
  assert.equal(h.completed, 1);
  assert.equal(h.synth.cancelCount, cancelsAfterPlay);
  assert.equal(h.synth.spoken.map((item) => item.text).join(''), input);
});

test('Speaker.pause drops the queued lookahead and resume replays the current paragraph', () => {
  const h = createHarness(['第一段。', '第二段。']);
  h.speaker.play();
  h.synth.start();
  assert.deepEqual(h.synth.queue.map((item) => item.text), ['第一段。', '第二段。']);

  h.speaker.pause();
  assert.equal(h.synth.queue.length, 0);
  assert.deepEqual(h.speaker.getState(), { status: 'paused', index: 0, total: 2 });

  h.speaker.play();
  assert.deepEqual(h.speaker.getState(), { status: 'playing', index: 0, total: 2 });
  assert.deepEqual(h.synth.queue.map((item) => item.text), ['第一段。']);
  assert.equal(h.synth.spoken.at(-1).text, '第一段。');
});

test('Speaker merges consecutive paragraphs into one utterance and maps boundaries to paragraphs', () => {
  const h = createHarness(['第一段。', '第二段。', '第三段。'], {
    mergeParagraphs: true,
    maxSegmentLength: 150,
  });
  h.speaker.play();
  assert.equal(h.synth.spoken.length, 1);
  assert.equal(h.synth.spoken[0].text, '第一段。第二段。第三段。');
  assert.deepEqual(h.speaker.getState(), { status: 'playing', index: 0, total: 3 });
  h.changes.length = 0;

  h.synth.boundary(4);
  assert.deepEqual(h.speaker.getState(), { status: 'playing', index: 1, total: 3 });
  assert.equal(h.lastChange().index, 1);
  h.synth.boundary(7);
  assert.equal(h.speaker.getState().index, 1);
  h.synth.boundary(8);
  assert.deepEqual(h.speaker.getState(), { status: 'playing', index: 2, total: 3 });
  assert.equal(h.synth.spoken.length, 1);
  assert.equal(h.synth.cancelCount, 2);

  h.synth.finish();
  assert.deepEqual(h.speaker.getState(), { status: 'idle', index: 0, total: 3 });
  assert.equal(h.completed, 1);
});

test('Speaker inserts pause punctuation only between merged paragraphs that need it', () => {
  const h = createHarness(
    ['六阶领主能力——剑勇者之力（凌恩专属）', '羁绊：友方存在时不死。', '“来吧。”', '下一段。'],
    { mergeParagraphs: true, maxSegmentLength: 150 }
  );
  h.speaker.play();
  assert.equal(h.synth.spoken.length, 1);
  const text = h.synth.spoken[0].text;
  assert.equal(text, '六阶领主能力——剑勇者之力（凌恩专属）。羁绊：友方存在时不死。“来吧。”下一段。');

  h.changes.length = 0;
  h.synth.boundary(text.indexOf('羁绊：'));
  assert.equal(h.speaker.getState().index, 1);
  h.synth.boundary(text.indexOf('“来吧。”'));
  assert.equal(h.speaker.getState().index, 2);
  h.synth.boundary(text.indexOf('下一段。'));
  assert.equal(h.speaker.getState().index, 3);
  h.synth.finish();
  assert.equal(h.completed, 1);
});

test('Speaker softens intra-paragraph periods while keeping paragraph endings in merged speech', () => {
  const h = createHarness(['第一句。第二句。', '“你好。”他说。', '“走吧。”'], {
    mergeParagraphs: true,
    maxSegmentLength: 150,
  });
  h.speaker.play();
  assert.equal(h.synth.spoken.length, 1);
  assert.equal(h.synth.spoken[0].text, '第一句；第二句。“你好”；他说。“走吧。”');

  h.changes.length = 0;
  h.synth.boundary(8);
  assert.equal(h.speaker.getState().index, 1);
  h.synth.boundary(16);
  assert.equal(h.speaker.getState().index, 2);
  h.synth.finish();
  assert.equal(h.completed, 1);
});

test('Speaker fills batches up to the segment limit and prefetches the next batch on start', () => {
  const h = createHarness(['第一段。', '第二段。', '第三段。', '第四段。'], {
    mergeParagraphs: true,
    maxSegmentLength: 12,
  });
  h.speaker.play();
  assert.equal(h.synth.spoken.length, 1);
  assert.equal(h.synth.spoken[0].text, '第一段。第二段。第三段。');
  const cancelsAfterPlay = h.synth.cancelCount;

  h.synth.start();
  assert.equal(h.synth.spoken.length, 2);
  assert.equal(h.synth.spoken[1].text, '第四段。');
  assert.deepEqual(h.synth.queue.map((item) => item.text), ['第一段。第二段。第三段。', '第四段。']);

  h.synth.boundary(4);
  h.synth.boundary(8);
  assert.equal(h.speaker.getState().index, 2);
  h.synth.finish();
  assert.deepEqual(h.speaker.getState(), { status: 'playing', index: 3, total: 4 });
  assert.equal(h.synth.cancelCount, cancelsAfterPlay);
  assert.equal(h.synth.spoken.length, 2);

  h.synth.finish();
  assert.deepEqual(h.speaker.getState(), { status: 'idle', index: 0, total: 4 });
  assert.equal(h.completed, 1);
  assert.equal(h.synth.cancelCount, cancelsAfterPlay);
});

test('Speaker pause, seek and rate changes inside a merged batch resume from the current paragraph', () => {
  const h = createHarness(['第一段。', '第二段。', '第三段。'], {
    mergeParagraphs: true,
    maxSegmentLength: 150,
  });
  h.speaker.play();
  h.synth.boundary(4);
  assert.equal(h.speaker.getState().index, 1);

  h.speaker.pause();
  assert.deepEqual(h.speaker.getState(), { status: 'paused', index: 1, total: 3 });
  assert.equal(h.synth.queue.length, 0);

  h.speaker.play();
  assert.equal(h.synth.spoken.length, 2);
  assert.equal(h.synth.spoken[1].text, '第二段。第三段。');
  assert.deepEqual(h.speaker.getState(), { status: 'playing', index: 1, total: 3 });

  h.synth.boundary(4);
  assert.equal(h.speaker.getState().index, 2);

  h.speaker.prev();
  assert.equal(h.synth.spoken.at(-1).text, '第二段。第三段。');
  assert.equal(h.speaker.getState().index, 1);

  h.speaker.next();
  assert.equal(h.synth.spoken.at(-1).text, '第三段。');
  assert.equal(h.speaker.getState().index, 2);

  h.speaker.setRate(1.5);
  assert.equal(h.synth.spoken.at(-1).text, '第三段。');
  assert.equal(h.synth.spoken.at(-1).rate, 1.5);
  assert.equal(h.speaker.getState().index, 2);

  h.synth.finish();
  assert.equal(h.completed, 1);
});

test('Speaker error inside a merged batch resumes from the current paragraph', () => {
  const h = createHarness(['第一段。', '第二段。', '第三段。'], {
    mergeParagraphs: true,
    maxSegmentLength: 150,
  });
  h.speaker.play();
  h.synth.boundary(4);
  h.synth.fail('synthesis-failed');

  assert.deepEqual(h.speaker.getState(), { status: 'paused', index: 1, total: 3 });
  assert.deepEqual(h.errors, ['synthesis-failed']);

  h.speaker.play();
  assert.equal(h.synth.spoken.at(-1).text, '第二段。第三段。');
  assert.equal(h.speaker.getState().status, 'playing');
  h.synth.finish();
  assert.equal(h.completed, 1);
});

test('Speaker splits long paragraphs and still merges the trailing fragment with the next paragraph', () => {
  const long = '甲'.repeat(40) + '。';
  const next = '乙'.repeat(8) + '。';
  const h = createHarness([long, next], { mergeParagraphs: true, maxSegmentLength: 30 });
  h.speaker.play();
  assert.equal(h.synth.spoken.length, 1);
  assert.equal(h.synth.spoken[0].text, '甲'.repeat(30));

  h.synth.start();
  assert.equal(h.synth.spoken.length, 2);
  assert.equal(h.synth.spoken[1].text, '甲'.repeat(10) + '。' + next);
  h.synth.finish();
  assert.deepEqual(h.speaker.getState(), { status: 'playing', index: 0, total: 2 });
  h.synth.boundary(11);
  assert.deepEqual(h.speaker.getState(), { status: 'playing', index: 1, total: 2 });
  h.synth.finish();
  assert.equal(h.completed, 1);
  assert.equal(h.synth.spoken.map((item) => item.text).join(''), long + next);
});

test('Speaker defaults to a full-chapter single utterance up to 4000 characters and splits beyond the cap', () => {
  const synth = new FakeSynth();
  let completed = 0;
  const speaker = new Speaker({
    synth,
    Utterance: FakeUtterance,
    defer: (fn) => fn(),
    onComplete: () => completed++,
  });

  const chapter = Array.from(
    { length: 60 },
    (_, i) => `这是第${i + 1}段测试文本，用于验证整章合并为单条语音之后，段落之间不会因为引擎边界出现停顿。`
  );
  speaker.load(chapter);
  speaker.play();
  assert.equal(synth.spoken.length, 1);
  assert.equal(synth.spoken[0].text, chapter.join(''));
  assert.ok(synth.spoken[0].text.length > 2000 && synth.spoken[0].text.length <= 4000);
  const lastOffset = chapter.slice(0, 59).join('').length;
  synth.boundary(lastOffset + 1);
  assert.equal(speaker.getState().index, 59);
  synth.finish();
  assert.equal(completed, 1);
  assert.equal(speaker.getState().status, 'idle');

  synth.cancel();
  completed = 0;
  synth.spoken.length = 0;
  const huge = Array.from(
    { length: 120 },
    (_, i) => `这是第${i + 1}段测试文本，用于验证超过上限时自动拆分为多条语音并保持原有顺序。`
  );
  speaker.load(huge);
  speaker.play();
  assert.equal(synth.spoken.length, 1);
  assert.ok(synth.spoken[0].text.length <= 4000);
  let guard = 0;
  while (speaker.getState().status === 'playing' && guard < 10) {
    synth.start();
    synth.finish();
    guard++;
  }
  assert.equal(guard, 2);
  assert.equal(completed, 1);
  assert.equal(synth.spoken.length, 2);
  assert.ok(synth.spoken.every((utterance) => utterance.text.length <= 4000));
  assert.equal(synth.spoken.map((utterance) => utterance.text).join(''), huge.join(''));
  assert.equal(speaker.getState().status, 'idle');
});

test('Speaker.pause cancels speech and resume replays the interrupted chunk', () => {
  const h = createHarness(['第一段。', '第二段。']);
  h.speaker.play();
  h.synth.finish();
  assert.equal(h.speaker.getState().index, 1);
  const interrupted = h.synth.queue[0];

  h.speaker.pause();
  assert.deepEqual(h.speaker.getState(), { status: 'paused', index: 1, total: 2 });

  interrupted.onend({});
  assert.equal(h.completed, 0);
  assert.equal(h.synth.spoken.length, 2);
  assert.deepEqual(h.speaker.getState(), { status: 'paused', index: 1, total: 2 });

  h.speaker.play();
  assert.deepEqual(h.speaker.getState(), { status: 'playing', index: 1, total: 2 });
  assert.equal(h.synth.spoken.length, 3);
  assert.equal(h.synth.spoken[2].text, '第二段。');

  h.synth.finish();
  assert.equal(h.completed, 1);
  assert.equal(h.speaker.getState().status, 'idle');
});

test('Speaker.next and prev clamp at bounds and seek while playing', () => {
  const h = createHarness(['一。', '二。', '三。']);

  h.speaker.next();
  assert.deepEqual(h.speaker.getState(), { status: 'idle', index: 1, total: 3 });
  h.speaker.next();
  h.speaker.next();
  assert.equal(h.speaker.getState().index, 2);
  assert.equal(h.synth.spoken.length, 0);
  h.speaker.prev();
  h.speaker.prev();
  h.speaker.prev();
  assert.equal(h.speaker.getState().index, 0);

  h.speaker.play();
  h.speaker.next();
  assert.deepEqual(h.speaker.getState(), { status: 'playing', index: 1, total: 3 });
  assert.equal(h.synth.spoken.at(-1).text, '二。');

  const stale = h.synth.queue[0];
  h.speaker.prev();
  assert.deepEqual(h.speaker.getState(), { status: 'playing', index: 0, total: 3 });
  assert.equal(h.synth.spoken.at(-1).text, '一。');
  stale.onend({});
  assert.equal(h.speaker.getState().index, 0);
  assert.equal(h.completed, 0);
});

test('Speaker restarts the current chunk with new rate or voice while playing', () => {
  const voice = { name: 'Test Voice', lang: 'zh-CN', voiceURI: 'test-voice' };
  const h = createHarness(['第一段。', '第二段。']);
  h.speaker.play();
  const before = h.synth.queue[0];

  h.speaker.setRate(1.5);
  assert.equal(h.speaker.getState().status, 'playing');
  assert.equal(h.speaker.getState().index, 0);
  assert.equal(h.synth.spoken.at(-1).text, '第一段。');
  assert.equal(h.synth.spoken.at(-1).rate, 1.5);

  h.speaker.setVoice(voice);
  assert.equal(h.synth.spoken.at(-1).voice, voice);
  const after = h.synth.queue[0];

  before.onend({});
  assert.equal(h.speaker.getState().index, 0);
  after.onend({});
  assert.deepEqual(h.speaker.getState(), { status: 'playing', index: 1, total: 2 });
  assert.equal(h.synth.spoken.at(-1).text, '第二段。');
  assert.equal(h.synth.spoken.at(-1).rate, 1.5);
  assert.equal(h.synth.spoken.at(-1).voice, voice);

  h.speaker.setRate(0);
  h.speaker.setRate(Number.NaN);
  assert.equal(h.speaker.getState().index, 1);
});

test('Speaker splits an oversized paragraph into chunks without changing paragraph index', () => {
  const input = '甲'.repeat(100);
  const h = createHarness([input], { maxSegmentLength: 30 });
  h.speaker.play();
  h.changes.length = 0;

  h.synth.finish();
  h.synth.finish();
  h.synth.finish();
  assert.deepEqual(h.speaker.getState(), { status: 'playing', index: 0, total: 1 });
  assert.equal(h.completed, 0);

  h.synth.finish();
  assert.deepEqual(h.speaker.getState(), { status: 'idle', index: 0, total: 1 });
  assert.equal(h.completed, 1);
  assert.equal(h.synth.spoken.map((u) => u.text).join(''), input);
  assert.ok(h.synth.spoken.every((u) => u.text.length <= 30));
});

test('Speaker.load while playing cancels and ignores stale utterances', () => {
  const h = createHarness(['旧的一段。', '旧的二段。']);
  h.speaker.play();
  const stale = h.synth.queue[0];

  h.speaker.load(['新章节。']);
  assert.deepEqual(h.speaker.getState(), { status: 'idle', index: 0, total: 1 });
  assert.ok(h.synth.cancelCount >= 2);

  stale.onend({});
  assert.equal(h.completed, 0);
  assert.equal(h.synth.spoken.length, 1);

  h.speaker.play();
  assert.equal(h.synth.spoken.at(-1).text, '新章节。');
  h.synth.finish();
  assert.equal(h.completed, 1);
});

test('Speaker ignores errors from superseded utterances and pauses on real failures', () => {
  const h = createHarness(['一段。', '二段。']);
  h.speaker.play();
  const superseded = h.synth.queue[0];
  h.speaker.next();

  superseded.onerror({ error: 'interrupted' });
  assert.deepEqual(h.speaker.getState(), { status: 'playing', index: 1, total: 2 });
  assert.equal(h.completed, 0);

  h.synth.fail('not-allowed');
  assert.deepEqual(h.speaker.getState(), { status: 'paused', index: 1, total: 2 });
  assert.deepEqual(h.errors, ['not-allowed']);
  assert.equal(h.completed, 0);
});

test('Speaker.stop and dispose reset state without firing completion', () => {
  const h = createHarness(['一段。', '二段。']);
  h.speaker.play();
  h.speaker.stop();
  assert.deepEqual(h.speaker.getState(), { status: 'idle', index: 0, total: 2 });
  assert.equal(h.completed, 0);

  h.speaker.play();
  h.speaker.dispose();
  assert.equal(h.completed, 0);
  assert.equal(h.speaker.getState().total, 0);
  h.speaker.play();
  assert.equal(h.synth.spoken.length, 2);
});
