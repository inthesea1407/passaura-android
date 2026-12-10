/* PassAura notification centre (inside the app).
 *
 *  - Local rules, computed on the device from the unlocked vault (nothing is uploaded):
 *      repeated password, exact duplicate account, long absence, new release.
 *  - Messages sent by the admin from the dashboard (all users or one activation code), fetched when the app is open.
 *    When the app is closed the native background job shows them as Android notifications.
 *  - Messages from the server are rendered with textContent only (never as HTML).
 */
(function () {
  'use strict';
  const K = {
    prefs: 'pa.notif.prefs', server: 'pa.notif.server', read: 'pa.notif.read', dismissed: 'pa.notif.dismissed',
    lastOpen: 'pa.notif.lastOpen', lastTs: 'pa.notif.lastTs'
  };
  const DEFAULTS = { dupPass: true, absenceDays: 14, server: true, system: true };
  const $ = id => document.getElementById(id);
  const jget = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (_) { return d; } };
  const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { } };
  const app = () => window.passAuraApp;
  const bridge = () => window.PassAuraAndroid;

  let prefs = Object.assign({}, DEFAULTS, jget(K.prefs, {}));
  let serverItems = jget(K.server, []);
  let readSet = new Set(jget(K.read, []));
  let dismissed = new Set(jget(K.dismissed, []));
  let localItems = [];
  const prevOpen = Number((function () { try { return localStorage.getItem(K.lastOpen); } catch (_) { return 0; } })() || 0);
  let pollTimer = null;

  function hash(s) { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return (x >>> 0).toString(36); }
  function goTab(name) { const t = document.querySelector('.nav-tab[data-tab="' + name + '"]'); if (t) t.click(); closeSheet(); }
  function openSettingsCard(id) {
    goTab('settings');
    setTimeout(() => { try { window.PassAuraSettingsScreens && window.PassAuraSettingsScreens.open(id); } catch (_) { } }, 150);
  }

  // ------------------------------------------------------------ local rules
  function compute(accounts) {
    const out = [];
    accounts = Array.isArray(accounts) ? accounts : [];
    if (prefs.dupPass) {
      const byPass = new Map();
      for (const a of accounts) {
        if (!a || !a.pass) continue;
        const k = hash(a.pass);
        if (!byPass.has(k)) byPass.set(k, []);
        byPass.get(k).push(a);
      }
      byPass.forEach((list, k) => {
        if (list.length < 2) return;
        const names = Array.from(new Set(list.map(a => a.platform || a.email || '؟')));
        out.push({
          key: 'dup:' + k + ':' + list.length, kind: 'dup', icon: '🔁', level: 'warn', title: 'كلمة مرور مكررة',
          body: 'نفس كلمة المرور مستخدمة في ' + list.length + ' حسابات: ' + names.slice(0, 4).join('، ') + (names.length > 4 ? '…' : '') + '. اختر كلمة مختلفة لكل حساب.',
          action: { label: 'فتح الخزنة', run: () => goTab('vault') }
        });
      });
    }
    const ex = new Map();
    for (const a of accounts) {
      const k = [a.platform, a.email, a.pass, a.url || a.importUrl].map(x => String(x || '').trim().toLowerCase()).join('|');
      if (!ex.has(k)) ex.set(k, []);
      ex.get(k).push(a);
    }
    let extra = 0; const exNames = [];
    ex.forEach(l => { if (l.length > 1) { extra += l.length - 1; exNames.push(l[0].platform || '؟'); } });
    if (extra > 0) {
      out.push({
        key: 'exact:' + extra + ':' + hash(exNames.join()), kind: 'exact', icon: '📑', level: 'warn', title: 'حسابات مكررة بالكامل',
        body: 'وجدت ' + extra + ' نسخة مكررة تمامًا (' + exNames.slice(0, 3).join('، ') + '). يمكن حذف النسخ الزائدة مع الإبقاء على الأقدم.',
        action: { label: 'حذف النسخ المكررة', run: () => { const a = app(); if (a && a.removeExactDuplicates) a.removeExactDuplicates(); } }
      });
    }
    if (prefs.absenceDays > 0 && prevOpen > 0) {
      const days = Math.floor((Date.now() - prevOpen) / 86400000);
      if (days >= prefs.absenceDays) {
        out.push({
          key: 'absent:' + prevOpen, kind: 'absent', icon: '⏰', level: 'info', title: 'غبت عن PassAura ' + days + ' يومًا',
          body: 'راجع أمان حساباتك: غيّر الكلمات المكررة أو الضعيفة، وتأكد أن نسختك الاحتياطية حديثة.',
          action: { label: 'فتح مركز الأمان', run: () => goTab('security') }
        });
      }
    }
    try {
      if (window.PassAuraUpdateLog && window.PassAuraUpdateLog.isEnabled()) {
        const r = window.PassAuraUpdateLog.releases()[0];
        if (r && r.version) {
          out.push({
            key: 'release:' + r.version, kind: 'release', icon: '🆕', level: 'info', title: 'إصدار ' + r.version,
            body: (r.title || '') + (r.changes && r.changes[0] ? ' — ' + r.changes[0] : ''),
            action: { label: 'عرض السجل', run: () => openSettingsCard('releaseNotesCard') }
          });
        }
      }
    } catch (_) { }
    return out;
  }

  function allItems() {
    const srv = prefs.server ? serverItems.map(s => ({
      key: 'srv:' + s.id, kind: 'server', icon: '📣', level: 'info', title: s.title, body: s.body, created: s.created
    })) : [];
    return srv.concat(localItems).filter(i => !dismissed.has(i.key));
  }
  const unread = () => allItems().filter(i => !readSet.has(i.key)).length;

  // ------------------------------------------------------------ UI
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function fmtTime(iso) {
    if (!iso) return '';
    const d = new Date(iso); if (isNaN(d)) return '';
    const mins = Math.round((Date.now() - d.getTime()) / 60000);
    if (mins < 1) return 'الآن'; if (mins < 60) return 'قبل ' + mins + ' د';
    if (mins < 1440) return 'قبل ' + Math.round(mins / 60) + ' س';
    return 'قبل ' + Math.round(mins / 1440) + ' يوم';
  }
  function renderBadge() {
    const dot = $('notifDot'); if (dot) dot.style.display = unread() > 0 ? '' : 'none';
    const n = $('notifCount'); if (n) { const u = unread(); n.textContent = u > 0 ? String(u) : ''; n.hidden = u === 0; }
  }
  function renderList() {
    const box = $('notifList'); if (!box) return;
    box.replaceChildren();
    const items = allItems();
    if (!items.length) { box.append(el('div', 'notif-empty', 'لا توجد إشعارات. كل شيء على ما يرام ✅')); return; }
    for (const it of items) {
      const row = el('div', 'notif-item notif-' + it.level + (readSet.has(it.key) ? '' : ' unread'));
      row.append(el('div', 'notif-icon', it.icon));
      const body = el('div', 'notif-body');
      body.append(el('strong', null, it.title));
      body.append(el('p', null, it.body));
      if (it.created) body.append(el('small', null, fmtTime(it.created)));
      if (it.action) {
        const b = el('button', 'notif-act', it.action.label); b.type = 'button';
        b.addEventListener('click', () => { try { it.action.run(); } catch (_) { } setTimeout(() => { refresh(); renderList(); }, 300); });
        body.append(b);
      }
      const x = el('button', 'notif-x', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'تجاهل');
      x.addEventListener('click', () => { dismissed.add(it.key); jset(K.dismissed, Array.from(dismissed).slice(-300)); renderList(); renderBadge(); });
      row.append(body, x); box.append(row);
    }
  }
  function openSheet() {
    renderList();
    const s = $('notifSheet'); if (s) s.classList.add('active');
    allItems().forEach(i => readSet.add(i.key)); jset(K.read, Array.from(readSet).slice(-400));
    renderBadge();
  }
  function closeSheet() { const s = $('notifSheet'); if (s) s.classList.remove('active'); }

  // ------------------------------------------------------------ settings card + native bridge
  function nativePrefs() {
    try {
      if (bridge() && typeof bridge().notifySetPrefs === 'function') {
        bridge().notifySetPrefs(JSON.stringify({ absenceDays: prefs.absenceDays, system: !!prefs.system, server: !!prefs.server }));
      }
    } catch (_) { }
  }
  function permState() { try { return bridge() && bridge().notifyPermissionState ? String(bridge().notifyPermissionState()) : 'unsupported'; } catch (_) { return 'unsupported'; } }
  function renderPerm() {
    const st = $('notifPermStatus'), btn = $('notifPermBtn'); if (!st) return;
    const p = permState();
    if (p === 'unsupported') { st.textContent = 'إشعارات النظام متاحة داخل تطبيق أندرويد فقط.'; if (btn) btn.hidden = true; return; }
    st.textContent = p === 'granted' ? '✅ إشعارات أندرويد مسموحة.' : '⚠️ إشعارات أندرويد غير مسموحة بعد. اضغط الزر للسماح بها.';
    if (btn) btn.hidden = p === 'granted';
  }
  function savePrefs() { jset(K.prefs, prefs); nativePrefs(); refresh(); renderBadge(); }
  function bindSettings() {
    const bind = (id, key, isBool) => {
      const e = $(id); if (!e) return;
      if (isBool) { e.checked = !!prefs[key]; e.addEventListener('change', () => { prefs[key] = e.checked; savePrefs(); }); }
      else { e.value = String(prefs[key]); e.addEventListener('change', () => { prefs[key] = Number(e.value); savePrefs(); }); }
    };
    bind('notifDupToggle', 'dupPass', true); bind('notifServerToggle', 'server', true);
    bind('notifSystemToggle', 'system', true); bind('notifAbsenceSelect', 'absenceDays', false);
    const btn = $('notifPermBtn');
    if (btn) btn.addEventListener('click', () => { try { bridge().notifyRequestPermission(); } catch (_) { } setTimeout(renderPerm, 1500); });
    renderPerm();
  }

  // ------------------------------------------------------------ server messages
  async function poll() {
    if (!prefs.server) return;
    const L = window.PassAuraLicense;
    const cred = L && L.credentials && L.credentials();
    if (!cred || !L.rpc) return;
    try {
      const rows = await L.rpc('notif_poll', { p_code: cred.code, p_device_id: cred.deviceId, p_after: jget(K.lastTs, null), p_limit: 20 });
      if (!Array.isArray(rows) || !rows.length) return;
      let max = jget(K.lastTs, null);
      for (const r of rows) {
        if (!r || !r.id) continue;
        if (!serverItems.some(x => x.id === r.id)) {
          serverItems.unshift({ id: String(r.id), title: String(r.title || '').slice(0, 120), body: String(r.body || '').slice(0, 1000), created: r.created_at });
        }
        if (!max || String(r.created_at) > String(max)) max = r.created_at;
      }
      serverItems = serverItems.slice(0, 50);
      jset(K.server, serverItems); jset(K.lastTs, max);
      renderBadge();
    } catch (_) { /* offline: try again later */ }
  }

  // ------------------------------------------------------------ public
  function refresh(accounts) {
    const a = accounts || (app() && app().decryptedAccounts) || [];
    localItems = compute(a);
    renderBadge();
    if ($('notifSheet') && $('notifSheet').classList.contains('active')) renderList();
  }
  function onUnlock() {
    try { localStorage.setItem(K.lastOpen, String(Date.now())); } catch (_) { }
    nativePrefs();
    poll();
    clearInterval(pollTimer); pollTimer = setInterval(() => { poll(); try { localStorage.setItem(K.lastOpen, String(Date.now())); } catch (_) { } }, 5 * 60 * 1000);
  }
  function afterSave(acc, all) {
    if (!prefs.dupPass || !acc || !acc.pass) return;
    const others = (all || []).filter(a => a.pass === acc.pass && !(a.platform === acc.platform && a.email === acc.email));
    if (others.length && app() && app().showToast) {
      const names = Array.from(new Set(others.map(a => a.platform || a.email))).slice(0, 3).join('، ');
      app().showToast('⚠️', 'كلمة المرور هذه مستخدمة أيضًا في: ' + names + '. يُفضَّل استخدام كلمة مختلفة لكل حساب.');
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const bell = $('notifBellBtn'); if (bell) bell.addEventListener('click', openSheet);
    const c = $('notifClose'); if (c) c.addEventListener('click', closeSheet);
    const sheet = $('notifSheet'); if (sheet) sheet.addEventListener('click', e => { if (e.target === sheet) closeSheet(); });
    const all = $('notifClearAll');
    if (all) all.addEventListener('click', () => { allItems().forEach(i => dismissed.add(i.key)); jset(K.dismissed, Array.from(dismissed).slice(-300)); renderList(); renderBadge(); });
    window.addEventListener('passaura-updatelog-toggle', () => { refresh(); });
    bindSettings(); renderBadge();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { renderPerm(); poll(); } });
  });

  window.PassAuraNotify = { refresh, onUnlock, afterSave, poll, _test: { compute, allItems, unread, prefs: () => prefs } };
})();
