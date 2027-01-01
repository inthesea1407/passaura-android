/* PassAura free-device messages — for 3.12.13
 *
 * Why: notification messages (notif_poll) are tied to an activation code, so a device running
 * Free never received anything from the team. This file gives Free devices the same channel:
 *   device_register(device_id, app_version)  -> once per install/version
 *   device_poll(device_id, after, limit)     -> rows {id, title, body, created_at}
 *
 * Delivered messages are merged into the SAME local store the notification centre already reads
 * ('pa.notif.server'), so they show up in the in-app notification list, and a small toast shows
 * the newest one immediately.
 *
 * Only for devices without an activation code — a coded device already gets notif_poll and would
 * otherwise see every message twice.
 */
(function () {
  'use strict';

  const K = { reg: 'pa.dev.reg', last: 'pa.dev.last' };
  const SERVER_KEY = 'pa.notif.server';
  const MAX_ITEMS = 50;

  const get = k => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (_) { } };
  const lic = () => window.PassAuraLicense;
  const bridge = () => window.PassAuraAndroid;

  function creds() {
    try { const c = lic() && lic().credentials && lic().credentials(); if (c) return c; } catch (_) { }
    return null;
  }

  function deviceId() {
    const c = creds();
    if (c && c.deviceId) return c.deviceId;
    try { return (bridge() && bridge().licenseDeviceId && bridge().licenseDeviceId()) || ''; } catch (_) { return ''; }
  }

  function isFree() {
    const c = creds();
    return !(c && c.code);
  }

  function appVersion() {
    try { if (bridge() && bridge().appVersion) return String(bridge().appVersion()); } catch (_) { }
    return '';
  }

  function serverItems() {
    try { const v = JSON.parse(get(SERVER_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (_) { return []; }
  }

  function toast(msg) {
    let t = document.getElementById('paDevToast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'paDevToast';
      t.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:#12212b;color:#fff;padding:10px 16px;border-radius:12px;font:14px system-ui;z-index:99999;max-width:86vw;text-align:center';
      document.body.appendChild(t);
    }
    t.textContent = msg; t.hidden = false;
    clearTimeout(t._h); t._h = setTimeout(() => { t.hidden = true; }, 6000);
  }

  async function register() {
    if (!isFree()) return;
    const dev = deviceId();
    const L = lic();
    if (!dev || !L || !L.rpc) return;
    const stamp = dev + '|' + appVersion();
    if (get(K.reg) === stamp) return;
    try {
      const r = await L.rpc('device_register', { p_device_id: dev, p_app_version: appVersion() });
      if (r && r.status === 'ok') set(K.reg, stamp);
    } catch (_) { /* offline: retried on the next launch */ }
  }

  async function poll() {
    if (!isFree()) return;
    const dev = deviceId();
    const L = lic();
    if (!dev || !L || !L.rpc) return;
    let rows;
    try {
      rows = await L.rpc('device_poll', { p_device_id: dev, p_after: get(K.last), p_limit: 20 });
    } catch (_) { return; }
    if (!Array.isArray(rows) || !rows.length) return;

    const items = serverItems();
    let newest = null, max = get(K.last);
    for (const r of rows) {
      if (!r || !r.id) continue;
      const id = 'dev:' + r.id;
      if (!items.some(x => x && x.id === id)) {
        items.unshift({ id: id, title: String(r.title || '').slice(0, 120), body: String(r.body || '').slice(0, 1000), created: r.created_at });
        newest = newest || r;
      }
      if (!max || String(r.created_at) > String(max)) max = r.created_at;
    }
    set(SERVER_KEY, JSON.stringify(items.slice(0, MAX_ITEMS)));
    if (max) set(K.last, max);
    if (newest) toast(String(newest.title || 'رسالة جديدة'));
  }

  function boot() {
    register();
    poll();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  }

  window.PassAuraDevice = { register: register, poll: poll };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
