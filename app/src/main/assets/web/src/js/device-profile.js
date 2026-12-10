/* PassAura — adaptive performance.
 * Picks a UI tier (low / mid / high) from the device's resources and sets
 * <html data-perf="...">. CSS and liquid-glass.js scale their effects from it.
 * Touches no vault data and does NOT change any encryption parameter.
 */
(function () {
  'use strict';
  var root = document.documentElement;
  var KEY = 'passaura_perf_tier';
  var ORDER = ['low', 'mid', 'high'];
  var current = 'mid';

  function stored() {
    try { var v = localStorage.getItem(KEY); return ORDER.indexOf(v) >= 0 ? v : null; } catch (_) { return null; }
  }
  function save(v) { try { localStorage.setItem(KEY, v); } catch (_) {} }

  function detect() {
    var mem = navigator.deviceMemory;                     // GB; often undefined in WebView
    var cores = navigator.hardwareConcurrency || 6;
    var conn = navigator.connection || {};
    var reduced = false;
    try { reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (_) {}
    if (reduced || conn.saveData || (mem && mem <= 2) || cores <= 4) return 'low';
    if ((mem && mem <= 4) || cores <= 6) return 'mid';
    return 'high';
  }

  function lower(a, b) { return ORDER.indexOf(a) <= ORDER.indexOf(b) ? a : b; }

  function apply(tier) {
    current = tier;
    root.setAttribute('data-perf', tier);
    try { window.dispatchEvent(new CustomEvent('passaura-perf', { detail: { tier: tier } })); } catch (_) {}
  }

  var start = detect();
  var saved = stored();
  apply(saved ? lower(start, saved) : start);

  // Runtime check: if the main thread is repeatedly blocked right after launch,
  // step down one tier and remember it for next time.
  try {
    if (window.PerformanceObserver && PerformanceObserver.supportedEntryTypes &&
        PerformanceObserver.supportedEntryTypes.indexOf('longtask') >= 0) {
      var blocked = 0;
      var obs = new PerformanceObserver(function (list) {
        list.getEntries().forEach(function (e) { blocked += e.duration; });
        if (blocked > 1500 && current !== 'low') {
          var next = ORDER[Math.max(0, ORDER.indexOf(current) - 1)];
          save(next);
          apply(next);
          blocked = 0;
        }
      });
      obs.observe({ entryTypes: ['longtask'] });
      setTimeout(function () { try { obs.disconnect(); } catch (_) {} }, 10000);
    }
  } catch (_) {}

  window.PassAuraPerf = {
    tier: function () { return current; },
    set: function (t) { if (ORDER.indexOf(t) >= 0) { save(t); apply(t); } }
  };
})();
