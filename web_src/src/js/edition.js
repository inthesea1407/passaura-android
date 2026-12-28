/* PassAura editions. Premium = every feature. Plus = cookie browser, developer tools, launcher icon, 50 link checks a
 * month, 100 items. Free = the basics, 2 link checks a day, 100 items. There are no ads and no coins in any edition:
 * nothing is unlocked by watching an ad any more.
 * Free: no code. Plus and Premium: both need an activation code (3.12.3), read by license.js.
 * Every edition-dependent behaviour must ask PassAuraEdition.can('feature') / .limit('name')
 * instead of checking the edition name directly, so the table below is the single place to change.
 * Plain-browser / PWA builds and unlicensed dev builds behave as premium.
 */
(function () {
  'use strict';
  // true = allowed, false = locked. Numbers are limits (Infinity = unlimited).
  const TABLE = {
    premium: { cookieBrowser: true, adBlocker: true, linkScanner: true, breachScan: true, devTools: true, changeIcon: true, cloudSync: true, aiGenerator: true, vault3d: true, autofill: true, travelMode: true, shareLink: true, maxItems: Infinity },
    plus:    { cookieBrowser: true, adBlocker: true, linkScanner: true, breachScan: true, devTools: true, changeIcon: true, cloudSync: false, aiGenerator: false, vault3d: false, autofill: true, travelMode: false, shareLink: true, maxItems: 100 },
    free:    { cookieBrowser: false, adBlocker: false, linkScanner: true, breachScan: false, devTools: false, changeIcon: false, cloudSync: false, aiGenerator: false, vault3d: false, autofill: true, travelMode: false, shareLink: false, maxItems: 100 }
  };
  // Link-check allowance (the on-device link checker): a fixed number per edition, never coins.
  const LINKS = { premium: { n: Infinity, unit: '' }, plus: { n: 50, unit: 'month' }, free: { n: 2, unit: 'day' } };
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
    can: f => TABLE[current()][f] === true,
    limit: f => TABLE[current()][f],
    links: () => LINKS[current()] || LINKS.free,
    refresh: apply,
    _table: TABLE
  };
  document.addEventListener('DOMContentLoaded', () => { apply(); setInterval(apply, 60000); });
})();
