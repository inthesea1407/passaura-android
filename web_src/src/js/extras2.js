/* PassAura 3.12 extras (batch A): developer secret managers (17 types), code secret scanner, subscriptions,
 * advanced search, account relation map, vault audit (weak/old/similar/duplicate/domain check) and
 * backup tools (integrity check, compare, selective restore). All stored data is sealed with the vault
 * session key through the helpers exported by extras.js. Nothing is sent anywhere. */
(function () {
  'use strict';
  function boot() {
    var X = window.PassAuraExtras; if (!X || !X.h) return;
    var H = X.h, el = H.el, clear = H.clear, btn = H.btn, row = H.row, note = H.note, overlay = H.overlay, makeCard = H.makeCard,
      put = H.put, unseal = H.unseal, listRecs = H.listRecs, log = H.log, needAuth = H.needAuth, L = H.L, toast = H.toast, uid = H.uid, app = H.app;

    /* ---------- generic sealed collections ---------- */
    async function items(prefix) {
      var out = [], recs = await listRecs(prefix);
      for (var i = 0; i < recs.length; i++) { try { var o = await unseal(recs[i]); o.id = recs[i].key.slice(prefix.length); out.push(o); } catch (_) { } }
      return out;
    }
    function copy(v) { try { return SecureClipboard.copy(v); } catch (_) { return navigator.clipboard.writeText(String(v)); } }
    function randKey(len, prefix) {
      var cs = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', b = crypto.getRandomValues(new Uint8Array(len)), s = prefix || '';
      for (var i = 0; i < len; i++) s += cs[b[i] % cs.length]; return s;
    }

    /* ---------- 1) DEVELOPER SECRET MANAGERS ---------- */
    // field: [key, label, flags]  s = secret (hidden), m = multiline, d = date
    var TYPES = [
      { k: 'api', i: '🔑', n: ['مفاتيح API', 'API keys'], f: [['name', 'الاسم / Name'], ['service', 'الخدمة / Service'], ['key', 'المفتاح / Key', 's'], ['notes', 'ملاحظات / Notes', 'm']], gen: 'key' },
      { k: 'ssh', i: '🖥️', n: ['مفاتيح SSH', 'SSH keys'], f: [['name', 'الاسم'], ['host', 'الخادم / Host'], ['user', 'المستخدم / User'], ['pub', 'المفتاح العام / Public', 'm'], ['priv', 'المفتاح الخاص / Private', 'sm'], ['pass', 'عبارة المرور / Passphrase', 's']] },
      { k: 'ssl', i: '📜', n: ['شهادات SSL/TLS', 'SSL/TLS certs'], f: [['name', 'الاسم'], ['domain', 'النطاق / Domain'], ['expires', 'تاريخ الانتهاء', 'd'], ['cert', 'الشهادة / Certificate', 'm'], ['priv', 'المفتاح الخاص', 'sm']] },
      { k: 'env', i: '🌿', n: ['متغيرات البيئة', 'Environment variables'], f: [['name', 'الاسم'], ['env', 'البيئة (dev/prod)'], ['vars', 'KEY=VALUE (سطر لكل متغير)', 'sm']] },
      { k: 'db', i: '🗃️', n: ['قواعد البيانات', 'Database credentials'], f: [['name', 'الاسم'], ['engine', 'النوع (Postgres/MySQL…)'], ['host', 'Host'], ['port', 'Port'], ['dbname', 'اسم القاعدة'], ['user', 'المستخدم'], ['pass', 'كلمة المرور', 's']] },
      { k: 'docker', i: '🐳', n: ['أسرار Docker', 'Docker secrets'], f: [['name', 'الاسم'], ['registry', 'Registry'], ['user', 'المستخدم'], ['token', 'Token / كلمة المرور', 's'], ['vars', 'أسرار أخرى', 'sm']] },
      { k: 'git', i: '🐙', n: ['بيانات Git', 'Git credentials'], f: [['name', 'الاسم'], ['host', 'المضيف (github.com…)'], ['user', 'المستخدم'], ['token', 'Token', 's']] },
      { k: 'cloud', i: '☁️', n: ['الخدمات السحابية', 'Cloud credentials'], f: [['name', 'الاسم'], ['provider', 'المزود (AWS/GCP/Azure)'], ['id', 'Access ID / Client ID'], ['secret', 'Secret', 's'], ['region', 'المنطقة / Region']] },
      { k: 'mobile', i: '📱', n: ['أسرار تطبيقات الهاتف', 'Mobile app secrets'], f: [['name', 'التطبيق'], ['pkg', 'Package / Bundle ID'], ['keystore', 'Keystore / كلمة المرور', 's'], ['vars', 'مفاتيح أخرى', 'sm']] },
      { k: 'oauth', i: '🔁', n: ['رموز OAuth', 'OAuth tokens'], f: [['name', 'الاسم'], ['provider', 'المزود'], ['cid', 'Client ID'], ['csec', 'Client Secret', 's'], ['access', 'Access token', 's'], ['refresh', 'Refresh token', 's'], ['expires', 'ينتهي في', 'd']] },
      { k: 'sign', i: '✍️', n: ['مفاتيح التوقيع', 'Signing keys'], f: [['name', 'الاسم'], ['kind', 'النوع (GPG/keystore/…)'], ['fp', 'البصمة / Fingerprint'], ['key', 'المفتاح', 'sm'], ['pass', 'كلمة المرور', 's']] },
      { k: 'config', i: '🧾', n: ['ملفات إعدادات آمنة', 'Secure config files'], f: [['name', 'الاسم'], ['file', 'اسم الملف (.env, config.json)'], ['content', 'المحتوى', 'sm']] },
      { k: 'net', i: '🌐', n: ['بيانات الشبكات والأجهزة', 'Network & device logins'], f: [['name', 'الاسم'], ['dev', 'الجهاز (راوتر/سويتش)'], ['ip', 'IP / Host'], ['user', 'المستخدم'], ['pass', 'كلمة المرور', 's']] },
      { k: 'mail', i: '📧', n: ['بيانات البريد (SMTP/IMAP)', 'Email server credentials'], f: [['name', 'الاسم'], ['host', 'Host'], ['port', 'Port'], ['user', 'المستخدم'], ['pass', 'كلمة المرور / App password', 's']] },
      { k: 'browser', i: '🧭', n: ['أسرار المتصفح', 'Browser secrets'], f: [['name', 'الاسم'], ['browser', 'المتصفح / الملف'], ['secret', 'السر', 'sm']] },
      { k: 'recovery', i: '🛟', n: ['أكواد الاسترداد', 'Recovery codes'], f: [['name', 'الاسم'], ['service', 'الخدمة'], ['codes', 'الأكواد (سطر لكل كود)', 'sm']] },
      { k: 'accnote', i: '📝', n: ['ملاحظات مرتبطة بحساب', 'Account notes'], f: [['name', 'العنوان'], ['acc', 'الحساب', 'a'], ['text', 'الملاحظة', 'm']] }
    ];
    TYPES.forEach(function (t) { if (t.k !== 'accnote') t.f.push(['project', 'المشروع / Project']); });
    var tn = function (t) { return L(t.n[0], t.n[1]); };
    var fl = function (f) { return f[1].split(' / ')[L(0, 1)] || f[1]; };
    var hasFlag = function (f, c) { return (f[2] || '').indexOf(c) >= 0; };

    function itemForm(t, it, done) {
      it = it || {};
      overlay(function (s, close) {
        s.appendChild(el('h3', null, t.i + ' ' + tn(t)));
        var inputs = {};
        t.f.forEach(function (f) {
          var inp;
          if (hasFlag(f, 'a')) { inp = el('select', 'pa-x-input'); inp.appendChild(el('option', null, '—', { value: '' })); (app().decryptedAccounts || []).forEach(function (a) { var o = el('option', null, (a.platform || '') + (a.email ? ' · ' + a.email : ''), { value: a.id }); if (a.id === it[f[0]]) o.selected = true; inp.appendChild(o); }); }
          else if (hasFlag(f, 'm')) { inp = el('textarea', 'pa-x-input'); inp.rows = 4; inp.value = it[f[0]] || ''; }
          else { inp = el('input', 'pa-x-input'); inp.value = it[f[0]] || ''; if (hasFlag(f, 'd')) inp.type = 'date'; else if (hasFlag(f, 's')) inp.type = 'password'; inp.autocomplete = 'off'; }
          inp.placeholder = fl(f); if (inp.tagName !== 'SELECT') inp.setAttribute('aria-label', fl(f)); inputs[f[0]] = inp; s.appendChild(inp);
          if (t.gen && f[0] === 'key') s.appendChild(row(btn('🎲 ' + L('توليد مفتاح عشوائي', 'Generate random key'), function () { inp.value = randKey(40, 'pa_'); inp.type = 'text'; })));
        });
        s.appendChild(row(btn(L('حفظ', 'Save'), async function () {
          var o = {}; t.f.forEach(function (f) { o[f[0]] = inputs[f[0]].value.trim(); });
          if (!o.name) { toast('⚠️', L('الاسم مطلوب', 'Name required')); return; }
          o.updated = Date.now(); await put('ext_dev_' + t.k + '_' + (it.id || uid()), o);
          await log(it.id ? 'DEV_ITEM_UPDATED' : 'DEV_ITEM_ADDED'); close(); done();
        }, 'primary'), btn(L('إلغاء', 'Cancel'), close)));
      });
    }
    function itemView(t, it) {
      overlay(function (s, close) {
        s.appendChild(el('h3', null, t.i + ' ' + it.name));
        t.f.forEach(function (f) {
          var v = it[f[0]]; if (!v || f[0] === 'name') return;
          if (hasFlag(f, 'a')) { var a = (app().decryptedAccounts || []).filter(function (x) { return x.id === v; })[0]; v = a ? a.platform : ''; if (!v) return; }
          var secret = hasFlag(f, 's'), shown = !secret, val = el('small', null, shown ? v : '••••••••'); val.style.wordBreak = 'break-all'; val.style.whiteSpace = 'pre-wrap';
          var info = el('div'); info.appendChild(el('strong', null, fl(f))); info.appendChild(val);
          var acts = el('div', 'pa-x-row');
          if (secret) acts.appendChild(btn('👁', function () { shown = !shown; val.textContent = shown ? v : '••••••••'; }));
          acts.appendChild(btn('📋', function () { copy(v); log('DEV_SECRET_COPIED'); }));
          var d = el('div', 'pa-x-item'); d.appendChild(info); d.appendChild(acts); s.appendChild(d);
        });
        s.appendChild(row(btn(L('إغلاق', 'Close'), close, 'primary')));
      });
    }
    var devState = { type: null, project: false };
    async function renderDev(body) {
      clear(body);
      if (devState.project) return renderProjects(body);
      if (!devState.type) {
        body.appendChild(note(L('اختر نوعًا. كل السجلات مشفرة؛ إظهار السر أو نسخه يتطلب فتح الخزنة، وعرض الأسرار يتطلب تحققًا إضافيًا.', 'Pick a type. Everything is encrypted; revealing secrets needs extra verification.')));
        body.appendChild(row(btn('🗂️ ' + L('خزنة أسرار المشاريع', 'Project secrets vault'), function () { devState.project = true; renderDev(body); }, 'primary'), btn('🔎 ' + L('فاحص الأسرار في الأكواد', 'Code secret scanner'), function () { scanner(); })));
        TYPES.forEach(function (t) { body.appendChild(btn(t.i + ' ' + tn(t), function () { devState.type = t; renderDev(body); }, 'pa-x-block')).style.cssText = 'display:block;width:100%;text-align:start;margin:6px 0'; });
        return;
      }
      var t = devState.type, list = await items('ext_dev_' + t.k + '_');
      body.appendChild(row(btn('‹ ' + L('رجوع', 'Back'), function () { devState.type = null; renderDev(body); }), btn('➕ ' + L('إضافة', 'Add'), function () { itemForm(t, null, function () { renderDev(body); }); }, 'primary')));
      body.appendChild(el('h3', null, t.i + ' ' + tn(t)));
      if (!list.length) body.appendChild(note(L('لا عناصر بعد.', 'No items yet.')));
      list.sort(function (a, b) { return (b.updated || 0) - (a.updated || 0); }).forEach(function (it) {
        var info = el('div'); info.appendChild(el('strong', null, it.name)); var sub = [it.service, it.host, it.provider, it.domain, it.project && ('📁 ' + it.project)].filter(Boolean).join(' · '); if (sub) info.appendChild(el('small', null, sub));
        if (it.expires) { var days = Math.round((new Date(it.expires) - Date.now()) / 864e5); if (!isNaN(days)) info.appendChild(el('small', null, '⏳ ' + (days < 0 ? L('منتهي', 'expired') : days + ' ' + L('يوم', 'days')))); }
        var d = el('div', 'pa-x-item'); d.style.flexWrap = 'wrap'; d.appendChild(info);
        d.appendChild(row(btn(L('عرض', 'Open'), async function () { if (await needAuth()) { itemView(t, it); log('DEV_ITEM_VIEWED'); } }), btn('✎', function () { itemForm(t, it, function () { renderDev(body); }); }), btn('🗑', async function () { if (!confirm(L('حذف العنصر؟', 'Delete item?'))) return; await DBManager.deleteRecord('settings', 'ext_dev_' + t.k + '_' + it.id); await log('DEV_ITEM_DELETED'); renderDev(body); }, 'danger')));
        body.appendChild(d);
      });
    }
    async function renderProjects(body) {
      clear(body); body.appendChild(row(btn('‹ ' + L('رجوع', 'Back'), function () { devState.project = false; renderDev(body); })));
      var groups = {};
      for (var i = 0; i < TYPES.length; i++) { var t = TYPES[i]; (await items('ext_dev_' + t.k + '_')).forEach(function (it) { var p = it.project || L('بدون مشروع', 'No project'); (groups[p] = groups[p] || []).push({ t: t, it: it }); }); }
      var keys = Object.keys(groups); if (!keys.length) body.appendChild(note(L('لا عناصر. أضف حقل «المشروع» لأي عنصر ليظهر هنا.', 'No items. Fill the Project field to group items here.')));
      keys.forEach(function (p) {
        body.appendChild(el('h3', null, '📁 ' + p + ' (' + groups[p].length + ')'));
        groups[p].forEach(function (g) { var d = el('div', 'pa-x-item'); d.appendChild(el('strong', null, g.t.i + ' ' + g.it.name)); d.appendChild(btn(L('عرض', 'Open'), async function () { if (await needAuth()) itemView(g.t, g.it); })); body.appendChild(d); });
      });
    }
    function scanner() {
      var P = [['AWS Access Key', /AKIA[0-9A-Z]{16}/g], ['GitHub token', /gh[pousr]_[A-Za-z0-9]{36,}/g], ['OpenAI/Stripe-style key', /\b(?:sk|rk)[-_](?:live|test|proj)?[-_]?[A-Za-z0-9_-]{20,}/g], ['Google API key', /AIza[0-9A-Za-z_-]{35}/g], ['Slack token', /xox[baprs]-[A-Za-z0-9-]{10,}/g], ['Private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/g], ['JWT', /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g], ['Hard-coded secret', /(?:password|passwd|secret|token|api[_-]?key)\s*[:=]\s*['"]?[^\s'"]{6,}/gi]];
      overlay(function (s, close) {
        s.appendChild(el('h3', null, '🔎 ' + L('فاحص الأسرار', 'Secret scanner'))); s.appendChild(note(L('الصق كودًا أو ملف إعدادات. الفحص محلي بالكامل ولا يُحفظ أي شيء.', 'Paste code or config. Scanning is fully local and nothing is stored.')));
        var ta = el('textarea', 'pa-x-input'); ta.rows = 8; s.appendChild(ta); var out = el('div'); s.appendChild(out);
        s.appendChild(row(btn(L('فحص', 'Scan'), function () {
          clear(out); var lines = ta.value.split('\n'), n = 0;
          lines.forEach(function (ln, idx) { P.forEach(function (p) { p[1].lastIndex = 0; var m; while ((m = p[1].exec(ln))) { n++; var v = m[0]; var d = el('div', 'pa-x-item'); d.appendChild(el('strong', null, '⚠️ ' + p[0] + ' — ' + L('سطر ', 'line ') + (idx + 1))); d.appendChild(el('small', null, v.slice(0, 4) + '…' + v.slice(-2))); out.appendChild(d); if (m.index === p[1].lastIndex) p[1].lastIndex++; } }); });
          out.insertBefore(note(n ? L('عُثر على ' + n + ' سرًا محتملًا. انقلها إلى الخزنة وأزلها من الكود.', n + ' possible secret(s) found. Move them to the vault and remove from code.') : L('لم يُعثر على أنماط أسرار معروفة (هذا لا يضمن الخلو الكامل).', 'No known secret patterns found (not a guarantee).')), out.firstChild);
        }, 'primary'), btn(L('مسح وإغلاق', 'Wipe & close'), function () { ta.value = ''; close(); })));
      });
    }

    /* ---------- 2) SUBSCRIPTIONS ---------- */
    async function renderSubs(body) {
      var subs = await items('ext_sub_'), refresh = function () { renderSubs(body); };
      clear(body);
      body.appendChild(row(btn('➕ ' + L('اشتراك', 'Add subscription'), function () { subForm(null, refresh); }, 'primary')));
      var totals = {}, soon = [];
      subs.forEach(function (x) { var m = x.cycle === 'yearly' ? x.price / 12 : x.price; totals[x.cur || ''] = (totals[x.cur || ''] || 0) + (m || 0); if (x.next) { var d = Math.round((new Date(x.next) - Date.now()) / 864e5); if (d >= 0 && d <= 7) soon.push(x.name + ' (' + d + ')'); } });
      var ks = Object.keys(totals); if (ks.length) body.appendChild(note('💰 ' + L('الإجمالي الشهري: ', 'Monthly total: ') + ks.map(function (c) { return totals[c].toFixed(2) + ' ' + c; }).join(' + ')));
      if (soon.length) body.appendChild(note('⏰ ' + L('تتجدد خلال 7 أيام: ', 'Renewing within 7 days: ') + soon.join('، ')));
      if (!subs.length) body.appendChild(note(L('لا اشتراكات مسجلة.', 'No subscriptions yet.')));
      subs.sort(function (a, b) { return String(a.next || 'z').localeCompare(String(b.next || 'z')); }).forEach(function (x) {
        var info = el('div'); info.appendChild(el('strong', null, '💳 ' + x.name)); info.appendChild(el('small', null, x.price + ' ' + (x.cur || '') + ' / ' + (x.cycle === 'yearly' ? L('سنة', 'year') : L('شهر', 'month')) + (x.next ? ' · ' + x.next : '')));
        var d = el('div', 'pa-x-item'); d.appendChild(info); d.appendChild(row(btn('✎', function () { subForm(x, refresh); }), btn('🗑', async function () { if (!confirm(L('حذف الاشتراك؟', 'Delete?'))) return; await DBManager.deleteRecord('settings', 'ext_sub_' + x.id); refresh(); }, 'danger'))); body.appendChild(d);
      });
    }
    function subForm(x, done) {
      x = x || {}; overlay(function (s, close) {
        s.appendChild(el('h3', null, '💳 ' + L('اشتراك', 'Subscription'))); var f = {};
        [['name', L('الاسم', 'Name'), x.name], ['price', L('السعر', 'Price'), x.price], ['cur', L('العملة (USD/EGP…)', 'Currency'), x.cur]].forEach(function (a) { var i = el('input', 'pa-x-input'); i.placeholder = a[1]; i.value = a[2] == null ? '' : a[2]; if (a[0] === 'price') i.inputMode = 'decimal'; f[a[0]] = i; s.appendChild(i); });
        var c = el('select', 'pa-x-input'); [['monthly', L('شهري', 'Monthly')], ['yearly', L('سنوي', 'Yearly')]].forEach(function (o) { var op = el('option', null, o[1], { value: o[0] }); if (x.cycle === o[0]) op.selected = true; c.appendChild(op); }); s.appendChild(c);
        var d = el('input', 'pa-x-input'); d.type = 'date'; d.value = x.next || ''; s.appendChild(d);
        s.appendChild(row(btn(L('حفظ', 'Save'), async function () { if (!f.name.value.trim()) return; await put('ext_sub_' + (x.id || uid()), { name: f.name.value.trim(), price: parseFloat(f.price.value) || 0, cur: f.cur.value.trim(), cycle: c.value, next: d.value }); close(); done(); }, 'primary'), btn(L('إلغاء', 'Cancel'), close)));
      });
    }

    /* ---------- 3) ADVANCED SEARCH ---------- */
    async function renderSearch(body) {
      clear(body); var inp = el('input', 'pa-x-input'); inp.placeholder = L('🔍 ابحث في الحسابات وجهات الاتصال والأسرار (بالأسماء فقط)', '🔍 Search accounts, contacts, dev items (names only)'); body.appendChild(inp);
      var res = el('div'); body.appendChild(res);
      var data = { acc: app().decryptedAccounts || [], con: await items('ext_contact_'), sub: await items('ext_sub_'), dev: [] };
      for (var i = 0; i < TYPES.length; i++) (await items('ext_dev_' + TYPES[i].k + '_')).forEach(function (it) { data.dev.push({ t: TYPES[i], it: it }); });
      var run = function () {
        clear(res); var q = inp.value.trim().toLowerCase(); if (!q) return; var hits = [];
        data.acc.forEach(function (a) { if ([a.platform, a.email, a.url, a.notes].join(' ').toLowerCase().indexOf(q) >= 0) hits.push('🔐 ' + (a.platform || '') + (a.email ? ' · ' + a.email : '')); });
        data.con.forEach(function (c) { if ([c.name, (c.phones || []).join(' '), c.email, c.address, c.notes].join(' ').toLowerCase().indexOf(q) >= 0) hits.push('👤 ' + c.name); });
        data.sub.forEach(function (s) { if (String(s.name).toLowerCase().indexOf(q) >= 0) hits.push('💳 ' + s.name); });
        data.dev.forEach(function (d) { var it = d.it, txt = [it.name, it.service, it.host, it.provider, it.domain, it.project, it.engine, it.pkg, it.file].join(' ').toLowerCase(); if (txt.indexOf(q) >= 0) hits.push(d.t.i + ' ' + it.name); });
        if (!hits.length) res.appendChild(note(L('لا نتائج.', 'No results.'))); hits.slice(0, 60).forEach(function (h) { var d = el('div', 'pa-x-item'); d.appendChild(el('strong', null, h)); res.appendChild(d); });
      };
      inp.addEventListener('input', run);
    }

    /* ---------- 4) RELATION MAP ---------- */
    function host(u) { try { return new URL(/^https?:/i.test(u) ? u : 'https://' + u).hostname.replace(/^www\./, ''); } catch (_) { return ''; } }
    /* ---- network graph: accounts <-> shared email hubs / domain hubs ---- */
    function drawGraph(body, byId, byDom) {
      var NS = 'http://www.w3.org/2000/svg', nodes = [], edges = [], idx = {};
      function node(key, label, kind) { if (idx[key] === undefined) { idx[key] = nodes.length; nodes.push({ key: key, label: label, kind: kind, x: 0, y: 0, vx: 0, vy: 0, deg: 0 }); } return idx[key]; }
      var groups = [['id', byId], ['dom', byDom]];
      groups.forEach(function (g) { var map = g[1]; Object.keys(map).forEach(function (k) {
        if (map[k].length < 2) return; var h = node(g[0] + ':' + k, k, g[0]);
        map[k].forEach(function (a, i) { var n = node('acc:' + (a.id || a.platform + '|' + a.email + '|' + i), a.platform || a.email || '?', 'acc'); edges.push([h, n, g[0]]); nodes[h].deg++; nodes[n].deg++; }); }); });
      if (!edges.length || nodes.length > 220) return;
      var W = 340, H = 420, svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.style.cssText = 'width:100%;height:60vh;max-height:520px;touch-action:none;border-radius:16px;background:rgba(128,128,128,.08)';
      nodes.forEach(function (n, i) { var a = i * 2.399963; var r = 30 + 10 * Math.sqrt(i); n.x = W / 2 + r * Math.cos(a) * 0.9; n.y = H / 2 + r * Math.sin(a) * 0.9; });
      function tick(k) {
        for (var s = 0; s < k; s++) {
          for (var i = 0; i < nodes.length; i++) for (var j = i + 1; j < nodes.length; j++) { var a = nodes[i], b = nodes[j], dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy + 0.01, f = 900 / d2, d = Math.sqrt(d2); dx /= d; dy /= d; a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f; }
          edges.forEach(function (e) { var a = nodes[e[0]], b = nodes[e[1]], dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy) + 0.01, f = (d - 48) * 0.04; a.vx += dx / d * f; a.vy += dy / d * f; b.vx -= dx / d * f; b.vy -= dy / d * f; });
          nodes.forEach(function (n) { if (n.fixed) { n.vx = n.vy = 0; return; } n.vx += (W / 2 - n.x) * 0.004; n.vy += (H / 2 - n.y) * 0.004; n.vx *= 0.82; n.vy *= 0.82; n.x = Math.max(14, Math.min(W - 14, n.x + n.vx)); n.y = Math.max(14, Math.min(H - 14, n.y + n.vy)); });
        }
      }
      tick(300);
      var COL = { id: '#6D28D9', dom: '#1F51AE', acc: '#D4AF37' }, lines = [], circles = [], texts = [];
      function mk(tag, attrs) { var e = document.createElementNS(NS, tag); Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); }); svg.appendChild(e); return e; }
      edges.forEach(function (e) { lines.push(mk('line', { stroke: COL[e[2]], 'stroke-opacity': '.55', 'stroke-width': '1.4' })); });
      var info = el('div', 'pa-x-item'); info.appendChild(el('small', null, L('اضغط على أي نقطة لرؤية ارتباطاتها، واسحبها لتحريكها.', 'Tap a node to see its links; drag to move it.')));
      nodes.forEach(function (n, i) {
        var hub = n.kind !== 'acc', c = mk('circle', { r: hub ? 9 : 6.5, fill: COL[n.kind], stroke: '#fff', 'stroke-width': '1.2', style: 'cursor:pointer' });
        var t = mk('text', { 'font-size': '8.5', 'text-anchor': 'middle', fill: 'currentColor', 'pointer-events': 'none' }); t.textContent = n.label.length > 16 ? n.label.slice(0, 15) + '…' : n.label;
        circles.push(c); texts.push(t);
        var drag = false;
        c.addEventListener('pointerdown', function (ev) { drag = true; n.fixed = true; c.setPointerCapture(ev.pointerId); ev.preventDefault(); show(i); });
        c.addEventListener('pointermove', function (ev) { if (!drag) return; var r = svg.getBoundingClientRect(); n.x = (ev.clientX - r.left) / r.width * W; n.y = (ev.clientY - r.top) / r.height * H; tick(4); paint(); });
        c.addEventListener('pointerup', function () { drag = false; n.fixed = false; });
      });
      function show(i) {
        var linked = {}; linked[i] = 1; edges.forEach(function (e) { if (e[0] === i) linked[e[1]] = 1; if (e[1] === i) linked[e[0]] = 1; });
        nodes.forEach(function (n, k) { circles[k].setAttribute('opacity', linked[k] ? '1' : '.25'); texts[k].setAttribute('opacity', linked[k] ? '1' : '.25'); });
        lines.forEach(function (ln, k) { var e = edges[k]; ln.setAttribute('opacity', (e[0] === i || e[1] === i) ? '1' : '.15'); });
        var names = nodes.filter(function (n, k) { return linked[k] && k !== i; }).map(function (n) { return n.label; });
        clear(info); info.appendChild(el('strong', null, nodes[i].label + ' — ' + names.length)); info.appendChild(el('small', null, names.slice(0, 12).join(' · ') + (names.length > 12 ? ' …' : '')));
      }
      function paint() {
        edges.forEach(function (e, k) { var a = nodes[e[0]], b = nodes[e[1]]; lines[k].setAttribute('x1', a.x); lines[k].setAttribute('y1', a.y); lines[k].setAttribute('x2', b.x); lines[k].setAttribute('y2', b.y); });
        nodes.forEach(function (n, k) { circles[k].setAttribute('cx', n.x); circles[k].setAttribute('cy', n.y); texts[k].setAttribute('x', n.x); texts[k].setAttribute('y', n.y + (n.kind === 'acc' ? 17 : 20)); });
      }
      paint(); body.appendChild(svg); body.appendChild(info);
      var lg = el('div', 'pa-x-item'); lg.appendChild(el('small', null, L('🟣 هوية/إيميل مشترك   🔵 دومين مشترك   🟡 حساب', 'Purple: shared identity · Blue: shared domain · Gold: account'))); body.appendChild(lg);
    }
    async function renderMap(body) {
      clear(body); var acc = app().decryptedAccounts || [], byId = {}, byDom = {};
      acc.forEach(function (a) { var e = (a.email || '').toLowerCase().trim(); if (e) (byId[e] = byId[e] || []).push(a); var h = host(a.url || a.importUrl || ''); if (h) (byDom[h] = byDom[h] || []).push(a); });
      body.appendChild(note(L('يربط الحسابات التي تشترك في نفس المعرّف/البريد أو نفس النطاق، لتعرف ما الذي يتأثر إذا تعرّض حساب للاختراق.', 'Links accounts sharing an identity/email or a domain, so you know what is affected if one is breached.')));
      drawGraph(body, byId, byDom);
      var any = false, sec = function (title, map) { Object.keys(map).filter(function (k) { return map[k].length > 1; }).sort(function (a, b) { return map[b].length - map[a].length; }).forEach(function (k) { any = true; var d = el('div', 'pa-x-item'); var i = el('div'); i.appendChild(el('strong', null, title + ' ' + k + ' (' + map[k].length + ')')); i.appendChild(el('small', null, map[k].map(function (a) { return a.platform || ''; }).join('، '))); d.appendChild(i); body.appendChild(d); }); };
      sec('📧', byId); sec('🌐', byDom); if (!any) body.appendChild(note(L('لا توجد روابط مشتركة.', 'No shared links found.')));
    }

    /* ---------- 5) VAULT AUDIT ---------- */
    function lev(a, b) { var m = a.length, n = b.length, d = []; for (var i = 0; i <= m; i++) d[i] = [i]; for (var j = 1; j <= n; j++) d[0][j] = j; for (i = 1; i <= m; i++) for (j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[m][n]; }
    function weakPw(p) { var c = 0; if (/[a-z]/.test(p)) c++; if (/[A-Z]/.test(p)) c++; if (/\d/.test(p)) c++; if (/[^A-Za-z0-9]/.test(p)) c++; return p.length < 10 || c < 3; }
    async function renderAudit(body) {
      clear(body); var acc = (app().decryptedAccounts || []).filter(function (a) { return a.pass; }), now = Date.now();
      var weak = acc.filter(function (a) { return weakPw(a.pass); }), old = acc.filter(function (a) { return now - (a.updatedAt || a.createdAt || now) > 180 * 864e5; }), no2 = acc.filter(function (a) { return !a.totp; }), nourl = acc.filter(function (a) { return !a.url && !a.importUrl; });
      var seen = {}; acc.forEach(function (a) { (seen[a.pass] = seen[a.pass] || []).push(a); }); var dup = []; Object.keys(seen).forEach(function (k) { if (seen[k].length > 1) dup = dup.concat(seen[k]); });
      var sim = [], base = function (p) { return p.toLowerCase().replace(/[\d\W_]+$/g, ''); };
      var cap = acc.slice(0, 300); for (var i = 0; i < cap.length; i++) for (var j = i + 1; j < cap.length; j++) { var a = cap[i].pass, b = cap[j].pass; if (a === b || a.length < 6 || b.length < 6) continue; if (base(a) === base(b) || (Math.abs(a.length - b.length) <= 3 && 1 - lev(a, b) / Math.max(a.length, b.length) >= 0.8)) sim.push((cap[i].platform || '') + ' ↔ ' + (cap[j].platform || '')); }
      var line = function (ic, t, arr, names) { var d = el('div', 'pa-x-item'), i = el('div'); i.appendChild(el('strong', null, ic + ' ' + t + ': ' + arr.length)); if (arr.length) i.appendChild(el('small', null, (names || arr.map(function (a) { return a.platform || a.email || ''; })).slice(0, 6).join('، ') + (arr.length > 6 ? '…' : ''))); d.appendChild(i); body.appendChild(d); };
      line('⚠️', L('ضعيفة', 'Weak'), weak); line('♻️', L('مكررة تمامًا', 'Identical'), dup); line('🧬', L('متشابهة', 'Similar'), sim, sim); line('🕰️', L('لم تتغير منذ 180 يومًا', 'Unchanged for 180 days'), old); line('🔑', L('بدون 2FA', 'No 2FA'), no2); line('🔗', L('بدون رابط موقع', 'No site URL'), nourl);
      body.appendChild(row(btn('🧹 ' + L('تنظيف المكرر تمامًا', 'Remove exact duplicates'), async function () { if (confirm(L('نقل النسخ المكررة تمامًا إلى سلة المحذوفات؟', 'Move exact duplicates to trash?'))) { await app().removeExactDuplicates(); log('DUPLICATES_CLEANED'); renderAudit(body); } })));
      body.appendChild(el('h3', null, '🌐 ' + L('فحص تطابق النطاق', 'Domain match check'))); var u = el('input', 'pa-x-input'); u.placeholder = 'https://example.com'; body.appendChild(u); var out = el('div'); body.appendChild(out);
      body.appendChild(row(btn(L('تحقق', 'Check'), function () {
        clear(out); var h = host(u.value.trim()); if (!h) { out.appendChild(note(L('أدخل رابطًا صحيحًا.', 'Enter a valid URL.'))); return; }
        var known = acc.map(function (a) { return { a: a, h: host(a.url || a.importUrl || '') }; }).filter(function (x) { return x.h; });
        var exact = known.filter(function (x) { return h === x.h || h.endsWith('.' + x.h); }), near = known.filter(function (x) { return x.h !== h && !h.endsWith('.' + x.h) && lev(h.split('.').slice(-2).join('.'), x.h.split('.').slice(-2).join('.')) <= 2; });
        if (exact.length) out.appendChild(note('✅ ' + L('النطاق يطابق: ', 'Matches: ') + exact.map(function (x) { return x.a.platform; }).join('، ')));
        if (near.length) out.appendChild(note('🚨 ' + L('تحذير: النطاق يشبه نطاقًا محفوظًا لكنه مختلف (قد يكون تصيّدًا): ', 'Warning: looks like a saved domain but differs (possible phishing): ') + near.map(function (x) { return x.h; }).join('، ')));
        if (!exact.length && !near.length) out.appendChild(note(L('لا حساب محفوظ لهذا النطاق؛ لا تُدخل بيانات حساب موجود عليه.', 'No saved account for this domain; do not enter existing credentials there.')));
      }, 'primary')));
    }

    /* ---------- 6) BACKUP TOOLS ---------- */
    async function sha(buf) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf))).map(function (b) { return b.toString(16).padStart(2, '0'); }).join(''); }
    async function readCsvRows(file) {
      var a = app(), text = await file.text();
      if (text.trimStart().indexOf('{"format":"PassAura-Encrypted-CSV"') === 0) { var pw = prompt(L('كلمة مرور الملف المشفر:', 'Encrypted file password:')); if (!pw) return null; try { text = await a.decryptCSVText(text, pw); } catch (_) { toast('❌', L('كلمة مرور خاطئة', 'Wrong password')); return null; } }
      var rows = a.parseCSV(text.replace(/^\uFEFF/, '')); if (rows.length < 2) return null; var map = a.csvHeaderMap(rows[0]);
      return rows.slice(1).map(function (r) { return a.normalizeImportedAccount(r, map); }).filter(Boolean);
    }
    var K = function (x) { return ((x.platform || '') + '|' + (x.email || '')).toLowerCase(); };
    async function renderBackup(body) {
      clear(body); var out = el('div');
      body.appendChild(note(L('أدوات محلية للنسخ الاحتياطية بصيغة CSV (عادي أو مشفر). لا تغادر الملفات جهازك.', 'Local tools for CSV backups (plain or encrypted). Files never leave your device.')));
      var f1 = el('input', null, null, { type: 'file', hidden: 'hidden' }), f2 = el('input', null, null, { type: 'file', hidden: 'hidden', accept: '.csv,.txt,.json' }), f3 = el('input', null, null, { type: 'file', hidden: 'hidden', accept: '.csv,.txt,.json' }), cmpA = null;
      f1.addEventListener('change', async function () { var f = f1.files[0]; if (!f) return; clear(out); var buf = await f.arrayBuffer(), txt = new TextDecoder().decode(buf), st = '❓ ' + L('صيغة غير معروفة', 'Unknown format'); try { var j = JSON.parse(txt); if (j.format === 'PassAura-Encrypted-CSV') st = (j.salt && j.iv && j.data && j.cipher) ? '✅ ' + L('ملف CSV مشفر سليم الهيكل', 'Encrypted CSV, structure OK') : '❌ ' + L('هيكل ناقص', 'Incomplete structure'); else st = '✅ JSON'; } catch (_) { var r = app().parseCSV(txt); st = r.length > 1 ? '✅ CSV · ' + (r.length - 1) + ' ' + L('صف', 'rows') : st; } out.appendChild(note(st)); out.appendChild(note('SHA-256: ' + (await sha(buf)))); });
      f2.addEventListener('change', async function () { var f = f2.files[0]; if (!f) return; var rows = await readCsvRows(f); if (!rows) return; if (!cmpA) { cmpA = rows; toast('1️⃣', L('الملف الأول جاهز؛ اختر الثاني', 'First file ready; choose the second')); f2.value = ''; return; }
        var A = {}, B = {}; cmpA.forEach(function (x) { A[K(x)] = x; }); rows.forEach(function (x) { B[K(x)] = x; }); clear(out);
        var added = Object.keys(B).filter(function (k) { return !A[k]; }), removed = Object.keys(A).filter(function (k) { return !B[k]; }), changed = Object.keys(B).filter(function (k) { return A[k] && A[k].pass !== B[k].pass; });
        [['➕', L('أضيف', 'Added'), added], ['➖', L('حُذف', 'Removed'), removed], ['✏️', L('تغيّرت كلمة المرور', 'Password changed'), changed]].forEach(function (g) { var d = el('div', 'pa-x-item'), i = el('div'); i.appendChild(el('strong', null, g[0] + ' ' + g[1] + ': ' + g[2].length)); if (g[2].length) i.appendChild(el('small', null, g[2].slice(0, 8).map(function (k) { return k.replace('|', ' · '); }).join('، '))); d.appendChild(i); out.appendChild(d); }); cmpA = null; f2.value = ''; });
      f3.addEventListener('change', async function () { var f = f3.files[0]; if (!f) return; var rows = await readCsvRows(f); if (!rows) { toast('❌', L('ملف غير مدعوم', 'Unsupported file')); return; } clear(out);
        var have = {}; (app().decryptedAccounts || []).forEach(function (a) { have[K(a)] = 1; }); var boxes = [];
        out.appendChild(note(L('اختر الحسابات المراد استعادتها (المكررة معطّلة):', 'Choose accounts to restore (duplicates disabled):')));
        rows.forEach(function (r) { var cb = el('input', null, null, { type: 'checkbox' }); var dupe = !!have[K(r)]; cb.disabled = dupe; var d = el('label', 'pa-x-item'); var i = el('div'); i.appendChild(el('strong', null, (r.platform || '?') + (r.email ? ' · ' + r.email : ''))); if (dupe) i.appendChild(el('small', null, L('موجود مسبقًا', 'already exists'))); d.appendChild(i); d.appendChild(cb); out.appendChild(d); boxes.push([cb, r]); });
        out.appendChild(row(btn(L('استعادة المحدد', 'Restore selected'), async function () {
          var n = 0; for (var i = 0; i < boxes.length; i++) { if (!boxes[i][0].checked) continue; var r = boxes[i][1], clean = { platform: r.platform, email: r.email, pass: r.pass, totp: r.totp || '', isFavorite: !!r.isFavorite, updatedAt: Date.now(), url: r.importUrl || '', notes: r.importNotes || '' }; var enc = await CryptoManager.sendToWorker('encryptWithSession', { data: clean }); await DBManager.saveRecord('vault', { id: crypto.randomUUID(), algoVersion: CryptoManager.currentAlgoVersion, iv: enc.iv, data: enc.data, createdAt: Date.now() }); n++; }
          await app().reloadAccounts(); await log('SELECTIVE_RESTORE'); toast('📥', L('تمت استعادة ' + n + ' حساب', n + ' account(s) restored')); clear(out);
        }, 'primary'))); f3.value = ''; });
      body.appendChild(row(btn('🧪 ' + L('فحص سلامة ملف', 'Check file integrity'), function () { f1.click(); }), btn('⚖️ ' + L('مقارنة نسختين', 'Compare two backups'), function () { f2.click(); }), btn('🎯 ' + L('استعادة انتقائية', 'Selective restore'), function () { f3.click(); }), f1, f2, f3));
      body.appendChild(note(L('للمقارنة: اختر الملف الأول ثم اضغط الزر مرة أخرى لاختيار الثاني.', 'To compare: pick the first file, then press the button again for the second.'))); body.appendChild(out);
    }

    makeCard('paDevCard', '🧑‍💻', L('أدوات المطورين والأسرار', 'Developer secrets'), L('17 مديرًا: API وSSH وSSL وDocker وDB وغيرها', '17 managers: API, SSH, SSL, Docker, DB…'), function (b) { devState.type = null; devState.project = false; return renderDev(b); });
    makeCard('paSubsCard', '💳', L('مدير الاشتراكات', 'Subscriptions manager'), L('تجديدات وإجمالي شهري', 'Renewals and monthly total'), renderSubs);
    makeCard('paSearchCard', '🔎', L('البحث المتقدم', 'Advanced search'), L('في الحسابات والجهات والأسرار', 'Across accounts, contacts, secrets'), renderSearch);
    makeCard('paMapCard', '🕸️', L('خريطة ترابط الحسابات', 'Account relation map'), L('معرّفات ونطاقات مشتركة', 'Shared identities and domains'), renderMap);
    makeCard('paAuditCard', '🧰', L('تدقيق الخزنة', 'Vault audit'), L('ضعيفة/متشابهة/قديمة/نطاق مشبوه', 'Weak/similar/old/suspicious domain'), renderAudit);
    makeCard('paBackupToolsCard', '🗂️', L('أدوات النسخ الاحتياطي', 'Backup tools'), L('سلامة ومقارنة واستعادة انتقائية', 'Integrity, compare, selective restore'), renderBackup);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
