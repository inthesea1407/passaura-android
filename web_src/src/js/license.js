/* PassAura activation / license client.
 *
 *  - Editions: FREE and PLUS need no code (the user picks one on the first screen, stored in `state.choice`).
 *    PREMIUM needs an activation code. The code is registered to this device on the server.
 *  - Free coins work without a code: the device registers itself anonymously (free_register) so the server can enforce
 *    the cooldown / daily cap per device (the server records the IP + basic device info, see supabase_free_coins.sql).
 *  - A disabled code, a blocked device or an expired code switches the app to EXPORT-ONLY mode:
 *    the vault can still be opened, viewed and exported, but nothing can be added, edited, imported or deleted.
 *    (A password manager must never hold the user's own data hostage.)
 *  - The server decides, per code: max devices and offline grace days (0 = no limit after activation).
 *  - Without internet the app keeps working until the grace period ends, then asks to go online once.
 *
 * Set ENFORCED = false for builds that must not require activation (for example a buyer's own build).
 * The state is stored through the native bridge (Android Keystore). Plain-browser / PWA builds are never limited.
 */
(function () {
  'use strict';
  const ENFORCED = true;
  const SUPABASE_URL = 'https://oduuhfeqcthfkebyuyyi.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_JM2hWYIG5rC88_-vs14zfQ_O1O_PxWc';
  const MIN_RECHECK_MS = 20 * 60 * 1000;
  // Free <-> Plus can be changed once per 15 days. This is a local UX guard;
  // authoritative anti-tamper enforcement requires a server-side timestamp.
  const EDITION_SWITCH_MS = 15 * 24 * 60 * 60 * 1000;
  const REASONS = {
    not_activated: 'لم يتم تفعيل التطبيق بعد.',
    disabled: 'تم تعطيل كود التفعيل هذا.',
    expired: 'انتهت صلاحية كود التفعيل.',
    device_blocked: 'تم إيقاف هذا الجهاز من قِبل المسؤول.',
    invalid: 'كود التفعيل لم يعد صالحًا.',
    grace_expired: 'انتهت مهلة العمل بدون إنترنت. اتصل بالإنترنت لمرة واحدة للتحقق.',
    clock_changed: 'تم اكتشاف تغيير في وقت الجهاز. اتصل بالإنترنت للتحقق.',
    device_limit: 'وصل الكود للحد الأقصى من الأجهزة.',
    rate_limited: 'محاولات كثيرة. حاول لاحقًا.',
    update_required: 'يلزم تحديث التطبيق إلى الإصدار الجديد لمتابعة الإضافة والتعديل.'
  };

  let state = null;           // { code, status, graceDays, verifiedAt, lastSeen, label, maxDevices, expiresAt }
  let skipped = false;        // user chose "export only" without a code, for this session
  let lastCheckAt = 0;
  let timer = null;

  const bridge = () => window.PassAuraAndroid;
  const isNative = () => !!(bridge() && typeof bridge().licenseGetState === 'function');
  const active = () => ENFORCED && isNative();
  const $ = id => document.getElementById(id);

  // ------------------------------------------------------------ state
  function load() {
    try { const s = bridge().licenseGetState(); state = s ? JSON.parse(s) : null; } catch (_) { state = null; }
  }
  function save() {
    try { bridge().licenseSetState(JSON.stringify(state || {})); } catch (_) { }
  }
  function deviceId() { try { return bridge().licenseDeviceId() || ''; } catch (_) { return ''; } }
  function deviceName() { try { return bridge().licenseDeviceName() || 'Android'; } catch (_) { return 'Android'; } }

  // ------------------------------------------------------------ unregister this device from a Premium code it no longer uses
  // Server side: license_release (and a trigger that also drops older Premium registrations when a new code is activated).
  const REL_KEY = 'pa_lic_release_q';
  function relQueue() { try { const q = JSON.parse(localStorage.getItem(REL_KEY) || '[]'); return Array.isArray(q) ? q : []; } catch (_) { return []; } }
  function relSave(q) { try { localStorage.setItem(REL_KEY, JSON.stringify(q.slice(-5))); } catch (_) { } }
  async function releaseCode(code) {
    const c = String(code || '').trim().toUpperCase(); if (c.length < 10) return;
    try {
      const r = await rpc('license_release', { p_code: c, p_device_id: deviceId() });
      if (r && (r.status === 'released' || r.status === 'not_registered' || r.status === 'invalid_code')) { relSave(relQueue().filter(x => x !== c)); return; }
      throw new Error('retry');
    } catch (_) {                       // offline / rate limited: remember it and try again on the next check
      const q = relQueue(); if (q.indexOf(c) < 0) q.push(c); relSave(q);
    }
  }
  function flushReleases() { relQueue().forEach(c => { if (!state || state.code !== c) releaseCode(c); }); }

  function effective() {
    if (window.PassAuraUpdates && window.PassAuraUpdates.isRequired()) return { mode: 'export_only', status: 'update_required' };
    if (!active()) return { mode: 'full', status: 'ok' };
    if (!state || !state.code) return { mode: 'full', status: 'ok' };          // Free / Plus: no code needed
    if (state.status && state.status !== 'ok') return { mode: 'export_only', status: state.status };
    const grace = Number(state.graceDays || 0);
    if (grace > 0) {
      const now = Date.now();
      if (now < Number(state.lastSeen || 0) - 5 * 60 * 1000) return { mode: 'export_only', status: 'clock_changed' };
      if (now - Number(state.verifiedAt || 0) > grace * 86400000) return { mode: 'export_only', status: 'grace_expired' };
    }
    return { mode: 'full', status: 'ok' };
  }

  // ------------------------------------------------------------ network
  async function rpc(name, body) {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 12000);
    try {
      const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/' + name, {
        method: 'POST',
        headers: Object.assign({ 'Content-Type': 'application/json', apikey: SUPABASE_KEY }, SUPABASE_KEY.startsWith('eyJ') ? { Authorization: 'Bearer ' + SUPABASE_KEY } : {}),
        body: JSON.stringify(body),
        signal: ctl.signal
      });
      if (!res.ok) throw new Error('http ' + res.status);
      return await res.json();
    } finally { clearTimeout(to); }
  }

  function apply(r) {
    state = state || {};
    state.status = r.status;
    state.graceDays = Number(r.offline_grace_days || 0);
    state.maxDevices = r.max_devices;
    state.expiresAt = r.expires_at || null;
    const em = /^\[ed:(premium|plus|free)\]\s*/.exec(r.label || '');
    state.edition = em ? em[1] : 'premium';      // untagged (older) codes are premium
    state.label = String(r.label || '').replace(/^\[ed:(premium|plus|free)\]\s*/, '');
    state.verifiedAt = Date.now();
    state.lastSeen = Date.now();
    save();
    render();
  }

  async function verify(force) {
    if (!active() || !state || !state.code) return;
    if (!force && Date.now() - lastCheckAt < MIN_RECHECK_MS) return;
    lastCheckAt = Date.now();
    try {
      let r = await rpc('license_check', { p_code: state.code, p_device_id: deviceId() });
      if (r && r.status === 'unregistered') {
        // the admin removed this device (or reset it): try to take a free slot again
        r = await rpc('license_activate', { p_code: state.code, p_device_id: deviceId(), p_device_name: deviceName() });
      }
      if (r && r.status) apply(r);
      flushReleases();
    } catch (_) {
      /* offline: effective() keeps working until the grace period ends */
      if (state) { state.lastSeen = Math.max(Number(state.lastSeen || 0), Date.now()); save(); }
      render();
    }
  }

  async function activate(code) {
    const clean = String(code || '').trim().toUpperCase();
    if (clean.length < 10) return { ok: false, status: 'invalid' };
    try {
      const r = await rpc('license_activate', { p_code: clean, p_device_id: deviceId(), p_device_name: deviceName() });
      if (r && r.status === 'ok') {
        const prevCode = state && state.code;
        state = { code: clean };
        apply(r);
        if (prevCode && prevCode !== clean) releaseCode(prevCode);      // switching to a DIFFERENT code frees this device on the old one (same code again: nothing changes)
        return { ok: true, status: 'ok' };
      }
      return { ok: false, status: (r && r.status) || 'invalid' };
    } catch (_) {
      return { ok: false, status: 'network' };
    }
  }

  // ------------------------------------------------------------ UI
  function toast(msg) {
    let t = $('licenseToast');
    if (!t) {
      t = document.createElement('div'); t.id = 'licenseToast'; t.className = 'license-toast';
      document.body.appendChild(t);
    }
    t.textContent = msg; t.classList.add('show');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 4200);
  }

  function render() {
    const eff = effective();
    document.body.classList.toggle('license-limited', eff.mode !== 'full');
    renderInfo();
    const banner = $('licenseBanner');
    if (banner) {
      banner.hidden = eff.mode === 'full';
      const txt = $('licenseBannerText');
      if (txt) txt.textContent = 'وضع التصدير فقط — ' + (REASONS[eff.status] || 'التطبيق غير مفعّل.');
    }
  }

  function showGate(msg, info) {
    const g = $('licenseGate'); if (!g) return;
    g.hidden = false;
    const m = $('licenseMsg'); if (m) { m.textContent = msg || info || ''; m.className = 'license-msg' + (msg ? ' err' : ''); }
    const skip = $('licenseSkipBtn'); if (skip) skip.hidden = !!(state && state.code && effective().mode === 'full');
    setTimeout(() => { const i = $('licenseCodeInput'); if (i) i.focus(); }, 80);
  }
  function hideGate() { const g = $('licenseGate'); if (g) g.hidden = true; }

  async function onActivateClick() {
    const input = $('licenseCodeInput'), btn = $('licenseActivateBtn'), msg = $('licenseMsg');
    if (!input || !btn) return;
    btn.disabled = true; btn.textContent = '⏳ جارٍ التحقق…';
    const r = await activate(input.value);
    btn.disabled = false; btn.textContent = 'تفعيل';
    if (r.ok) {
      input.value = ''; hideGate(); skipped = false; render();
      toast('✅ تم تفعيل التطبيق على هذا الجهاز');
    } else if (msg) {
      msg.className = 'license-msg err';
      msg.textContent = r.status === 'network' ? 'تعذر الاتصال بالخادم. تأكد من الإنترنت ثم حاول مرة أخرى.'
        : (r.status === 'invalid' ? 'الكود غير صحيح. تأكد من كتابته كما وصلك.' : (REASONS[r.status] || 'تعذر التفعيل.'));
    }
  }

  function renderInfo() {
    const t = $('licenseInfoText'); if (!t) return;
    if (!isNative()) { t.textContent = 'الترخيص يُطبَّق داخل تطبيق أندرويد.'; return; }
    const e = effective();
    const lines = [e.mode === 'full' ? (state && state.code ? '✅ التطبيق مفعّل' : '✅ النسخة تعمل بدون كود') : '⚠️ وضع التصدير فقط — ' + (REASONS[e.status] || 'غير مفعّل')];
    { const ed = (state && state.code) ? state.edition : ((state && state.choice) || ''); if (ed) lines.push('النسخة: ' + ({ premium: 'بريميوم', plus: 'بلس', free: 'مجاني' }[ed] || ed)); }
    if (state && state.label) lines.push('الاسم: ' + state.label);
    if (state && state.expiresAt) lines.push('ينتهي في: ' + new Date(state.expiresAt).toLocaleDateString('ar-EG'));
    if (state && state.maxDevices) lines.push('عدد الأجهزة المسموح بها: ' + state.maxDevices);
    lines.push('رقم هذا الجهاز: ' + (deviceId() || '—'));
    t.textContent = lines.join('\n'); t.style.whiteSpace = 'pre-line';
  }
  function initInfoCard() {
    $('licenseCopyDeviceBtn')?.addEventListener('click', async () => {
      const id = deviceId(); if (!id) return;
      try { await navigator.clipboard.writeText(id); toast('✅ تم نسخ رقم الجهاز'); }
      catch (_) { const ta = document.createElement('textarea'); ta.value = id; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); toast('✅ تم نسخ رقم الجهاز'); } catch (e) { toast(id); } ta.remove(); }
    });
    $('licenseChangeBtn')?.addEventListener('click', () => showGate('', 'ملاحظة: عند تفعيل كود جديد يُفكّ ارتباط هذا الجهاز بالكود الحالي في السيرفر، ويمكنك إدخاله لاحقًا على هذا الجهاز أو غيره (ضمن عدد الأجهزة المسموح).'));
    renderInfo();
  }

  function init() {
    initInfoCard();
    if (!active()) return;
    load();
    $('licenseActivateBtn')?.addEventListener('click', onActivateClick);
    $('licenseCodeInput')?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); onActivateClick(); } });
    $('licenseSkipBtn')?.addEventListener('click', () => { hideGate(); if (needsChoice()) { try { window.PassAuraPicker && window.PassAuraPicker.open(); } catch (_) { } } render(); });
    $('licenseBannerBtn')?.addEventListener('click', () => showGate(''));
    render();
    flushReleases();
    if (state && state.code) verify(true);
    timer = setInterval(() => { if (state) { const now = Date.now(); state.lastSeen = Math.max(Number(state.lastSeen || 0), now); if (state.choice) state.choiceMaxSeenAt = Math.max(Number(state.choiceMaxSeenAt || 0), now); save(); } render(); verify(false); }, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { render(); verify(false); } });
  }

  // ------------------------------------------------------------ edition choice (Free / Plus without a code)
  function needsChoice() { return active() && !(state && (state.code || state.choice)); }
  function choiceSwitchStatus(nextChoice) {
    if (nextChoice !== 'free' && nextChoice !== 'plus') return { allowed: false, remainingMs: 0, reason: 'invalid' };
    const previous = state && state.choice;
    // First selection and transitions from/to Premium are not Free/Plus switches.
    if (!previous || previous === nextChoice || (previous !== 'free' && previous !== 'plus'))
      return { allowed: true, remainingMs: 0 };
    const now = Date.now();
    const last = Number(state.choiceChangedAt || 0);
    const maxSeen = Number(state.choiceMaxSeenAt || 0);
    if (maxSeen && now < maxSeen - 5 * 60 * 1000)
      return { allowed: false, remainingMs: EDITION_SWITCH_MS, reason: 'clock_changed' };
    if (state) { state.choiceMaxSeenAt = Math.max(maxSeen, now); save(); }
    const remainingMs = Math.max(0, EDITION_SWITCH_MS - (now - last));
    return { allowed: remainingMs === 0, remainingMs: remainingMs, reason: remainingMs ? 'cooldown' : '' };
  }
  function setChoice(c) {
    if (c !== 'free' && c !== 'plus') return false;
    const check = choiceSwitchStatus(c);
    if (!check.allowed) return false;
    const now = Date.now();
    state = state || {};
    const previous = state.choice;
    if (previous && previous !== c && (previous === 'free' || previous === 'plus'))
      state.choiceChangedAt = now;
    else if (!state.choiceChangedAt)
      state.choiceChangedAt = now;
    state.choiceMaxSeenAt = Math.max(Number(state.choiceMaxSeenAt || 0), now);
    state.choice = c;
    // Going back to Free/Plus only clears the LOCAL code. The device stays registered on the server (its key stays reserved for it),
    // so entering the same code again later costs nothing: one key is used at the first activation only.
    delete state.code; delete state.edition; delete state.status; delete state.graceDays;
    delete state.verifiedAt; delete state.lastSeen; delete state.label; delete state.maxDevices; delete state.expiresAt;
    save(); render();
    try { window.PassAuraEdition && window.PassAuraEdition.refresh(); } catch (_) { }
    return true;
  }
  function choiceSwitchInfo() {
    const s = state || {};
    return { choice: s.choice || '', lastChangedAt: Number(s.choiceChangedAt || 0),
      nextChangeAt: Number(s.choiceChangedAt || 0) + EDITION_SWITCH_MS,
      remainingMs: Math.max(0, EDITION_SWITCH_MS - (Date.now() - Number(s.choiceChangedAt || 0))) };
  }
  function deviceInfo() {
    const ua = navigator.userAgent || '';
    const am = /Android\s([\d.]+)/.exec(ua);
    let app = ''; try { const v = JSON.parse(bridge().getAppVersion() || '{}'); app = v.versionName || ''; } catch (_) { }
    let tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (_) { }
    return { model: deviceName(), android: am ? am[1] : '', app, lang: navigator.language || '', tz, screen: (screen.width || 0) + 'x' + (screen.height || 0) };
  }
  let freeOk = false, freeBusy = null;
  // Anonymous Free device (no code). Returns { status } ; 'ok' once the server knows this device.
  async function registerFree() {
    if (freeOk) return { status: 'ok' };
    if (freeBusy) return freeBusy;
    const id = deviceId(); if (!id || id.length < 16) return { status: 'invalid' };
    freeBusy = (async () => {
      try {
        const r = await rpc('free_register', { p_device_id: id, p_device_info: deviceInfo() });
        if (r && r.status === 'ok') freeOk = true;
        return r || { status: 'network' };
      } catch (_) { return { status: 'network' }; } finally { freeBusy = null; }
    })();
    return freeBusy;
  }
  function freeCredentials() { const id = deviceId(); return (active() && id) ? { code: 'FREE-' + id, deviceId: id } : null; }

  window.PassAuraLicense = {
    needsChoice, setChoice, choiceSwitchStatus, choiceSwitchInfo, registerFree, freeCredentials,
    choice() { return (state && state.choice) || ''; },
    hasCode() { return !!(active() && state && state.code); },
    isNative: active,
    edition() {
      if (!active()) return 'premium';                       // browser / PWA builds are never limited
      if (state && state.code) return state.edition || 'premium';
      return (state && state.choice) || 'free';             // no choice yet: the most limited edition until the picker is answered
    },
    blocks() { return effective().mode !== 'full'; },
    status() { return effective(); },
    notifyBlocked() {
      const e = effective();
      toast('وضع التصدير فقط: ' + (REASONS[e.status] || 'التطبيق غير مفعّل.'));
      if (e.status === 'not_activated') showGate('');
      return false;
    },
    openGate() { showGate(''); },
    refresh: render,
    credentials() { return (active() && state && state.code) ? { code: state.code, deviceId: deviceId() } : null; },
    rpc,
    deviceId,
    verifyNow() { return verify(true); },
    _test: { effective, activate, load: () => state }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
