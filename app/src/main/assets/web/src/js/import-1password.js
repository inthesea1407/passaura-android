/* 1Password importer: reads EVERYTHING 1Password can export.
 *   .1pux  (1Password 8 "Unencrypted Export", a ZIP with export.data)  — logins, cards, identities, notes, passwords, bank accounts,
 *                                                                          licenses, servers, API credentials, SSH keys, documents...
 *   .1pif  (1Password 6/7 legacy export)
 *   .csv   (1Password 7/8 CSV: Title, Url/Website, Username, Password, OTPAuth, Favorite, Archived, Tags, Notes, Type, Folder...)
 * Kept: usernames, passwords, one-time-password (2FA) secrets, every URL, notes, tags, favourites, vault/folder, archived state,
 * previous passwords, every custom/section field (as custom fields), dates. Skipped (and reported): trashed items, file attachments.
 * Runs entirely on the device. */
(function () {
  'use strict';
  var TYPE = { '001': 'login', '002': 'card', '003': 'note', '004': 'identity', '005': 'password', '006': 'document', '100': 'license', '101': 'bank', '102': 'database', '103': 'driver', '104': 'outdoor', '105': 'membership', '106': 'passport', '107': 'rewards', '108': 'ssn', '109': 'router', '110': 'server', '111': 'email', '112': 'api', '113': 'medical', '114': 'ssh' };
  var TYPE_AR = { login: 'تسجيل دخول', card: 'بطاقة', note: 'ملاحظة', identity: 'هوية', password: 'كلمة مرور', document: 'مستند', license: 'ترخيص برنامج', bank: 'حساب بنكي', database: 'قاعدة بيانات', driver: 'رخصة قيادة', outdoor: 'رخصة', membership: 'عضوية', passport: 'جواز سفر', rewards: 'برنامج مكافآت', ssn: 'رقم قومي', router: 'راوتر', server: 'خادم', email: 'بريد', api: 'API', medical: 'سجل طبي', ssh: 'مفتاح SSH', other: 'أخرى' };
  var CATEGORY = { card: 'المدفوعات', bank: 'البنوك', database: 'برمجة', server: 'برمجة', api: 'برمجة', ssh: 'برمجة', router: 'برمجة', email: 'البريد', note: 'أخرى', identity: 'أخرى', document: 'أخرى', login: '', password: '' };
  var PW_ID = /^(password|passwd|pwd|pass|pin|secret|ccnum|cvv|csc|apikey|api[-_ ]?key|token|private[-_ ]?key|passphrase|license[-_ ]?key|reg[-_ ]?code|accesskey|secretkey|credential)$/i;
  var USER_ID = /^(username|user|login|email|e[-_ ]?mail|account|accountnumber|account[-_ ]?id|cardholder|member[-_ ]?id|membership[-_ ]?no|client[-_ ]?id)$/i;

  // ------------------------------------------------------------ helpers
  function str(v) { return v == null ? '' : String(v).trim(); }
  function secs(t) { t = Number(t); if (!t || !isFinite(t)) return 0; return t < 1e11 ? t * 1000 : t; }
  function host(u) { try { return new URL(/^[a-z]+:\/\//i.test(u) ? u : 'https://' + u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } }
  function dateText(sec) { var ms = secs(sec); return ms ? new Date(ms).toISOString().slice(0, 10) : ''; }
  function monthYear(n) { n = String(n || ''); return /^\d{6}$/.test(n) ? n.slice(4) + '/' + n.slice(0, 4) : n; }
  function isOtp(v) { return /^otpauth:\/\/totp\//i.test(str(v)); }
  function looksSecretKey(v) { return /^[A-Za-z2-7 \-]{16,}$/.test(str(v)); }
  // one 1PUX field value object -> {text, secret, otp}
  function valueOf(v) {
    if (v == null) return { text: '' };
    if (typeof v !== 'object') return { text: str(v) };
    var k = Object.keys(v)[0]; if (!k) return { text: '' };
    var x = v[k];
    switch (k) {
      case 'totp': return { text: str(x), otp: true };
      case 'concealed': return { text: str(x), secret: true };
      case 'creditCardNumber': return { text: str(x), secret: true };
      case 'date': return { text: dateText(x) };
      case 'monthYear': return { text: monthYear(x) };
      case 'address': return { text: [x.street, x.city, x.state, x.zip, x.country].map(str).filter(Boolean).join('، ') };
      case 'sshKey': return { text: str(x && x.privateKey), secret: true };
      case 'file': return { text: '' };
      case 'reference': return { text: '' };
      default: return { text: str(typeof x === 'object' ? JSON.stringify(x) : x) };
    }
  }

  // ------------------------------------------------------------ shared builder -> PassAura account
  // it: {type, title, urls:[{label,url}], notes, username, password, totps:[], fields:[{label,value,secret,id}], tags:[], favorite, archived, created, updated, history:[{password,changedAt}], vault, subtitle}
  function build(it) {
    var type = TYPE_AR[it.type] ? it.type : 'other';
    var url = (it.urls && it.urls[0] && it.urls[0].url) || '';
    var custom = {}, used = {};
    function put(label, value) {
      value = str(value); if (!value) return;
      label = str(label) || 'حقل'; var k = label, n = 2; while (custom[k] != null) k = label + ' (' + (n++) + ')'; custom[k] = value;
    }
    var pass = str(it.password), user = str(it.username), fields = (it.fields || []).filter(function (f) { return str(f.value); });
    // 2FA: first OTP -> totp, the rest kept as custom fields
    var totps = (it.totps || []).slice(); fields = fields.filter(function (f) { if (f.otp || isOtp(f.value)) { totps.push(str(f.value)); return false; } return true; });
    // cards / banks / misc: pick the main secret and the main identifier from the fields
    if (!pass) { var sf = fields.filter(function (f) { return PW_ID.test(str(f.id)) || PW_ID.test(str(f.label)); })[0] || null; if (!sf && type !== 'login') sf = fields.filter(function (f) { return f.secret; })[0] || null; if (sf) { pass = str(sf.value); sf.__used = true; } }
    if (!user) { var uf = fields.filter(function (f) { return !f.__used && (USER_ID.test(str(f.id)) || USER_ID.test(str(f.label))); })[0]; if (uf) { user = str(uf.value); uf.__used = true; } }
    if (!user && it.subtitle && type !== 'note') user = str(it.subtitle);
    fields.forEach(function (f) { if (!f.__used) put(f.label, f.value); });
    (it.urls || []).slice(1).forEach(function (u, i) { put(u.label ? 'رابط: ' + u.label : 'رابط إضافي ' + (i + 1), u.url); });
    totps.slice(1).forEach(function (t, i) { put('2FA إضافي ' + (i + 1), t); });
    if (type !== 'login' && type !== 'password' && type !== 'note') put('النوع في 1Password', TYPE_AR[type]);
    var tags = (it.tags || []).map(str).filter(Boolean);
    if (it.vault) tags.push('خزنة: ' + it.vault);
    if (it.archived) tags.push('مؤرشف');
    var created = secs(it.created), updated = secs(it.updated);
    var platform = str(it.title) || host(url) || (TYPE_AR[type] + ' بدون عنوان');
    var acc = {
      platform: platform, email: user, pass: pass, totp: totps[0] ? str(totps[0]) : '', isFavorite: !!it.favorite,
      url: url, notes: str(it.notes), tags: tags.filter(function (t, i) { return tags.indexOf(t) === i; }), category: CATEGORY[type] || '',
      customFields: custom, passwordHistory: (it.history || []).slice(0, 5), importType: type,
      savedFrom: { type: 'import', via: '1Password', at: Date.now() }
    };
    if (updated) { acc.updatedAt = updated; acc.passwordChangedAt = updated; }
    if (created) acc.createdAt = created;
    return acc;
  }

  // ------------------------------------------------------------ 1PUX (JSON)
  var LIMIT_FILE = 8 * 1024 * 1024, LIMIT_ITEM = 16 * 1024 * 1024, LIMIT_TOTAL = 60 * 1024 * 1024;
  var MIME = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', txt: 'text/plain', md: 'text/markdown', json: 'application/json', csv: 'text/csv', pem: 'text/plain', key: 'text/plain', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', zip: 'application/zip', mp3: 'audio/mpeg', mp4: 'video/mp4' };
  function mimeOf(name) { var m = /\.([a-z0-9]+)$/i.exec(name || ''); return (m && MIME[m[1].toLowerCase()]) || 'application/octet-stream'; }
  function b64(u8) { var out = '', ch = 0x8000; for (var i = 0; i < u8.length; i += ch) out += String.fromCharCode.apply(null, u8.subarray(i, i + ch)); return btoa(out); }
  function fromItem1pux(item, vaultName) {
    var d = item.details || {}, o = item.overview || {}, type = TYPE[item.categoryUuid] || 'other';
    var username = '', password = '', fields = [], totps = [], refs = [];
    (d.loginFields || []).forEach(function (f) {
      var v = str(f.value); if (!v) return;
      if (f.designation === 'username' && !username) username = v;
      else if (f.designation === 'password' && !password) password = v;
      else fields.push({ label: f.name || f.id || 'حقل', value: v, secret: f.fieldType === 'P', id: f.id });
    });
    if (d.password && !password) password = str(d.password);
    (d.sections || []).forEach(function (s) {
      (s.fields || []).forEach(function (f) {
        if (f.value && f.value.file) { var fl = f.value.file; refs.push({ docId: fl.documentId, attachId: fl.attachmentId, name: fl.fileName }); return; }
        var r = valueOf(f.value); if (!r.text) return;
        var label = (s.title && String(s.title).trim() ? s.title + ' · ' : '') + (f.title || f.id || 'حقل');
        if (r.otp || isOtp(r.text)) totps.push(r.text); else fields.push({ label: label, value: r.text, secret: r.secret, id: f.id || '' });
      });
    });
    if (d.documentAttributes && d.documentAttributes.fileName) refs.push({ docId: d.documentAttributes.documentId, attachId: '', name: d.documentAttributes.fileName });
    var urls = []; (o.urls || []).forEach(function (u) { if (u && u.url) urls.push({ label: u.label || '', url: u.url }); });
    if (!urls.length && o.url) urls.push({ label: '', url: o.url });
    var history = (d.passwordHistory || []).map(function (h) { return { password: str(h.value), changedAt: secs(h.time) || Date.now() }; }).filter(function (h) { return h.password; });
    var acc = build({ type: type, title: o.title, urls: urls, notes: str(d.notesPlain), username: username, password: password, totps: totps, fields: fields, tags: o.tags || [], favorite: item.favIndex > 0, archived: item.state === 'archived', created: item.createdAt, updated: item.updatedAt, history: history, vault: vaultName, subtitle: o.subtitle });
    return { acc: acc, refs: refs };
  }
  // attach the files an item points to (files/<documentId>__<name> inside the archive), within the size limits
  async function attachFiles(acc, refs, ctx, stat) {
    if (!refs.length) return;
    var list = [], itemBytes = 0, notes = [];
    if (!ctx) { refs.forEach(function (r) { if (r.name) notes.push('مرفق: ' + r.name + ' (لم يُستورد: الملف غير موجود في التصدير)'); }); stat.attachMissing += refs.length; if (notes.length) acc.notes = (acc.notes ? acc.notes + '\n\n' : '') + notes.join('\n'); return; }
    for (var i = 0; i < refs.length; i++) {
      var r = refs[i], ids = [r.docId, r.attachId].filter(Boolean), en = null;
      for (var j = 0; j < ctx.entries.length && !en; j++) { var nm = ctx.entries[j].name; if (nm.indexOf('files/') !== 0) continue; if (ids.some(function (id) { return nm.indexOf('files/' + id + '__') === 0; })) en = ctx.entries[j]; }
      if (!en && r.name) en = ctx.entries.filter(function (e) { return e.name.indexOf('files/') === 0 && e.name.slice(-(r.name.length + 2)) === '__' + r.name; })[0] || null;
      if (!en) { stat.attachMissing++; if (r.name) notes.push('مرفق: ' + r.name + ' (لم يُستورد: الملف غير موجود في التصدير)'); continue; }
      var size = en.usize || en.csize;
      if (size > LIMIT_FILE || itemBytes + size > LIMIT_ITEM || stat.attachBytes + size > LIMIT_TOTAL) { stat.attachSkipped++; notes.push('مرفق: ' + (r.name || en.name) + ' (لم يُستورد: حجمه أكبر من الحد)'); continue; }
      try {
        var u8 = await zipExtract(ctx.bytes, en, ctx.password), nm2 = r.name || en.name.replace(/^files\/[^_]*__/, '');
        list.push({ name: nm2, mime: mimeOf(nm2), size: u8.length, b64: b64(u8) }); itemBytes += u8.length; stat.attachBytes += u8.length; stat.attachFiles++;
      } catch (e) { stat.attachSkipped++; notes.push('مرفق: ' + (r.name || en.name) + ' (تعذّر قراءته)'); }
    }
    if (list.length) acc.attachments = list;
    if (notes.length) acc.notes = (acc.notes ? acc.notes + '\n\n' : '') + notes.join('\n');
  }
  async function parseData1pux(data, ctx) {
    var out = [], stat = { items: 0, trashed: 0, archived: 0, attachments: 0, vaults: 0, types: {}, attachFiles: 0, attachSkipped: 0, attachMissing: 0, attachBytes: 0, encrypted: !!(ctx && ctx.encrypted) }, vaultCount = 0;
    (data.accounts || []).forEach(function (a) { vaultCount += (a.vaults || []).length; });
    for (var ai = 0; ai < (data.accounts || []).length; ai++) {
      var a = data.accounts[ai];
      for (var vi = 0; vi < (a.vaults || []).length; vi++) {
        var v = a.vaults[vi]; stat.vaults++;
        var vname = vaultCount > 1 ? str(v.attrs && v.attrs.name) : '';
        for (var ii = 0; ii < (v.items || []).length; ii++) {
          var item = v.items[ii]; stat.items++;
          if (item.state === 'trashed') { stat.trashed++; continue; }
          if (item.state === 'archived') stat.archived++;
          var r = fromItem1pux(item, vname); stat.attachments += r.refs.length;
          await attachFiles(r.acc, r.refs, ctx, stat);
          stat.types[r.acc.importType] = (stat.types[r.acc.importType] || 0) + 1; out.push(r.acc);
        }
      }
    }
    return { accounts: out, stat: stat, source: ctx && ctx.encrypted ? '1PUX (مشفّر)' : '1PUX' };
  }

  // ------------------------------------------------------------ ZIP reader: stored / deflate / ZipCrypto / WinZip-AES (password-protected archives)
  var CRC = (function () { var t = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
  function crcStep(crc, b) { return (CRC[(crc ^ b) & 0xff] ^ (crc >>> 8)) >>> 0; }
  function readZipDir(bytes) {
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), n = bytes.length, eocd = -1;
    for (var i = n - 22; i >= Math.max(0, n - 65557); i--) { if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; } }
    if (eocd < 0) throw new Error('zip');
    var count = dv.getUint16(eocd + 10, true), p = dv.getUint32(eocd + 16, true), dec = new TextDecoder(), out = [];
    for (var e = 0; e < count; e++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      var en = { flags: dv.getUint16(p + 8, true), method: dv.getUint16(p + 10, true), time: dv.getUint16(p + 12, true), crc: dv.getUint32(p + 16, true), csize: dv.getUint32(p + 20, true), usize: dv.getUint32(p + 24, true), lho: dv.getUint32(p + 42, true), aes: null };
      var nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      en.name = dec.decode(bytes.subarray(p + 46, p + 46 + nlen));
      for (var x = p + 46 + nlen, xe = x + xlen; x + 4 <= xe;) {            // extra fields: WinZip AES = 0x9901
        var id = dv.getUint16(x, true), len = dv.getUint16(x + 2, true);
        if (id === 0x9901) en.aes = { strength: bytes[x + 8], method: dv.getUint16(x + 9, true) };
        x += 4 + len;
      }
      en.encrypted = (en.flags & 1) === 1;
      p += 46 + nlen + xlen + clen; out.push(en);
    }
    return out;
  }
  async function inflateRaw(raw) {
    if (typeof DecompressionStream === 'undefined') throw new Error('zip-method');
    var ds = new DecompressionStream('deflate-raw'), w = ds.writable.getWriter(); w.write(raw); w.close();
    return new Uint8Array(await new Response(ds.readable).arrayBuffer());
  }
  // --- tiny AES (encrypt only) for the WinZip-AES counter mode
  var SBOX = (function () { var s = new Uint8Array(256), p = 1, q = 1; do { p = p ^ ((p << 1) & 0xff) ^ (p & 0x80 ? 0x1b : 0); q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xff; if (q & 0x80) q ^= 0x09; var x = q ^ ((q << 1) | (q >> 7)) ^ ((q << 2) | (q >> 6)) ^ ((q << 3) | (q >> 5)) ^ ((q << 4) | (q >> 4)); s[p] = (x ^ 0x63) & 0xff; } while (p !== 1); s[0] = 0x63; return s; })();
  function xt(a) { return ((a << 1) ^ ((a & 0x80) ? 0x1b : 0)) & 0xff; }
  function aesKey(key) {
    var nk = key.length / 4, rounds = nk + 6, w = new Uint8Array(16 * (rounds + 1)); w.set(key);
    var rc = 1;
    for (var i = nk; i < 4 * (rounds + 1); i++) {
      var t = [w[4 * i - 4], w[4 * i - 3], w[4 * i - 2], w[4 * i - 1]];
      if (i % nk === 0) { t = [SBOX[t[1]] ^ rc, SBOX[t[2]], SBOX[t[3]], SBOX[t[0]]]; rc = xt(rc); }
      else if (nk > 6 && i % nk === 4) t = [SBOX[t[0]], SBOX[t[1]], SBOX[t[2]], SBOX[t[3]]];
      for (var j = 0; j < 4; j++) w[4 * i + j] = w[4 * (i - nk) + j] ^ t[j];
    }
    return { w: w, rounds: rounds };
  }
  function aesBlock(ks, inp) {
    var st = new Uint8Array(inp), r, i;
    function add(rd) { for (var j = 0; j < 16; j++) st[j] ^= ks.w[16 * rd + j]; }
    add(0);
    for (r = 1; r <= ks.rounds; r++) {
      for (i = 0; i < 16; i++) st[i] = SBOX[st[i]];
      var t = new Uint8Array(st); for (i = 0; i < 16; i++) st[i] = t[(i + 4 * (i % 4)) % 16];    // ShiftRows
      if (r !== ks.rounds) for (var c = 0; c < 4; c++) { var a0 = st[4 * c], a1 = st[4 * c + 1], a2 = st[4 * c + 2], a3 = st[4 * c + 3], all = a0 ^ a1 ^ a2 ^ a3; st[4 * c] ^= all ^ xt(a0 ^ a1); st[4 * c + 1] ^= all ^ xt(a1 ^ a2); st[4 * c + 2] ^= all ^ xt(a2 ^ a3); st[4 * c + 3] ^= all ^ xt(a3 ^ a0); }
      add(r);
    }
    return st;
  }
  function ctrLE(ks, data) {                         // WinZip AES: counter block is a little-endian integer starting at 1
    var out = new Uint8Array(data.length), ctr = new Uint8Array(16);
    for (var o = 0; o < data.length; o += 16) {
      for (var k = 0; k < 16; k++) { ctr[k] = (ctr[k] + 1) & 0xff; if (ctr[k] !== 0) break; }
      var ksb = aesBlock(ks, ctr), n = Math.min(16, data.length - o);
      for (var j = 0; j < n; j++) out[o + j] = data[o + j] ^ ksb[j];
    }
    return out;
  }
  async function hmac(alg, keyBytes, data) { var k = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: alg }, false, ['sign']); return new Uint8Array(await crypto.subtle.sign('HMAC', k, data)); }
  async function pbkdf2(alg, pw, salt, iter, bits) { var k = await crypto.subtle.importKey('raw', pw, 'PBKDF2', false, ['deriveBits']); return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: alg, salt: salt, iterations: iter }, k, bits)); }
  function wrongPw() { var e = new Error('password'); e.wrongPassword = true; return e; }
  // -> Uint8Array of the entry's contents; throws {wrongPassword} when the password is missing/incorrect
  async function zipExtract(bytes, en, password) {
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), lho = en.lho;
    var start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true), raw = bytes.subarray(start, start + en.csize), method = en.method;
    if (en.encrypted) {
      if (password == null || password === '') throw wrongPw();
      var pw = new TextEncoder().encode(password);
      if (en.aes) {                                                              // WinZip AES
        var sl = [0, 8, 12, 16][en.aes.strength], kl = [0, 16, 24, 32][en.aes.strength]; if (!sl) throw new Error('zip-aes');
        var salt = raw.subarray(0, sl), ver = raw.subarray(sl, sl + 2), body = raw.subarray(sl + 2, raw.length - 10), tag = raw.subarray(raw.length - 10);
        var dk = await pbkdf2('SHA-1', pw, salt, 1000, (2 * kl + 2) * 8);
        if (dk[2 * kl] !== ver[0] || dk[2 * kl + 1] !== ver[1]) throw wrongPw();
        var mac = await hmac('SHA-1', dk.subarray(kl, 2 * kl), body); for (var i = 0; i < 10; i++) if (mac[i] !== tag[i]) throw wrongPw();
        raw = ctrLE(aesKey(dk.subarray(0, kl)), body); method = en.aes.method;
      } else {                                                                   // ZipCrypto
        var k0 = 0x12345678, k1 = 0x23456789, k2 = 0x34567890;
        var upd = function (c) { k0 = crcStep(k0, c); k1 = (k1 + (k0 & 0xff)) >>> 0; k1 = (Math.imul(k1, 134775813) + 1) >>> 0; k2 = crcStep(k2, k1 >>> 24); };
        for (var q = 0; q < pw.length; q++) upd(pw[q]);
        var plain = new Uint8Array(raw.length);
        for (var z = 0; z < raw.length; z++) { var tt = (k2 | 2) & 0xffff, c = raw[z] ^ (((tt * (tt ^ 1)) >>> 8) & 0xff); upd(c); plain[z] = c; }
        var check = (en.flags & 8) ? (en.time >>> 8) & 0xff : (en.crc >>> 24) & 0xff;
        if (plain[11] !== check) throw wrongPw();
        raw = plain.subarray(12);
      }
    }
    if (method === 0) return raw;
    if (method !== 8) throw new Error('zip-method');
    return inflateRaw(raw);
  }

  // ------------------------------------------------------------ 1PIF (legacy JSON lines)
  function fromItem1pif(item) {
    var sc = item.secureContents || {}, tn = String(item.typeName || ''), type = item.__type && TYPE_AR[item.__type] ? item.__type : 'login';
    if (item.__type) { /* forced by the caller */ } else if (/CreditCard/i.test(tn)) type = 'card'; else if (/SecureNote/i.test(tn)) type = 'note'; else if (/Identity/i.test(tn)) type = 'identity'; else if (/passwords\.Password/i.test(tn)) type = 'password';
    else if (/BankAccount/i.test(tn)) type = 'bank'; else if (/Database/i.test(tn)) type = 'database'; else if (/Server/i.test(tn)) type = 'server'; else if (/Router/i.test(tn)) type = 'router'; else if (/Email/i.test(tn)) type = 'email'; else if (/License/i.test(tn)) type = 'license'; else if (/Membership/i.test(tn)) type = 'membership'; else if (/Passport/i.test(tn)) type = 'passport'; else if (/Driver/i.test(tn)) type = 'driver'; else if (/Document/i.test(tn)) type = 'document';
    var username = '', password = str(sc.password), fields = [], totps = [];
    (sc.fields || []).forEach(function (f) {
      var v = str(f.value); if (!v) return;
      if (f.designation === 'username' && !username) username = v; else if (f.designation === 'password' && !password) password = v;
      else fields.push({ label: f.name || f.id || 'حقل', value: v, secret: f.type === 'P', id: f.name || f.id });
    });
    (sc.sections || []).forEach(function (s) {
      (s.fields || []).forEach(function (f) {
        var v = f.v; if (v == null || v === '') return;
        if (f.k === 'date') v = dateText(v); else if (f.k === 'monthYear') v = monthYear(v); else if (f.k === 'address' && typeof v === 'object') v = [v.street, v.city, v.state, v.zip, v.country].map(str).filter(Boolean).join('، '); else if (typeof v === 'object') v = JSON.stringify(v);
        v = str(v); if (!v) return;
        if (isOtp(v) || /one-?time|totp/i.test(str(f.t) + str(f.n))) { totps.push(v); return; }
        fields.push({ label: (s.title ? s.title + ' · ' : '') + (f.t || f.n || 'حقل'), value: v, secret: f.k === 'concealed' || f.k === 'creditCardNumber', id: f.n || '' });
      });
    });
    var urls = []; (sc.URLs || []).forEach(function (u) { if (u && u.url) urls.push({ label: u.label || '', url: u.url }); });
    if (!urls.length && item.location) urls.push({ label: '', url: item.location });
    var history = (sc.passwordHistory || []).map(function (h) { return { password: str(h.value), changedAt: secs(h.time) || Date.now() }; }).filter(function (h) { return h.password; });
    return { acc: build({ type: type, title: item.title, urls: urls, notes: sc.notesPlain, username: username, password: password, totps: totps, fields: fields, tags: (item.openContents && item.openContents.tags) || [], favorite: item.faveIndex > 0, created: item.createdAt, updated: item.updatedAt, history: history }), trashed: !!item.trashed };
  }
  function parse1pif(text) {
    var out = [], stat = { items: 0, trashed: 0, archived: 0, attachments: 0, vaults: 1, types: {} };
    text.split(/^\*{3}[0-9a-f-]{36}\*{3}\s*$/mi).forEach(function (chunk) {
      chunk = chunk.trim(); if (!chunk || chunk[0] !== '{') return;
      var item; try { item = JSON.parse(chunk); } catch (e) { return; }
      if (!item || (!item.secureContents && !item.title)) return;
      stat.items++; var r = fromItem1pif(item); if (r.trashed) { stat.trashed++; return; }
      stat.types[r.acc.importType] = (stat.types[r.acc.importType] || 0) + 1; out.push(r.acc);
    });
    return { accounts: out, stat: stat, source: '1PIF' };
  }

  // ------------------------------------------------------------ CSV (1Password 7 & 8)
  function norm(s) { return String(s || '').trim().toLowerCase().replace(/[\s_\-./]+/g, ''); }
  function parseCsv(rows) {
    var head = rows[0].map(norm), idx = function () { for (var i = 0; i < arguments.length; i++) { var k = head.indexOf(arguments[i]); if (k >= 0) return k; } return -1; };
    var m = { title: idx('title', 'name'), url: idx('url', 'website', 'urls'), user: idx('username', 'login', 'user'), pass: idx('password'), otp: idx('otpauth', 'otp', 'totp', 'onetimepassword'), fav: idx('favorite', 'favourite'), arch: idx('archived'), tags: idx('tags'), notes: idx('notes', 'note'), type: idx('type'), folder: idx('folder', 'vault') };
    var known = {}; Object.keys(m).forEach(function (k) { if (m[k] >= 0) known[m[k]] = 1; });
    var out = [], stat = { items: 0, trashed: 0, archived: 0, attachments: 0, vaults: 0, types: {} };
    var typeMap = { login: 'login', 'credit card': 'card', 'secure note': 'note', identity: 'identity', password: 'password', document: 'document', 'bank account': 'bank', 'software license': 'license', 'database': 'database', 'server': 'server', 'wireless router': 'router', 'email account': 'email', 'api credential': 'api', 'ssh key': 'ssh', 'driver license': 'driver', 'passport': 'passport', 'membership': 'membership', 'reward program': 'rewards' };
    rows.slice(1).forEach(function (r) {
      var g = function (i) { return i >= 0 && i < r.length ? str(r[i]) : ''; };
      if (!r.some(function (c) { return str(c); })) return;
      stat.items++;
      var fields = []; r.forEach(function (c, i) { if (!known[i] && str(c) && str(rows[0][i])) fields.push({ label: str(rows[0][i]), value: str(c), id: norm(rows[0][i]) }); });
      var urls = []; g(m.url).split(/[\s,;]+(?=https?:\/\/|www\.)|\n/).forEach(function (u) { u = str(u); if (u) urls.push({ label: '', url: u }); });
      var archived = /^(1|true|yes)$/i.test(g(m.arch)), t = typeMap[g(m.type).toLowerCase()] || 'login';
      if (archived) stat.archived++;
      var tags = g(m.tags).split(/[;,]/).map(str).filter(Boolean);
      if (g(m.folder)) tags.push('مجلد: ' + g(m.folder));
      var acc = build({ type: t, title: g(m.title), urls: urls, notes: g(m.notes), username: g(m.user), password: g(m.pass), totps: g(m.otp) ? [g(m.otp)] : [], fields: fields, tags: tags, favorite: /^(1|true|yes)$/i.test(g(m.fav)), archived: archived });
      if (!acc.pass && !acc.email && !acc.url && !acc.notes && !acc.totp && !Object.keys(acc.customFields).length) return;
      stat.types[acc.importType] = (stat.types[acc.importType] || 0) + 1; out.push(acc);
    });
    return { accounts: out, stat: stat, source: 'CSV' };
  }
  function looksLike1pCsv(rows) {
    if (!rows || rows.length < 2) return false; var h = rows[0].map(norm);
    var has = function (x) { return h.indexOf(x) >= 0; };
    return (has('otpauth') || has('archived')) && (has('title') && (has('url') || has('website')) && has('password')) ||
           (has('title') && has('website') && has('username') && has('password') && (has('type') || has('folder')));
  }

  // ------------------------------------------------------------ password prompt (own dialog: the text is hidden)
  function askPassword(title, msg) {
    return new Promise(function (resolve) {
      var wrap = document.createElement('div'); wrap.className = 'hm-sheet-wrap', card = document.createElement('div'); card.className = 'hm-sheet';
      var h = document.createElement('div'); h.className = 'hm-sheet-head'; var st = document.createElement('strong'); st.textContent = title; h.appendChild(st); card.appendChild(h);
      var p = document.createElement('p'); p.className = 'ss-note no-rm'; p.textContent = msg || ''; card.appendChild(p);
      var inp = document.createElement('input'); inp.type = 'password'; inp.autocomplete = 'off'; inp.placeholder = 'كلمة المرور'; inp.className = 'hm-2fa-search'; inp.style.marginTop = '0'; card.appendChild(inp);
      var row = document.createElement('div'); row.className = 'pa-totp-tools';
      var ok = document.createElement('button'); ok.type = 'button'; ok.className = 'pa-totp-btn ss-go'; ok.textContent = 'متابعة';
      var no = document.createElement('button'); no.type = 'button'; no.className = 'pa-totp-btn'; no.textContent = 'إلغاء';
      row.appendChild(ok); row.appendChild(no); card.appendChild(row); wrap.appendChild(card); document.body.appendChild(wrap);
      requestAnimationFrame(function () { wrap.classList.add('in'); setTimeout(function () { inp.focus(); }, 250); });
      function done(v) { wrap.classList.remove('in'); setTimeout(function () { wrap.remove(); }, 250); resolve(v); }
      ok.addEventListener('click', function () { done(inp.value); }); no.addEventListener('click', function () { done(null); });
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') done(inp.value); });
    });
  }
  var ask = askPassword;
  function cancelled() { var e = new Error('cancelled'); e.userMessage = 'تم إلغاء الاستيراد.'; return e; }
  // run fn(password) until it stops throwing wrongPassword (3 tries)
  async function withPassword(label, fn, first) {
    var pw = first, msg = label;
    for (var tries = 0; tries < 4; tries++) {
      try { return { value: await fn(pw), password: pw }; }
      catch (e) {
        if (!e || !e.wrongPassword) throw e;
        if (tries === 3) { var er = new Error('password'); er.userMessage = 'كلمة المرور غير صحيحة. توقف الاستيراد.'; throw er; }
        pw = await ask('الملف محمي بكلمة مرور', (tries === 0 && (first == null) ? '' : 'كلمة المرور غير صحيحة. ') + msg);
        if (pw == null) throw cancelled();
      }
    }
  }

  // ------------------------------------------------------------ OPVault (1Password 4-7 encrypted vault, opened with the master password)
  var UTF = new TextEncoder(), UDEC = new TextDecoder();
  function unb64(t) { var s = atob(String(t).replace(/-/g, '+').replace(/_/g, '/')), u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
  function cat(a, b) { var o = new Uint8Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; }
  function same(a, b) { if (a.length !== b.length) return false; var d = 0; for (var i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; }
  // AES-256-CBC without padding through WebCrypto: append one block that decrypts to valid PKCS#7 padding
  async function cbcRaw(key, iv, ct) {
    var k = await crypto.subtle.importKey('raw', key, 'AES-CBC', false, ['encrypt', 'decrypt']);
    var extra = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv: ct.subarray(ct.length - 16) }, k, new Uint8Array(0)));   // = E(0x10*16 xor lastCipherBlock)
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv: iv }, k, cat(ct, extra)));
  }
  async function opdata(blob, encKey, macKey) {                       // 'opdata01' | len(8, LE) | iv(16) | ciphertext | hmac-sha256(32)
    if (UDEC.decode(blob.subarray(0, 8)) !== 'opdata01') throw new Error('opdata');
    var body = blob.subarray(0, blob.length - 32), tag = blob.subarray(blob.length - 32);
    if (!same(await hmac('SHA-256', macKey, body), tag)) throw wrongPw();
    var plen = new DataView(blob.buffer, blob.byteOffset + 8, 8).getUint32(0, true), iv = blob.subarray(16, 32), ct = blob.subarray(32, blob.length - 32);
    var pt = await cbcRaw(encKey, iv, ct); return pt.subarray(pt.length - plen);
  }
  var OP_TYPE = { '001': 'webforms.WebForm', '002': 'wallet.financial.CreditCard', '003': 'securenotes.SecureNote', '004': 'identities.Identity', '005': 'passwords.Password', '006': 'wallet.onlineservices.Document' };
  async function parseOpvault(files, ctxPw) {
    var by = {}; files.forEach(function (f) { by[f.name.replace(/\\/g, '/').split('/').pop()] = f.text; });
    if (!by['profile.js']) throw new Error('no profile');
    var prof = JSON.parse(by['profile.js'].replace(/^[^{]*/, '').replace(/;?\s*$/, ''));
    var stat = { items: 0, trashed: 0, archived: 0, attachments: 0, vaults: 1, types: {}, attachFiles: 0, attachSkipped: 0, attachMissing: 0, attachBytes: 0, encrypted: true };
    var keys = await withPassword('أدخل كلمة المرور الرئيسية لخزنة 1Password (.opvault).', async function (pw) {
      var salt = unb64(prof.salt), derived = await pbkdf2('SHA-512', UTF.encode(pw), salt, prof.iterations, 512);
      var dEnc = derived.subarray(0, 32), dMac = derived.subarray(32);
      var mk = await opdata(unb64(prof.masterKey), dEnc, dMac), ok = await opdata(unb64(prof.overviewKey), dEnc, dMac);
      var mh = new Uint8Array(await crypto.subtle.digest('SHA-512', mk)), oh = new Uint8Array(await crypto.subtle.digest('SHA-512', ok));
      return { mEnc: mh.subarray(0, 32), mMac: mh.subarray(32), oEnc: oh.subarray(0, 32), oMac: oh.subarray(32) };
    }, ctxPw);
    var K = keys.value, out = [];
    var bandNames = Object.keys(by).filter(function (n) { return /^band_[0-9A-F]\.js$/i.test(n); }).sort();
    for (var bi = 0; bi < bandNames.length; bi++) {
      var txt = by[bandNames[bi]], m = txt.indexOf('{'), e2 = txt.lastIndexOf('}'); if (m < 0 || e2 < m) continue;
      var band = JSON.parse(txt.slice(m, e2 + 1));
      for (var uuid in band) {
        var it = band[uuid]; stat.items++;
        if (it.trashed) { stat.trashed++; continue; }
        try {
          var ov = JSON.parse(UDEC.decode(await opdata(unb64(it.o), K.oEnc, K.oMac)));
          var kb = unb64(it.k), kiv = kb.subarray(0, 16), kct = kb.subarray(16, kb.length - 32), ktag = kb.subarray(kb.length - 32);
          if (!same(await hmac('SHA-256', K.mMac, kb.subarray(0, kb.length - 32)), ktag)) throw new Error('item-mac');
          var ik = await cbcRaw(K.mEnc, kiv, kct), det = JSON.parse(UDEC.decode(await opdata(unb64(it.d), ik.subarray(0, 32), ik.subarray(32, 64))));
          var urls = (ov.URLs || []).map(function (u) { return { url: u.u, label: u.l }; });
          var secure = Object.assign({}, det); if (!secure.URLs || !secure.URLs.length) secure.URLs = urls.map(function (u) { return { url: u.url, label: u.label }; });
          var item = { title: ov.title, location: ov.url || (urls[0] && urls[0].url) || '', faveIndex: it.fave || 0, trashed: false, createdAt: it.created, updatedAt: it.updated, openContents: { tags: ov.tags || [] }, secureContents: secure, __type: TYPE[it.category] || 'other' };
          if (!item.secureContents.notesPlain && det.notesPlain == null && ov.ainfo && item.__type === 'note') item.secureContents.notesPlain = '';
          var r = fromItem1pif(item); r.acc.importType = item.__type; stat.types[r.acc.importType] = (stat.types[r.acc.importType] || 0) + 1; out.push(r.acc);
        } catch (err) { stat.skippedBroken = (stat.skippedBroken || 0) + 1; }
      }
    }
    return { accounts: out, stat: stat, source: 'OPVault (1Password، مشفّر)' };
  }

  // ------------------------------------------------------------ entry point used by importCSV
  async function readTexts(files) { var out = []; for (var i = 0; i < files.length; i++) out.push({ name: files[i].name, text: await files[i].text() }); return out; }
  async function tryFile(file, app, files) {
    files = files && files.length ? files : [file];
    var names = files.map(function (f) { return String(f.name || '').toLowerCase(); });
    if (files.length > 1 || names.indexOf('profile.js') >= 0) {                                 // an .opvault folder picked file by file
      if (names.indexOf('profile.js') < 0) { var e0 = new Error('opvault'); e0.userMessage = 'لاستيراد خزنة .opvault اختر ملفاتها كلها معًا (profile.js وband_*.js) أو ضغطها في ملف ZIP.'; throw e0; }
      return parseOpvault(await readTexts(files));
    }
    var name = names[0], bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes[0] === 0x50 && bytes[1] === 0x4B) {                                               // ZIP: 1PUX or a zipped .opvault
      var entries; try { entries = readZipDir(bytes); } catch (e) { if (/\.1pux$/.test(name)) { var e9 = new Error('1pux'); e9.userMessage = 'تعذر قراءة ملف 1PUX. تأكد أنه ملف «1Password Unencrypted Export» ولم يتلف.'; throw e9; } return null; }
      var dataEn = entries.filter(function (e) { return e.name === 'export.data'; })[0];
      var profEn = entries.filter(function (e) { return /(^|\/)profile\.js$/.test(e.name); })[0];
      if (dataEn) {
        try {
          var ctx = { bytes: bytes, entries: entries, password: null, encrypted: dataEn.encrypted };
          var got = await withPassword('هذا الملف محمي بكلمة مرور. أدخلها لفتحه.', function (pw) { return zipExtract(bytes, dataEn, pw); }, null);
          ctx.password = got.password;
          return await parseData1pux(JSON.parse(UDEC.decode(got.value)), ctx);
        } catch (e) { if (e && e.userMessage) throw e; var er = new Error('1pux'); er.userMessage = 'تعذر قراءة ملف 1PUX. تأكد أنه ملف «1Password Unencrypted Export» ولم يتلف.'; throw er; }
      }
      if (profEn) {
        var dir = profEn.name.slice(0, profEn.name.length - 'profile.js'.length), list = [];
        for (var i = 0; i < entries.length; i++) { var en = entries[i]; if (en.name.indexOf(dir) === 0 && /\.js$/i.test(en.name)) { var u8 = await zipExtract(bytes, en, null); list.push({ name: en.name, text: UDEC.decode(u8) }); } }
        return parseOpvault(list);
      }
      if (/\.1pux$/.test(name)) { var e3 = new Error('1pux'); e3.userMessage = 'تعذر قراءة ملف 1PUX: لا يحتوي export.data.'; throw e3; }
      return null;
    }
    var text = UDEC.decode(bytes).replace(/^\uFEFF/, ''), t = text.trimStart();
    if (/\.1pux$/.test(name) || (t[0] === '{' && /"accounts"\s*:/.test(t.slice(0, 400)) && /"vaults"/.test(t.slice(0, 4000)))) { try { return await parseData1pux(JSON.parse(text), null); } catch (e) { return null; } }
    if (/\.1pif$/.test(name) || /^\*{3}[0-9a-f-]{36}\*{3}/m.test(t.slice(0, 200)) || (t[0] === '{' && /"typeName"|"secureContents"/.test(t.slice(0, 600)))) { var r = parse1pif(text); if (r.accounts.length) return r; }
    if (/\.csv$|\.txt$|\.passcsv$/.test(name) || t.indexOf(',') > 0) {
      var rows = app && app.parseCSV ? app.parseCSV(text) : null; if (rows && looksLike1pCsv(rows)) return parseCsv(rows);
    }
    return null;
  }
  function summary(r) {
    var s = r.stat, lines = ['مصدر الاستيراد: 1Password (' + r.source + ')'];
    var kinds = Object.keys(s.types).map(function (k) { return TYPE_AR[k] + ': ' + s.types[k]; }); if (kinds.length) lines.push(kinds.join(' · '));
    if (s.archived) lines.push('مؤرشف (يُستورد بوسم «مؤرشف»): ' + s.archived);
    if (s.trashed) lines.push('محذوف في 1Password (يُتخطّى): ' + s.trashed);
    if (s.attachFiles) lines.push('مرفقات ستُحفظ مع الحسابات: ' + s.attachFiles + ' (' + (s.attachBytes / 1048576).toFixed(1) + ' م.ب)');
    if (s.attachSkipped) lines.push('مرفقات كبيرة تُخطّيت (الحد 8 م.ب للملف): ' + s.attachSkipped);
    if (s.attachMissing) lines.push('مرفقات غير موجودة في الأرشيف: ' + s.attachMissing);
    if (s.skippedBroken) lines.push('عناصر تعذّر فك تشفيرها: ' + s.skippedBroken);
    return lines.join('\n');
  }
  window.PassAuraImport1P = { tryFile: tryFile, summary: summary, setPasswordProvider: function (fn) { ask = fn || askPassword; }, _parsePux: parseData1pux, _parsePif: parse1pif, _parseCsv: parseCsv };
})();
