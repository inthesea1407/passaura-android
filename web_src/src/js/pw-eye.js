/* Eye button next to every password / code field.
 * - Works for the fields in the page and for any password field the app creates later (MutationObserver).
 * - Tap = show the text, tap again = hide. It always hides again when the field loses focus or the app goes to the background.
 * - Native prompt() dialogs (master password for export / import / biometric ...) get the same eye in MainActivity.onJsPrompt.
 */
(function () {
  'use strict';
  var en = function () { return !!(window.PassAuraI18n && window.PassAuraI18n.current === 'en'); };
  var shown = [];

  function icon(off) {
    var ic = window.PassAuraIcons2 && window.PassAuraIcons2.svg;
    if (ic) return ic(off ? '\uD83D\uDE48' : '\uD83D\uDC41');
    var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'pa-ic');
    s.innerHTML = '<g fill="none" stroke="#3b72dc" stroke-width="1.7" stroke-linecap="round"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>' + (off ? '<path d="m4 4 16 16"/>' : '') + '</g>';
    return s;
  }
  function label(on) { return on ? (en() ? 'Hide' : 'إخفاء') : (en() ? 'Show' : 'إظهار'); }

  function enhance(inp) {
    if (!inp || inp.dataset.paEye || inp.type !== 'password' || !inp.parentNode) return;
    inp.dataset.paEye = '1';
    var wrap = document.createElement('span');
    wrap.className = 'pa-eye-wrap';
    inp.parentNode.insertBefore(wrap, inp);
    wrap.appendChild(inp);
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'pa-eye-btn'; btn.setAttribute('aria-label', label(false)); btn.tabIndex = -1;
    btn.appendChild(icon(false));
    wrap.appendChild(btn);
    function set(on) {
      var pos = inp.selectionEnd;
      inp.type = on ? 'text' : 'password';
      btn.replaceChild(icon(on), btn.firstChild);
      btn.setAttribute('aria-label', label(on));
      var i = shown.indexOf(inp);
      if (on && i < 0) shown.push(inp); if (!on && i >= 0) shown.splice(i, 1);
      try { inp.focus({ preventScroll: true }); if (pos != null) inp.setSelectionRange(pos, pos); } catch (_) { }
    }
    btn.addEventListener('mousedown', function (e) { e.preventDefault(); });          // keep the keyboard / focus
    btn.addEventListener('click', function () { set(inp.type === 'password'); });
    inp.addEventListener('blur', function () { if (inp.type === 'text' && inp.dataset.paEye === '1' && shown.indexOf(inp) >= 0) set(false); });
  }

  function scan(root) {
    if (!root || root.nodeType !== 1) return;
    if (root.matches && root.matches('input[type="password"]')) enhance(root);
    var list = root.querySelectorAll ? root.querySelectorAll('input[type="password"]') : [];
    for (var i = 0; i < list.length; i++) enhance(list[i]);
  }

  function init() {
    scan(document.body);
    try {
      new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) for (var j = 0; j < muts[i].addedNodes.length; j++) scan(muts[i].addedNodes[j]);
      }).observe(document.body, { childList: true, subtree: true });
    } catch (_) { }
    // never leave a password visible when the app is hidden
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) return;
      shown.slice().forEach(function (inp) { inp.type = 'password'; var b = inp.parentNode && inp.parentNode.querySelector('.pa-eye-btn'); if (b) b.replaceChild(icon(false), b.firstChild); });
      shown = [];
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
