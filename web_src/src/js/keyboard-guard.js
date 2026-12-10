/* Keyboard guard: when the on-screen keyboard opens, only the field being typed in (and the area that scrolls to it) moves.
 * The header and fixed bars keep their size and position: the bottom navigation is hidden while the keyboard is open
 * instead of riding on top of it. Works with the window resizing (adjustResize) and with visualViewport. */
(function () {
  'use strict';
  var root = document.documentElement, base = 0, timer = null;
  function textFocused() {
    var a = document.activeElement;
    if (!a) return false;
    var t = (a.tagName || '').toLowerCase();
    if (t === 'textarea' || a.isContentEditable) return true;
    if (t !== 'input') return false;
    return !/^(checkbox|radio|button|submit|range|file|color|reset|image)$/i.test(a.type || 'text');
  }
  function height() { return (window.visualViewport && window.visualViewport.height) || window.innerHeight; }
  function update() {
    var h = height();
    if (!textFocused()) base = Math.max(h, window.innerHeight);   // remember the full-screen height while no keyboard is up
    if (!base) base = h;
    var kb = Math.max(0, Math.round(base - h));
    var open = textFocused() && kb > 120;
    root.classList.toggle('kb-open', open);
    root.style.setProperty('--kb', (open ? kb : 0) + 'px');
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(update, 60); }
  window.addEventListener('resize', schedule);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', schedule);
  document.addEventListener('focusin', function (e) {
    schedule();
    var el = e.target;   // after the keyboard is up, bring just this field into view inside its own scroll area
    setTimeout(function () { try { if (root.classList.contains('kb-open') && el && el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) { } }, 350);
  });
  document.addEventListener('focusout', function () { setTimeout(update, 120); });
  window.addEventListener('orientationchange', function () { base = 0; setTimeout(update, 400); });
  update();
})();
