/* PassAura ads (Free edition only): paces the interstitial ads.
 * - Rewarded ads (coins) live in coins.js. This file only decides when an interstitial may appear.
 * - Rule: one interstitial every 6 tab changes, never more than one per 2.5 minutes, never in the first 2.5 minutes.
 *   Tab changes happen only while the vault is unlocked, so an ad never covers the lock screen, a password field,
 *   Autofill or the Save-login prompt.
 * - Plus / Premium never start the ads SDK (adsInit is only called from here, and only for Free).
 */
(function () {
  'use strict';
  var EVERY = 6, MIN_GAP_MS = 150000;
  var count = 0, lastShown = Date.now(), started = false;

  function bridge() { return window.PassAuraAndroid; }
  function isFree() {
    var E = window.PassAuraEdition, L = window.PassAuraLicense;
    return !!(E && E.current() === 'free' && L && L.isNative && L.isNative() && !L.needsChoice());
  }
  // banner pinned at the top: shown for the Free edition only, removed when the edition changes
  function syncBanner() {
    var b = bridge();
    if (b && typeof b.setBannerVisible === 'function') { try { b.setBannerVisible(isFree()); } catch (_) { } }
  }
  function start() {
    if (!isFree()) { syncBanner(); return; }
    if (!started) {
      var b = bridge();
      if (b && typeof b.adsInit === 'function') { try { b.adsInit(); started = true; } catch (_) { } }
    }
    syncBanner();
  }
  function tick() {
    if (!isFree()) return;
    start();
    count++;
    if (count >= EVERY && Date.now() - lastShown >= MIN_GAP_MS) {
      var b = bridge();
      if (b && typeof b.showInterstitialAd === 'function') {
        count = 0; lastShown = Date.now();
        try { b.showInterstitialAd(); } catch (_) { }
      }
    }
  }
  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('.nav-tab') : null;
    if (t) tick();
  }, true);
  document.addEventListener('passaura:edition', start);
  document.addEventListener('DOMContentLoaded', function () { setTimeout(start, 2500); });
  window.PassAuraAds = { start: start, tick: tick, syncBanner: syncBanner };
})();
