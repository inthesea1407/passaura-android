/* PassAura referral client — for 3.12.11
 *
 * What it does
 *  - Captures an invite code from the invite link (…?ref=CODE or #ref=CODE), or from a code the user pastes.
 *  - Registers the referral ONCE, at the first real use (the first record saved into the vault),
 *    not when the app opens. A referral is therefore "downloaded + actually used".
 *  - Shows the user their own invite link and progress (Settings → Invite friends).
 *
 * Server side (already live in the PassAura Supabase project):
 *   referral_link(p_code)                       -> {status, ref, url, counted, tier1_n..tier3_days}
 *   referral_register(p_ref, p_device_id, p_event) -> {status, counted, reward}
 *
 * No secrets here: it reuses the publishable key and the rpc() helper from license.js.
 * Nothing is uploaded from the vault — only the referral code, the random per-install device id,
 * and the event name.
 */
(function () {
  'use strict';

  const K = { ref: 'pa.ref.code', done: 'pa.ref.done', tries: 'pa.ref.tries', last: 'pa.ref.last' };
  const CODE_RE = /^[A-Z0-9]{4,12}$/;

  const get = k => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (_) { } };
  const lic = () => window.PassAuraLicense;
  const bridge = () => window.PassAuraAndroid;

  function deviceId() {
    try {
      const c = lic() && lic().credentials && lic().credentials();
      if (c && c.deviceId) return c.deviceId;
    } catch (_) { }
    try { return (bridge() && bridge().licenseDeviceId && bridge().licenseDeviceId()) || ''; } catch (_) { return ''; }
  }

  function myCode() {
    try {
      const c = lic() && lic().credentials && lic().credentials();
      if (c && c.code) return c.code;
    } catch (_) { }
    return '';
  }

  function clean(v) { const s = String(v || '').trim().toUpperCase(); return CODE_RE.test(s) ? s : ''; }

  // ---------------------------------------------------------------- capture
  function captureFromUrl() {
    try {
      let href = location.href;
      try {
        const b = bridge();
        if (b && typeof b.getLaunchUrl === 'function') {
          const launch = b.getLaunchUrl();
          if (launch) href = launch;
        }
      } catch (_) { }
      const u = new URL(href);
      const q = clean(u.searchParams.get('ref'));
      const h = clean((u.hash.match(/ref[=\/:]([A-Za-z0-9]{4,12})/) || [])[1]);
      const hit = q || h;
      if (hit) { set(K.ref, hit); return hit; }
    } catch (_) { }
    return '';
  }

  function captureFromClipboard() {
    // One try per install, and only if nothing is stored yet. Some WebViews refuse the read;
    // that is fine, the user can paste the code on the Invite friends card.
    if (get(K.ref) || get(K.tries)) return;
    set(K.tries, '1');
    try {
      if (!navigator.clipboard || !navigator.clipboard.readText) return;
      navigator.clipboard.readText().then(t => { const c = clean(t); if (c) set(K.ref, c); }).catch(() => { });
    } catch (_) { }
  }

  // ---------------------------------------------------------------- register
  async function register() {
    if (get(K.done)) return;
    const ref = get(K.ref);
    if (!ref) return;
    const dev = deviceId();
    const L = lic();
    if (!dev || !L || !L.rpc) return;
    try {
      const r = await L.rpc('referral_register', { p_ref: ref, p_device_id: dev, p_event: 'first_use' });
      const st = (r && r.status) || '';
      if (['counted', 'already', 'self', 'capped', 'invalid_ref', 'inactive'].indexOf(st) >= 0) {
        set(K.done, st);
        set(K.last, JSON.stringify(r));
        if (st === 'counted' && r && r.reward === 'granted') notify('🎁 مكافأة الإحالة اتفعّلت على جهازك');
      }
    } catch (_) { /* offline: try again on the next vault save */ }
  }

  function hookFirstVaultSave() {
    const D = window.DBManager;
    if (!D || typeof D.saveRecord !== 'function' || D.__paRefHook) return false;
    const orig = D.saveRecord.bind(D);
    D.saveRecord = async function (store, data) {
      const out = await orig(store, data);
      if (store === 'vault') { try { await register(); } catch (_) { } }
      return out;
    };
    D.__paRefHook = true;
    return true;
  }

  // ---------------------------------------------------------------- UI
  function notify(msg) {
    try { if (window.PassAuraUI && window.PassAuraUI.toast) { window.PassAuraUI.toast(msg); return; } } catch (_) { }
    let t = document.getElementById('paRefToast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'paRefToast';
      t.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:#12212b;color:#fff;padding:10px 16px;border-radius:12px;font:14px system-ui;z-index:99999;max-width:86vw;text-align:center';
      document.body.appendChild(t);
    }
    t.textContent = msg; t.hidden = false;
    clearTimeout(t._h); t._h = setTimeout(() => { t.hidden = true; }, 4200);
  }

  async function refreshCard(card) {
    const out = card.querySelector('[data-pa-ref-out]');
    const code = myCode();
    if (!code) {
      out.textContent = 'رابط الدعوة بيتفعّل لما يكون على جهازك كود تفعيل (Plus أو Premium).';
      return;
    }
    try {
      const r = await lic().rpc('referral_link', { p_code: code });
      if (!r || r.status !== 'ok') { out.textContent = 'تعذر جلب رابط الدعوة دلوقتي.'; return; }
      card.dataset.url = r.url;
      out.innerHTML = '';
      const link = document.createElement('div');
      link.style.cssText = 'word-break:break-all;margin:6px 0;font-weight:600';
      link.textContent = r.url;
      const prog = document.createElement('div');
      prog.style.cssText = 'opacity:.85;margin-bottom:6px';
      prog.textContent = 'عدّيت ' + r.counted + ' — أول مكافأة عند ' + r.tier1_n + ' (' +
        planAr(r.tier1_plan) + ' ' + durAr(r.tier1_days) + ')';
      out.appendChild(link); out.appendChild(prog);
    } catch (_) { out.textContent = 'محتاج إنترنت لعرض رابط الدعوة.'; }
  }

  function planAr(p) { return p === 'premium' ? 'بريميوم' : (p === 'plus' ? 'بلس' : p); }
  function durAr(d) { return d >= 365 ? 'سنة' : (d >= 90 ? '٣ شهور' : d + ' يوم'); }

  function buildCard() {
    if (document.getElementById('paRefCard')) return;
    const host = document.querySelector('#tab-settings, [data-tab="settings"], .settings-list, #settingsList');
    if (!host) return;
    const card = document.createElement('div');
    card.id = 'paRefCard';
    card.style.cssText = 'margin:12px 0;padding:14px;border-radius:14px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08)';
    card.innerHTML =
      '<div style="font-weight:700;margin-bottom:4px">🎁 ادعُ أصحابك</div>' +
      '<div data-pa-ref-out style="font-size:13px;opacity:.9">…</div>' +
      '<div style="display:flex;gap:8px;margin-top:10px">' +
      '  <button type="button" data-pa-ref-copy style="flex:1;padding:10px;border-radius:10px;border:0;background:#1f6feb;color:#fff;font:inherit">نسخ الرابط</button>' +
      '</div>' +
      '<div style="margin-top:12px;font-size:13px;opacity:.85">عندك كود دعوة من صاحبك؟</div>' +
      '<div style="display:flex;gap:8px;margin-top:6px">' +
      '  <input data-pa-ref-in placeholder="كود الدعوة" style="flex:1;padding:10px;border-radius:10px;border:1px solid rgba(255,255,255,.15);background:transparent;color:inherit;font:inherit" />' +
      '  <button type="button" data-pa-ref-save style="padding:10px 14px;border-radius:10px;border:0;background:#2ea043;color:#fff;font:inherit">حفظ</button>' +
      '</div>';
    host.appendChild(card);

    card.querySelector('[data-pa-ref-copy]').addEventListener('click', async () => {
      const url = card.dataset.url;
      if (!url) { notify('الرابط لسه مش جاهز'); return; }
      try { await navigator.clipboard.writeText(url); notify('✅ اتنسخ'); }
      catch (_) { notify(url); }
    });
    card.querySelector('[data-pa-ref-save]').addEventListener('click', () => {
      const v = clean(card.querySelector('[data-pa-ref-in]').value);
      if (!v) { notify('الكود مش صحيح'); return; }
      set(K.ref, v); set(K.done, '');
      notify('✅ اتسجل كود الدعوة — هيتحسب مع أول حساب تحفظه');
    });
    refreshCard(card);
  }

  // ---------------------------------------------------------------- boot
  function boot() {
    captureFromUrl();
    captureFromClipboard();
    let n = 0;
    const t = setInterval(() => {
      const hooked = hookFirstVaultSave();
      buildCard();
      if ((hooked && document.getElementById('paRefCard')) || ++n > 60) clearInterval(t);
    }, 500);
  }

  window.PassAuraReferral = { register: register, me: () => get(K.ref), state: () => get(K.done), refresh: buildCard };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
