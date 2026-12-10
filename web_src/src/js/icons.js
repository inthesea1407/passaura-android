/* Account icons.
 * 1) Installed app  -> its launcher icon, read on the phone (PassAuraAndroid.appIcon). Fully local.
 * 2) Website        -> the site's own favicon, requested by the app directly from that site (not from Google / DuckDuckGo),
 *                      cached on the phone. Can be switched off in Settings (then nothing is ever requested).
 * Accounts that already have a bundled brand logo keep it. Everything else keeps the generated letter tile until an icon exists.
 * The list markup carries data-ic-d (domain) / data-ic-p (package) on the tile; a MutationObserver swaps tiles for icons.
 */
(function () {
  'use strict';
  var KEY = 'pa_site_icons';
  var appCache = {}, appMiss = {}, siteCache = {}, siteMiss = {}, pending = {};
  var timer = null;
  var bridge = function () { return window.PassAuraAndroid; };
  var en = function () { return !!(window.PassAuraI18n && window.PassAuraI18n.current === 'en'); };

  function siteOn() { try { return localStorage.getItem(KEY) !== '0'; } catch (_) { return true; } }
  function setSite(on) { try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (_) { } renderToggle(); if (on) schedule(); }

  function swap(el, url) {
    if (!el || !el.parentNode) return;
    var img = document.createElement('img');
    img.className = 'brand-logo-img';
    img.alt = ''; img.src = url; img.setAttribute('referrerpolicy', 'no-referrer');
    img.setAttribute('data-ic-done', '1');
    el.parentNode.replaceChild(img, el);
  }

  function apply() {
    timer = null;
    var b = bridge(); if (!b) return;
    var els = document.querySelectorAll('[data-ic-d]:not([data-ic-done]), [data-ic-p]:not([data-ic-done])');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var p = el.getAttribute('data-ic-p') || '', d = (el.getAttribute('data-ic-d') || '').toLowerCase();
      var key = p + '|' + d, url = appCache[key];
      if (!url && !appMiss[key] && typeof b.appIcon === 'function') {
        try { url = b.appIcon(p, d) || ''; } catch (_) { url = ''; }
        if (url) appCache[key] = url; else appMiss[key] = 1;
      }
      if (url) { swap(el, url); continue; }
      if (!d || !siteOn() || typeof b.siteIcon !== 'function') continue;
      url = siteCache[d];
      if (!url && !siteMiss[d]) {
        try { url = (typeof b.siteIconCached === 'function' && b.siteIconCached(d)) || ''; } catch (_) { url = ''; }
        if (url) siteCache[d] = url;
      }
      if (url) { swap(el, url); continue; }
      if (!siteMiss[d] && !pending[d]) { pending[d] = 1; try { b.siteIcon(d); } catch (_) { pending[d] = 0; } }
    }
  }
  function schedule() { if (!timer) timer = setTimeout(apply, 150); }

  // result of the async site request
  window.__paIcon = function (domain, url) {
    var d = String(domain || '').toLowerCase(); pending[d] = 0;
    if (!url) { siteMiss[d] = 1; return; }
    siteCache[d] = url;
    var els = document.querySelectorAll('[data-ic-d]:not([data-ic-done])');
    for (var i = 0; i < els.length; i++) if ((els[i].getAttribute('data-ic-d') || '').toLowerCase() === d) swap(els[i], url);
  };

  function renderToggle() {
    var b = document.getElementById('siteIconsToggleBtn'); if (!b) return;
    var on = siteOn();
    var t = b.querySelector('span:nth-child(2)') || b;
    t.textContent = on ? (en() ? 'Website icons: ON (fetched from each site)' : 'أيقونات المواقع: مفعّلة (تُجلب من الموقع نفسه)')
                       : (en() ? 'Website icons: OFF (nothing is requested)' : 'أيقونات المواقع: متوقفة (لا يُطلب شيء من الإنترنت)');
  }
  function init() {
    var tb = document.getElementById('siteIconsToggleBtn');
    if (tb) tb.addEventListener('click', function () { setSite(!siteOn()); });
    renderToggle();
    try { new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true }); } catch (_) { }
    document.addEventListener('passaura:langchange', renderToggle);
    schedule();
  }
  window.PassAuraIcons = { apply: apply, siteOn: siteOn, setSite: setSite };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
