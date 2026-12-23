/* Link-check allowance per edition. Free = 2 a day, Plus = 50 a month, Premium = unlimited.
 * Counted on the device (the checker itself runs on the device, so there is no server counter and no coins).
 * The allowance comes from PassAuraEdition.links(); this file only counts and renders it.
 */
(function () {
  'use strict';
  const KEY = 'pa_link_quota_v1';
  const en = () => !!(window.PassAuraI18n && window.PassAuraI18n.current === 'en');
  const T = (ar, e) => (en() ? e : ar);
  function conf() { try { const c = window.PassAuraEdition.links(); return c && typeof c.n === 'number' ? c : { n: Infinity, unit: '' }; } catch (_) { return { n: Infinity, unit: '' }; } }
  function startOf(unit) {
    const d = new Date();
    if (unit === 'month') return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }
  function read() { try { const o = JSON.parse(localStorage.getItem(KEY) || 'null'); return o && typeof o === 'object' ? o : {}; } catch (_) { return {}; } }
  function write(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (_) { } }
  function used() {
    const c = conf(); if (!isFinite(c.n)) return 0;
    const o = read(); return Number(o.start) === startOf(c.unit) ? (Number(o.used) || 0) : 0;
  }
  function left() { const c = conf(); return isFinite(c.n) ? Math.max(0, c.n - used()) : Infinity; }
  /** Takes one check from the allowance: { ok, left, n, unit } */
  function take() {
    const c = conf(), l = left();
    if (l <= 0) { render(); return { ok: false, left: 0, n: c.n, unit: c.unit }; }
    if (isFinite(c.n)) write({ start: startOf(c.unit), used: used() + 1 });
    render();
    return { ok: true, left: isFinite(c.n) ? Math.max(0, l - 1) : Infinity, n: c.n, unit: c.unit };
  }
  function text() {
    const c = conf(), l = left();
    if (!isFinite(c.n)) return T('فحص الروابط: غير محدود', 'Link checks: unlimited');
    return T('فحص الروابط: باقي ' + l + ' من ' + c.n + (c.unit === 'month' ? ' هذا الشهر' : ' اليوم'),
             'Link checks: ' + l + ' of ' + c.n + ' left ' + (c.unit === 'month' ? 'this month' : 'today'));
  }
  function render() { const n = document.getElementById('linkQuotaNote'); if (n) n.textContent = text(); }
  window.PassAuraLinkQuota = { take, left, used, text, render };
  document.addEventListener('DOMContentLoaded', render);
  document.addEventListener('passaura:edition', render);
  document.addEventListener('passaura:langchange', render);
})();
