(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FQDecoder = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const PUA_START = 0xe000;
  const PUA_END = 0xf8ff;
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'TEMPLATE']);
  const UI_HOST_ID = 'fq-tts-root';
  const EMPTY_SNAPSHOT = Object.freeze({
    hasContent: false,
    title: '',
    titleElement: null,
    paragraphs: [],
    items: [],
    mapped: 0,
    unknown: 0,
    rawPua: 0,
    charCount: 0,
    fontFamily: null,
    fontHash: null,
    warning: null,
    blocked: false,
    signature: '',
  });

  function isPua(code) {
    return code >= PUA_START && code <= PUA_END;
  }

  function decodeTextWithStats(input, map) {
    const text = String(input == null ? '' : input);
    let mapped = 0;
    let unknown = 0;
    let out = '';
    let last = 0;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (!isPua(code)) continue;
      const replacement = map && map[code];
      if (typeof replacement === 'string' && replacement.length > 0) {
        out += text.slice(last, i) + replacement;
        mapped++;
        last = i + 1;
      } else {
        unknown++;
      }
    }
    if (last === 0) return { text, mapped, unknown };
    return { text: out + text.slice(last), mapped, unknown };
  }

  function decodeText(text, map) {
    return decodeTextWithStats(text, map).text;
  }

  function collectTextNodes(root) {
    if (!root) return [];
    if (root.nodeType === 3) return [root];
    const doc = root.ownerDocument || root;
    const nodes = [];
    const walker = doc.createTreeWalker(root, 4, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent) return 2;
        if (SKIP_TAGS.has(parent.tagName)) return 2;
        if (parent.closest && parent.closest('#' + UI_HOST_ID)) return 2;
        return 1;
      },
    });
    let node;
    while ((node = walker.nextNode())) nodes.push(node);
    return nodes;
  }

  function decodeElement(root, map) {
    let mapped = 0;
    let unknown = 0;
    for (const node of collectTextNodes(root)) {
      const result = decodeTextWithStats(node.nodeValue, map);
      if (result.mapped > 0) node.nodeValue = result.text;
      mapped += result.mapped;
      unknown += result.unknown;
    }
    return { mapped, unknown };
  }

  function countRawPua(root) {
    let total = 0;
    for (const node of collectTextNodes(root)) {
      const value = node.nodeValue || '';
      for (let i = 0; i < value.length; i++) {
        if (isPua(value.charCodeAt(i))) total++;
      }
    }
    return total;
  }

  function cleanText(value) {
    return String(value == null ? '' : value)
      .replace(/\u200b/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeFamily(value) {
    let text = String(value == null ? '' : value).trim();
    const quoted = /^(["'])(.*)\1$/.exec(text);
    if (quoted) text = quoted[2];
    return text.trim();
  }

  function firstFamily(value) {
    const first = String(value == null ? '' : value).split(',')[0] || '';
    return normalizeFamily(first);
  }

  function detectReaderFont(doc, win, expectedFamily) {
    const box = doc.querySelector('.muye-reader-box');
    const content = doc.querySelector('.muye-reader-content');
    const el = content || box;
    if (!el) return null;
    const view = win || doc.defaultView;
    const usable = (family) => Boolean(family) && !/^depends on user agent$/i.test(family);
    const readComputed = (node) => {
      if (!node || !view || typeof view.getComputedStyle !== 'function') return '';
      try {
        return firstFamily(view.getComputedStyle(node).fontFamily);
      } catch (err) {
        return '';
      }
    };
    const readInline = (node) => {
      if (!node || typeof node.getAttribute !== 'function') return '';
      const style = node.getAttribute('style') || '';
      const match = /font-family\s*:\s*([^;]+)/i.exec(style);
      return match ? firstFamily(match[1]) : '';
    };

    const contentComputed = readComputed(content);
    if (usable(contentComputed)) return normalizeFamily(contentComputed);
    const boxComputed = readComputed(box);
    if (usable(boxComputed)) return normalizeFamily(boxComputed);
    for (const node of [box, content]) {
      const inline = readInline(node);
      if (usable(inline)) return normalizeFamily(inline);
    }
    if (box && box.classList) {
      const classes = [];
      for (const cls of box.classList) {
        const match = /^font-(.+)$/.exec(cls);
        if (match) {
          const family = normalizeFamily(match[1]);
          if (family) classes.push(family);
        }
      }
      const expected = normalizeFamily(expectedFamily);
      if (classes.length > 0) {
        if (expected && classes.includes(expected)) return expected;
        return classes[0];
      }
    }
    return null;
  }

  function normalizeFontHash(hash) {
    return String(hash == null ? '' : hash).toLowerCase().replace(/-\d+$/, '');
  }

  function detectFontHashes(doc, family) {
    const target = normalizeFamily(family);
    if (!target) return [];
    const hashes = new Set();
    for (const style of Array.from(doc.querySelectorAll('style'))) {
      const css = style.textContent || '';
      if (!css.includes(target)) continue;
      const blocks = css.match(/@font-face\s*\{[^}]*\}/g) || [];
      for (const block of blocks) {
        const familyMatch = /font-family\s*:\s*([^;}\s]+)/i.exec(block);
        if (!familyMatch || normalizeFamily(familyMatch[1]) !== target) continue;
        for (const match of block.matchAll(/awesome-font\/c\/([a-z0-9_-]+)/gi)) {
          const hash = normalizeFontHash(match[1]);
          if (hash) hashes.add(hash);
        }
      }
    }
    return Array.from(hashes);
  }

  function extractParagraphs(contentEl) {
    if (!contentEl) return [];
    const nodes = Array.from(contentEl.querySelectorAll('p'));
    let paragraphs = nodes
      .map((element) => ({ text: cleanText(element.textContent), element }))
      .filter((item) => item.text.length > 0);
    if (paragraphs.length === 0) {
      const raw = contentEl.textContent || '';
      paragraphs = raw
        .split(/\r?\n+/)
        .map((line) => cleanText(line))
        .filter((line) => line.length > 0)
        .map((text) => ({ text, element: contentEl }));
    }
    return paragraphs;
  }

  function getChapterTitle(doc) {
    for (const selector of ['.muye-reader-title', '.muye-reader-nav-title']) {
      const el = doc.querySelector(selector);
      if (!el) continue;
      const text = cleanText(el.textContent);
      if (text) return { text, element: el };
    }
    const docTitle = cleanText(doc.title || '');
    return { text: docTitle || '未命名章节', element: null };
  }

  function outermost(elements) {
    const list = elements.filter(Boolean);
    return list.filter((el, i) => !list.some((other, j) => j !== i && other !== el && other.contains(el)));
  }

  function resolveDefaults(options) {
    const font = (typeof globalThis !== 'undefined' && globalThis.FQFont) || null;
    return {
      map: options.map || (font ? font.CHARS : {}),
      expectedFamily:
        options.expectedFamily !== undefined
          ? options.expectedFamily
          : font
            ? font.EXPECTED_FAMILY
            : null,
      expectedHash:
        options.expectedHash !== undefined
          ? options.expectedHash
          : font
            ? font.FONT_HASH
            : null,
    };
  }

  function collectReaderSnapshot(doc, options) {
    const opts = options || {};
    const { map, expectedFamily, expectedHash } = resolveDefaults(opts);
    const content = doc.querySelector('.muye-reader-content');
    if (!content) return { ...EMPTY_SNAPSHOT };

    const box =
      doc.querySelector('.muye-reader-box') ||
      (content.closest && content.closest('.muye-reader-box')) ||
      content;
    const nav = doc.querySelector('.muye-reader-nav');
    const roots = outermost([box, nav]);
    const fontFamily = detectReaderFont(doc, opts.win, expectedFamily);
    const fontHashes = detectFontHashes(doc, fontFamily || expectedFamily);
    const normalizedExpectedHash = expectedHash ? normalizeFontHash(expectedHash) : null;
    const mismatchedHash = normalizedExpectedHash
      ? fontHashes.find((hash) => hash !== normalizedExpectedHash) || null
      : null;
    const fontHash = mismatchedHash || fontHashes[0] || null;
    const rawPua = roots.reduce((total, root) => total + countRawPua(root), 0);
    const familyMismatch = Boolean(
      fontFamily &&
        expectedFamily &&
        normalizeFamily(fontFamily) !== normalizeFamily(expectedFamily)
    );
    const familyMissing = Boolean(rawPua > 0 && expectedFamily && !fontFamily);
    const hashMismatch = Boolean(rawPua > 0 && normalizedExpectedHash && mismatchedHash);
    const hashMissing = Boolean(
      rawPua > 0 && normalizedExpectedHash && fontHashes.length === 0
    );

    let mapped = 0;
    let unknown = 0;
    let blocked = false;
    let warning = null;

    if (rawPua > 0 && (familyMismatch || hashMismatch || familyMissing || hashMissing)) {
      unknown = rawPua;
      blocked = true;
      if (familyMismatch) {
        warning = {
          code: 'font-changed',
          message: `字体已更新（当前 ${fontFamily}），为避免错误还原，已暂停自动解码。`,
        };
      } else if (hashMismatch) {
        warning = {
          code: 'font-changed',
          message: `字体文件已更新（${mismatchedHash}），当前解码表可能已失效，已暂停自动解码。`,
        };
      } else if (familyMissing) {
        warning = {
          code: 'font-unverified',
          message: '无法确认当前正文字体，为避免错误还原，已暂停自动解码。',
        };
      } else {
        warning = {
          code: 'font-unverified',
          message: '无法校验字体文件是否与解码表匹配，已暂停自动解码。',
        };
      }
    } else {
      for (const root of roots) {
        const result = decodeElement(root, map);
        mapped += result.mapped;
        unknown += result.unknown;
      }
      if (unknown > 0) {
        warning = {
          code: 'unknown-chars',
          message: `发现 ${unknown} 个未识别字符，部分内容可能未还原。`,
        };
      }
    }

    const { text: title, element: titleElement } = getChapterTitle(doc);
    const paragraphs = extractParagraphs(content);
    const items = title ? [{ text: title, element: titleElement }, ...paragraphs] : paragraphs;
    const charCount = paragraphs.reduce((total, item) => total + Array.from(item.text).length, 0);
    const signature = items.map((item) => item.text).join('\n');

    return {
      hasContent: true,
      title,
      titleElement,
      paragraphs,
      items,
      mapped,
      unknown,
      rawPua,
      charCount,
      fontFamily,
      fontHash,
      warning,
      blocked,
      signature,
    };
  }

  return {
    decodeText,
    decodeTextWithStats,
    decodeElement,
    detectReaderFont,
    detectFontHashes,
    extractParagraphs,
    getChapterTitle,
    collectReaderSnapshot,
  };
});
