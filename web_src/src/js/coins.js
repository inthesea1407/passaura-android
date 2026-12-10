/* PassAura coins (Free edition only).
 * - Earn with rewarded ads (+5 per ad), spend to unlock a feature, or request coins from the admin.
 * - No activation code is needed: the device registers itself anonymously (license.js -> free_register). The server keeps the
 *   authoritative balance, cooldown (60 s), daily cap (20 ads) and prices (supabase_coins.sql + supabase_free_coins.sql).
 * - The last known balance / unlocks / cooldown are cached on the phone so the UI works offline; the server always wins.
 * - UI: the coin chip at the top right of the home screen opens the coin sheet; the Settings > Coins card shows the same data.
 * - Rewarded ads: native Google Mobile Ads through PassAuraAndroid.showRewardedAd(); in a plain browser a labelled TEST overlay is used.
 */
(function () {
  'use strict';
  const CACHE_KEY = 'pa_coins_cache_v1';
  const COOLDOWN_MS = 60 * 1000;
  const en = () => !!(window.PassAuraI18n && window.PassAuraI18n.current === 'en');
  const T = (ar, e) => (en() ? e : ar);

  const FEATURES = {
    cookieBrowser: ['🍪', 'متصفح الكوكيز', 'Cookie browser', 50, 24],
    linkScanner: ['🔗', 'فحص الروابط', 'Link scanner', 30, 24],
    devTools: ['🛠️', 'أدوات المطورين', 'Developer tools', 50, 24],
    changeIcon: ['🎨', 'تغيير الأيقونة (10 إعلانات)', 'Change icon (10 ads)', 50, 0]   // 0 = permanent
  };
  const MSG = {
    cooldown: r => T('انتظر ' + (r.wait || 0) + ' ثانية قبل الإعلان التالي.', 'Wait ' + (r.wait || 0) + ' s before the next ad.'),
    daily_cap: () => T('وصلت للحد اليومي من الإعلانات المكافأة. عُد غدًا.', 'You reached today\'s reward limit. Come back tomorrow.'),
    insufficient: () => T('رصيد العملات غير كافٍ. شاهد إعلانًا لتربح المزيد.', 'Not enough coins. Watch an ad to earn more.'),
    not_free: () => T('العملات متاحة للنسخة المجانية فقط.', 'Coins are for the Free edition only.'),
    too_many_pending: () => T('لديك 3 طلبات قيد المراجعة بالفعل.', 'You already have 3 pending requests.'),
    bad_amount: () => T('أدخل عددًا صحيحًا من العملات.', 'Enter a valid number of coins.'),
    ip_limit: () => T('تم الوصول للحد المسموح من الأجهزة على هذه الشبكة اليوم. حاول لاحقًا.', 'Too many devices registered from this network today. Try later.'),
    network: () => T('تعذر الاتصال بالإنترنت.', 'Could not reach the internet.')
  };
  const AD_WHY = {
    not_ready: () => T('تعذر تحميل الإعلان الآن. حاول بعد قليل.', 'The ad could not be loaded right now. Try again shortly.'),
    sdk_missing: () => T('خدمة الإعلانات غير جاهزة في هذا البناء.', 'The ads service is not available in this build.'),
    closed: () => T('لم يكتمل الإعلان فلم تُضَف عملات.', 'The ad was not completed, so no coins were added.'),
    show_failed: () => T('تعذر عرض الإعلان. حاول مرة أخرى.', 'The ad could not be shown. Try again.'),
    busy: () => T('إعلان قيد العرض بالفعل.', 'An ad is already showing.')
  };
  // AdMob error codes -> plain advice (the raw "code: message" is always appended so the real reason is visible)
  function adHint(detail) {
    const code = parseInt(detail, 10);
    if (code === 3) return T(' — لا يوجد إعلان متاح (No fill): وحدات الإعلان الجديدة أو التطبيق غير المنشور قد يتأخر عرض الإعلانات فيه ساعات.', ' — No fill: new ad units or an unpublished app can take hours to start serving.');
    if (code === 2) return T(' — قد يكون السبب انقطاع الشبكة أو VPN أو DNS خاص أو مانع إعلانات. عطّل مانع الإعلانات وجرّب مجددًا.', ' — This may be caused by a network issue, VPN, Private DNS, or ad blocker. Disable ad blocking and try again.');
    if (code === 0) return T(' — خطأ داخلي من AdMob. تأكد من معرّفات الإعلان ومن ربط التطبيق في حساب AdMob.', ' — Internal AdMob error. Check the ad unit IDs and the app link in AdMob.');
    if (code === 1) return T(' — طلب غير صالح: تأكد من معرّفات وحدات الإعلان.', ' — Invalid request: check the ad unit IDs.');
    return '';
  }

  let st = { balance: 0, unlocks: {}, cooldownUntil: 0, capDay: '', earnedThisSession: 0 };
  let busy = false, tick = null;
  const $ = id => document.getElementById(id);
  const L = () => window.PassAuraLicense;
  const isFree = () => !!(window.PassAuraEdition && window.PassAuraEdition.current() === 'free');
  const today = () => new Date().toISOString().slice(0, 10);          // the server's day is UTC

  function loadCache() {
    try { const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); if (c && typeof c === 'object') { st.balance = Number(c.balance) || 0; st.unlocks = c.unlocks || {}; st.cooldownUntil = Number(c.cooldownUntil) || 0; st.capDay = c.capDay || ''; } } catch (_) { }
  }
  function saveCache() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ balance: st.balance, unlocks: st.unlocks, cooldownUntil: st.cooldownUntil, capDay: st.capDay })); } catch (_) { }
  }
  const say = t => { ['coinsMsg', 'coinSheetMsg'].forEach(id => { const m = $(id); if (m) m.textContent = t || ''; }); };

  // Identity: an activation code when there is one (old Free codes), otherwise the anonymous device.
  async function call(name, extra) {
    const lic = L(); if (!lic) return { status: 'not_free' };
    let c = lic.hasCode && lic.hasCode() ? lic.credentials() : null;
    if (!c) {
      c = lic.freeCredentials && lic.freeCredentials();
      if (!c) return { status: 'not_free' };
      const reg = await lic.registerFree();
      if (!reg || reg.status !== 'ok') return { status: (reg && reg.status === 'ip_limit') ? 'ip_limit' : 'network' };
    }
    try { return await lic.rpc(name, Object.assign({ p_code: c.code, p_device_id: c.deviceId }, extra || {})); }
    catch (_) { return { status: 'network' }; }
  }
  function apply(r) {
    if (r && (r.status === 'ok' || r.balance !== undefined)) {
      if (r.balance !== undefined) st.balance = Number(r.balance);
      if (r.unlocks) st.unlocks = r.unlocks;
      saveCache();
    }
    render();
  }
  function explain(r) { const f = MSG[r.status]; return f ? f(r) : (r.status === 'ok' ? '' : T('حدث خطأ: ', 'Error: ') + r.status); }
  function unlocked(f) { const u = st.unlocks && st.unlocks[f]; return !!u && new Date(u).getTime() > Date.now(); }

  // ---------------------------------------------------------------- UI
  function cooldownLeft() { return Math.max(0, Math.ceil((st.cooldownUntil - Date.now()) / 1000)); }
  function capped() { return st.capDay === today(); }
  function adLabel() {
    if (busy) return T('⏳ جارٍ تحميل الإعلان…', '⏳ Loading the ad…');
    if (capped()) return T('🚫 وصلت للحد اليومي', '🚫 Daily limit reached');
    const w = cooldownLeft();
    if (w > 0) return T('⏳ إعلان آخر بعد ' + w + ' ث', '⏳ Next ad in ' + w + ' s');
    return st.earnedThisSession > 0 ? T('شاهد إعلانًا آخر واربح 5 عملات', 'Watch another ad (+5 coins)') : T('شاهد إعلانًا واربح 5 عملات', 'Watch an ad and earn 5 coins');
  }
  function renderButtons() {
    const off = busy || capped() || cooldownLeft() > 0;
    ['coinsAdBtn', 'coinSheetAdBtn'].forEach(id => {
      const b = $(id); if (!b) return;
      b.disabled = off;
      const span = b.querySelector('span:nth-child(2)') || b; span.textContent = adLabel();
      const lead = b.querySelector('span:first-child');
      if (lead && lead !== span && window.PassAuraMotion) {
        if (busy) { if (!lead.querySelector('.pa-btn-loader')) lead.innerHTML = '<span class="pa-btn-loader">' + window.PassAuraMotion.svg('loader') + '</span>'; }
        else if (lead.querySelector('.pa-btn-loader')) lead.textContent = '▶';
      }
    });
    if (cooldownLeft() > 0 && !tick) tick = setInterval(() => { renderButtons(); if (cooldownLeft() <= 0 && tick) { clearInterval(tick); tick = null; } }, 1000);
  }
  function buildUnlockList(box) {
    if (!box) return; box.replaceChildren();
    Object.keys(FEATURES).forEach(k => {
      const f = FEATURES[k], dur = f[4];
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'settings-btn';
      const left = unlocked(k) ? (dur === 0 ? T('✅ مفتوحة', '✅ Unlocked') : T('✅ مفتوحة حتى ', '✅ Unlocked until ') + new Date(st.unlocks[k]).toLocaleString(en() ? 'en' : 'ar-EG'))
        : f[3] + T(' عملة / ', ' coins / ') + (dur === 0 ? T('دائم', 'permanent') : dur + T(' ساعة', ' h'));
      btn.innerHTML = '<span>' + f[0] + '</span><span></span><span>›</span>';
      btn.children[1].textContent = (en() ? f[2] : f[1]) + ' — ' + left;
      btn.addEventListener('click', async () => {
        const r = await call('coin_spend', { p_feature: k });
        if (r.status === 'ok') { apply(r); say(T('تم فتح الميزة.', 'Feature unlocked.')); document.dispatchEvent(new CustomEvent('passaura:edition')); } else say(explain(r));
      });
      box.appendChild(btn);
    });
  }
  function render() {
    ['coinsBalance', 'coinsChipBalance', 'coinSheetBalance'].forEach(id => { const b = $(id); if (b) b.textContent = String(st.balance); });
    buildUnlockList($('coinsUnlockList')); buildUnlockList($('coinSheetUnlockList'));
    renderButtons();
  }

  // ---------------------------------------------------------------- rewarded ad
  function showAd() {
    return new Promise(resolve => {
      const br = window.PassAuraAndroid;
      if (br && typeof br.showRewardedAd === 'function') {
        let done = false;
        const fin = (ok, why) => { if (done) return; done = true; clearTimeout(guard); window.__passauraAdResult = null; resolve({ ok: !!ok, why: why || '' }); };
        window.__passauraAdResult = fin;
        const guard = setTimeout(() => fin(false, 'not_ready'), 90000);      // never leave the button stuck
        try { br.showRewardedAd(); } catch (_) { fin(false, 'sdk_missing'); }
        return;
      }
      const o = document.createElement('div');
      o.className = 'coins-ad-overlay';
      o.innerHTML = '<div><b>إعلان تجريبي (TEST)</b><p>الإعلان الحقيقي يظهر داخل تطبيق أندرويد فقط.</p><p class="coins-ad-n"></p></div>';
      document.body.appendChild(o);
      let n = 5; const t = o.querySelector('.coins-ad-n'); t.textContent = n;
      const iv = setInterval(() => { n--; t.textContent = n; if (n <= 0) { clearInterval(iv); o.remove(); resolve({ ok: true, why: '' }); } }, 1000);
    });
  }

  async function watch() {
    if (busy) return;
    if (capped()) return say(MSG.daily_cap());
    if (cooldownLeft() > 0) return say(MSG.cooldown({ wait: cooldownLeft() }));
    busy = true; say(''); renderButtons();
    try {
      const a = await showAd();
      if (!a.ok) {
        const parts = String(a.why || '').split('|'), base = parts[0], detail = parts.slice(1).join('|');
        say(T('لم تُحتسب أي عملات لأن الإعلان لم يكتمل. إذا كنت تستخدم مانع إعلانات، عطّله ثم حاول مرة أخرى. ', 'No coins were credited because the ad did not complete. If you use an ad blocker, disable it and try again. ') + (AD_WHY[base] || AD_WHY.not_ready)() + (detail ? ' [' + detail + ']' + adHint(detail) : ''));
        return;
      }
      const r = await call('coin_earn');
      if (r.status === 'ok') {
        st.earnedThisSession += 1; st.cooldownUntil = Date.now() + COOLDOWN_MS; apply(r);
        try { if (window.PassAuraMotion) window.PassAuraMotion.overlay('check', 1300); } catch (_) { }
        say('+' + r.earned + T(' عملات 🎉 — شاهد إعلانًا آخر بعد دقيقة لتربح المزيد.', ' coins 🎉 — watch another ad in a minute to earn more.'));
      } else {
        if (r.status === 'cooldown') st.cooldownUntil = Date.now() + (Number(r.wait) || 60) * 1000;
        if (r.status === 'daily_cap') st.capDay = today();
        if (r.balance !== undefined) apply(r); else { saveCache(); render(); }
        say(explain(r));
      }
    } finally { busy = false; renderButtons(); }
  }
  async function request() {
    const a = parseInt(($('coinsReqAmount') || {}).value, 10);
    const r = await call('coin_request', { p_amount: a, p_message: (($('coinsReqMsg') || {}).value || '').trim() });
    say(r.status === 'ok' ? T('تم إرسال الطلب إلى المسؤول.', 'Request sent to the admin.') : explain(r));
    if (r.status === 'ok') { $('coinsReqAmount').value = ''; $('coinsReqMsg').value = ''; }
  }
  async function refresh() {
    if (!isFree()) return;
    const r = await call('coin_status'); if (r.status === 'ok') apply(r); else render();
  }

  // ---------------------------------------------------------------- sheet
  function openSheet() {
    const s = $('coinSheet'); if (!s) return;
    s.hidden = false; document.body.classList.add('coin-sheet-open'); render(); refresh();
  }
  function closeSheet() { const s = $('coinSheet'); if (s) s.hidden = true; document.body.classList.remove('coin-sheet-open'); }

  function init() {
    loadCache();
    $('coinsAdBtn')?.addEventListener('click', watch);
    $('coinSheetAdBtn')?.addEventListener('click', watch);
    $('coinsReqBtn')?.addEventListener('click', request);
    $('coinsChipBtn')?.addEventListener('click', openSheet);
    $('coinSheetClose')?.addEventListener('click', closeSheet);
    $('coinSheet')?.addEventListener('click', e => { if (e.target && e.target.id === 'coinSheet') closeSheet(); });
    render(); setTimeout(refresh, 1500); setInterval(refresh, 5 * 60 * 1000);
    document.addEventListener('passaura:edition', refresh);
    document.addEventListener('passaura:langchange', render);
  }
    // One-time gift (server-enforced by coin_gift in supabase_coin_gift.sql): returns the raw status ('ok' | 'already' | 'not_free' | 'network' ...).
  async function gift(code) {
    const r = await call('coin_gift', { p_gift: code });
    if (r && (r.status === 'ok' || r.status === 'already')) apply(r);
    return r || { status: 'network' };
  }
  window.PassAuraCoins = { unlocked, refresh, balance: () => st.balance, open: openSheet, close: closeSheet, gift };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
