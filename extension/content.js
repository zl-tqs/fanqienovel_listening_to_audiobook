(function () {
  const app = globalThis.FQApp;
  if (!app || typeof app.mount !== 'function') return;
  if (globalThis.__fqTtsMounted) return;
  globalThis.__fqTtsMounted = true;
  try {
    app.mount(document, window, {
      font: globalThis.FQFont,
      decoder: globalThis.FQDecoder,
      speech: globalThis.FQSpeech,
    });
  } catch (err) {
    globalThis.__fqTtsMounted = false;
    console.error('[番茄小说听书助手] 初始化失败：', err);
  }
})();
