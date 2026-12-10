/* PassAura editions: Premium = all features; Plus = ad-free, no reward coins or ad-unlocks, and a 100-item limit; Free = ads + reward coins that can unlock eligible features, with a 100-item base limit.
 * Free / Plus: chosen on the first screen (no code). Premium: needs an activation code. Both come from license.js.
 * Every edition-dependent behaviour must ask PassAuraEdition.can('feature') / .limit('name')
 * instead of checking the edition name directly, so the table below is the single place to change.
 * Plain-browser / PWA builds and unlicensed dev builds behave as premium.
 */
(function () {
  'use strict';
  // true = allowed, false = locked. Numbers are limits (Infinity = unlimited).
  const TABLE = {
    premium: { ads: false, rewardedAds: false, coins: false, cookieBrowser: true, adBlocker: true, linkScanner: true, devTools: true, changeIcon: true, cloudSync: true, aiGenerator: true, vault3d: true, autofill: true, travelMode: true, maxItems: Infinity },
    plus:    { ads: false, rewardedAds: false, coins: false, cookieBrowser: false, adBlocker: false, linkScanner: false, devTools: false, changeIcon: false, cloudSync: false, aiGenerator: false, vault3d: false, autofill: true, travelMode: false, maxItems: 100 },
    free:    { ads: true,  rewardedAds: true,  coins: true,  cookieBrowser: false, adBlocker: false, linkScanner: false, devTools: false, changeIcon: false, cloudSync: false, aiGenerator: false, vault3d: false, autofill: true, travelMode: false, maxItems: 100 }
  };
  const NAMES = { premium: 'بريميوم', plus: 'بلس', free: 'مجاني' };
  function current() {
    try { const L = window.PassAuraLicense; const e = L && L.edition && L.edition(); return TABLE[e] ? e : 'premium'; } catch (_) { return 'premium'; }
  }
  function apply() {
    const e = current();
    const cl = document.documentElement.classList;
    Object.keys(TABLE).forEach(k => cl.toggle('ed-' + k, k === e));
    document.documentElement.setAttribute('data-edition', e);
    document.dispatchEvent(new CustomEvent('passaura:edition', { detail: { edition: e } }));
  }
  window.PassAuraEdition = {
    current, name: () => NAMES[current()],
    can: f => TABLE[current()][f] === true || !!(window.PassAuraCoins && window.PassAuraCoins.unlocked(f)),
    limit: f => TABLE[current()][f],
    refresh: apply,
    _table: TABLE
  };
  document.addEventListener('DOMContentLoaded', () => { apply(); setInterval(apply, 60000); });
})();
