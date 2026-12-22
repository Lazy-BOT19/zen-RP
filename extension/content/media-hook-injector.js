(function () {
  'use strict';
  try {
    const ext = typeof browser !== 'undefined' ? browser : chrome;
    if (!ext || !ext.runtime || !ext.runtime.getURL) return;

    const script = document.createElement('script');
    script.src = ext.runtime.getURL('content/page-hook.js');
    script.async = false;
    script.onload = () => script.remove();
    script.onerror = () => script.remove();
    (document.head || document.documentElement).appendChild(script);
  } catch {
    // Ignore injection errors on non-HTML documents (e.g. XML/PDF)
  }
})();
