/* PassAura Emergency system = the vault that opens with your emergency (duress) password.
 * This file adds (1) the editor in Settings > Emergency system and (2) the tab / tool blocking while the emergency vault is open.
 *
 * You decide:  - which accounts appear (all real names with fake passwords / only a selection / none) + your own fake accounts
 *              - what works and what does not (tabs, tools, add / edit / delete / favourites / CSV export of the fake accounts)
 *              - what the person sees for every blocked thing (one message per item + a default one) and on entering
 * Things that would touch the REAL vault (import, backups, transfer, trash, erase, master password, biometric...) stay blocked
 * for safety, but their messages are yours. Changes made inside the emergency vault live only in memory and vanish on lock.
 * The profile is stored in the Keystore-encrypted shadow (decoy-mirror.js) so it can be read without the master password.
 */
(function () {
  'use strict';
  var en = function () { return !!(window.PassAuraI18n && window.PassAuraI18n.current === 'en'); };
  var L = function (ar, e) { return en() ? e : ar; };
  var $ = function (id) { return document.getElementById(id); };

  var TABS = [['home', '🏠', 'الرئيسية', 'Home'], ['vault', '🔐', 'الخزنة', 'Vault'], ['generator', '🎲', 'المولّد', 'Generator'], ['security', '🛡️', 'الأمان', 'Security'], ['settings', '⚙️', 'الإعدادات', 'Settings']];
  var TOOLS = [['cookieBrowser', '🍪', 'متصفح الكوكيز', 'Cookie browser'], ['linkScanner', '🔗', 'فحص الروابط', 'Link scanner'], ['changeIcon', '🎨', 'تغيير أيقونة التطبيق', 'Change app icon']];
  var ACTIONS = [['addAccount', '➕', 'إضافة حساب', 'Add account'], ['editAccount', '✏️', 'تعديل حساب', 'Edit account'], ['deleteAccount', '🗑️', 'حذف حساب', 'Delete account'],
                 ['favorite', '⭐', 'المفضلة', 'Favourites'], ['exportCSV', '📤', 'تصدير CSV (للحسابات الوهمية فقط)', 'CSV export (fake accounts only)']];
  var LOCKED = [['import', '📥', 'الاستيراد', 'Import'], ['export', '📦', 'النسخ الاحتياطي وتقرير الأمان', 'Backups & security report'], ['transfer', '🔁', 'النقل بين الأجهزة', 'Device transfer'],
                ['trash', '♻️', 'سلة المحذوفات', 'Trash'], ['clearAll', '🧨', 'مسح كل البيانات', 'Erase all data'], ['panicSetup', '🚨', 'إعدادات الطوارئ', 'Emergency settings'],
                ['changeMaster', '🔑', 'تغيير كلمة المرور الرئيسية', 'Change master password'], ['biometric', '🧬', 'فتح بالبصمة', 'Biometric unlock']];
  var TOOL_BTN = { openCookieBrowserBtn: 'cookieBrowser', chooseLauncherIconBtn: 'changeIcon', breachScanBtn: 'linkScanner' };

  // ------------------------------------------------------------------ runtime: block tabs / tools inside the emergency vault
  function stop(e) { e.preventDefault(); e.stopPropagation(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); }
  document.addEventListener('click', function (e) {
    var app = window.passAuraApp; if (!app || !app.isDecoyMode || !e.target || !e.target.closest) return;
    var p = app.decoyProfile || {};
    var tab = e.target.closest('.nav-tab');
    if (tab) {
      var k = tab.getAttribute('data-tab');
      if (p.tabs && p.tabs[k] === false) { stop(e); app.showDecoyMessage('tab_' + k); }
      return;
    }
    for (var id in TOOL_BTN) {
      if (e.target.closest('#' + id)) {
        if (p.tools && p.tools[TOOL_BTN[id]] === false) { stop(e); app.showDecoyMessage('tool_' + TOOL_BTN[id]); }
        return;
      }
    }
  }, true);

  // ------------------------------------------------------------------ editor
  var W = null;            // working copy
  var root = null;

  function defaults() { return { accountsMode: 'all', selectedIds: [], customAccounts: [], allow: {}, tabs: {}, tools: {}, messages: {}, defaultMessage: '', entryEnabled: true, entryMessage: '' }; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function toast(icon, msg) { try { window.passAuraApp.showToast(icon, msg); } catch (_) { alert(msg); } }

  function input(value, ph, onChange, type) {
    var i = el('input', 'em-input'); i.type = type || 'text'; i.value = value || ''; i.placeholder = ph || ''; i.autocomplete = 'off'; i.spellcheck = false;
    i.addEventListener('input', function () { onChange(i.value); }); return i;
  }
  function section(title, hint) {
    var s = el('section', 'em-sec'); s.appendChild(el('h3', '', title)); if (hint) s.appendChild(el('p', 'em-hint', hint)); return s;
  }
  function toggle(checked, onChange) {
    var l = el('label', 'em-switch'); var c = el('input'); c.type = 'checkbox'; c.checked = !!checked;
    c.addEventListener('change', function () { onChange(c.checked); }); l.appendChild(c); l.appendChild(el('span', 'em-slider')); return l;
  }
  // one line: icon + name + (switch | "always blocked" badge) + message box
  function row(icon, name, opts) {
    var r = el('div', 'em-row');
    var top = el('div', 'em-row-top');
    top.appendChild(el('span', 'em-ico', icon)); top.appendChild(el('span', 'em-name', name));
    if (opts.locked) top.appendChild(el('span', 'em-badge', L('مغلق دائمًا (حماية)', 'Always blocked (safety)')));
    else top.appendChild(toggle(opts.on, opts.onToggle));
    r.appendChild(top);
    r.appendChild(input(W.messages[opts.msgKey] || '', L('الرسالة عند المنع — فارغ = الرسالة الافتراضية', 'Message when blocked — empty = default message'),
      function (v) { if (v.trim()) W.messages[opts.msgKey] = v; else delete W.messages[opts.msgKey]; }));
    return r;
  }

  function buildAccountsSection(body) {
    var s = section(L('1) الحسابات التي تظهر', '1) Accounts that appear'), L('هذه الحسابات تظهر فقط حين يُفتح التطبيق بكلمة مرور الطوارئ.', 'Shown only when the app is opened with the emergency password.'));
    var modes = [['all', L('كل حساباتي بأسمائها (كلمات المرور وهمية)', 'All my accounts by name (fake passwords)')], ['selected', L('حسابات أختارها فقط', 'Only accounts I pick')], ['none', L('بدون حسابات حقيقية', 'No real accounts')]];
    var list = el('div', 'em-list');
    function paintPick() {
      list.replaceChildren();
      if (W.accountsMode !== 'selected') return;
      var accs = (window.passAuraApp && window.passAuraApp.decryptedAccounts) || [];
      if (!accs.length) { list.appendChild(el('p', 'em-hint', L('لا توجد حسابات لاختيارها.', 'No accounts to pick from.'))); return; }
      accs.forEach(function (a) {
        var l = el('label', 'em-pick'); var c = el('input'); c.type = 'checkbox'; c.checked = W.selectedIds.indexOf(String(a.id)) >= 0;
        c.addEventListener('change', function () {
          var id = String(a.id), i = W.selectedIds.indexOf(id);
          if (c.checked && i < 0) W.selectedIds.push(id); if (!c.checked && i >= 0) W.selectedIds.splice(i, 1);
        });
        l.appendChild(c); l.appendChild(el('span', '', (a.platform || '?') + (a.email ? ' — ' + a.email : ''))); list.appendChild(l);
      });
    }
    modes.forEach(function (m) {
      var l = el('label', 'em-radio'); var r = el('input'); r.type = 'radio'; r.name = 'emMode'; r.checked = (W.accountsMode === m[0]);
      r.addEventListener('change', function () { W.accountsMode = m[0]; paintPick(); });
      l.appendChild(r); l.appendChild(el('span', '', m[1])); s.appendChild(l);
    });
    s.appendChild(list); paintPick();

    s.appendChild(el('h4', '', L('حسابات وهمية من تصميمك (تظهر دائمًا مع ما سبق)', 'Fake accounts you design (always shown in addition)')));
    var custom = el('div', 'em-custom');
    function paintCustom() {
      custom.replaceChildren();
      W.customAccounts.forEach(function (c, idx) {
        var box = el('div', 'em-cacc');
        box.appendChild(input(c.platform, L('اسم الموقع / التطبيق', 'Site / app name'), function (v) { c.platform = v; }));
        box.appendChild(input(c.email, L('اسم المستخدم / البريد', 'Username / email'), function (v) { c.email = v; }));
        box.appendChild(input(c.pass, L('كلمة المرور (وهمية)', 'Password (fake)'), function (v) { c.pass = v; }));
        box.appendChild(input(c.url, L('الرابط (اختياري)', 'Link (optional)'), function (v) { c.url = v; }));
        var del = el('button', 'em-btn em-danger', L('حذف هذا الحساب', 'Remove this account')); del.type = 'button';
        del.addEventListener('click', function () { W.customAccounts.splice(idx, 1); paintCustom(); });
        box.appendChild(del); custom.appendChild(box);
      });
    }
    paintCustom(); s.appendChild(custom);
    var add = el('button', 'em-btn', L('+ إضافة حساب وهمي', '+ Add a fake account')); add.type = 'button';
    add.addEventListener('click', function () { if (W.customAccounts.length < 50) { W.customAccounts.push({ platform: '', email: '', pass: '', url: '' }); paintCustom(); } });
    s.appendChild(add); body.appendChild(s);
  }

  function buildSwitchSection(body, title, hint, items, kind) {
    var s = section(title, hint);
    items.forEach(function (it) {
      var key = it[0], name = en() ? it[3] : it[2], msgKey = kind === 'tab' ? 'tab_' + key : kind === 'tool' ? 'tool_' + key : key;
      if (kind === 'locked') s.appendChild(row(it[1], name, { locked: true, msgKey: msgKey }));
      else if (kind === 'action') s.appendChild(row(it[1], name, { on: W.allow[key] === true, msgKey: msgKey, onToggle: function (v) { W.allow[key] = v; } }));
      else { var bag = kind === 'tab' ? W.tabs : W.tools; s.appendChild(row(it[1], name, { on: bag[key] !== false, msgKey: msgKey, onToggle: function (v) { if (v) delete bag[key]; else bag[key] = false; } })); }
    });
    body.appendChild(s);
  }

  function buildMessagesSection(body) {
    var s = section(L('5) الرسائل العامة', '5) General messages'));
    var r1 = el('div', 'em-row'); var t1 = el('div', 'em-row-top'); t1.appendChild(el('span', 'em-name', L('إظهار رسالة عند الدخول بكلمة مرور الطوارئ', 'Show a message on entering with the emergency password')));
    t1.appendChild(toggle(W.entryEnabled !== false, function (v) { W.entryEnabled = v; })); r1.appendChild(t1);
    r1.appendChild(input(W.entryMessage, L('نص رسالة الدخول — فارغ = الرسالة الافتراضية', 'Entry message — empty = default'), function (v) { W.entryMessage = v; })); s.appendChild(r1);
    var r2 = el('div', 'em-row'); r2.appendChild(el('div', 'em-name', L('الرسالة الافتراضية لأي شيء ممنوع بلا رسالة خاصة', 'Default message for any blocked item without its own')));
    r2.appendChild(input(W.defaultMessage, L('فارغ = الرسالة الأصلية للتطبيق', 'Empty = the app\'s original message'), function (v) { W.defaultMessage = v; })); s.appendChild(r2);
    body.appendChild(s);
  }

  function build() {
    root = el('div', 'em-editor'); root.id = 'emergencyEditor';
    var head = el('div', 'em-head'); head.appendChild(el('h2', '', L('🚨 نظام الطوارئ', '🚨 Emergency system')));
    var x = el('button', 'em-x', '✕'); x.type = 'button'; x.addEventListener('click', close); head.appendChild(x); root.appendChild(head);
    var body = el('div', 'em-body');
    body.appendChild(el('p', 'em-hint em-top', L('كل ما تضبطه هنا يخص الخزنة التي تُفتح بكلمة مرور الطوارئ فقط. خزنتك الحقيقية لا تتأثر أبدًا.', 'Everything here affects only the vault opened with the emergency password. Your real vault is never touched.')));
    buildAccountsSection(body);
    buildSwitchSection(body, L('2) الأقسام (التبويبات)', '2) Sections (tabs)'), L('شغّل = يعمل، أطفئ = يُمنع ويظهر النص الذي تكتبه.', 'On = works, off = blocked and your text is shown.'), TABS, 'tab');
    buildSwitchSection(body, L('3) الأدوات', '3) Tools'), '', TOOLS, 'tool');
    buildSwitchSection(body, L('4) العمليات على الحسابات', '4) Actions on accounts'), L('إن شغّلتها تعمل على الحسابات الوهمية فقط وفي الذاكرة، وتختفي عند القفل.', 'If on, they work on the fake accounts only, in memory, and vanish on lock.'), ACTIONS, 'action');
    buildSwitchSection(body, L('عمليات تبقى ممنوعة دائمًا (حماية لخزنتك الحقيقية)', 'Always blocked (protects your real vault)'), L('تستطيع فقط تغيير الرسالة التي تظهر عند محاولتها.', 'You can only change the message shown when it is tried.'), LOCKED, 'locked');
    buildMessagesSection(body);
    var note = el('p', 'em-hint', ''); root.appendChild(body);
    DBManager.getRecord('settings', 'panic_record').then(function (r) {
      if (!r) { note.textContent = L('⚠️ لم تُنشئ كلمة مرور الطوارئ بعد. أنشئها من الإعدادات (إعداد وضع الطوارئ) وإلا لن تُفتح هذه الخزنة أبدًا.', '⚠️ No emergency password yet. Create it in Settings (emergency mode) or this vault will never open.'); body.insertBefore(note, body.children[1]); }
    }).catch(function () { });
    var foot = el('div', 'em-foot');
    var save = el('button', 'em-btn em-primary', L('حفظ', 'Save')); save.type = 'button'; save.addEventListener('click', onSave);
    var reset = el('button', 'em-btn', L('استرجاع الافتراضي', 'Reset')); reset.type = 'button';
    reset.addEventListener('click', function () { if (confirm(L('استرجاع كل الإعدادات الافتراضية؟', 'Reset everything to defaults?'))) { W = defaults(); rebuild(); } });
    foot.appendChild(save); foot.appendChild(reset); root.appendChild(foot);
    document.body.appendChild(root);
  }
  function rebuild() { if (root) root.remove(); build(); }

  function onSave() {
    var p = clone(W);
    p.customAccounts = (p.customAccounts || []).filter(function (c) { return String(c.platform || '').trim(); });
    p.defaultMessage = String(p.defaultMessage || '').trim(); p.entryMessage = String(p.entryMessage || '').trim();
    var ok = false; try { ok = window.PassAuraDecoy && window.PassAuraDecoy.setProfile(p); } catch (_) { ok = false; }
    if (ok) { toast('✅', L('تم حفظ نظام الطوارئ.', 'Emergency system saved.')); close(); }
    else toast('⚠️', L('الحفظ يعمل داخل تطبيق أندرويد فقط.', 'Saving works inside the Android app only.'));
  }
  function close() { if (root) { root.remove(); root = null; } document.body.classList.remove('em-open'); }
  function open() {
    var app = window.passAuraApp;
    if (!app || app.isDecoyMode || !app.sessionKeys) return toast('🔒', L('افتح الخزنة الحقيقية أولًا.', 'Unlock the real vault first.'));
    var cur = {}; try { cur = (window.PassAuraDecoy && window.PassAuraDecoy.getProfile()) || {}; } catch (_) { }
    W = Object.assign(defaults(), clone(cur));
    ['allow', 'tabs', 'tools', 'messages'].forEach(function (k) { if (!W[k] || typeof W[k] !== 'object') W[k] = {}; });
    ['selectedIds', 'customAccounts'].forEach(function (k) { if (!Array.isArray(W[k])) W[k] = []; });
    document.body.classList.add('em-open'); build();
  }
  function init() { var b = $('emergencyEditBtn'); if (b) b.addEventListener('click', open); }
  window.PassAuraEmergency = { open: open };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
