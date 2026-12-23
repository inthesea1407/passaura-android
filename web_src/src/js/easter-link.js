/* Easter egg in the link scanner: checking PassAura's own sites (passaura.vercel.app / inthesea.vercel.app) shows a
 * thinking emoji while the result is computed. Nothing is granted and nothing is asked in return. */
(function () {
  'use strict';
  var HOSTS = ['passaura.vercel.app', 'inthesea.vercel.app'];
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function isOurs(raw) {
    var t = String(raw || '').trim(); if (!t) return false;
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) t = 'https://' + t;
    try { var h = new URL(t).hostname.toLowerCase().replace(/^www\./, ''); return HOSTS.indexOf(h) >= 0; } catch (e) { return false; }
  }
  var busy = false;
  function run() {
    if (busy) return; busy = true;
    var box = el('div', 'egg-layer'), card = el('div', 'egg-card'), img = el('img'); img.src = 'icons/easter-think.png'; img.alt = ''; img.draggable = false;
    card.appendChild(img); box.appendChild(card); document.body.appendChild(box);
    requestAnimationFrame(function () { box.classList.add('in'); });
    setTimeout(function () {
      box.classList.remove('in'); box.classList.add('out');
      setTimeout(function () { box.remove(); busy = false; }, 450);
    }, 2300);
  }
  function init() {
    var btn = document.getElementById('phishingCheckBtn'), inp = document.getElementById('phishingUrlInput');
    if (!btn || btn.__egg) return; btn.__egg = true;
    // Show the emoji only after the scanner has printed its result: wait for the button to be released again.
    function afterResult() {
      var t0 = Date.now(), tries = 0;
      (function poll() {
        tries++;
        if ((!btn.disabled && Date.now() - t0 > 400) || tries > 60) { setTimeout(run, 600); return; }
        setTimeout(poll, 200);
      })();
    }
    btn.addEventListener('click', function () { if (isOurs(inp && inp.value)) afterResult(); });
    if (inp) inp.addEventListener('keydown', function (e) { if (e.key === 'Enter' && isOurs(inp.value)) afterResult(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.PassAuraEgg = { run: run, isOurs: isOurs };
})();
