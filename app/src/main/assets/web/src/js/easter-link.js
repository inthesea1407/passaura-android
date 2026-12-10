/* Easter egg in the link scanner: checking PassAura's own sites (passaura.vercel.app / inthesea.vercel.app) shows a thinking
 * emoji, and when it fades a one-time message offers a gift of 50 coins. The gift is granted and enforced by the server
 * (coin_gift, see supabase_coin_gift.sql); a local flag only avoids asking again. */
(function () {
  'use strict';
  var HOSTS = ['passaura.vercel.app', 'inthesea.vercel.app'], FLAG = 'pa_gift50_done';
  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { } }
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
      setTimeout(function () { box.remove(); busy = false; if (ls(FLAG) !== '1') offerGift(); }, 450);
    }, 2300);
  }
  function offerGift() {
    var wrap = el('div', 'egg-layer egg-gift'), card = el('div', 'egg-sheet');
    card.appendChild(el('div', 'egg-gift-ico', '🎁'));
    card.appendChild(el('strong', null, 'طب خد 🎁'));
    var msg = el('p', null, 'بما إنك بتسأل عننا… خد 50 عملة هدية مننا!'); card.appendChild(msg);
    var ok = el('button', 'egg-btn', 'استلم الهدية'), later = el('button', 'egg-later', 'لاحقًا'); ok.type = later.type = 'button';
    card.appendChild(ok); card.appendChild(later); wrap.appendChild(card); document.body.appendChild(wrap);
    requestAnimationFrame(function () { wrap.classList.add('in'); });
    function close() { wrap.classList.remove('in'); setTimeout(function () { wrap.remove(); }, 300); }
    later.addEventListener('click', close);
    ok.addEventListener('click', function () {
      ok.disabled = true; msg.textContent = '...';
      var C = window.PassAuraCoins;
      if (!C || !C.gift) { msg.textContent = 'تعذّر استلام الهدية الآن، جرّب لاحقًا.'; ok.disabled = false; return; }
      C.gift('curious50').then(function (r) {
        if (r.status === 'ok') { lsSet(FLAG, '1'); msg.textContent = 'تمت إضافة 50 عملة إلى رصيدك. شكرًا لاهتمامك 💙'; ok.remove(); later.textContent = 'تم'; }
        else if (r.status === 'already') { lsSet(FLAG, '1'); msg.textContent = 'استلمت هذه الهدية من قبل 🙂 (تُمنح مرة واحدة فقط).'; ok.remove(); later.textContent = 'حسنًا'; }
        else if (r.status === 'not_free') { msg.textContent = 'الهدية متاحة للنسخة المجانية فقط.'; ok.remove(); later.textContent = 'حسنًا'; }
        else { msg.textContent = 'تعذّر استلام الهدية الآن (تحتاج اتصالًا بالإنترنت). جرّب مرة أخرى لاحقًا.'; ok.disabled = false; }
      }).catch(function () { msg.textContent = 'تعذّر استلام الهدية الآن. جرّب مرة أخرى لاحقًا.'; ok.disabled = false; });
    });
  }
  function init() {
    var btn = document.getElementById('phishingCheckBtn'), inp = document.getElementById('phishingUrlInput');
    if (!btn || btn.__egg) return; btn.__egg = true;
    // Show the emoji only after the scanner has printed its result ("low risk"): wait for the button to finish its busy state.
    function afterResult() {
      var t0 = Date.now(), tries = 0;
      (function poll() {
        tries++;
        // done = the scanner released the button (it disables it while scanning) and at least 400 ms have passed since the tap
        if ((!btn.disabled && Date.now() - t0 > 400) || tries > 60) { setTimeout(run, 600); return; }
        setTimeout(poll, 200);
      })();
    }
    btn.addEventListener('click', function () { if (isOurs(inp && inp.value)) afterResult(); });
    if (inp) inp.addEventListener('keydown', function (e) { if (e.key === 'Enter' && isOurs(inp.value)) afterResult(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.PassAuraEgg = { run: run, isOurs: isOurs, offerGift: offerGift };
})();
