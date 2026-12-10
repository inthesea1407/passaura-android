/* Bottom navigation: drag a finger across the tabs and the glass lens glides with it (no jumping);
 * on release it settles on the nearest tab with the usual spring. A plain tap behaves exactly as before. */
(function () {
  'use strict';
  function init() {
    var nav = document.querySelector('.premium-bottom-nav'); if (!nav || nav.__glide) return;
    var lens = nav.querySelector('.nav-lens'); if (!lens) return; nav.__glide = true;
    var tabs = [].slice.call(nav.querySelectorAll('.nav-tab'));
    var down = false, drag = false, startX = 0, hover = null, suppress = false;
    function nearest(x) {
      var r = nav.getBoundingClientRect(), best = null, bd = 1e9;
      tabs.forEach(function (t) { var b = t.getBoundingClientRect(), d = Math.abs(b.left + b.width / 2 - x); if (d < bd) { bd = d; best = t; } });
      return best;
    }
    function tick() { try { if (window.PassAuraNative && window.PassAuraNative.isAndroid) window.PassAuraNative.haptic(); else if (navigator.vibrate) navigator.vibrate(6); } catch (_) { } }
    function follow(x) {
      var nr = nav.getBoundingClientRect(), w = lens.offsetWidth || tabs[0].offsetWidth;
      var min = Math.min.apply(null, tabs.map(function (t) { return t.offsetLeft; }));
      var max = Math.max.apply(null, tabs.map(function (t) { return t.offsetLeft + t.offsetWidth; })) - w;
      var left = Math.max(min, Math.min(max, x - nr.left - w / 2));
      lens.style.transition = 'none';
      lens.style.transform = 'translate(' + left + 'px,' + tabs[0].offsetTop + 'px)';
      var h = nearest(x);
      if (h !== hover) { if (hover) hover.classList.remove('glide-hover'); hover = h; if (h) { h.classList.add('glide-hover'); tick(); } }
    }
    nav.addEventListener('pointerdown', function (e) { down = true; drag = false; startX = e.clientX; hover = null; }, { passive: true });
    nav.addEventListener('pointermove', function (e) {
      if (!down) return;
      if (!drag && Math.abs(e.clientX - startX) > 8) { drag = true; nav.classList.add('pressing'); try { nav.setPointerCapture(e.pointerId); } catch (_) { } }
      if (drag) follow(e.clientX);
    }, { passive: true });
    function end(e) {
      if (!down) return; down = false;
      if (!drag) return;
      drag = false;
      nav.classList.remove('pressing');
      var target = hover || nearest(e.clientX); if (hover) hover.classList.remove('glide-hover'); hover = null;
      lens.style.transition = '';                       // back to the spring so it settles smoothly
      if (target && !target.classList.contains('active')) target.click();
      else { var a = nav.querySelector('.nav-tab.active'); if (a) lens.style.transform = 'translate(' + a.offsetLeft + 'px,' + a.offsetTop + 'px)'; }
      suppress = true; setTimeout(function () { suppress = false; }, 350);   // swallow the browser's own click after a drag (set after our programmatic click)
    }
    nav.addEventListener('pointerup', end, { passive: true });
    nav.addEventListener('pointercancel', end, { passive: true });
    nav.addEventListener('click', function (e) { if (suppress) { e.stopPropagation(); e.preventDefault(); } }, true);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  setTimeout(init, 800);
})();
