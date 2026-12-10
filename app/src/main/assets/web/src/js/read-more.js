/* "عرض المزيد": every long description/comment paragraph in the app is shown as a short 2-line preview with a
 * "show more" button underneath that reveals the whole text (and "show less" to fold it again).
 * Works on paragraphs that exist now and on ones added later (sheets, pages, settings). Short texts are left alone. */
(function () {
  'use strict';
  var MIN = 95;                                   // characters; shorter paragraphs are never folded
  var ROOTS = '.settings-card, .premium-panel, .modal-card, .sheet-card, .pv-page, .tab-content, .coin-sheet-card, .notif-card, .sheet-text-wrap, .egg-sheet-none';
  var SKIP = '.no-rm, .ss-result, .egg-sheet, pre, [role="alert"], .toast, .auth-card, .pv-hero';
  var list = [], timer = null;
  function label(open) { return open ? 'عرض أقل' : 'عرض المزيد'; }
  function eligible(p) {
    if (p.dataset.rm) return false;
    if (p.id) return false;                       // dynamic status/result lines
    if (p.closest(SKIP)) return false;
    if (!p.closest(ROOTS)) return false;
    var t = (p.textContent || '').replace(/\s+/g, ' ').trim();
    return t.length >= MIN;
  }
  function enhance(p) {
    p.dataset.rm = '1'; p.classList.add('rm-clamp');
    var b = document.createElement('button'); b.type = 'button'; b.className = 'rm-btn'; b.textContent = label(false); b.setAttribute('aria-expanded', 'false');
    b.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      var open = p.classList.contains('rm-clamp');            // currently folded -> unfold
      p.classList.toggle('rm-clamp', !open); b.textContent = label(open); b.setAttribute('aria-expanded', open ? 'true' : 'false');
      p.dataset.rmOpen = open ? '1' : '';
    });
    p.insertAdjacentElement('afterend', b);
    list.push({ p: p, b: b });
  }
  // fold only when the text really needs more than 2 lines (checked once the paragraph is visible)
  function verify() {
    list = list.filter(function (it) { return it.p.isConnected; });
    list.forEach(function (it) {
      var p = it.p; if (p.offsetParent === null || p.dataset.rmOpen === '1') return;
      var need = p.scrollHeight > p.clientHeight + 1;
      it.b.style.display = need ? '' : 'none';
      if (!need) p.classList.remove('rm-clamp'); else if (!p.classList.contains('rm-clamp')) p.classList.add('rm-clamp');
    });
  }
  function scan() { document.querySelectorAll('p').forEach(function (p) { if (eligible(p)) enhance(p); }); verify(); }
  function later() { clearTimeout(timer); timer = setTimeout(scan, 220); }
  function init() {
    scan();
    new MutationObserver(function (m) {
      for (var i = 0; i < m.length; i++) { var a = m[i].addedNodes; for (var j = 0; j < a.length; j++) { var n = a[j]; if (n.nodeType === 1 && !(n.classList && n.classList.contains('rm-btn'))) { later(); return; } } }
    }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener('click', function () { setTimeout(verify, 350); }, true);
    window.addEventListener('resize', function () { later(); });
    var n = 0, iv = setInterval(function () { verify(); if (++n > 12) clearInterval(iv); }, 800);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.PassAuraReadMore = { scan: scan, verify: verify };
})();
