/* PassAura — iOS-style "Liquid Glass" behaviour:
 * sliding glass lens under the active tab, haptic ticks, bottom-sheet dismissal.
 * Pure UI; touches no vault data. */
(function () {
  'use strict';

  function haptic() {
    try {
      if (window.PassAuraNative && window.PassAuraNative.isAndroid) window.PassAuraNative.haptic();
      else if (navigator.vibrate) navigator.vibrate(8);
    } catch (_) {}
  }

  function initNav() {
    const nav = document.querySelector('.premium-bottom-nav');
    if (!nav) return;
    const lens = nav.querySelector('.nav-lens');
    if (!lens) return;

    let first = true;
    function place() {
      const active = nav.querySelector('.nav-tab.active');
      if (!active || !active.offsetWidth) return;
      if (first) lens.style.transition = 'none';
      lens.style.width = active.offsetWidth + 'px';
      lens.style.height = active.offsetHeight + 'px';
      lens.style.transform = 'translate(' + active.offsetLeft + 'px,' + active.offsetTop + 'px)';
      if (first) { void lens.offsetWidth; lens.style.transition = ''; first = false; }
    }

    nav.querySelectorAll('.nav-tab').forEach(function (tab) {
      tab.addEventListener('click', function () { haptic(); requestAnimationFrame(place); });
      tab.addEventListener('pointerdown', function () { nav.classList.add('pressing'); }, { passive: true });
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) {
      nav.addEventListener(ev, function () { nav.classList.remove('pressing'); }, { passive: true });
    });

    new MutationObserver(place).observe(nav, { attributes: true, subtree: true, attributeFilter: ['class'] });
    if (window.ResizeObserver) new ResizeObserver(place).observe(nav);
    window.addEventListener('resize', place, { passive: true });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
    place();
  }

  // Bottom sheets: tap the dim background or swipe the sheet down to dismiss.
  function closeSheet(modal) {
    var btn = modal.querySelector('.modal-close, #autofillSheetLater');
    if (btn) btn.click(); else modal.classList.remove('active');
  }

  function initSheets() {
    document.addEventListener('click', function (e) {
      if (e.target.classList && e.target.classList.contains('modal-overlay')) {
        var m = e.target.closest('.modal');
        if (m && m.classList.contains('active')) closeSheet(m);
      }
    });

    var startY = null, card = null, dy = 0;
    document.addEventListener('touchstart', function (e) {
      var c = e.target.closest && e.target.closest('.modal.active .modal-card');
      if (!c || window.innerWidth > 760) return;
      var r = c.getBoundingClientRect();
      if (c.scrollTop > 0 || e.touches[0].clientY - r.top > 56) return;   // only from the grabber area
      card = c; startY = e.touches[0].clientY; dy = 0; c.style.transition = 'none';
    }, { passive: true });
    document.addEventListener('touchmove', function (e) {
      if (startY === null) return;
      dy = Math.max(0, e.touches[0].clientY - startY);
      card.style.transform = 'translateY(' + dy + 'px)';
    }, { passive: true });
    document.addEventListener('touchend', function () {
      if (startY === null) return;
      var c = card, far = dy > 120;
      c.style.transition = ''; c.style.transform = '';
      startY = null; card = null; dy = 0;
      if (far) { haptic(); closeSheet(c.closest('.modal')); }
    }, { passive: true });
  }

  function init() { initNav(); initSheets(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
