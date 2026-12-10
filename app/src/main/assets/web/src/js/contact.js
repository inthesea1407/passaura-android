/* Opens the official links (support, social, websites) in the external browser.
 * Only these exact destinations are accepted; the native side applies its own allow-list again. */
(function () {
  'use strict';
  var ALLOWED = ['wa.me', 'youtube.com', 'www.facebook.com', 'passaura.vercel.app', 'inthesea.vercel.app'];
  function safe(u) {
    try { var x = new URL(u); return x.protocol === 'https:' && !x.username && !x.password && !x.port && ALLOWED.indexOf(x.hostname) >= 0 ? x.href : null; } catch (_) { return null; }
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-link]');
    if (!b) return;
    var url = safe(b.getAttribute('data-link'));
    if (!url) return;
    e.preventDefault();
    try {
      if (window.PassAuraAndroid && window.PassAuraAndroid.openExternalUrl) window.PassAuraAndroid.openExternalUrl(url);
      else window.open(url, '_blank', 'noopener,noreferrer');
    } catch (_) { }
  });
})();
