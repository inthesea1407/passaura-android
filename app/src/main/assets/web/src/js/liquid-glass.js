/* PassAura Liquid Glass — web-safe approximation of iOS-style glass.
 * Uses backdrop sampling, specular highlights, pointer parallax and press physics.
 * It does not reproduce Apple's private rendering engine.
 * Scales itself to the device tier set by device-profile.js (data-perf).
 */
(function () {
  'use strict';

  const SELECTORS = [
    '.premium-bottom-nav',
    '.premium-search-shell',
    '.premium-panel',
    '.home-score-card',
    '.quick-action-card',
    '.premium-icon-btn',
    '.premium-mode-btn',
    '.premium-lang-btn',
    '.security-orb',
    '.generator-feature-card',
    '.privacy-grid > div',
    '.security-overview',
    '.security-alerts',
    '.account-item',
    '.account-modal',
    '.modal-content',
    '.primary-btn',
    '.secondary-btn',
    '.text-action'
  ];
  const SELECTOR_ALL = SELECTORS.join(',');

  const tier = () => document.documentElement.getAttribute('data-perf') || 'mid';
  const isLow = () => tier() === 'low';
  const fancy = () => tier() === 'high';   // pointer parallax only on strong devices

  function decorate(root = document) {
    if (isLow()) return;
    root.querySelectorAll(SELECTOR_ALL).forEach(el => {
      if (el.hasAttribute('data-liquid-glass')) return;
      el.classList.add('liquid-glass');
      el.setAttribute('data-liquid-glass', '');
    });
  }

  function updatePointer(el, x, y) {
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = Math.max(0, Math.min(100, ((x - rect.left) / rect.width) * 100));
    const py = Math.max(0, Math.min(100, ((y - rect.top) / rect.height) * 100));
    el.style.setProperty('--glass-x', px.toFixed(1) + '%');
    el.style.setProperty('--glass-y', py.toFixed(1) + '%');
    el.style.setProperty('--glass-angle', `${((px - 50) * 0.035).toFixed(2)}deg`);
  }

  function installInteraction() {
    let queued = null;
    const move = (event) => {
      if (!fancy()) return;
      queued = event;
      if (move.raf) return;
      move.raf = requestAnimationFrame(() => {
        move.raf = 0;
        const e = queued; queued = null;
        const target = e && e.target.closest?.('.liquid-glass');
        if (target) updatePointer(target, e.clientX, e.clientY);
      });
    };
    document.addEventListener('pointermove', move, { passive: true });

    document.addEventListener('pointerdown', event => {
      if (isLow()) return;
      const target = event.target.closest?.('.liquid-glass');
      if (!target) return;
      target.classList.add('liquid-glass-pressed');
    }, { passive: true });

    const release = () => {
      document.querySelectorAll('.liquid-glass-pressed').forEach(el => el.classList.remove('liquid-glass-pressed'));
    };
    document.addEventListener('pointerup', release, { passive: true });
    document.addEventListener('pointercancel', release, { passive: true });
  }

  function observeDynamicContent() {
    let timer = 0;
    const observer = new MutationObserver(mutations => {
      if (isLow()) return;
      for (const mutation of mutations) {
        if (mutation.addedNodes && mutation.addedNodes.length) {
          // Batch bursts of DOM changes (e.g. rendering a long account list) into one pass.
          clearTimeout(timer);
          timer = setTimeout(() => decorate(document), 180);
          break;
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function init() {
    decorate(document);
    installInteraction();
    observeDynamicContent();
    if (!isLow()) document.documentElement.classList.add('passaura-liquid-glass');
    window.addEventListener('passaura-perf', () => {
      if (isLow()) document.documentElement.classList.remove('passaura-liquid-glass');
      else { document.documentElement.classList.add('passaura-liquid-glass'); decorate(document); }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
