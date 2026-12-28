(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FQSpeech = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const MAX_CHUNK_LENGTH = 60;
  const MAX_SEGMENT_LENGTH = 4000;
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

  function softenIntraParagraphPauses(text) {
    const source = String(text || '');
    if (!source.includes('。')) return source;
    const chars = source.split('');
    const hasSubstantiveAfter = (from) => {
      for (let i = from; i < chars.length; i++) {
        const ch = chars[i];
        if (/\s/.test(ch) || CLOSERS.has(ch)) continue;
        return true;
      }
      return false;
    };
    for (let i = 0; i < chars.length; i++) {
      if (chars[i] !== '。' || !hasSubstantiveAfter(i + 1)) continue;
      const next = chars[i + 1];
      if (next && CLOSERS.has(next)) {
        chars[i] = next;
        chars[i + 1] = '；';
        i++;
      } else {
        chars[i] = '；';
      }
    }
    return chars.join('');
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
      const maxLen = Number(opts.maxSegmentLength);
      this._maxSegmentLength = Number.isFinite(maxLen) && maxLen >= 8 ? Math.floor(maxLen) : MAX_SEGMENT_LENGTH;
      this._mergeParagraphs = opts.mergeParagraphs !== false;
      this._defer = typeof opts.defer === 'function' ? opts.defer : (fn) => setTimeout(fn, 30);
      this._onChange = typeof opts.onChange === 'function' ? opts.onChange : () => {};
      this._onStart = typeof opts.onStart === 'function' ? opts.onStart : () => {};
      this._onComplete = typeof opts.onComplete === 'function' ? opts.onComplete : () => {};
      this._onError = typeof opts.onError === 'function' ? opts.onError : () => {};

      this._paragraphs = [];
      this._batches = [];
      this._paragraphToBatch = [];
      this._cursor = 0;
      this._paragraphIndex = 0;
      this._pendingParagraph = null;
      this._queued = new Map();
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
      this._buildBatches();
      this._cursor = 0;
      this._paragraphIndex = 0;
      this._pendingParagraph = null;
      this._queued.clear();
      this._status = 'idle';
      this._notify();
      return this;
    }

    play() {
      if (this._disposed || this._status === 'playing' || this._paragraphs.length === 0) return;
      if (this._batches.length === 0) return;
      if (this._status === 'idle' && this._cursor >= this._batches.length) this._cursor = 0;
      const batch = this._batches[this._cursor];
      if (!batch) return;
      const startParagraph = this._resolveStartParagraph(this._cursor);
      this._paragraphIndex = startParagraph;
      this._pendingParagraph = startParagraph;
      this._status = 'playing';
      this._notify();
      this._startPipeline();
    }

    pause() {
      if (this._status !== 'playing') return;
      this._runId++;
      this._status = 'paused';
      this._pendingParagraph = this._resolveCurrentParagraph();
      this._queued.clear();
      this._safeCancel();
      this._notify();
    }

    stop() {
      if (this._disposed) return;
      this._runId++;
      this._queued.clear();
      this._safeCancel();
      this._status = 'idle';
      this._cursor = 0;
      this._paragraphIndex = 0;
      this._pendingParagraph = null;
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
      this._queued.clear();
      this._safeCancel();
      this._disposed = true;
      this._status = 'idle';
      this._paragraphs = [];
      this._batches = [];
      this._paragraphToBatch = [];
      this._cursor = 0;
      this._paragraphIndex = 0;
      this._pendingParagraph = null;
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
      const batchIndex = this._paragraphToBatch[target];
      if (batchIndex == null) return;
      this._paragraphIndex = target;
      this._cursor = batchIndex;
      this._pendingParagraph = target;
      if (this._status === 'playing') {
        this._runId++;
        this._notify();
        this._startPipeline();
      } else {
        this._notify();
      }
    }

    _restartCurrent() {
      if (this._disposed) return;
      this._runId++;
      if (this._status === 'playing') {
        this._pendingParagraph = this._resolveCurrentParagraph();
        this._startPipeline();
      }
    }

    _endsWithPause(text) {
      const trimmed = String(text || '').replace(/[”’"'」』）)\]】》]+$/g, '');
      return /[。！？!?；;…~～—]$/.test(trimmed);
    }

    _buildBatches() {
      const units = [];
      for (let p = 0; p < this._paragraphs.length; p++) {
        const source = this._mergeParagraphs
          ? softenIntraParagraphPauses(this._paragraphs[p])
          : this._paragraphs[p];
        for (const text of splitForSpeech(source, this._maxSegmentLength)) {
          units.push({ paragraphIndex: p, text });
        }
      }
      const batches = [];
      let current = null;
      const startBatch = (unit) => ({
        startParagraph: unit.paragraphIndex,
        endParagraph: unit.paragraphIndex,
        text: unit.text,
        marks: [{ paragraphIndex: unit.paragraphIndex, offset: 0 }],
      });
      for (const unit of units) {
        if (!current) {
          current = startBatch(unit);
          continue;
        }
        const differentParagraph = unit.paragraphIndex !== current.endParagraph;
        const separator = differentParagraph && !this._endsWithPause(current.text) ? '。' : '';
        const candidate = current.text + separator + unit.text;
        if (this._mergeParagraphs && candidate.length <= this._maxSegmentLength) {
          const offset = current.text.length + separator.length;
          current.text = candidate;
          current.endParagraph = unit.paragraphIndex;
          if (differentParagraph) {
            current.marks.push({ paragraphIndex: unit.paragraphIndex, offset });
          }
          continue;
        }
        batches.push(current);
        current = startBatch(unit);
      }
      if (current) batches.push(current);

      this._batches = batches;
      this._paragraphToBatch = new Array(this._paragraphs.length);
      for (let b = 0; b < batches.length; b++) {
        for (const mark of batches[b].marks) {
          if (this._paragraphToBatch[mark.paragraphIndex] === undefined) {
            this._paragraphToBatch[mark.paragraphIndex] = b;
          }
        }
      }
    }

    _resolveStartParagraph(batchIndex) {
      const batch = this._batches[batchIndex];
      if (!batch) return 0;
      const pending = this._pendingParagraph;
      if (pending != null && batch.marks.some((mark) => mark.paragraphIndex === pending)) {
        return pending;
      }
      return batch.startParagraph;
    }

    _resolveCurrentParagraph() {
      const batch = this._batches[this._cursor];
      if (!batch) return this._paragraphIndex;
      return batch.marks.some((mark) => mark.paragraphIndex === this._paragraphIndex)
        ? this._paragraphIndex
        : batch.startParagraph;
    }

    _startPipeline() {
      if (this._disposed || this._status !== 'playing') return;
      this._queued.clear();
      if (this._batches.length === 0) {
        this._complete();
        return;
      }
      if (this._cursor >= this._batches.length) this._cursor = 0;
      const batch = this._batches[this._cursor];
      if (!batch) {
        this._complete();
        return;
      }
      const startParagraph = this._resolveStartParagraph(this._cursor);
      this._paragraphIndex = startParagraph;
      this._pendingParagraph = null;
      const runId = ++this._runId;
      const batchIndex = this._cursor;
      this._safeCancel();
      const token = this._createToken(batchIndex, startParagraph, runId);
      if (!token) {
        this._pendingParagraph = startParagraph;
        this._fail('utterance-failed');
        return;
      }
      this._queued.set(batchIndex, token);
      const speak = () => {
        if (runId !== this._runId || this._status !== 'playing' || this._disposed) return;
        try {
          this._synth.speak(token.utterance);
        } catch (err) {
          this._queued.delete(batchIndex);
          this._pendingParagraph = this._resolveCurrentParagraph();
          this._fail('speak-failed');
        }
      };
      this._defer(speak);
    }

    _createToken(batchIndex, startParagraph, runId) {
      const batch = this._batches[batchIndex];
      if (!batch) return null;
      let marks = batch.marks.map((mark) => ({ ...mark }));
      let sliceAt = 0;
      if (startParagraph != null) {
        const markIndex = marks.findIndex((mark) => mark.paragraphIndex === startParagraph);
        if (markIndex > 0) {
          sliceAt = marks[markIndex].offset;
          marks = marks.slice(markIndex).map((mark) => ({
            paragraphIndex: mark.paragraphIndex,
            offset: mark.offset - sliceAt,
          }));
        }
      }
      const text = sliceAt > 0 ? batch.text.slice(sliceAt) : batch.text;
      let utterance;
      try {
        utterance = new this._Utterance(text);
      } catch (err) {
        return null;
      }
      utterance.lang = this._lang;
      utterance.rate = this._rate;
      if (this._voice) utterance.voice = this._voice;
      const token = {
        batchIndex,
        runId,
        utterance,
        marks,
        startParagraph: marks[0].paragraphIndex,
        started: false,
        ended: false,
      };
      utterance.onstart = () => {
        if (runId !== this._runId || this._status !== 'playing' || this._disposed) return;
        if (!token.started) {
          token.started = true;
          this._onStart({ index: this._paragraphIndex, batchIndex: token.batchIndex });
        }
        this._queueLookahead(token.batchIndex, runId);
      };
      utterance.onboundary = (event) => {
        if (runId !== this._runId || this._status !== 'playing' || this._disposed || token.ended) {
          return;
        }
        const charIndex = Number(event && event.charIndex);
        if (!Number.isFinite(charIndex)) return;
        let mapped = token.marks[0].paragraphIndex;
        for (const mark of token.marks) {
          if (mark.offset <= charIndex) mapped = mark.paragraphIndex;
          else break;
        }
        if (mapped !== this._paragraphIndex) {
          this._paragraphIndex = mapped;
          this._notify();
        }
      };
      utterance.onend = () => {
        if (
          runId !== this._runId ||
          this._status !== 'playing' ||
          this._disposed ||
          token.ended
        ) {
          return;
        }
        token.ended = true;
        this._queued.delete(token.batchIndex);
        this._handleTokenEnd(token);
      };
      utterance.onerror = (event) => {
        if (
          runId !== this._runId ||
          this._status !== 'playing' ||
          this._disposed ||
          token.ended
        ) {
          return;
        }
        const code = event && event.error ? String(event.error) : 'unknown';
        if (code === 'canceled' || code === 'interrupted') return;
        token.ended = true;
        this._queued.delete(token.batchIndex);
        this._cursor = token.batchIndex;
        if (!token.marks.some((mark) => mark.paragraphIndex === this._paragraphIndex)) {
          this._paragraphIndex = token.startParagraph;
        }
        this._pendingParagraph = this._paragraphIndex;
        this._fail(code);
      };
      return token;
    }

    _queueLookahead(afterBatchIndex, runId) {
      if (runId !== this._runId || this._status !== 'playing' || this._disposed) return;
      const nextBatchIndex = afterBatchIndex + 1;
      if (nextBatchIndex >= this._batches.length) return;
      if (this._queued.has(nextBatchIndex)) return;
      const token = this._createToken(nextBatchIndex, null, runId);
      if (!token) {
        this._cursor = nextBatchIndex;
        this._paragraphIndex = this._batches[nextBatchIndex].startParagraph;
        this._pendingParagraph = this._paragraphIndex;
        this._fail('utterance-failed');
        return;
      }
      this._queued.set(nextBatchIndex, token);
      try {
        this._synth.speak(token.utterance);
      } catch (err) {
        this._queued.delete(nextBatchIndex);
        this._cursor = nextBatchIndex;
        this._paragraphIndex = token.startParagraph;
        this._pendingParagraph = this._paragraphIndex;
        this._fail('speak-failed');
      }
    }

    _handleTokenEnd(token) {
      const runId = token.runId;
      const nextBatchIndex = token.batchIndex + 1;
      if (nextBatchIndex >= this._batches.length) {
        this._complete();
        return;
      }
      this._cursor = nextBatchIndex;
      this._pendingParagraph = null;
      const nextBatch = this._batches[nextBatchIndex];
      const paragraphChanged = nextBatch.startParagraph !== this._paragraphIndex;
      this._paragraphIndex = nextBatch.startParagraph;
      if (paragraphChanged) this._notify();
      if (this._disposed || this._status !== 'playing' || runId !== this._runId) return;
      if (this._queued.has(nextBatchIndex)) return;
      const nextToken = this._createToken(nextBatchIndex, null, runId);
      if (!nextToken) {
        this._pendingParagraph = this._paragraphIndex;
        this._fail('utterance-failed');
        return;
      }
      this._queued.set(nextBatchIndex, nextToken);
      try {
        this._synth.speak(nextToken.utterance);
      } catch (err) {
        this._queued.delete(nextBatchIndex);
        this._pendingParagraph = this._paragraphIndex;
        this._fail('speak-failed');
      }
    }

    _complete() {
      if (this._disposed) return;
      this._runId++;
      this._status = 'idle';
      this._cursor = 0;
      this._paragraphIndex = 0;
      this._pendingParagraph = null;
      this._queued.clear();
      this._notify();
      this._onComplete();
    }

    _fail(code) {
      if (this._disposed) return;
      this._runId++;
      this._status = 'paused';
      this._queued.clear();
      this._safeCancel();
      this._pendingParagraph = this._resolveCurrentParagraph();
      this._paragraphIndex = this._pendingParagraph;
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
    MAX_SEGMENT_LENGTH,
  };
});
