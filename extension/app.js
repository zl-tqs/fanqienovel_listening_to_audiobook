(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FQApp = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const UI_HOST_ID = 'fq-tts-root';
  const HIGHLIGHT_CLASS = 'fq-tts-current';
  const SETTINGS_KEY = 'fq-tts-settings-v1';
  const RATES = [0.75, 1, 1.25, 1.5, 2];
  const DEFAULT_SCAN_DELAY = 60;
  const DEFAULT_NEXT_TIMEOUT = 12000;
  const DEFAULT_NOTICE_DURATION = 4000;

  const PANEL_CSS = `
:host {
  all: initial;
  font-family: "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans SC", system-ui, -apple-system, sans-serif;
  font-size: 14px;
  line-height: 1.5;
  color: #f5f2ea;
  text-align: left;
  direction: ltr;
  color-scheme: dark;
  -webkit-font-smoothing: antialiased;
}
:host * { box-sizing: border-box; }
[hidden] { display: none !important; }
.fq-wrap {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 10px;
  max-width: calc(100vw - 24px);
}
.fq-panel {
  display: none;
  width: 372px;
  max-width: calc(100vw - 24px);
  max-height: calc(100vh - 48px);
  overflow-y: auto;
  padding: 16px 16px 13px;
  border-radius: 20px;
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: linear-gradient(180deg, #202127 0%, #17181d 100%);
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.42), 0 4px 12px rgba(0, 0, 0, 0.26), inset 0 1px 0 rgba(255, 255, 255, 0.06);
  color: #f5f2ea;
  animation: fq-rise 0.18s ease-out;
}
:host([data-open="true"]) .fq-panel { display: block; }
:host([data-open="true"]) .fq-fab,
:host([data-open="true"]) .fq-warn-pill { display: none; }
.fq-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.fq-brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
.fq-logo {
  flex: 0 0 auto;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  display: grid;
  place-items: center;
  color: #231405;
  background: linear-gradient(135deg, #ffc061, #ff8a3d);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.38), 0 4px 12px rgba(255, 145, 64, 0.22);
}
.fq-logo svg { width: 20px; height: 20px; }
.fq-heading { min-width: 0; }
.fq-kicker {
  margin-bottom: 1px;
  font-size: 10px;
  line-height: 1.4;
  letter-spacing: 0.16em;
  color: #c7a062;
}
.fq-title {
  margin: 0;
  max-width: 252px;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.4;
  color: #fbf8f1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.fq-icon-btn {
  appearance: none;
  -webkit-appearance: none;
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.06);
  color: #e9e5db;
  font: inherit;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease, opacity 0.15s ease;
}
.fq-icon-btn:hover { background: rgba(255, 255, 255, 0.12); color: #ffffff; }
.fq-icon-btn:active { background: rgba(255, 255, 255, 0.16); }
.fq-icon-btn:disabled { opacity: 0.3; cursor: not-allowed; }
.fq-icon-btn svg { width: 18px; height: 18px; }
.fq-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 13px;
  font-size: 12px;
  line-height: 1.5;
  color: #b8b3a8;
}
.fq-status { color: #f1d9a8; font-weight: 600; letter-spacing: 0.02em; }
.fq-count { white-space: nowrap; font-variant-numeric: tabular-nums; }
.fq-progress {
  height: 3px;
  margin: 8px 0 12px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
}
.fq-progress-bar {
  width: 0;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, #ffc061, #ff8a3d);
  transition: width 0.25s ease;
}
.fq-preview {
  display: flex;
  align-items: center;
  min-height: 68px;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.055);
  background: rgba(255, 255, 255, 0.045);
}
.fq-preview-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
  color: #ece8df;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-word;
}
.fq-warning {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 10px;
  padding: 9px 11px;
  border-radius: 10px;
  border: 1px solid rgba(255, 176, 84, 0.28);
  background: rgba(255, 166, 64, 0.12);
  color: #ffd28a;
  font-size: 12px;
  line-height: 1.6;
}
.fq-warning svg { flex: 0 0 auto; width: 16px; height: 16px; margin-top: 2px; }
.fq-controls {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 20px;
  margin: 14px 0 12px;
}
.fq-controls .fq-icon-btn { width: 38px; height: 38px; }
.fq-play {
  appearance: none;
  -webkit-appearance: none;
  display: grid;
  place-items: center;
  width: 54px;
  height: 54px;
  padding: 0;
  border: none;
  border-radius: 50%;
  color: #231405;
  background: linear-gradient(135deg, #ffc061, #ff8a3d);
  box-shadow: 0 8px 22px rgba(255, 145, 64, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.4);
  cursor: pointer;
  transition: transform 0.15s ease, filter 0.15s ease, opacity 0.15s ease;
}
.fq-play:hover { transform: scale(1.04); filter: brightness(1.04); }
.fq-play:active { transform: scale(0.97); }
.fq-play:disabled { opacity: 0.38; cursor: not-allowed; transform: none; filter: none; }
.fq-play svg { width: 24px; height: 24px; }
.fq-play .fq-ico-pause { display: none; }
.fq-play[data-playing="true"] .fq-ico-play { display: none; }
.fq-play[data-playing="true"] .fq-ico-pause { display: block; }
.fq-options {
  display: grid;
  grid-template-columns: 84px minmax(0, 1fr);
  gap: 8px;
}
.fq-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
  font-size: 11px;
  line-height: 1.4;
  letter-spacing: 0.04em;
  color: #9f9a90;
}
.fq-field select {
  width: 100%;
  height: 34px;
  padding: 0 8px;
  border-radius: 9px;
  border: 1px solid rgba(255, 255, 255, 0.09);
  background-color: #262830;
  color: #f2eee6;
  font: inherit;
  font-size: 12px;
  letter-spacing: 0;
  cursor: pointer;
}
.fq-field select:disabled { opacity: 0.45; cursor: not-allowed; }
.fq-field select option { background: #202128; color: #f2eee6; }
.fq-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 12px;
  padding-top: 11px;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
}
.fq-auto {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  color: #cfc9be;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
}
.fq-auto input {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  flex: 0 0 auto;
  width: 30px;
  height: 18px;
  margin: 0;
  border: none;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.14);
  cursor: pointer;
  transition: background 0.18s ease;
}
.fq-auto input::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
  transition: transform 0.18s ease;
}
.fq-auto input:checked { background: #ff9a45; }
.fq-auto input:checked::after { transform: translateX(12px); }
.fq-auto input:disabled { opacity: 0.4; cursor: not-allowed; }
.fq-ok-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  line-height: 1.4;
  color: #98d6a2;
  white-space: nowrap;
}
.fq-ok-chip::before {
  content: "";
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #6fce82;
  box-shadow: 0 0 0 3px rgba(111, 206, 130, 0.14);
}
.fq-notice {
  margin: 9px 0 0;
  font-size: 12px;
  line-height: 1.55;
  color: #ffcf8a;
}
.fq-fab {
  appearance: none;
  -webkit-appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 48px;
  padding: 0 17px 0 14px;
  border: none;
  border-radius: 999px;
  color: #201306;
  background: linear-gradient(135deg, #ffc061, #ff8a3d);
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.28), 0 2px 6px rgba(0, 0, 0, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.35);
  font: inherit;
  font-size: 15px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: 0.04em;
  cursor: pointer;
  transition: transform 0.16s ease, box-shadow 0.16s ease, filter 0.16s ease;
}
.fq-fab:hover { transform: translateY(-2px); filter: brightness(1.04); }
.fq-fab:active { transform: translateY(0) scale(0.98); }
.fq-fab-icon { width: 20px; height: 20px; }
.fq-fab-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #1f1305;
  opacity: 0.32;
  transition: opacity 0.2s ease;
}
.fq-fab[data-playing="true"] .fq-fab-dot {
  opacity: 1;
  animation: fq-pulse 1.5s ease-out infinite;
}
.fq-warn-pill {
  appearance: none;
  -webkit-appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  border-radius: 999px;
  border: 1px solid rgba(255, 196, 97, 0.34);
  background: #2a2115;
  color: #ffd58a;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.22);
  font: inherit;
  font-size: 12px;
  line-height: 1.4;
  cursor: pointer;
}
.fq-warn-pill svg { width: 14px; height: 14px; flex: 0 0 auto; }
.fq-fab:focus-visible,
.fq-warn-pill:focus-visible,
.fq-play:focus-visible,
.fq-icon-btn:focus-visible,
.fq-field select:focus-visible,
.fq-auto input:focus-visible {
  outline: 2px solid #ffd28a;
  outline-offset: 3px;
}
@keyframes fq-pulse {
  0% { box-shadow: 0 0 0 0 rgba(31, 19, 5, 0.5); }
  100% { box-shadow: 0 0 0 7px rgba(31, 19, 5, 0); }
}
@keyframes fq-rise {
  from { opacity: 0; transform: translateY(8px) scale(0.98); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
@media (prefers-reduced-motion: reduce) {
  .fq-panel { animation: none; }
  .fq-fab, .fq-play, .fq-progress-bar, .fq-icon-btn, .fq-fab-dot, .fq-auto input, .fq-auto input::after {
    transition: none;
  }
  .fq-fab[data-playing="true"] .fq-fab-dot { animation: none; }
}
`;

  const HEADSET_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14v-2a8 8 0 0 1 16 0v2"/><path d="M4 14h3v6H5.5A1.5 1.5 0 0 1 4 18.5V14Z"/><path d="M20 14h-3v6h1.5a1.5 1.5 0 0 0 1.5-1.5V14Z"/></svg>';
  const WARN_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5 2.8 19.5h18.4L12 3.5Z"/><path d="M12 9v5.2"/><path d="M12 17.2v.1"/></svg>';

  const PANEL_HTML = `
<div class="fq-wrap">
  <button class="fq-warn-pill" type="button" hidden>${WARN_SVG}<span class="fq-warn-pill-text"></span></button>
  <section class="fq-panel" role="dialog" aria-label="听书控制面板" aria-modal="false">
    <header class="fq-head">
      <div class="fq-brand">
        <span class="fq-logo" aria-hidden="true">${HEADSET_SVG}</span>
        <div class="fq-heading">
          <div class="fq-kicker">听书助手</div>
          <h2 class="fq-title">听书助手</h2>
        </div>
      </div>
      <button class="fq-icon-btn fq-collapse" type="button" aria-label="收起听书面板" title="收起（Esc）">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
      </button>
    </header>
    <div class="fq-meta">
      <span class="fq-status">等待正文加载…</span>
      <span class="fq-count">等待正文加载</span>
    </div>
    <div class="fq-progress"><div class="fq-progress-bar"></div></div>
    <div class="fq-preview"><p class="fq-preview-text">正在等待正文加载。</p></div>
    <div class="fq-warning" hidden>${WARN_SVG}<span class="fq-warning-text"></span></div>
    <div class="fq-controls">
      <button class="fq-icon-btn fq-prev" type="button" aria-label="上一段" title="上一段">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 5v14"/><path d="M19 6l-9 6 9 6V6Z" fill="currentColor" stroke="none"/></svg>
      </button>
      <button class="fq-play" type="button" aria-label="开始朗读" title="开始朗读" data-playing="false">
        <svg class="fq-ico-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.3v13.4a.8.8 0 0 0 1.2.7l10.4-6.7a.8.8 0 0 0 0-1.4L9.2 4.6A.8.8 0 0 0 8 5.3Z" fill="currentColor"/></svg>
        <svg class="fq-ico-pause" viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/></svg>
      </button>
      <button class="fq-icon-btn fq-next" type="button" aria-label="下一段" title="下一段">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 5v14"/><path d="M5 6l9 6-9 6V6Z" fill="currentColor" stroke="none"/></svg>
      </button>
    </div>
    <div class="fq-options">
      <label class="fq-field"><span>语速</span>
        <select class="fq-rate" aria-label="朗读语速">
          <option value="0.75">0.75x</option>
          <option value="1">1.0x</option>
          <option value="1.25">1.25x</option>
          <option value="1.5">1.5x</option>
          <option value="2">2.0x</option>
        </select>
      </label>
      <label class="fq-field"><span>音色</span>
        <select class="fq-voice" aria-label="朗读音色"><option value="">系统默认语音</option></select>
      </label>
    </div>
    <footer class="fq-foot">
      <label class="fq-auto"><input class="fq-autonext" type="checkbox" checked><span>读完自动下一章</span></label>
      <span class="fq-ok-chip">正文已还原</span>
    </footer>
    <p class="fq-notice" role="status" hidden></p>
  </section>
  <button class="fq-fab" type="button" aria-label="打开听书面板" aria-expanded="false" data-playing="false">
    <span class="fq-fab-icon" aria-hidden="true">${HEADSET_SVG}</span>
    <span class="fq-fab-label">听书</span>
    <i class="fq-fab-dot" aria-hidden="true"></i>
  </button>
</div>
`;

  function normalizeSettings(raw) {
    const input = raw && typeof raw === 'object' ? raw : {};
    const rateNumber = Number(input.rate);
    const rate = RATES.includes(rateNumber) ? rateNumber : 1;
    const voiceKey = typeof input.voiceKey === 'string' ? input.voiceKey : '';
    const autoNext = typeof input.autoNext === 'boolean' ? input.autoNext : true;
    return { rate, voiceKey, autoNext };
  }

  function mount(doc, win, deps) {
    const options = deps || {};
    const decoder = options.decoder;
    const speechLib = options.speech;
    const font = options.font || {};
    if (!doc || !win || !decoder || !speechLib) {
      throw new Error('FQApp.mount requires doc, win, decoder and speech');
    }

    const scanDelay = Number.isFinite(Number(options.scanDelay)) ? Number(options.scanDelay) : DEFAULT_SCAN_DELAY;
    const nextTimeout = Number.isFinite(Number(options.nextTimeout)) ? Number(options.nextTimeout) : DEFAULT_NEXT_TIMEOUT;
    const noticeDuration = Number.isFinite(Number(options.noticeDuration))
      ? Number(options.noticeDuration)
      : DEFAULT_NOTICE_DURATION;

    let destroyed = false;
    let latestSnapshot = null;
    let currentItems = [];
    let lastSignature = '';
    let warning = null;
    let finished = false;
    let preparing = false;
    let pendingNextChapter = false;
    let resumeWhenContentReturns = false;
    let pendingNextTimer = null;
    let notice = '';
    let noticeTimer = null;
    let scanTimer = null;
    let observer = null;
    let highlightedEl = null;
    let lastRevealedIndex = -1;
    let lastRevealedEl = null;
    let revealTimer = null;
    let pendingRevealEl = null;
    let speaker = null;
    let speakerState = { status: 'idle', index: 0, total: 0 };
    let supported = false;
    let voices = [];

    const listeners = [];
    function on(target, type, handler) {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(type, handler);
      listeners.push([target, type, handler]);
    }

    const settings = loadSettings();
    const synth = win.speechSynthesis;
    const UtteranceCtor = win.SpeechSynthesisUtterance;
    supported = Boolean(synth && typeof synth.speak === 'function' && typeof UtteranceCtor === 'function');

    const host = doc.createElement('div');
    host.id = UI_HOST_ID;
    host.setAttribute('data-open', 'false');
    host.style.cssText =
      'position: fixed !important; right: 20px !important; bottom: 24px !important; z-index: 2147483647 !important; display: block !important;';
    const shadow = host.attachShadow({ mode: 'open' });
    applyShadowStyles(shadow);
    const wrap = doc.createElement('div');
    wrap.className = 'fq-wrap';
    wrap.innerHTML = PANEL_HTML;
    shadow.appendChild(wrap);
    (doc.documentElement || doc.body).appendChild(host);

    const q = (selector) => shadow.querySelector(selector);
    const els = {
      wrap,
      fab: q('.fq-fab'),
      fabLabel: q('.fq-fab-label'),
      warnPill: q('.fq-warn-pill'),
      warnPillText: q('.fq-warn-pill-text'),
      panel: q('.fq-panel'),
      title: q('.fq-title'),
      collapse: q('.fq-collapse'),
      status: q('.fq-status'),
      count: q('.fq-count'),
      progressBar: q('.fq-progress-bar'),
      previewText: q('.fq-preview-text'),
      warning: q('.fq-warning'),
      warningText: q('.fq-warning-text'),
      prev: q('.fq-prev'),
      play: q('.fq-play'),
      next: q('.fq-next'),
      rate: q('.fq-rate'),
      voice: q('.fq-voice'),
      autonext: q('.fq-autonext'),
      okChip: q('.fq-ok-chip'),
      notice: q('.fq-notice'),
    };

    els.rate.value = String(settings.rate);
    els.autonext.checked = settings.autoNext;

    function loadSettings() {
      try {
        const raw = win.localStorage.getItem(SETTINGS_KEY);
        return normalizeSettings(raw ? JSON.parse(raw) : null);
      } catch (err) {
        return normalizeSettings(null);
      }
    }

    function saveSettings() {
      try {
        win.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      } catch (err) {
        // Storage can be unavailable in private or restricted contexts.
      }
    }

    function applyShadowStyles(shadowRoot) {
      try {
        const Sheet = win.CSSStyleSheet;
        if (
          Sheet &&
          typeof Sheet === 'function' &&
          Sheet.prototype &&
          typeof Sheet.prototype.replaceSync === 'function' &&
          'adoptedStyleSheets' in shadowRoot
        ) {
          const sheet = new Sheet();
          sheet.replaceSync(PANEL_CSS);
          shadowRoot.adoptedStyleSheets = [sheet];
          return;
        }
      } catch (err) {
        // Fall through to a plain style element.
      }
      const style = doc.createElement('style');
      style.textContent = PANEL_CSS;
      shadowRoot.appendChild(style);
    }

    function openPanel(open) {
      const wasOpen = host.getAttribute('data-open') === 'true';
      host.setAttribute('data-open', open ? 'true' : 'false');
      els.fab.setAttribute('aria-expanded', String(Boolean(open)));
      if (open) {
        if (!wasOpen) {
          lastRevealedIndex = -1;
          lastRevealedEl = null;
        }
        refreshUi();
      }
    }

    function clearNotice() {
      if (noticeTimer) {
        win.clearTimeout(noticeTimer);
        noticeTimer = null;
      }
      notice = '';
    }

    function setNotice(text, duration) {
      if (noticeTimer) {
        win.clearTimeout(noticeTimer);
        noticeTimer = null;
      }
      notice = text || '';
      if (notice && duration > 0) {
        noticeTimer = win.setTimeout(() => {
          noticeTimer = null;
          if (destroyed) return;
          notice = '';
          refreshUi();
        }, duration);
      }
      refreshUi();
    }

    function refreshVoices() {
      if (!supported) return;
      let all = [];
      try {
        all = typeof synth.getVoices === 'function' ? synth.getVoices() || [] : [];
      } catch (err) {
        all = [];
      }
      const chinese = speechLib.filterChineseVoices(all);
      voices = chinese.length > 0 ? chinese : all;

      els.voice.innerHTML = '';
      if (voices.length === 0) {
        const option = doc.createElement('option');
        option.value = '';
        option.textContent = '系统默认语音';
        els.voice.appendChild(option);
        els.voice.value = '';
        els.voice.disabled = true;
        if (speaker) speaker.setVoice(null);
        return;
      }

      for (const voice of voices) {
        const option = doc.createElement('option');
        option.value = speechLib.voiceKey(voice);
        option.textContent = speechLib.voiceLabel(voice);
        els.voice.appendChild(option);
      }
      let chosen = voices.find((voice) => speechLib.voiceKey(voice) === settings.voiceKey);
      if (!chosen) {
        chosen = voices[0];
        settings.voiceKey = speechLib.voiceKey(chosen);
        saveSettings();
      }
      els.voice.value = settings.voiceKey;
      els.voice.disabled = false;
      if (speaker) speaker.setVoice(chosen);
    }

    function revealElement(el) {
      if (!el || typeof el.scrollIntoView !== 'function') return;
      try {
        const rect = el.getBoundingClientRect();
        const viewHeight = win.innerHeight || doc.documentElement.clientHeight || 0;
        if (!viewHeight) return;
        const safeTop = 84;
        let safeBottom = viewHeight - 110;
        if (host.getAttribute('data-open') === 'true' && els.panel) {
          const panelRect = els.panel.getBoundingClientRect();
          if (panelRect && panelRect.height > 0) safeBottom = Math.min(safeBottom, panelRect.top - 24);
        }
        if (rect.top >= safeTop && rect.bottom <= safeBottom) return;
        const reduced =
          typeof win.matchMedia === 'function' &&
          win.matchMedia('(prefers-reduced-motion: reduce)').matches;
        el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start', inline: 'nearest' });
      } catch (err) {
        // Scrolling is a convenience only.
      }
    }

    function scheduleReveal(el) {
      pendingRevealEl = el;
      if (revealTimer) return;
      revealTimer = win.setTimeout(() => {
        revealTimer = null;
        const target = pendingRevealEl;
        pendingRevealEl = null;
        if (!destroyed && target && target === highlightedEl) revealElement(target);
      }, 30);
    }

    function refreshUi() {
      if (destroyed) return;
      const snapshot = latestSnapshot || {
        hasContent: false,
        title: '',
        paragraphs: [],
        charCount: 0,
        warning: null,
        blocked: false,
      };
      const hasContent = Boolean(snapshot.hasContent);
      const blocked = Boolean(hasContent && snapshot.blocked);
      const total = currentItems.length;
      const rawIndex = speaker ? speakerState.index : 0;
      const index = total > 0 ? Math.max(0, Math.min(total - 1, rawIndex)) : 0;
      const status = speaker ? speakerState.status : 'idle';

      const title = hasContent && snapshot.title ? snapshot.title : '听书助手';
      els.title.textContent = title;
      els.title.title = title;
      els.count.textContent = hasContent
        ? `${snapshot.paragraphs.length} 段 · ${snapshot.charCount} 字`
        : '等待正文加载';

      let statusText;
      if (!supported) statusText = '当前浏览器不支持语音朗读';
      else if (!hasContent) statusText = '等待正文加载…';
      else if (blocked) {
        statusText =
          warning && warning.code === 'font-unverified'
            ? '字体校验失败，已暂停听书'
            : '字体已更新，已暂停听书';
      } else if (status === 'playing') {
        statusText = preparing ? '正在合成语音…' : `正在朗读 ${index + 1} / ${total}`;
      } else if (status === 'paused') statusText = `已暂停 · ${index + 1} / ${total}`;
      else if (finished) statusText = '本章已读完';
      else statusText = '准备就绪';
      els.status.textContent = statusText;

      let progress = 0;
      if (total > 0) {
        if (status === 'playing' || status === 'paused') progress = (index + 1) / total;
        else if (finished) progress = 1;
        else progress = index / total;
      }
      els.progressBar.style.width = `${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%`;

      if (total > 0) els.previewText.textContent = currentItems[index].text;
      else els.previewText.textContent = hasContent ? '本章暂无正文。' : '正在等待正文加载。';

      const isPlaying = status === 'playing' && !blocked && supported;
      els.play.dataset.playing = isPlaying ? 'true' : 'false';
      els.play.setAttribute('aria-label', isPlaying ? '暂停朗读' : '开始朗读');
      els.play.title = isPlaying ? '暂停朗读' : '开始朗读';
      els.play.disabled = !supported || !hasContent || blocked || total === 0;

      const navDisabled = !supported || !hasContent || blocked || total === 0;
      els.prev.disabled = navDisabled || index <= 0;
      els.next.disabled = navDisabled || index >= total - 1;

      els.rate.disabled = !supported;
      els.voice.disabled = !supported || voices.length === 0;
      els.autonext.disabled = !supported;

      els.fab.dataset.playing = isPlaying ? 'true' : 'false';
      els.fabLabel.textContent = isPlaying ? '听书中' : '听书';

      const active = (status === 'playing' || status === 'paused') && hasContent && !blocked && total > 0;
      const targetEl = active ? currentItems[index].element || null : null;
      if (highlightedEl && highlightedEl !== targetEl) highlightedEl.classList.remove(HIGHLIGHT_CLASS);
      if (targetEl && targetEl !== highlightedEl) targetEl.classList.add(HIGHLIGHT_CLASS);
      highlightedEl = targetEl;

      if (active && targetEl) {
        if (index !== lastRevealedIndex || targetEl !== lastRevealedEl) {
          lastRevealedIndex = index;
          lastRevealedEl = targetEl;
          scheduleReveal(targetEl);
        }
      } else {
        lastRevealedIndex = -1;
        lastRevealedEl = null;
        pendingRevealEl = null;
      }

      const warn = hasContent ? warning : null;
      els.warning.hidden = !warn;
      els.warningText.textContent = warn ? warn.message : '';
      els.warnPill.hidden = !warn;
      let pillText = '';
      if (warn) {
        if (warn.code === 'font-changed') pillText = '字体已更新 · 已暂停解码';
        else if (warn.code === 'font-unverified') pillText = '字体校验失败 · 已暂停解码';
        else pillText = '发现未识别字符';
      }
      els.warnPillText.textContent = pillText;
      els.okChip.hidden = !hasContent || Boolean(warn);

      els.notice.hidden = !notice;
      els.notice.textContent = notice;
    }

    function handleComplete() {
      if (destroyed) return;
      if (settings.autoNext) {
        if (goNextChapter()) {
          setNotice('正在进入下一章…', noticeDuration);
        } else {
          finished = true;
          setNotice('已读完本章，未找到下一章。', noticeDuration);
        }
      } else {
        finished = true;
        refreshUi();
      }
    }

    if (supported) {
      speaker = new speechLib.Speaker({
        synth,
        Utterance: UtteranceCtor,
        lang: 'zh-CN',
        rate: settings.rate,
        voice: null,
        defer:
          typeof options.speechDefer === 'function'
            ? options.speechDefer
            : (fn) => win.setTimeout(fn, 25),
        onChange: (state) => {
          speakerState = state;
          if (state.status !== 'playing') preparing = false;
          refreshUi();
        },
        onStart: () => {
          if (preparing) {
            preparing = false;
            refreshUi();
          }
        },
        onComplete: handleComplete,
        onError: (code) => {
          const currentVoice =
            voices.find((voice) => speechLib.voiceKey(voice) === settings.voiceKey) || null;
          const localVoice = voices.find((voice) => voice && voice.localService === true) || null;
          const canFallback = Boolean(
            currentVoice &&
              currentVoice.localService === false &&
              localVoice &&
              localVoice !== currentVoice
          );
          if (canFallback) {
            settings.voiceKey = speechLib.voiceKey(localVoice);
            els.voice.value = settings.voiceKey;
            saveSettings();
            speaker.setVoice(localVoice);
            preparing = true;
            speaker.play();
            setNotice(
              `在线音色合成失败，已自动切换为本地音色“${speechLib.voiceLabel(localVoice)}”。`,
              noticeDuration * 2
            );
            return;
          }
          setNotice(`朗读失败（${code}），请重试或切换音色。`, noticeDuration);
        },
      });
      on(synth, 'voiceschanged', refreshVoices);
      refreshVoices();
    }

    function findNextChapterButton() {
      const button = doc.querySelector('.chapter-btn.next button');
      if (button) {
        if (
          button.disabled ||
          button.getAttribute('aria-disabled') === 'true' ||
          (button.classList && button.classList.contains('byte-btn-disabled'))
        ) {
          return null;
        }
        return button;
      }
      const wrapper = doc.querySelector('.chapter-btn.next');
      if (wrapper && !(wrapper.classList && wrapper.classList.contains('byte-btn-disabled'))) {
        return wrapper;
      }
      return null;
    }

    function goNextChapter() {
      const button = findNextChapterButton();
      if (!button) return false;
      pendingNextChapter = true;
      if (pendingNextTimer) {
        win.clearTimeout(pendingNextTimer);
        pendingNextTimer = null;
      }
      const signatureAtClick = lastSignature;
      pendingNextTimer = win.setTimeout(() => {
        pendingNextTimer = null;
        if (destroyed) return;
        if (pendingNextChapter && lastSignature === signatureAtClick) {
          pendingNextChapter = false;
          setNotice('未能进入下一章，请手动翻章或检查登录/会员状态。', noticeDuration * 2);
        }
      }, nextTimeout);
      try {
        button.click();
      } catch (err) {
        pendingNextChapter = false;
        return false;
      }
      return true;
    }

    function togglePlay() {
      if (destroyed || !speaker) {
        setNotice('当前浏览器不支持语音朗读。', noticeDuration);
        return;
      }
      if (!latestSnapshot || !latestSnapshot.hasContent || latestSnapshot.blocked || currentItems.length === 0) {
        return;
      }
      if (speakerState.status === 'playing') {
        speaker.pause();
      } else {
        finished = false;
        preparing = true;
        speaker.play();
      }
    }

    function onRateChange() {
      const value = Number(els.rate.value);
      const nextRate = RATES.includes(value) ? value : 1;
      const changed = nextRate !== settings.rate;
      settings.rate = nextRate;
      if (speaker) {
        if (changed && speaker.getState().status === 'playing') preparing = true;
        speaker.setRate(settings.rate);
      }
      saveSettings();
    }

    function onVoiceChange() {
      const key = els.voice.value;
      const changed = key !== settings.voiceKey;
      settings.voiceKey = key;
      const chosen = voices.find((voice) => speechLib.voiceKey(voice) === key) || null;
      if (speaker) {
        if (changed && speaker.getState().status === 'playing') preparing = true;
        speaker.setVoice(chosen);
      }
      saveSettings();
    }

    function onAutoNextChange() {
      settings.autoNext = Boolean(els.autonext.checked);
      saveSettings();
    }

    function onPrevClick() {
      if (!(speaker && currentItems.length > 0 && latestSnapshot && !latestSnapshot.blocked)) return;
      const state = speaker.getState();
      if (state.status === 'playing' && state.index > 0) preparing = true;
      speaker.prev();
    }

    function onNextClick() {
      if (!(speaker && currentItems.length > 0 && latestSnapshot && !latestSnapshot.blocked)) return;
      const state = speaker.getState();
      if (state.status === 'playing' && state.index < state.total - 1) preparing = true;
      speaker.next();
    }

    on(els.fab, 'click', () => openPanel(true));
    on(els.warnPill, 'click', () => openPanel(true));
    on(els.collapse, 'click', () => openPanel(false));
    on(els.play, 'click', togglePlay);
    on(els.prev, 'click', onPrevClick);
    on(els.next, 'click', onNextClick);
    on(els.rate, 'change', onRateChange);
    on(els.voice, 'change', onVoiceChange);
    on(els.autonext, 'change', onAutoNextChange);
    on(wrap, 'click', (event) => event.stopPropagation());
    on(wrap, 'mousedown', (event) => event.stopPropagation());
    on(wrap, 'pointerdown', (event) => event.stopPropagation());
    on(wrap, 'touchstart', (event) => event.stopPropagation());
    on(wrap, 'keydown', (event) => {
      if (event.key === 'Escape') openPanel(false);
      event.stopPropagation();
    });
    on(win, 'keydown', (event) => {
      if (event.key === 'Escape' && host.getAttribute('data-open') === 'true') openPanel(false);
    });

    function clearScanTimer() {
      if (scanTimer) {
        win.clearTimeout(scanTimer);
        scanTimer = null;
      }
    }

    function clearPendingNextTimer() {
      if (pendingNextTimer) {
        win.clearTimeout(pendingNextTimer);
        pendingNextTimer = null;
      }
    }

    function resetRevealState() {
      lastRevealedIndex = -1;
      lastRevealedEl = null;
      pendingRevealEl = null;
    }

    function sameItems(left, right) {
      return (
        left.length === right.length &&
        left.every(
          (item, index) => item.text === right[index].text && item.element === right[index].element
        )
      );
    }

    function scanNow() {
      if (destroyed) return;
      clearScanTimer();
      const snapshot = decoder.collectReaderSnapshot(doc, {
        map: font.CHARS,
        expectedFamily: font.EXPECTED_FAMILY,
        expectedHash: font.FONT_HASH,
        win,
      });

      if (!snapshot.hasContent) {
        const currentSpeaker = speaker ? speaker.getState() : { status: 'idle', total: 0 };
        if (currentSpeaker.status === 'playing') resumeWhenContentReturns = true;
        latestSnapshot = snapshot;
        warning = null;
        finished = false;
        lastSignature = '';
        currentItems = [];
        resetRevealState();
        if (speaker && (currentSpeaker.status !== 'idle' || currentSpeaker.total > 0)) {
          speaker.load([]);
        }
        refreshUi();
        return;
      }

      if (snapshot.blocked) {
        clearPendingNextTimer();
        pendingNextChapter = false;
        resumeWhenContentReturns = false;
        latestSnapshot = snapshot;
        warning = snapshot.warning;
        finished = false;
        lastSignature = '';
        currentItems = [];
        resetRevealState();
        if (speaker) {
          const currentSpeaker = speaker.getState();
          if (currentSpeaker.status !== 'idle' || currentSpeaker.total > 0) speaker.load([]);
        }
        refreshUi();
        return;
      }

      const contentChanged = snapshot.signature !== lastSignature;
      const previousStatus = speaker ? speaker.getState().status : 'idle';
      latestSnapshot = snapshot;
      warning = snapshot.warning;

      if (contentChanged) {
        const wasPendingNext = pendingNextChapter;
        const shouldResume = resumeWhenContentReturns;
        resumeWhenContentReturns = false;
        clearPendingNextTimer();
        pendingNextChapter = false;
        lastSignature = snapshot.signature;
        currentItems = snapshot.items;
        finished = false;
        resetRevealState();
        const shouldAutoPlay =
          currentItems.length > 0 &&
          (wasPendingNext || previousStatus === 'playing' || shouldResume);

        if (speaker) {
          speaker.load(currentItems.map((item) => item.text));
          if (shouldAutoPlay) {
            finished = false;
            preparing = true;
            speaker.play();
          }
        }
        if (wasPendingNext) clearNotice();
        refreshUi();
        return;
      }

      if (!sameItems(currentItems, snapshot.items)) {
        currentItems = snapshot.items;
      }
      refreshUi();
    }

    function scheduleScan() {
      if (destroyed || scanTimer) return;
      scanTimer = win.setTimeout(() => {
        scanTimer = null;
        scanNow();
      }, scanDelay);
    }

    function isInsideUi(node) {
      if (!node) return false;
      const element = node.nodeType === 1 ? node : node.parentElement;
      if (!element) return false;
      if (element.id === UI_HOST_ID) return true;
      return Boolean(element.closest && element.closest('#' + UI_HOST_ID));
    }

    function handleMutations(mutations) {
      if (destroyed) return;
      for (const mutation of mutations) {
        if (isInsideUi(mutation.target)) continue;
        if (mutation.type === 'childList' || mutation.type === 'characterData') {
          scheduleScan();
          return;
        }
        if (
          mutation.type === 'attributes' &&
          mutation.target &&
          typeof mutation.target.matches === 'function' &&
          mutation.target.matches('.muye-reader, .muye-reader-box, .muye-reader-content')
        ) {
          scheduleScan();
          return;
        }
      }
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      clearScanTimer();
      clearPendingNextTimer();
      if (noticeTimer) {
        win.clearTimeout(noticeTimer);
        noticeTimer = null;
      }
      if (revealTimer) {
        win.clearTimeout(revealTimer);
        revealTimer = null;
      }
      pendingRevealEl = null;
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      for (const [target, type, handler] of listeners) {
        try {
          target.removeEventListener(type, handler);
        } catch (err) {
          // ignore listener cleanup failures
        }
      }
      listeners.length = 0;
      if (speaker) {
        try {
          speaker.dispose();
        } catch (err) {
          // ignore speaker cleanup failures
        }
        speaker = null;
      }
      if (highlightedEl) {
        highlightedEl.classList.remove(HIGHLIGHT_CLASS);
        highlightedEl = null;
      }
      if (host.parentNode) host.parentNode.removeChild(host);
    }

    scanNow();

    const Observer = win.MutationObserver || root.MutationObserver;
    if (Observer) {
      observer = new Observer(handleMutations);
      observer.observe(doc.body || doc.documentElement, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['class', 'style'],
      });
    }

    return {
      destroy,
      scanNow,
      openPanel,
      getState: () => ({
        ...(latestSnapshot || {}),
        items: currentItems.slice(),
        warning,
        finished,
        pendingNextChapter,
        notice,
        speaker: speakerState,
      }),
    };
  }

  return { mount, normalizeSettings, UI_HOST_ID, HIGHLIGHT_CLASS, SETTINGS_KEY };
});
