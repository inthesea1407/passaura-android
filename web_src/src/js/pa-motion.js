/* PassAura motion: plays the animated SVG scenes built from web_src/motion/*.json (see tools/build_motion.py).
 * API:  PassAuraMotion.svg('loader')        -> SVG markup string
 *       PassAuraMotion.mount(el, 'logo')    -> plays the scene inside el
 *       PassAuraMotion.overlay('check', ms) -> centred glass overlay that plays a scene and fades out
 * Markup:  <div data-motion="logo"></div> is mounted automatically (also when added later).
 * Off when the phone asks for reduced motion or when localStorage pa_motion = "0".
 */
(function () {
  'use strict';
  var scenes = function () { return window.PA_MOTION_SCENES || {}; };
  function enabled() {
    try { if (localStorage.getItem('pa_motion') === '0') return false; } catch (_) { }
    try { if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false; } catch (_) { }
    return true;
  }
  function svg(name) { return scenes()[name] || ''; }
  function mount(el, name) {
    if (!el) return;
    el.setAttribute('data-motion-on', '1');
    el.innerHTML = svg(name);                       // a fresh <svg> restarts the SMIL timeline
    var s = el.querySelector('svg');
    if (s && !enabled()) { try { s.pauseAnimations(); s.setCurrentTime(1e6); } catch (_) { } }   // reduced motion: show the final frame
  }
  function overlay(name, ms) {
    if (!enabled() || !svg(name)) return;
    var o = document.createElement('div');
    o.className = 'pa-motion-overlay';
    o.innerHTML = '<div class="pa-motion-card"></div>';
    document.body.appendChild(o);
    mount(o.firstChild, name);
    setTimeout(function () { o.classList.add('out'); }, Math.max(300, ms || 1400));
    setTimeout(function () { if (o.parentNode) o.parentNode.removeChild(o); }, Math.max(300, ms || 1400) + 380);
  }
  function scan(root) {
    if (!root || root.nodeType !== 1) return;
    var list = root.matches && root.matches('[data-motion]') ? [root] : [];
    var q = root.querySelectorAll ? root.querySelectorAll('[data-motion]:not([data-motion-on])') : [];
    for (var i = 0; i < q.length; i++) list.push(q[i]);
    list.forEach(function (e) { if (!e.getAttribute('data-motion-on')) mount(e, e.getAttribute('data-motion')); });
  }
  function init() {
    scan(document.body);
    try {
      new MutationObserver(function (m) { for (var i = 0; i < m.length; i++) for (var j = 0; j < m[i].addedNodes.length; j++) scan(m[i].addedNodes[j]); })
        .observe(document.body, { childList: true, subtree: true });
    } catch (_) { }
  }
  window.PassAuraMotion = { svg: svg, mount: mount, overlay: overlay, enabled: enabled };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
