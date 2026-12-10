/* PassAura 3.12 extras: encrypted file vault, secure contacts, security activity log,
 * secure-clipboard options, security dashboard and keyboard (Gboard / Samsung) suggestions card.
 * Everything sensitive is sealed with the vault session key (AES-256-GCM, via CryptoManager) before it
 * reaches storage. No plaintext file or contact is ever written. Records live in the 'settings' store under
 * the "ext_" prefix, so they follow the normal encrypted backup. */
(function () {
  'use strict';
  var MAX_FILE = 3 * 1024 * 1024, MAX_TOTAL = 30 * 1024 * 1024;
  var NATIVE = function () { return window.PassAuraAndroid || null; };
  var app = function () { return window.passAuraApp; };
  var isEn = function () { return window.PassAuraI18n && PassAuraI18n.current === 'en'; };
  var L = function (a, e) { return isEn() ? e : a; };
  var unlocked = function () { var a = app(); return !!(a && a.sessionKeys && !a.isDecoyMode); };
  var toast = function (i, m) { try { app().showToast(i, m); } catch (_) { } };
  var uid = function () { return (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)); };

  function el(tag, cls, text, attrs) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function btn(text, fn, cls) { var b = el('button', 'pa-x-btn ' + (cls || ''), text, { type: 'button' }); b.addEventListener('click', fn); return b; }
  function row() { var r = el('div', 'pa-x-row'); for (var i = 0; i < arguments.length; i++) r.appendChild(arguments[i]); return r; }
  function note(t) { return el('p', 'pa-x-note', t); }
  function fmtSize(n) { return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }

  function toB64(u8) { var s = '', C = 0x8000; for (var i = 0; i < u8.length; i += C) s += String.fromCharCode.apply(null, u8.subarray(i, i + C)); return btoa(s); }
  function fromB64(b) { var s = atob(b), u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }

  /* ---------- sealed storage ---------- */
  async function seal(obj) {
    var r = await CryptoManager.sendToWorker('encryptWithSession', { data: obj });
    return { iv: toB64(Uint8Array.from(r.iv)), ct: toB64(Uint8Array.from(r.data)) };
  }
  async function unseal(rec) {
    return CryptoManager.sendToWorker('decryptWithSession', { encrypted: { iv: Array.from(fromB64(rec.iv)), data: Array.from(fromB64(rec.ct)) } });
  }
  async function put(key, obj) { var s = await seal(obj); await DBManager.saveRecord('settings', { key: key, iv: s.iv, ct: s.ct, updatedAt: Date.now() }); }
  async function listRecs(prefix) { return (await DBManager.getAllRecords('settings')).filter(function (r) { return r.key && r.key.indexOf(prefix) === 0 && r.ct; }); }
  async function log(action) {
    try { if (unlocked()) await AuditManager.log(action, {}, app().sessionKeys.macKey); } catch (_) { }
  }
  async function needAuth() { return unlocked() && await app().requireSensitiveAuth(); }

  /* ---------- styles ---------- */
  function injectStyle() {
    if (document.getElementById('paExtraStyle')) return;
    var s = el('style'); s.id = 'paExtraStyle';
    s.textContent = [
      '.pa-x-body{padding:6px 2px}',
      '.pa-x-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0}',
      '.pa-x-btn{border:1px solid var(--border,#e2e8f0);background:var(--surface,#fff);color:var(--text,#111827);border-radius:12px;padding:9px 13px;font:inherit;font-size:13px;cursor:pointer}',
      '.pa-x-btn.primary{background:var(--primary,#1F51AE);border-color:var(--primary,#1F51AE);color:#fff}',
      '.pa-x-btn.danger{color:#b91c1c;border-color:#fecaca}',
      '.pa-x-input{width:100%;box-sizing:border-box;border:1px solid var(--border,#e2e8f0);background:var(--surface,#fff);color:var(--text,#111827);border-radius:12px;padding:10px 12px;font:inherit;margin:4px 0}',
      '.pa-x-note{font-size:12px;color:var(--text-secondary,#64748B);margin:6px 0;line-height:1.7}',
      '.pa-x-item{display:flex;gap:10px;align-items:center;justify-content:space-between;border:1px solid var(--border,#e2e8f0);border-radius:14px;padding:10px 12px;margin:8px 0;background:var(--surface,#fff);color:var(--text,#111827)}',
      '.pa-x-item small{display:block;color:var(--text-secondary,#64748B);font-size:11px;margin-top:2px}',
      '.pa-x-chip{border:1px solid var(--border,#e2e8f0);background:var(--surface,#fff);color:var(--text,#111827);border-radius:99px;padding:6px 12px;font-size:12px;cursor:pointer}',
      '.pa-x-chip.on{background:var(--primary,#1F51AE);color:#fff;border-color:var(--primary,#1F51AE)}',
      '.pa-x-score{font-size:46px;font-weight:800;text-align:center;margin:6px 0}',
      '.pa-x-overlay{position:fixed;inset:0;z-index:99990;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;padding:16px}',
      '.pa-x-sheet{background:var(--surface,#fff);color:var(--text,#111827);border-radius:18px;padding:16px;max-width:520px;width:100%;max-height:88vh;overflow:auto}',
      '.pa-x-sheet img{max-width:100%;border-radius:12px}',
    ].join('\n');
    document.head.appendChild(s);
  }

  /* ---------- card plumbing ---------- */
  function makeCard(id, icon, title, desc, render) {
    var host = document.querySelector('#settingsTab .settings-grid') || document.getElementById('settingsTab');
    if (!host || document.getElementById(id)) return null;
    var card = el('section', 'settings-card'); card.id = id;
    var h = el('div', 'settings-card-header');
    h.appendChild(el('span', 'settings-icon', icon));
    var d = el('div'); d.appendChild(el('h3', null, title)); d.appendChild(el('p', null, desc)); h.appendChild(d);
    var body = el('div', 'pa-x-body'); card.appendChild(h); card.appendChild(body); host.appendChild(card);
    var go = function () {
      clear(body);
      if (!unlocked()) { body.appendChild(note(L('افتح الخزنة الحقيقية أولًا لاستخدام هذا القسم.', 'Unlock the real vault first to use this section.'))); return; }
      Promise.resolve(render(body)).catch(function (e) { body.appendChild(note('⚠️ ' + (e && e.message || e))); });
    };
    new MutationObserver(function () { if (card.classList.contains('sp-open')) go(); }).observe(card, { attributes: true, attributeFilter: ['class'] });
    card.__render = go;
    return { card: card, body: body, refresh: go };
  }
  function overlay(build) {
    var o = el('div', 'pa-x-overlay'), s = el('div', 'pa-x-sheet'); o.appendChild(s);
    var close = function () { if (o.parentNode) o.parentNode.removeChild(o); };
    o.addEventListener('click', function (e) { if (e.target === o) close(); });
    build(s, close); document.body.appendChild(o); return close;
  }

  /* ======================= 1) ENCRYPTED FILE VAULT ======================= */
  var fileFolder = '';
  async function fileMetas() {
    var out = [];
    var recs = await listRecs('ext_filem_');
    for (var i = 0; i < recs.length; i++) { try { var m = await unseal(recs[i]); m.id = recs[i].key.slice('ext_filem_'.length); out.push(m); } catch (_) { } }
    out.sort(function (a, b) { return (b.added || 0) - (a.added || 0); });
    return out;
  }
  async function getFolders() { var r = await DBManager.getRecord('settings', 'ext_folders'); if (!r) return []; try { return await unseal(r); } catch (_) { return []; } }
  async function readFileBytes(id) { var r = await DBManager.getRecord('settings', 'ext_filed_' + id); if (!r) throw new Error('missing'); return (await unseal(r)).b; }
  async function addFiles(fileList, folder) {
    var metas = await fileMetas(), total = metas.reduce(function (n, m) { return n + (m.size || 0); }, 0), added = 0;
    for (var i = 0; i < fileList.length; i++) {
      var f = fileList[i];
      if (f.size > MAX_FILE) { toast('⚠️', f.name + ': ' + L('أكبر من 3 MB', 'larger than 3 MB')); continue; }
      if (total + f.size > MAX_TOTAL) { toast('⚠️', L('تجاوزت سعة الخزنة (30 MB)', 'Vault file limit (30 MB) reached')); break; }
      var b64 = toB64(new Uint8Array(await f.arrayBuffer())), id = uid();
      await put('ext_filed_' + id, { b: b64 });
      await put('ext_filem_' + id, { name: f.name, mime: f.type || 'application/octet-stream', size: f.size, folder: folder || '', added: Date.now() });
      total += f.size; added++;
    }
    if (added) { await log('FILE_VAULT_ADDED'); toast('🔐', L('تم تشفير ' + added + ' ملف وحفظه', added + ' file(s) encrypted and saved')); }
  }
  async function saveDecrypted(m) {
    if (!(await needAuth())) return;
    var b64 = await readFileBytes(m.id), N = NATIVE();
    if (N && N.saveFileBase64) { N.saveFileBase64(m.name, m.mime, b64); }
    else {
      var url = URL.createObjectURL(new Blob([fromB64(b64)], { type: m.mime })), a = el('a'); a.href = url; a.download = m.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    }
    await log('FILE_VAULT_EXPORTED_PLAIN');
  }
  async function exportEncrypted(m) {
    if (!(await needAuth())) return;
    var pw = prompt(L('اختر كلمة مرور لتشفير الملف المصدَّر:', 'Choose a password to encrypt the exported file:'));
    if (!pw) return;
    var payload = await app().encryptCSVText(JSON.stringify({ t: 'passaura-file', name: m.name, mime: m.mime, folder: m.folder, data: await readFileBytes(m.id) }), pw);
    await app().downloadTextFile(m.name + '.paxfile', 'application/json', payload);
    await log('FILE_VAULT_EXPORTED_ENCRYPTED');
  }
  async function importEncrypted(file, folder) {
    var pw = prompt(L('كلمة مرور الملف المشفر:', 'Password of the encrypted file:'));
    if (!pw) return;
    var obj;
    try { obj = JSON.parse(await app().decryptCSVText(await file.text(), pw)); } catch (_) { toast('❌', L('كلمة المرور خاطئة أو الملف غير صالح', 'Wrong password or invalid file')); return; }
    if (!obj || obj.t !== 'passaura-file') { toast('❌', L('ملف غير صالح', 'Invalid file')); return; }
    var id = uid(), size = Math.floor(obj.data.length * 3 / 4);
    await put('ext_filed_' + id, { b: obj.data });
    await put('ext_filem_' + id, { name: obj.name, mime: obj.mime, size: size, folder: folder || obj.folder || '', added: Date.now() });
    await log('FILE_VAULT_IMPORTED'); toast('✅', L('تم استيراد الملف', 'File imported'));
  }
  async function viewImage(m) {
    if (!(await needAuth())) return;
    var b64 = await readFileBytes(m.id);
    overlay(function (s, close) { var img = el('img'); img.src = 'data:' + m.mime + ';base64,' + b64; s.appendChild(img); s.appendChild(row(btn(L('إغلاق', 'Close'), function () { img.removeAttribute('src'); close(); }, 'primary'))); });
    await log('FILE_VAULT_OPENED');
  }
  async function renderFiles(body) {
    var metas = await fileMetas(), folders = await getFolders();
    metas.forEach(function (m) { if (m.folder && folders.indexOf(m.folder) < 0) folders.push(m.folder); });
    var refresh = function () { renderFiles(body); };
    clear(body);
    body.appendChild(note(L('الملفات تُشفَّر بـ AES-256-GCM قبل حفظها داخل الخزنة ولا تُكتب مكشوفة. الحد 3 MB للملف و30 MB للمجموع. فتح الملف يتطلب البصمة أو كلمة المرور.', 'Files are AES-256-GCM encrypted before storage and never written in the clear. Limit 3 MB per file, 30 MB total. Opening a file needs biometrics or your password.')));
    var chips = row(); var mk = function (label, val) { var c = el('button', 'pa-x-chip' + (fileFolder === val ? ' on' : ''), label, { type: 'button' }); c.addEventListener('click', function () { fileFolder = val; refresh(); }); chips.appendChild(c); };
    mk(L('الكل', 'All'), ''); folders.forEach(function (f) { mk('📁 ' + f, f); });
    chips.appendChild(btn('＋ ' + L('مجلد', 'Folder'), async function () {
      var n = (prompt(L('اسم المجلد:', 'Folder name:')) || '').trim(); if (!n || folders.indexOf(n) >= 0) return;
      folders.push(n); await put('ext_folders', folders); fileFolder = n; refresh();
    }));
    body.appendChild(chips);
    var pick = el('input', null, null, { type: 'file', multiple: 'multiple', accept: 'image/*,application/pdf,.doc,.docx,.txt', hidden: 'hidden' });
    pick.addEventListener('change', async function () { await addFiles(pick.files, fileFolder); refresh(); });
    var imp = el('input', null, null, { type: 'file', accept: '.paxfile,application/json', hidden: 'hidden' });
    imp.addEventListener('change', async function () { if (imp.files[0]) { await importEncrypted(imp.files[0], fileFolder); refresh(); } });
    body.appendChild(row(btn('➕ ' + L('إضافة ملفات', 'Add files'), function () { pick.click(); }, 'primary'), btn('⬇️ ' + L('استيراد ملف مشفر', 'Import encrypted'), function () { imp.click(); }), pick, imp));
    var shown = metas.filter(function (m) { return !fileFolder || m.folder === fileFolder; });
    if (!shown.length) body.appendChild(note(L('لا توجد ملفات هنا بعد.', 'No files here yet.')));
    shown.forEach(function (m) {
      var info = el('div'); info.appendChild(el('strong', null, (m.mime.indexOf('image/') === 0 ? '🖼️ ' : m.mime === 'application/pdf' ? '📄 ' : '📎 ') + m.name));
      info.appendChild(el('small', null, fmtSize(m.size) + (m.folder ? ' · 📁 ' + m.folder : '')));
      var acts = el('div', 'pa-x-row');
      if (m.mime.indexOf('image/') === 0) acts.appendChild(btn(L('عرض', 'View'), function () { viewImage(m); }));
      acts.appendChild(btn(L('حفظ', 'Save'), function () { saveDecrypted(m); }));
      acts.appendChild(btn(L('مشفّر', 'Enc.'), function () { exportEncrypted(m); }));
      acts.appendChild(btn('📁', async function () {
        var n = prompt(L('انقل إلى مجلد (اتركه فارغًا لإزالة التصنيف):', 'Move to folder (empty = none):'), m.folder || ''); if (n == null) return;
        var meta = { name: m.name, mime: m.mime, size: m.size, folder: n.trim(), added: m.added }; await put('ext_filem_' + m.id, meta); refresh();
      }));
      acts.appendChild(btn('🗑', async function () {
        if (!confirm(L('حذف الملف نهائيًا؟', 'Delete this file permanently?'))) return;
        await DBManager.deleteRecord('settings', 'ext_filem_' + m.id); await DBManager.deleteRecord('settings', 'ext_filed_' + m.id); await log('FILE_VAULT_DELETED'); refresh();
      }, 'danger'));
      var it = el('div', 'pa-x-item'); it.style.flexWrap = 'wrap'; it.appendChild(info); it.appendChild(acts); body.appendChild(it);
    });
  }

  /* ======================= 2) SECURE CONTACTS ======================= */
  async function contacts() {
    var out = [], recs = await listRecs('ext_contact_');
    for (var i = 0; i < recs.length; i++) { try { var c = await unseal(recs[i]); c.id = recs[i].key.slice('ext_contact_'.length); out.push(c); } catch (_) { } }
    out.sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); });
    return out;
  }
  function contactForm(c, done) {
    c = c || {}; var em = c.emergency || {};
    overlay(function (s, close) {
      var f = {}; var add = function (k, ph, v, multi) { var i = multi ? el('textarea', 'pa-x-input') : el('input', 'pa-x-input'); i.placeholder = ph; i.value = v || ''; if (multi) i.rows = 3; f[k] = i; s.appendChild(i); };
      s.appendChild(el('h3', null, c.id ? L('تعديل جهة اتصال', 'Edit contact') : L('جهة اتصال جديدة', 'New contact')));
      add('name', L('الاسم الكامل', 'Full name'), c.name); add('phones', L('أرقام الهواتف (رقم في كل سطر)', 'Phone numbers (one per line)'), (c.phones || []).join('\n'), true);
      add('email', L('البريد الإلكتروني', 'Email'), c.email); add('address', L('العنوان', 'Address'), c.address, true); add('notes', L('ملاحظات', 'Notes'), c.notes, true);
      s.appendChild(el('strong', null, L('بيانات الطوارئ', 'Emergency details')));
      add('emName', L('اسم شخص الطوارئ', 'Emergency person'), em.name); add('emPhone', L('هاتف الطوارئ', 'Emergency phone'), em.phone); add('emNotes', L('ملاحظات الطوارئ', 'Emergency notes'), em.notes, true);
      var sel = el('select', 'pa-x-input'); sel.appendChild(el('option', null, L('— بدون ربط بحساب —', '— No linked account —'), { value: '' }));
      (app().decryptedAccounts || []).forEach(function (a) { var o = el('option', null, (a.platform || '') + (a.email ? ' · ' + a.email : ''), { value: a.id }); if (a.id === c.accountId) o.selected = true; sel.appendChild(o); });
      s.appendChild(sel);
      s.appendChild(row(btn(L('حفظ', 'Save'), async function () {
        var name = f.name.value.trim(); if (!name) { toast('⚠️', L('الاسم مطلوب', 'Name is required')); return; }
        var id = c.id || uid();
        await put('ext_contact_' + id, { name: name, phones: f.phones.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean), email: f.email.value.trim(), address: f.address.value.trim(), notes: f.notes.value.trim(), emergency: { name: f.emName.value.trim(), phone: f.emPhone.value.trim(), notes: f.emNotes.value.trim() }, accountId: sel.value });
        await log(c.id ? 'CONTACT_UPDATED' : 'CONTACT_ADDED'); close(); done();
      }, 'primary'), btn(L('إلغاء', 'Cancel'), close)));
    });
  }
  async function renderContacts(body) {
    var all = await contacts(), q = body.__q || '';
    var refresh = function () { renderContacts(body); };
    clear(body);
    body.appendChild(note(L('كل بيانات جهات الاتصال مشفرة داخل PassAura.', 'All contact data is encrypted inside PassAura.')));
    var s = el('input', 'pa-x-input'); s.placeholder = L('🔍 بحث', '🔍 Search'); s.value = q;
    s.addEventListener('input', function () { body.__q = s.value; var v = s.value.toLowerCase(); body.querySelectorAll('[data-q]').forEach(function (n) { n.style.display = n.getAttribute('data-q').indexOf(v) >= 0 ? '' : 'none'; }); });
    body.appendChild(s); body.appendChild(row(btn('➕ ' + L('جهة اتصال', 'Add contact'), function () { contactForm(null, refresh); }, 'primary')));
    if (!all.length) body.appendChild(note(L('لا توجد جهات اتصال.', 'No contacts yet.')));
    all.forEach(function (c) {
      var info = el('div'); info.appendChild(el('strong', null, '👤 ' + c.name));
      var parts = (c.phones || []).concat(c.email ? [c.email] : []); if (parts.length) info.appendChild(el('small', null, parts.join(' · ')));
      if (c.emergency && (c.emergency.name || c.emergency.phone)) info.appendChild(el('small', null, '🚑 ' + [c.emergency.name, c.emergency.phone].filter(Boolean).join(' · ')));
      var acc = (app().decryptedAccounts || []).filter(function (a) { return a.id === c.accountId; })[0]; if (acc) info.appendChild(el('small', null, '🔗 ' + (acc.platform || '')));
      var it = el('div', 'pa-x-item'); it.setAttribute('data-q', (c.name + ' ' + (c.phones || []).join(' ') + ' ' + (c.email || '')).toLowerCase()); it.appendChild(info);
      it.appendChild(row(btn('✎', function () { contactForm(c, refresh); }), btn('🗑', async function () { if (!confirm(L('حذف جهة الاتصال؟', 'Delete contact?'))) return; await DBManager.deleteRecord('settings', 'ext_contact_' + c.id); await log('CONTACT_DELETED'); refresh(); }, 'danger')));
      body.appendChild(it);
    });
  }

  /* ======================= 4) ENCRYPTED SECURE NOTES ======================= */
  async function secureNotes() {
    var out = [], recs = await listRecs('ext_note_');
    for (var i = 0; i < recs.length; i++) {
      try { var n = await unseal(recs[i]); n.id = recs[i].key.slice('ext_note_'.length); n.updatedAt = recs[i].updatedAt || n.updatedAt || 0; out.push(n); } catch (_) { }
    }
    out.sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
    return out;
  }
  function secureNoteForm(existing, done) {
    var n = existing || {};
    overlay(function (sheet, close) {
      sheet.appendChild(el('h3', null, n.id ? L('تعديل ملاحظة آمنة', 'Edit secure note') : L('ملاحظة آمنة جديدة', 'New secure note')));
      var title = el('input', 'pa-x-input', null, { type: 'text', maxlength: '100', placeholder: L('عنوان الملاحظة', 'Note title') }); title.value = n.title || '';
      var category = el('input', 'pa-x-input', null, { type: 'text', maxlength: '40', placeholder: L('تصنيف اختياري: عمل، شخصي، استرداد...', 'Optional category: work, personal, recovery...') }); category.value = n.category || '';
      var content = el('textarea', 'pa-x-input', null, { maxlength: '20000', placeholder: L('اكتب ملاحظتك هنا...', 'Write your note here...') }); content.rows = 8; content.value = n.body || '';
      sheet.appendChild(title); sheet.appendChild(category); sheet.appendChild(content);
      sheet.appendChild(note(L('تُشفّر الملاحظة بمفتاح جلسة الخزنة قبل حفظها، ولا تُحفظ كنص مكشوف.', 'The note is encrypted with the vault session key before saving; plaintext is not stored.')));
      sheet.appendChild(row(btn(L('حفظ مشفّر', 'Save encrypted'), async function () {
        var t = title.value.trim(), body = content.value.trim();
        if (!t || !body) { toast('⚠️', L('اكتب عنوانًا ومحتوى للملاحظة.', 'Enter both a title and note content.')); return; }
        if (body.length > 20000) { toast('⚠️', L('الملاحظة أطول من الحد المسموح.', 'The note is too long.')); return; }
        var id = n.id || uid(), now = Date.now();
        try {
          await put('ext_note_' + id, { title: t, category: category.value.trim(), body: body, createdAt: n.createdAt || now, updatedAt: now });
          await log(n.id ? 'SECURE_NOTE_UPDATED' : 'SECURE_NOTE_ADDED');
          close(); toast('🔐', L('تم حفظ الملاحظة مشفّرة.', 'Secure note encrypted and saved.')); done();
        } catch (err) { toast('❌', L('تعذر تشفير الملاحظة أو حفظها.', 'Could not encrypt or save the note.')); }
      }, 'primary'), btn(L('إلغاء', 'Cancel'), close)));
    });
  }
  async function renderSecureNotes(body) {
    var all = await secureNotes(), query = '';
    clear(body);
    body.appendChild(note(L('ملاحظات خاصة محفوظة بتشفير AES-256-GCM داخل الخزنة. لا تضع فيها معلومات تحتاج مشاركتها مع الآخرين.', 'Private notes are encrypted with AES-256-GCM inside your vault. Do not use this area for information you need to share with others.')));
    var search = el('input', 'pa-x-input', null, { type: 'search', placeholder: L('بحث في عناوين الملاحظات وتصنيفاتها', 'Search note titles and categories') });
    body.appendChild(search);
    var list = el('div'); body.appendChild(list);
    var refresh = async function () { all = await secureNotes(); draw(); };
    function draw() {
      clear(list);
      var filtered = all.filter(function (n) { return ((n.title || '') + ' ' + (n.category || '')).toLowerCase().indexOf(query) >= 0; });
      if (!filtered.length) { list.appendChild(note(query ? L('لا توجد نتائج مطابقة.', 'No matching notes.') : L('لا توجد ملاحظات بعد.', 'No notes yet.'))); return; }
      filtered.forEach(function (n) {
        var item = el('div', 'pa-x-item'), info = el('div');
        info.appendChild(el('strong', null, '📝 ' + n.title));
        info.appendChild(el('small', null, (n.category ? n.category + ' · ' : '') + new Date(n.updatedAt || Date.now()).toLocaleString(isEn() ? 'en' : 'ar')));
        item.appendChild(info);
        item.appendChild(row(
          btn(L('عرض', 'View'), function () {
            overlay(function (sheet, close) {
              sheet.appendChild(el('h3', null, n.title));
              if (n.category) sheet.appendChild(note(n.category));
              var txt = el('pre', 'pa-x-note', n.body || ''); txt.style.whiteSpace = 'pre-wrap'; txt.style.overflowWrap = 'anywhere'; txt.style.fontFamily = 'inherit'; txt.style.fontSize = '14px'; sheet.appendChild(txt);
              sheet.appendChild(row(btn(L('نسخ آمن', 'Secure copy'), async function () { if (typeof SecureClipboard !== 'undefined' && await SecureClipboard.copy(n.body || '')) toast('📋', L('تم النسخ وسيُمسح تلقائيًا.', 'Copied; clipboard will be cleared automatically.')); else toast('⚠️', L('تعذر النسخ الآمن.', 'Secure copy failed.')); }), btn(L('إغلاق', 'Close'), close)));
            });
          }),
          btn(L('تعديل', 'Edit'), function () { secureNoteForm(n, refresh); }),
          btn(L('حذف', 'Delete'), async function () {
            if (!confirm(L('حذف هذه الملاحظة نهائيًا؟', 'Permanently delete this note?'))) return;
            if (!await needAuth()) { toast('🔒', L('ألغيت العملية أو تعذّر التحقق.', 'Action cancelled or authentication failed.')); return; }
            await DBManager.deleteRecord('settings', 'ext_note_' + n.id); await log('SECURE_NOTE_DELETED'); toast('🗑️', L('حُذفت الملاحظة.', 'Note deleted.')); await refresh();
          }, 'danger')
        ));
        list.appendChild(item);
      });
    }
    search.addEventListener('input', function () { query = search.value.trim().toLowerCase(); draw(); });
    body.insertBefore(row(btn('＋ ' + L('إضافة ملاحظة', 'Add note'), function () { secureNoteForm(null, refresh); }, 'primary')), search);
    draw();
  }

  /* ======================= 5) SECURITY ACTIVITY LOG ======================= */
  var LABELS = { SECURE_NOTE_ADDED: 'إضافة ملاحظة آمنة', SECURE_NOTE_UPDATED: 'تعديل ملاحظة آمنة', SECURE_NOTE_DELETED: 'حذف ملاحظة آمنة', LOGIN_SUCCESS: 'فتح الخزنة', LOGIN_SUCCESS_BIOMETRIC: 'فتح بالبصمة', LOGIN_FAILED: 'محاولة دخول فاشلة', VAULT_LOCKED: 'قفل الخزنة', VAULT_CREATED: 'إنشاء الخزنة', ACCOUNT_CREATED: 'إضافة حساب', ACCOUNT_UPDATED: 'تعديل حساب', ACCOUNT_MOVED_TO_TRASH: 'حذف حساب', CLIPBOARD_COPY: 'نسخ إلى الحافظة', CSV_EXPORTED: 'تصدير CSV', CSV_IMPORTED: 'استيراد CSV', BACKUP_EXPORTED_ENCRYPTED: 'تصدير نسخة مشفرة', BACKUP_EXPORTED_PAX: 'تصدير PAX', BACKUP_IMPORTED: 'استيراد نسخة', PAX_IMPORTED: 'استيراد PAX', MASTER_PASSWORD_CHANGED: 'تغيير كلمة المرور الرئيسية', SECURITY_SETTING_CHANGED: 'تغيير إعداد أمان', FILE_VAULT_ADDED: 'إضافة ملف للخزنة', FILE_VAULT_OPENED: 'عرض ملف', FILE_VAULT_DELETED: 'حذف ملف', FILE_VAULT_EXPORTED_PLAIN: 'تصدير ملف غير مشفر', FILE_VAULT_EXPORTED_ENCRYPTED: 'تصدير ملف مشفر', FILE_VAULT_IMPORTED: 'استيراد ملف مشفر', CONTACT_ADDED: 'إضافة جهة اتصال', CONTACT_UPDATED: 'تعديل جهة اتصال', CONTACT_DELETED: 'حذف جهة اتصال', ACTIVITY_LOG_CLEARED: 'مسح سجل النشاط' };
  function hookLogging() {
    var a = app(); if (!a || a.__paHooked) return; a.__paHooked = true;
    var wrap = function (name, action) { var o = a[name]; if (typeof o !== 'function') return; a[name] = async function () { var r = await o.apply(a, arguments); log(action); return r; }; };
    wrap('exportCSV', 'CSV_EXPORTED'); wrap('importBackup', 'BACKUP_IMPORTED'); wrap('importPaxBackup', 'PAX_IMPORTED');
    var lock = a.lockApp; if (typeof lock === 'function') a.lockApp = function () { log('VAULT_LOCKED'); return lock.apply(a, arguments); };
    var tab = document.getElementById('settingsTab'), t = null;
    if (tab) tab.addEventListener('change', function (e) { if (!unlocked() || (e.target.closest && e.target.closest('.pa-x-body'))) return; clearTimeout(t); t = setTimeout(function () { log('SECURITY_SETTING_CHANGED'); }, 600); });
  }
  async function renderActivity(body) {
    var entries = (await AuditManager.getAll()).slice().reverse().slice(0, 150);
    clear(body);
    body.appendChild(note(L('يُسجَّل نوع الحدث ووقته فقط — لا كلمات مرور ولا أسرار. السجل محمي بتجزئة متسلسلة ويُخزَّن داخل مخزن PassAura المشفّر على Android.', 'Only the event type and time are recorded — never passwords or secrets. The log is hash-chained and stored in the encrypted PassAura store on Android.')));
    body.appendChild(row(btn('🗑 ' + L('مسح السجل', 'Clear log'), async function () {
      if (!confirm(L('مسح كل سجل النشاط؟', 'Clear the whole activity log?'))) return;
      var all = await AuditManager.getAll(); for (var i = 0; i < all.length; i++) await DBManager.deleteRecord('audit', all[i].id);
      await log('ACTIVITY_LOG_CLEARED'); renderActivity(body);
    }, 'danger')));
    if (!entries.length) body.appendChild(note(L('السجل فارغ.', 'Log is empty.')));
    entries.forEach(function (e) {
      var p; try { p = JSON.parse(e.payload); } catch (_) { return; }
      var info = el('div'); info.appendChild(el('strong', null, isEn() ? p.action : (LABELS[p.action] || p.action)));
      info.appendChild(el('small', null, new Date(p.timestamp).toLocaleString(isEn() ? 'en' : 'ar'))); var it = el('div', 'pa-x-item'); it.appendChild(info); body.appendChild(it);
    });
  }

  /* ======================= 5) SECURE CLIPBOARD OPTIONS ======================= */
  var clipKey = 'pa_clip_v1', pauseUntil = 0;
  function clipPrefs() { try { return Object.assign({ alert: true }, JSON.parse(localStorage.getItem(clipKey) || '{}')); } catch (_) { return { alert: true }; } }
  function hookClipboard() {
    if (typeof SecureClipboard === 'undefined' || SecureClipboard.__paHooked) return; SecureClipboard.__paHooked = true;
    var orig = SecureClipboard.copy.bind(SecureClipboard);
    SecureClipboard.copy = async function (value) {
      var text = String(value == null ? '' : value); if (!text) return false;
      var paused = Date.now() < pauseUntil, N = NATIVE(), ok = false;
      if (clipPrefs().alert) toast('📋', paused ? L('نُسخت بيانات حساسة (المسح التلقائي متوقف مؤقتًا)', 'Sensitive data copied (auto-clear paused)') : L('نُسخت بيانات حساسة — ستُمسح تلقائيًا', 'Sensitive data copied — will auto-clear'));
      log('CLIPBOARD_COPY');
      if (N && N.copySensitive) {
        try { ok = !!N.copySensitive(text); } catch (_) { ok = false; }
        if (ok) {
          if (!paused) setTimeout(function () { try { N.clearClipboardIf(text); } catch (_) { } }, SecureClipboard.clearAfterMs);
          return true;
        }
      }
      if (paused) { try { await navigator.clipboard.writeText(text); return true; } catch (_) { return false; } }
      return orig(text);
    };
  }
  async function renderClipboard(body) {
    var p = clipPrefs(), left = Math.max(0, Math.round((pauseUntil - Date.now()) / 1000));
    body.appendChild(note(L('مدة المسح (15/30/60 ثانية) تُضبط من «مدة مسح الحافظة» في إعدادات الأمان. على Android 13+ تُنسخ كلمات المرور بعلامة «حساس» لإخفائها من معاينة الحافظة، والمسح لا يحذف نصًا أحدث.', 'Clear time (15/30/60 s) is set under "Clipboard clear time" in security settings. On Android 13+ copies are flagged sensitive to hide them from the clipboard preview; clearing never removes newer text.')));
    var cb = el('input', null, null, { type: 'checkbox' }); cb.checked = !!p.alert; cb.addEventListener('change', function () { p.alert = cb.checked; try { localStorage.setItem(clipKey, JSON.stringify(p)); } catch (_) { } });
    var l = el('div'); l.appendChild(el('strong', null, L('تنبيه عند نسخ بيانات حساسة', 'Alert when copying sensitive data'))); var it = el('div', 'pa-x-item'); it.appendChild(l); it.appendChild(cb); body.appendChild(it);
    body.appendChild(row(btn(left > 0 ? L('استئناف المسح التلقائي', 'Resume auto-clear') : L('إيقاف المسح التلقائي 10 دقائق', 'Pause auto-clear for 10 min'), function () { pauseUntil = left > 0 ? 0 : Date.now() + 600000; clear(body); renderClipboard(body); })));
  }

  /* ======================= 6) SECURITY DASHBOARD ======================= */
  function weak(pw) { if (!pw) return false; var c = 0; if (/[a-z]/.test(pw)) c++; if (/[A-Z]/.test(pw)) c++; if (/\d/.test(pw)) c++; if (/[^A-Za-z0-9]/.test(pw)) c++; return pw.length < 10 || c < 3; }
  async function renderDashboard(body) {
    var acc = (app().decryptedAccounts || []).filter(function (a) { return a.pass; }), n = acc.length;
    var weakL = acc.filter(function (a) { return weak(a.pass); }), seen = {}, dupL = [];
    acc.forEach(function (a) { (seen[a.pass] = seen[a.pass] || []).push(a); }); Object.keys(seen).forEach(function (k) { if (seen[k].length > 1) dupL = dupL.concat(seen[k]); });
    var no2fa = acc.filter(function (a) { return !a.totp; });
    var score = n ? Math.max(0, Math.round(100 - 40 * weakL.length / n - 30 * dupL.length / n - 20 * no2fa.length / n)) : 100;
    var hist = []; try { var r = await DBManager.getRecord('settings', 'ext_score_hist'); hist = (r && r.v) || []; } catch (_) { }
    var day = new Date().toISOString().slice(0, 10); if (!hist.length || hist[hist.length - 1].d !== day) hist.push({ d: day, s: score }); else hist[hist.length - 1].s = score;
    hist = hist.slice(-60); try { await DBManager.saveRecord('settings', { key: 'ext_score_hist', v: hist }); } catch (_) { }
    clear(body);
    var sc = el('div', 'pa-x-score', score + '/100'); sc.style.color = score >= 80 ? '#15803d' : score >= 50 ? '#b45309' : '#b91c1c'; body.appendChild(sc);
    var list = function (icon, text, items) { var d = el('div', 'pa-x-item'); var i = el('div'); i.appendChild(el('strong', null, icon + ' ' + text + ': ' + items.length)); if (items.length) i.appendChild(el('small', null, items.slice(0, 5).map(function (a) { return a.platform || a.email || ''; }).join('، ') + (items.length > 5 ? '…' : ''))); d.appendChild(i); body.appendChild(d); };
    list('⚠️', L('كلمات مرور ضعيفة', 'Weak passwords'), weakL); list('♻️', L('كلمات مرور مكررة', 'Reused passwords'), dupL); list('🔑', L('حسابات تحتاج تفعيل 2FA', 'Accounts needing 2FA'), no2fa);
    var lk = el('div', 'pa-x-item'); var li = el('div'); li.appendChild(el('strong', null, '🌐 ' + L('كلمات المرور المسربة', 'Leaked passwords'))); li.appendChild(el('small', null, L('الفحص يدوي لحفظ خصوصيتك (من مركز الأمان).', 'Checked manually to protect your privacy (Security tab).'))); lk.appendChild(li); lk.appendChild(btn(L('فتح', 'Open'), function () { var t = document.querySelector('.nav-tab[data-tab="security"]'); if (t) t.click(); })); body.appendChild(lk);
    body.appendChild(note(L('آخر فحص: ', 'Last check: ') + new Date().toLocaleString(isEn() ? 'en' : 'ar')));
    var tips = []; if (weakL.length) tips.push(L('غيّر كلمات المرور الضعيفة بكلمات من المولّد.', 'Replace weak passwords using the generator.')); if (dupL.length) tips.push(L('استخدم كلمة مرور مختلفة لكل حساب.', 'Use a different password for every account.')); if (no2fa.length) tips.push(L('فعّل 2FA وأضف الرمز في الحساب.', 'Enable 2FA and add the code to the account.')); if (!tips.length) tips.push(L('وضعك ممتاز، استمر.', 'Looking good, keep it up.'));
    tips.forEach(function (t) { body.appendChild(note('• ' + t)); });
    if (hist.length > 1) {
      var NS = 'http://www.w3.org/2000/svg', W = 300, H = 80, svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.style.width = '100%';
      var pts = hist.map(function (h, i) { return (i * W / (hist.length - 1)).toFixed(1) + ',' + (H - 4 - (h.s / 100) * (H - 8)).toFixed(1); }).join(' ');
      var pl = document.createElementNS(NS, 'polyline'); pl.setAttribute('points', pts); pl.setAttribute('fill', 'none'); pl.setAttribute('stroke', '#1F51AE'); pl.setAttribute('stroke-width', '3'); svg.appendChild(pl); body.appendChild(svg);
      body.appendChild(note(L('تطور مستوى الأمان (آخر ' + hist.length + ' يوم فحص)', 'Security score over time (' + hist.length + ' checks)')));
    }
  }

  /* ======================= 7) KEYBOARD (Gboard / Samsung) ======================= */
  async function renderKeyboard(body) {
    var N = NATIVE(), onA = !!N, inline = !!(N && N.isInlineAutofillSupported && N.isInlineAutofillSupported()), on = !!(N && N.isAutofillServiceEnabled && N.isAutofillServiceEnabled());
    body.appendChild(note(L('عند تفعيل PassAura كخدمة الملء التلقائي، تظهر اقتراحات الحسابات فوق لوحة المفاتيح (Gboard وSamsung Keyboard) على Android 11+. اختيار الاقتراح يتطلب التحقق قبل ملء البيانات.', 'With PassAura set as the Autofill service, account suggestions appear above the keyboard (Gboard and Samsung Keyboard) on Android 11+. Picking one still requires verification before anything is filled.')));
    var st = function (ok, t) { var d = el('div', 'pa-x-item'); d.appendChild(el('strong', null, (ok ? '✅ ' : '⚠️ ') + t)); body.appendChild(d); };
    st(onA, L('تشغيل داخل تطبيق Android', 'Running inside the Android app')); st(on, L('PassAura هي خدمة الملء التلقائي', 'PassAura is the Autofill service')); st(inline, L('الجهاز يدعم اقتراحات الكيبورد (Android 11+)', 'Device supports keyboard suggestions (Android 11+)'));
    body.appendChild(row(btn(L('فتح إعدادات الملء التلقائي', 'Open Autofill settings'), function () { try { N.openAutofillSettings(); } catch (_) { } }, 'primary')));
    body.appendChild(note(L('ملاحظات: سامسونج: الإعدادات ← الإدارة العامة ← الملء التلقائي (Autofill) واختر PassAura. تظهر الاقتراحات فوق الكيبورد فقط إذا دعمها الكيبورد والتطبيق/الموقع الحالي؛ وإلا تظهر كقائمة منسدلة عادية.', 'Samsung: Settings → General management → Autofill service, pick PassAura. Suggestions appear above the keyboard only if the keyboard and the current app/site support it; otherwise the normal dropdown is used.')));
  }

  /* ======================= 8) HOME-SCREEN WIDGET CUSTOMIZER ======================= */
  async function renderWidgetCustomizer(body) {
    clear(body);
    var N = NATIVE(), p = { theme: 'darkred', textScale: 1, showLogo: true, showDetails: true, compact: false, showNumbers: true };
    if (N && typeof N.widgetGetPrefs === 'function') {
      try { var raw = N.widgetGetPrefs(); if (raw) p = Object.assign(p, JSON.parse(raw)); } catch (_) { }
    } else {
      body.appendChild(note(L('تخصيص الودجت يحتاج تشغيل PassAura على أندرويد.', 'Widget customization is available in the Android app.')));
      return;
    }
    var themes = [
      ['darkred', L('أحمر داكن', 'Dark red'), '#a91e2b'],
      ['default', L('ألوان كل ودجت', 'Widget colors'), '#284f86'],
      ['blue', L('أزرق', 'Blue'), '#245b9d'],
      ['purple', L('بنفسجي', 'Purple'), '#653a92'],
      ['teal', L('تركوازي', 'Teal'), '#168a8a'],
      ['green', L('أخضر', 'Green'), '#26804a'],
      ['gold', L('ذهبي', 'Gold'), '#9a7624'],
      ['orange', L('برتقالي', 'Orange'), '#a85b20']
    ];
    body.appendChild(note(L('اختر شكل جميع ودجت PassAura. يظهر شعار PassAura الأصلي داخل الودجت عند تفعيله.', 'Choose the style for PassAura widgets. The official PassAura logo appears when enabled.')));
    var themeTitle = el('strong', null, L('ألوان الودجت', 'Widget theme'));
    body.appendChild(themeTitle);
    var themeRow = el('div', 'pa-x-row');
    themes.forEach(function (t) {
      var b = btn(t[1], function () {
        p.theme = t[0];
        themeRow.querySelectorAll('button').forEach(function (x) { x.classList.toggle('primary', x.getAttribute('data-theme') === p.theme); });
      }, p.theme === t[0] ? 'primary' : '');
      b.setAttribute('data-theme', t[0]);
      b.style.borderColor = t[2];
      themeRow.appendChild(b);
    });
    body.appendChild(themeRow);

    function toggle(label, key, description) {
      var cb = el('input', null, null, { type: 'checkbox' }); cb.checked = key === 'showNumbers' ? !p[key] : !!p[key];
      cb.addEventListener('change', function () { p[key] = key === 'showNumbers' ? !cb.checked : cb.checked; });
      var textWrap = el('div'); textWrap.appendChild(el('strong', null, label));
      if (description) textWrap.appendChild(el('small', null, description));
      var item = el('div', 'pa-x-item'); item.appendChild(textWrap); item.appendChild(cb); body.appendChild(item);
    }
    toggle(L('إظهار شعار PassAura', 'Show PassAura logo'), 'showLogo', L('يظهر شعار التطبيق الأصلي داخل الودجت.', 'Shows the original app logo inside widgets.'));
    toggle(L('إظهار التفاصيل', 'Show details'), 'showDetails', L('إظهار الوصف والتفاصيل عند توافر مساحة كافية.', 'Show hints and details when there is enough space.'));
    toggle(L('الوضع المختصر', 'Compact mode'), 'compact', L('يقلل النصوص لتناسب المساحات الصغيرة.', 'Reduces text for smaller widget areas.'));
    toggle(L('إخفاء الأرقام للخصوصية', 'Hide numbers for privacy'), 'showNumbers', L('يستبدل أعداد الإحصاءات بعلامة قفل.', 'Replaces statistics with a lock symbol.'));

    body.appendChild(el('strong', null, L('حجم النص', 'Text size')));
    var scaleRow = el('div', 'pa-x-row');
    [['small', .85, L('صغير', 'Small')], ['normal', 1, L('عادي', 'Normal')], ['large', 1.18, L('كبير', 'Large')]].forEach(function (x) {
      var b = btn(x[2], function () { p.textScale = x[1]; scaleRow.querySelectorAll('button').forEach(function (z) { z.classList.toggle('primary', z.getAttribute('data-scale') === String(p.textScale)); }); }, Math.abs(Number(p.textScale)-x[1]) < .03 ? 'primary' : '');
      b.setAttribute('data-scale', String(x[1])); scaleRow.appendChild(b);
    });
    body.appendChild(scaleRow);
    body.appendChild(note(L('لتكبير مساحة الودجت أو تصغيرها: اضغط مطولًا على الودجت في الشاشة الرئيسية ثم اسحب الحواف. المقاس المتاح يعتمد على مشغّل الهاتف.', 'To resize the widget itself: long-press it on the home screen and drag its edges. Available sizes depend on your launcher.')));
    body.appendChild(row(btn(L('حفظ وتطبيق على كل الودجت', 'Save and apply to all widgets'), function () {
      try {
        var ok = N.widgetSetPrefs(JSON.stringify(p));
        if (ok) toast('✓', L('تم حفظ شكل الودجت وتحديثها.', 'Widget style saved and refreshed.'));
        else toast('!', L('لم يتم حفظ الإعدادات.', 'Could not save settings.'));
      } catch (_) { toast('!', L('تعذر تطبيق الإعدادات.', 'Could not apply settings.')); }
    }, 'primary')));
  }

  /* ---------- boot ---------- */
  function boot() {
    injectStyle();
    makeCard('paWidgetStyleCard', '▣', L('تخصيص الودجت', 'Widget customization'), L('الشعار والألوان والحجم والخصوصية', 'Logo, colors, text size and privacy'), renderWidgetCustomizer);
    makeCard('paSecureNotesCard', '📝', L('الملاحظات المشفّرة', 'Encrypted notes'), L('ملاحظات خاصة مع البحث والتعديل والحذف', 'Private notes with search, edit and delete'), renderSecureNotes);
    makeCard('paFileVaultCard', '🗄️', L('خزنة الملفات المشفرة', 'Encrypted file vault'), L('صور ومستندات وPDF بتشفير AES-256-GCM', 'Images, documents and PDFs, AES-256-GCM'), renderFiles);
    makeCard('paContactsCard', '👥', L('جهات الاتصال الآمنة', 'Secure contacts'), L('أشخاص وبيانات طوارئ مشفرة', 'People and emergency details, encrypted'), renderContacts);
    makeCard('paActivityCard', '📜', L('سجل النشاط الأمني', 'Security activity log'), L('فتح/قفل/نسخ/تصدير بدون أسرار', 'Unlock/lock/copy/export, no secrets'), renderActivity);
    makeCard('paClipboardCard', '📋', L('الحافظة الآمنة', 'Secure clipboard'), L('تنبيه وإيقاف مؤقت وعلامة «حساس»', 'Alert, temporary pause, sensitive flag'), renderClipboard);
    makeCard('paDashboardCard', '📊', L('لوحة الأمان الذكية', 'Smart security dashboard'), L('درجة من 100 وتوصيات وتطور', 'Score out of 100, tips and trend'), renderDashboard);
    makeCard('paKeyboardCard', '⌨️', L('اقتراحات الكيبورد', 'Keyboard suggestions'), L('Gboard وSamsung Keyboard', 'Gboard and Samsung Keyboard'), renderKeyboard);
    try { localStorage.removeItem('pa_stealth_v1'); } catch (_) { }
    hookClipboard();
    var tries = 0, iv = setInterval(function () { if (app()) { hookLogging(); clearInterval(iv); } else if (++tries > 40) clearInterval(iv); }, 500);
    window.PassAuraExtras = { version: '3.12.1', h: { el: el, clear: clear, btn: btn, row: row, note: note, overlay: overlay, makeCard: makeCard, put: put, unseal: unseal, listRecs: listRecs, log: log, needAuth: needAuth, L: L, toast: toast, unlocked: unlocked, uid: uid, isEn: isEn, app: app, fmtSize: fmtSize } };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
