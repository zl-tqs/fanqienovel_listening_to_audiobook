(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FQSpeech = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const MAX_CHUNK_LENGTH = 60;
  const SENTENCE_END = new Set(['。', '！', '？', '!', '?', '；', ';', '…', '\n']);
  const CLOSERS = new Set(['”', '’', '"', "'", '」', '』', '）', ')', ']', '】', '》']);
  const SOFT_BREAK = new Set(['，', ',', '、', '：', ':', '；', ';', '—', '－', '-', ' ']);

  function cleanText(value) {
    return String(value == null ? '' : value)
      .replace(/\u200b/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function splitSentences(input) {
    const tokens = [];
    let start = 0;
    for (let i = 0; i < input.length; i++) {
      if (!SENTENCE_END.has(input[i])) continue;
      while (i + 1 < input.length && SENTENCE_END.has(input[i + 1])) i++;
      while (i + 1 < input.length && CLOSERS.has(input[i + 1])) i++;
      tokens.push(input.slice(start, i + 1));
      start = i + 1;
    }
    if (start < input.length) tokens.push(input.slice(start));
    return tokens.filter((token) => token.length > 0);
  }

  function splitOversized(input, limit) {
    const pieces = [];
    let rest = input;
    const minCut = Math.floor(limit / 2);
    while (rest.length > limit) {
      let cut = -1;
      for (let i = limit; i > minCut; i--) {
        if (SOFT_BREAK.has(rest[i - 1])) {
          cut = i;
          break;
        }
      }
      if (cut <= 0) cut = limit;
      pieces.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    if (rest.length > 0) pieces.push(rest);
    return pieces;
  }

  function splitForSpeech(text, maxLen) {
    const input = cleanText(text);
    if (!input) return [];
    const limit = Number.isFinite(Number(maxLen)) && Number(maxLen) >= 8
      ? Math.floor(Number(maxLen))
      : MAX_CHUNK_LENGTH;
    if (input.length <= limit) return [input];

    const chunks = [];
    let current = '';
    for (const sentence of splitSentences(input)) {
      if (sentence.length > limit) {
        if (current) {
          chunks.push(current);
          current = '';
        }
        for (const piece of splitOversized(sentence, limit)) chunks.push(piece);
        continue;
      }
      if (current && current.length + sentence.length > limit) {
        chunks.push(current);
        current = sentence;
      } else {
        current += sentence;
      }
    }
    if (current) chunks.push(current);
    return chunks;
  }

  function voiceKey(voice) {
    if (!voice) return '';
    return String(voice.voiceURI || voice.name || '');
  }

  function voiceLabel(voice) {
    if (!voice) return '未命名语音';
    const raw = String(voice.name || '').trim();
    let shortName = raw.replace(/\s*-\s*Chinese\s*\([^)]*\)\s*$/i, '').trim();
    shortName = shortName.replace(/^Microsoft\s+/i, '').replace(/\s+Online\b/gi, '').trim();
    shortName = shortName || raw || '未命名语音';
    return voice.lang ? `${shortName} · ${voice.lang}` : shortName;
  }

  function isChineseVoice(voice) {
    if (!voice) return false;
    const lang = String(voice.lang || '').replace(/_/g, '-');
    if (/^(zh|cmn|yue)(-|$)/i.test(lang)) return true;
    return /chinese|中文|普通话|國語|国语|粤语|粵語/i.test(String(voice.name || ''));
  }

  function langRank(lang) {
    const value = String(lang || '').toLowerCase().replace(/_/g, '-');
    if (
      value === 'zh' ||
      value === 'zh-cn' ||
      value === 'zh-hans' ||
      value === 'zh-hans-cn' ||
      value === 'cmn' ||
      value === 'cmn-hans' ||
      value === 'cmn-hans-cn'
    ) {
      return 0;
    }
    if (/^(zh-(cn|hans)-|cmn-hans-)/.test(value)) return 1;
    if (/^(zh-(tw|hk|mo|hant)|yue|cmn-(tw|hant))/.test(value)) return 2;
    return 3;
  }

  function naturalRank(voice) {
    return /natural|online/i.test(String((voice && voice.name) || '')) ? 0 : 1;
  }

  function filterChineseVoices(voices) {
    const seen = new Set();
    const result = [];
    for (const voice of Array.isArray(voices) ? voices : []) {
      if (!isChineseVoice(voice)) continue;
      const key = voiceKey(voice) || `${voice.name}|${voice.lang}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(voice);
    }
    result.sort((a, b) => {
      const byLang = langRank(a.lang) - langRank(b.lang);
      if (byLang !== 0) return byLang;
      const byNatural = naturalRank(a) - naturalRank(b);
      if (byNatural !== 0) return byNatural;
      const byLocal = Number(Boolean(b.localService)) - Number(Boolean(a.localService));
      if (byLocal !== 0) return byLocal;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
    return result;
  }

  function clampRate(value, fallback) {
    const rate = Number(value);
    if (!Number.isFinite(rate) || rate <= 0) return fallback;
    return Math.min(2.5, Math.max(0.5, rate));
  }

  class Speaker {
    constructor(options) {
      const opts = options || {};
      if (!opts.synth) throw new Error('Speaker requires synth');
      if (typeof opts.Utterance !== 'function') throw new Error('Speaker requires Utterance');
      this._synth = opts.synth;
      this._Utterance = opts.Utterance;
      this._lang = opts.lang || 'zh-CN';
      this._rate = clampRate(opts.rate, 1);
      this._voice = opts.voice || null;
      const maxLen = Number(opts.maxChunkLength);
      this._maxChunkLength = Number.isFinite(maxLen) && maxLen >= 8 ? Math.floor(maxLen) : MAX_CHUNK_LENGTH;
      this._defer = typeof opts.defer === 'function' ? opts.defer : (fn) => setTimeout(fn, 30);
      this._onChange = typeof opts.onChange === 'function' ? opts.onChange : () => {};
      this._onComplete = typeof opts.onComplete === 'function' ? opts.onComplete : () => {};
      this._onError = typeof opts.onError === 'function' ? opts.onError : () => {};

      this._paragraphs = [];
      this._paragraphIndex = 0;
      this._chunks = [];
      this._chunksParagraph = -1;
      this._chunkIndex = 0;
      this._status = 'idle';
      this._runId = 0;
      this._disposed = false;
    }

    getState() {
      return {
        status: this._status,
        index: this._paragraphIndex,
        total: this._paragraphs.length,
      };
    }

    load(paragraphs) {
      if (this._disposed) return this;
      this._runId++;
      this._safeCancel();
      this._paragraphs = (Array.isArray(paragraphs) ? paragraphs : [])
        .map((item) => cleanText(typeof item === 'string' ? item : item && item.text))
        .filter((text) => text.length > 0);
      this._paragraphIndex = 0;
      this._chunkIndex = 0;
      this._chunks = [];
      this._chunksParagraph = -1;
      this._status = 'idle';
      this._notify();
      return this;
    }

    play() {
      if (this._disposed || this._status === 'playing' || this._paragraphs.length === 0) return;
      if (this._status === 'idle') {
        if (this._paragraphIndex >= this._paragraphs.length) this._paragraphIndex = 0;
        if (this._chunksParagraph !== this._paragraphIndex) {
          this._chunkIndex = 0;
          this._chunks = [];
          this._chunksParagraph = -1;
        }
      }
      this._status = 'playing';
      this._notify();
      this._speakCurrent();
    }

    pause() {
      if (this._status !== 'playing') return;
      this._runId++;
      this._status = 'paused';
      this._safeCancel();
      this._notify();
    }

    stop() {
      if (this._disposed) return;
      this._runId++;
      this._safeCancel();
      this._status = 'idle';
      this._paragraphIndex = 0;
      this._chunkIndex = 0;
      this._chunks = [];
      this._chunksParagraph = -1;
      this._notify();
    }

    next() {
      this._seek(this._paragraphIndex + 1);
    }

    prev() {
      this._seek(this._paragraphIndex - 1);
    }

    setRate(rate) {
      const nextRate = clampRate(rate, this._rate);
      if (nextRate === this._rate) return;
      this._rate = nextRate;
      if (this._status === 'playing') this._restartCurrent();
    }

    setVoice(voice) {
      const nextVoice = voice || null;
      if (nextVoice === this._voice) return;
      this._voice = nextVoice;
      if (this._status === 'playing') this._restartCurrent();
    }

    dispose() {
      if (this._disposed) return;
      this._runId++;
      this._safeCancel();
      this._disposed = true;
      this._status = 'idle';
      this._paragraphs = [];
      this._paragraphIndex = 0;
      this._chunkIndex = 0;
      this._chunks = [];
      this._chunksParagraph = -1;
    }

    _notify() {
      this._onChange(this.getState());
    }

    _safeCancel() {
      try {
        if (this._synth && typeof this._synth.cancel === 'function') this._synth.cancel();
      } catch (err) {
        // Cancellation failures should not break state transitions.
      }
    }

    _seek(index) {
      if (this._disposed || this._paragraphs.length === 0) return;
      const target = Math.max(0, Math.min(this._paragraphs.length - 1, index));
      if (target === this._paragraphIndex) return;
      this._paragraphIndex = target;
      this._chunkIndex = 0;
      this._chunks = [];
      this._chunksParagraph = -1;
      if (this._status === 'playing') {
        this._runId++;
        this._notify();
        this._speakCurrent();
      } else {
        this._notify();
      }
    }

    _restartCurrent() {
      if (this._disposed) return;
      this._runId++;
      if (this._status === 'playing') this._speakCurrent();
    }

    _speakCurrent() {
      if (this._disposed || this._status !== 'playing') return;
      while (this._paragraphIndex < this._paragraphs.length) {
        if (this._chunksParagraph !== this._paragraphIndex) {
          this._chunks = splitForSpeech(this._paragraphs[this._paragraphIndex], this._maxChunkLength);
          this._chunksParagraph = this._paragraphIndex;
          this._chunkIndex = 0;
        }
        if (this._chunks.length > 0 && this._chunkIndex < this._chunks.length) break;
        this._paragraphIndex++;
        this._chunkIndex = 0;
        this._chunks = [];
        this._chunksParagraph = -1;
      }
      if (this._paragraphIndex >= this._paragraphs.length) {
        this._complete();
        return;
      }

      const runId = ++this._runId;
      const text = this._chunks[this._chunkIndex];
      let utterance;
      try {
        utterance = new this._Utterance(text);
      } catch (err) {
        this._fail('utterance-failed');
        return;
      }
      utterance.lang = this._lang;
      utterance.rate = this._rate;
      if (this._voice) utterance.voice = this._voice;
      utterance.onend = () => {
        if (runId !== this._runId || this._status !== 'playing' || this._disposed) return;
        this._advance();
      };
      utterance.onerror = (event) => {
        if (runId !== this._runId || this._disposed) return;
        const code = event && event.error ? String(event.error) : 'unknown';
        if (code === 'canceled' || code === 'interrupted') return;
        this._fail(code);
      };

      this._safeCancel();
      const speak = () => {
        if (runId !== this._runId || this._status !== 'playing' || this._disposed) return;
        try {
          this._synth.speak(utterance);
        } catch (err) {
          this._fail('speak-failed');
        }
      };
      this._defer(speak);
    }

    _advance() {
      if (this._chunkIndex + 1 < this._chunks.length) {
        this._chunkIndex++;
        this._speakCurrent();
        return;
      }
      this._paragraphIndex++;
      this._chunkIndex = 0;
      this._chunks = [];
      this._chunksParagraph = -1;
      if (this._paragraphIndex >= this._paragraphs.length) {
        this._complete();
        return;
      }
      this._notify();
      this._speakCurrent();
    }

    _complete() {
      if (this._disposed) return;
      this._runId++;
      this._status = 'idle';
      this._paragraphIndex = 0;
      this._chunkIndex = 0;
      this._chunks = [];
      this._chunksParagraph = -1;
      this._notify();
      this._onComplete();
    }

    _fail(code) {
      if (this._disposed) return;
      this._runId++;
      this._status = 'paused';
      this._safeCancel();
      this._notify();
      this._onError(code);
    }
  }

  return {
    Speaker,
    splitForSpeech,
    filterChineseVoices,
    voiceKey,
    voiceLabel,
    MAX_CHUNK_LENGTH,
  };
});
