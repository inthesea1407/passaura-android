/* PassAura Authenticator (2FA / TOTP) — UI layer.
 * - Add/edit form: paste secret or otpauth:// link, scan QR (native camera on Android, in-page camera or image on web), live code preview.
 * - Full-screen "رموز التحقق" page: every 2FA code in one place with countdown, tap to copy.
 * - Settings: autofill of codes into other apps, hide codes until tapped.
 * Codes are generated locally by totp.js; secrets never leave the device and are never logged. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var app = function () { return window.passAuraApp; };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function ls(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { } }
  function toast(i, m) { try { app() && app().showToast && app().showToast(i, m); } catch (e) { } }
  function otpAutofillOn() { return ls('pa_otp_autofill', '1') !== '0'; }
  function hideCodes() { return ls('pa_totp_hide', '0') === '1'; }
  function T() { return window.TOTPManager; }

  // ---------------------------------------------------------------- QR text -> form
  function handleScanned(text) {
    text = String(text || '').trim();
    var inp = $('totpSecret'); if (!inp) return false;
    if (/^otpauth-migration:\/\//i.test(text)) { toast('ℹ️', 'ملف التصدير الجماعي من Google Authenticator غير مدعوم. صدّر كل حساب على حدة أو استخدم المفتاح اليدوي.'); return false; }
    if (!T() || !T().parse(text)) { toast('⚠️', 'هذا الكود لا يحتوي على مفتاح مصادقة صالح.'); return false; }
    inp.value = text;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    var p = T().parse(text), name = $('platformName'), mail = $('accountEmail');
    if (name && !name.value.trim() && p.issuer) name.value = p.issuer;
    if (mail && !mail.value.trim() && p.label) mail.value = p.label;
    toast('✅', 'تمت إضافة مفتاح المصادقة');
    return true;
  }

  function decodeImageFile(file) {
    return new Promise(function (resolve) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        URL.revokeObjectURL(url);
        var sizes = [1000, 700, 1400, 480], out = null;
        for (var i = 0; i < sizes.length && !out; i++) {
          var s = Math.min(1, sizes[i] / Math.max(img.width, img.height));
          var w = Math.max(64, Math.round(img.width * s)), h = Math.max(64, Math.round(img.height * s));
          var c = document.createElement('canvas'); c.width = w; c.height = h;
          var x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h);
          try { var d = x.getImageData(0, 0, w, h); out = window.PassAuraQR.decode(window.PassAuraQR.rgbaToGray(d.data, w, h), w, h); } catch (e) { out = null; }
        }
        resolve(out);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(null); };
      img.src = url;
    });
  }

  // in-page camera scanner (web/PWA only; Android uses the native scanner)
  var cam = null;
  function openWebCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.PassAuraQR) { toast('⚠️', 'الكاميرا غير متاحة هنا. استخدم «من صورة» أو الصق المفتاح.'); return; }
    closeWebCamera();
    var box = el('div', 'auth-cam'), video = el('video'), bar = el('div', 'auth-cam-bar'), msg = el('span', null, 'وجّه الكاميرا إلى كود QR'), x = el('button', 'auth-cam-x', 'إغلاق');
    video.setAttribute('playsinline', ''); video.muted = true; x.type = 'button'; x.addEventListener('click', closeWebCamera);
    bar.appendChild(msg); bar.appendChild(x); box.appendChild(video); box.appendChild(bar); document.body.appendChild(box);
    var work = document.createElement('canvas'), ctx = work.getContext('2d', { willReadFrequently: true }), last = 0;
    cam = { box: box, stream: null, done: false };
    function tick(ts) {
      if (!cam || cam.done) return; requestAnimationFrame(tick);
      if (ts - last < 120 || video.readyState < 2 || !video.videoWidth) return; last = ts;
      var s = Math.min(1, 720 / video.videoWidth), w = Math.round(video.videoWidth * s), h = Math.round(video.videoHeight * s);
      work.width = w; work.height = h; ctx.drawImage(video, 0, 0, w, h);
      var text = null; try { var d = ctx.getImageData(0, 0, w, h); text = window.PassAuraQR.decode(window.PassAuraQR.rgbaToGray(d.data, w, h), w, h); } catch (e) { }
      if (text && /^otpauth:\/\/totp\//i.test(text)) { closeWebCamera(); deliver(text); }
      else if (text) msg.textContent = 'هذا ليس كود مصادقة ثنائية';
    }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then(function (s) { if (!cam) { s.getTracks().forEach(function (t) { t.stop(); }); return; } cam.stream = s; video.srcObject = s; return video.play(); })
      .then(function () { requestAnimationFrame(tick); })
      .catch(function () { closeWebCamera(); toast('⚠️', 'لم يتم السماح باستخدام الكاميرا.'); });
  }
  function closeWebCamera() {
    if (!cam) return; cam.done = true;
    try { if (cam.stream) cam.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { }
    try { cam.box.remove(); } catch (e) { } cam = null;
  }

  var scanMode = 'form';
  function deliver(text) { if (scanMode === 'quick') quickFromText(text); else handleScanned(text); }
  function scan(mode) {
    scanMode = mode === 'quick' ? 'quick' : 'form';
    var A = window.PassAuraAndroid;
    if (A && typeof A.scanTotpQr === 'function') { try { A.scanTotpQr(); return; } catch (e) { } }
    openWebCamera();
  }

  // ---------------------------------------------------------------- form enhancement
  function enhanceForm() {
    var inp = $('totpSecret'); if (!inp || inp.__paAuth) return; inp.__paAuth = true;
    inp.placeholder = 'الصق المفتاح أو رابط otpauth:// أو امسح QR';
    inp.setAttribute('autocapitalize', 'off'); inp.setAttribute('autocorrect', 'off'); inp.spellcheck = false;
    var group = inp.closest('.input-group'); if (!group) return;
    var tools = el('div', 'pa-totp-tools');
    function tool(label, fn) { var b = el('button', 'pa-totp-btn', label); b.type = 'button'; b.addEventListener('click', fn); tools.appendChild(b); return b; }
    tool('📷 مسح QR', function () { scan('form'); });
    var file = el('input'); file.type = 'file'; file.accept = 'image/*'; file.hidden = true; group.appendChild(file);
    tool('🖼️ من صورة', function () { file.click(); });
    tool('📋 لصق', function () {
      if (!navigator.clipboard || !navigator.clipboard.readText) { toast('⚠️', 'اللصق غير متاح هنا، الصق المفتاح يدويًا.'); return; }
      navigator.clipboard.readText().then(function (t) { if (t) { inp.value = t.trim(); inp.dispatchEvent(new Event('input', { bubbles: true })); } }).catch(function () { toast('⚠️', 'تعذر قراءة الحافظة.'); });
    });
    file.addEventListener('change', function () {
      var f = file.files && file.files[0]; file.value = '';
      if (!f) return;
      decodeImageFile(f).then(function (t) { if (!t) toast('⚠️', 'لم أجد كود QR في الصورة.'); else handleScanned(t); });
    });
    var prev = el('div', 'pa-totp-preview'); prev.hidden = true;
    group.appendChild(tools); group.appendChild(prev);
    function render() {
      var v = inp.value.trim();
      if (!v) { prev.hidden = true; return; }
      prev.hidden = false; prev.textContent = '';
      var i = T() && T().info(v);
      if (!i) { prev.className = 'pa-totp-preview bad'; prev.textContent = '⚠️ المفتاح غير صالح — يجب أن يتكون من حروف A–Z وأرقام 2–7 (٨ رموز على الأقل) أو رابط otpauth://totp.'; return; }
      prev.className = 'pa-totp-preview ok';
      var code = el('strong', 'pa-totp-code', T().format(i.code)), meta = el('small', null, i.remaining + ' ث · ' + i.algorithm + ' · ' + i.digits + ' أرقام' + (i.period !== 30 ? ' · ' + i.period + ' ث' : '') + (i.issuer ? ' · ' + i.issuer : ''));
      prev.appendChild(code); prev.appendChild(meta);
    }
    inp.addEventListener('input', render);
    setInterval(function () { if (inp.offsetParent !== null && inp.value.trim()) render(); }, 1000);
    render();
  }

  // ---------------------------------------------------------------- authenticator page
  var page = null, listEl = null, searchEl = null, timer = null, rows = [], revealed = {};
  function build() {
    if (page) return;
    page = el('section', 'auth-page'); page.id = 'authPage'; page.setAttribute('role', 'dialog'); page.setAttribute('aria-modal', 'true'); page.hidden = true;
    var bar = el('header', 'auth-bar');
    var back = el('button', 'auth-back', '›'); back.type = 'button'; back.setAttribute('aria-label', 'رجوع'); back.addEventListener('click', close);
    var title = el('strong', 'auth-title', 'رموز التحقق (2FA)');
    var add = el('button', 'auth-add', '＋'); add.type = 'button'; add.setAttribute('aria-label', 'إضافة مصادقة'); add.addEventListener('click', addNew);
    bar.appendChild(back); bar.appendChild(title); bar.appendChild(add);
    var sw = el('div', 'auth-search'); searchEl = el('input'); searchEl.type = 'search'; searchEl.placeholder = 'بحث في الحسابات'; searchEl.addEventListener('input', function () { fill(); }); sw.appendChild(searchEl);
    listEl = el('div', 'auth-list');
    var foot = el('p', 'auth-foot', 'تُولَّد الرموز على جهازك فقط ولا تُرسل لأي خادم. اضغط على الرمز لنسخه.');
    page.appendChild(bar); page.appendChild(sw); page.appendChild(listEl); page.appendChild(foot);
    document.body.appendChild(page);
  }
  function accounts() {
    var a = app(); if (!a || !a.sessionKeys) return null;
    return (a.decryptedAccounts || []).filter(function (x) { return x && x.totp; });
  }
  function ring(remaining, period) {
    var NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 36 36'); s.setAttribute('class', 'auth-ring');
    var bg = document.createElementNS(NS, 'circle'), fg = document.createElementNS(NS, 'circle');
    [bg, fg].forEach(function (c) { c.setAttribute('cx', '18'); c.setAttribute('cy', '18'); c.setAttribute('r', '15'); c.setAttribute('fill', 'none'); c.setAttribute('stroke-width', '3'); });
    bg.setAttribute('class', 'rb'); fg.setAttribute('class', 'rf'); fg.setAttribute('stroke-dasharray', '94.25'); fg.setAttribute('transform', 'rotate(-90 18 18)');
    s.appendChild(bg); s.appendChild(fg); return { svg: s, fg: fg };
  }
  function fill() {
    if (!listEl) return;
    listEl.textContent = ''; rows = [];
    var list = accounts();
    if (list === null) { listEl.appendChild(el('p', 'auth-empty', 'افتح الخزنة أولًا لعرض الرموز.')); return; }
    var q = (searchEl.value || '').trim().toLowerCase();
    if (q) list = list.filter(function (a) { return (String(a.platform || '') + ' ' + String(a.email || '')).toLowerCase().indexOf(q) >= 0; });
    if (!list.length) {
      var box = el('div', 'auth-empty');
      box.appendChild(el('p', null, q ? 'لا توجد نتائج.' : 'لا توجد حسابات بمصادقة ثنائية بعد.'));
      if (!q) { box.appendChild(el('small', null, 'افتح موقعًا مثل GitHub أو Google ← الأمان ← المصادقة الثنائية ← تطبيق مصادقة، ثم امسح الكود من هنا.')); var b = el('button', 'pa-totp-btn', '＋ إضافة مصادقة'); b.type = 'button'; b.addEventListener('click', addNew); box.appendChild(b); }
      listEl.appendChild(box); return;
    }
    list.sort(function (a, b) { return String(a.platform || '').localeCompare(String(b.platform || '')); });
    list.forEach(function (a) {
      var row = el('button', 'auth-row'); row.type = 'button';
      var r = ring(0, 30), secs = el('span', 'auth-secs');
      var ringWrap = el('span', 'auth-ringwrap'); ringWrap.appendChild(r.svg); ringWrap.appendChild(secs);
      var text = el('span', 'auth-text'); text.appendChild(el('strong', null, a.platform || 'حساب')); if (a.email) text.appendChild(el('small', null, a.email));
      var code = el('span', 'auth-code'); code.dir = 'ltr';
      row.appendChild(ringWrap); row.appendChild(text); row.appendChild(code);
      row.addEventListener('click', function () { copy(a, code); });
      listEl.appendChild(row);
      rows.push({ a: a, code: code, secs: secs, fg: r.fg, row: row });
    });
    tick();
  }
  function copy(a, codeEl) {
    var i = T().info(a.totp); if (!i) { toast('⚠️', 'مفتاح هذا الحساب غير صالح.'); return; }
    revealed[a.id] = Date.now() + 10000; tick(); renderHome(false);
    var done = function (ok) { toast(ok ? '📋' : '⚠️', ok ? 'تم نسخ رمز التحقق' : 'تعذر الوصول إلى الحافظة.'); };
    try { Promise.resolve(window.SecureClipboard.copy(i.code)).then(done, function () { done(false); }); } catch (e) { done(false); }
  }
  function tick() {
    if (!page || page.hidden) return;
    var a = app(); if (!a || !a.sessionKeys) { close(); return; }
    var hide = hideCodes(), now = Date.now();
    rows.forEach(function (r) {
      var i = T().info(r.a.totp);
      if (!i) { r.code.textContent = 'غير صالح'; r.secs.textContent = ''; r.row.classList.add('bad'); return; }
      var shown = !hide || (revealed[r.a.id] && revealed[r.a.id] > now);
      r.code.textContent = shown ? T().format(i.code) : '••• •••';
      r.secs.textContent = String(i.remaining);
      r.fg.setAttribute('stroke-dashoffset', String(94.25 * (1 - i.remaining / i.period)));
      r.row.classList.toggle('low', i.remaining <= 5);
    });
  }
  function open() {
    build(); searchEl.value = ''; revealed = {}; page.hidden = false; fill();
    document.documentElement.classList.add('auth-open');
    clearInterval(timer); timer = setInterval(tick, 1000);
  }
  function close() {
    if (!page) return; page.hidden = true; clearInterval(timer); timer = null; rows = []; listEl && (listEl.textContent = '');
    document.documentElement.classList.remove('auth-open');
  }
  function addNew() {
    close();
    var a = app(); if (a && a.openAccountModal) a.openAccountModal();
    setTimeout(function () { var i = $('totpSecret'); if (i) { try { i.scrollIntoView({ block: 'center' }); } catch (e) { } } }, 350);
  }

  // ---------------------------------------------------------------- settings + entry points
  function bindSettings() {
    var o = $('otpAutofillToggle'), h = $('totpHideToggle'), b = $('openAuthPageFromSettings');
    if (o && !o.__pa) { o.__pa = 1; o.checked = otpAutofillOn(); o.addEventListener('change', function () { lsSet('pa_otp_autofill', o.checked ? '1' : '0'); try { app() && app().syncAutofill && app().syncAutofill(); } catch (e) { } toast('✅', o.checked ? 'سيتم ملء رموز 2FA تلقائيًا (بعد البصمة).' : 'تم إيقاف ملء رموز 2FA وحذف المفاتيح من نسخة الملء التلقائي.'); }); }
    if (h && !h.__pa) { h.__pa = 1; h.checked = hideCodes(); h.addEventListener('change', function () { lsSet('pa_totp_hide', h.checked ? '1' : '0'); tick(); }); }
    if (b && !b.__pa) { b.__pa = 1; b.addEventListener('click', open); }
  }
  function entryPoints() {
    var add = $('openAddModalBtn');
    if (add && !$('openAuthPageBtn')) {
      var b = el('button', 'ghost-btn auth-entry', '🛡️'); b.id = 'openAuthPageBtn'; b.type = 'button'; b.setAttribute('aria-label', 'رموز التحقق'); b.title = 'رموز التحقق (2FA)';
      b.addEventListener('click', open);
      var wrap = el('div', 'sh-actions'); add.parentNode.insertBefore(wrap, add); wrap.appendChild(b); wrap.appendChild(add);
    }
  }
  // ---------------------------------------------------------------- home: Google-Authenticator style list
  function initial(a) { var t = String(a.platform || '?').trim(); return t ? t.charAt(0).toUpperCase() : '?'; }
  function homeCard() {
    var home = $('homeTab'); if (!home || $('homeTwoFaCard')) return;
    var card = el('section', 'premium-panel hm-2fa'); card.id = 'homeTwoFaCard';
    var head = el('div', 'panel-heading'), left = el('div');
    left.appendChild(el('span', 'section-eyebrow', 'AUTHENTICATOR')); left.appendChild(el('h3', null, 'المصادقة الثنائية (2FA)'));
    var badge = el('span', 'hm-2fa-count', '0'); badge.id = 'homeTwoFaCount';
    head.appendChild(left); head.appendChild(badge);
    var search = el('input', 'hm-2fa-search'); search.type = 'search'; search.placeholder = 'بحث'; search.hidden = true; search.id = 'homeTwoFaSearch';
    search.addEventListener('input', function () { renderHome(true); });
    var list = el('div', 'hm-2fa-list'); list.id = 'homeTwoFaList';
    card.appendChild(head); card.appendChild(search); card.appendChild(list);
    home.insertBefore(card, home.firstChild);
    // floating add button (like Google Authenticator); it lives inside the home tab so it disappears with it
    var fab = el('button', 'hm-2fa-fab', '＋'); fab.type = 'button'; fab.id = 'homeTwoFaFab'; fab.setAttribute('aria-label', 'إضافة مصادقة'); fab.addEventListener('click', openAddSheet);
    home.appendChild(fab);
    renderHome(true);
    setInterval(function () { if (home.classList.contains('active')) renderHome(false); }, 1000);
  }
  var homeSig = '';
  function renderHome(force) {
    var list = $('homeTwoFaList'); if (!list) return;
    var all = accounts();
    var q = (($('homeTwoFaSearch') || {}).value || '').trim().toLowerCase();
    var acc = (all || []).filter(function (a) { return T().parse(a.totp); });
    if (q) acc = acc.filter(function (a) { return (String(a.platform || '') + ' ' + String(a.email || '')).toLowerCase().indexOf(q) >= 0; });
    acc.sort(function (a, b) { return String(a.platform || '').localeCompare(String(b.platform || '')); });
    var sig = (all === null ? 'locked' : acc.map(function (a) { return a.id + ':' + a.platform + ':' + a.email; }).join(',')) + '|' + q;
    if (force || sig !== homeSig) {
      homeSig = sig; list.textContent = '';
      var c = $('homeTwoFaCount'); if (c) c.textContent = String((all || []).filter(function (a) { return T().parse(a.totp); }).length);
      var sb = $('homeTwoFaSearch'); if (sb) sb.hidden = !(all && all.length > 5);
      if (all === null) { list.appendChild(el('p', 'hm-2fa-empty no-rm', 'افتح الخزنة لعرض رموزك.')); return; }
      if (!acc.length) {
        var box = el('div', 'hm-2fa-emptybox');
        box.appendChild(el('div', 'hm-2fa-emptyico', '🛡️'));
        box.appendChild(el('strong', null, q ? 'لا توجد نتائج' : 'أضف أول رمز تحقق'));
        if (!q) { box.appendChild(el('p', 'no-rm', 'امسح كود QR من أي موقع (GitHub وGoogle وغيرهما) أو أدخل مفتاح الإعداد، وستظهر رموزه هنا بدون تطبيق منفصل وبدون إنترنت.')); var add = el('button', 'pa-totp-btn hm-2fa-addbtn', '＋ إضافة مصادقة'); add.type = 'button'; add.addEventListener('click', openAddSheet); box.appendChild(add); }
        list.appendChild(box); return;
      }
      acc.forEach(function (a) {
        var row = el('div', 'hm-2fa-row'); row.setAttribute('role', 'button'); row.tabIndex = 0;
        var av = el('span', 'hm-2fa-av', initial(a));
        var txt = el('span', 'hm-2fa-txt'), name = el('strong', 'hm-2fa-name', a.platform || 'حساب'), mail = el('small', 'hm-2fa-mail', a.email || '');
        txt.appendChild(name); if (a.email) txt.appendChild(mail);
        var code = el('span', 'hm-2fa-code'), next = el('small', 'hm-2fa-next'); code.dir = 'ltr'; next.dir = 'ltr';
        var cw = el('span', 'hm-2fa-cw'); cw.appendChild(code); cw.appendChild(next);
        var r = ring(0, 30), rw = el('span', 'auth-ringwrap hm-2fa-ring'), secs = el('span', 'auth-secs'); rw.appendChild(r.svg); rw.appendChild(secs);
        row.appendChild(av); row.appendChild(txt); row.appendChild(cw); row.appendChild(rw);
        row._a = a; row._code = code; row._next = next; row._secs = secs; row._fg = r.fg;
        var pressTimer = null, longDone = false;
        row.addEventListener('pointerdown', function () { longDone = false; pressTimer = setTimeout(function () { longDone = true; rowMenu(a); }, 550); }, { passive: true });
        ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { row.addEventListener(ev, function () { clearTimeout(pressTimer); }, { passive: true }); });
        row.addEventListener('click', function () { if (longDone) { longDone = false; return; } copy(a); });
        row.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); copy(a); } });
        list.appendChild(row);
      });
    }
    var hide = hideCodes(), now = Date.now();
    Array.prototype.forEach.call(list.querySelectorAll('.hm-2fa-row'), function (row) {
      var i = T().info(row._a.totp); if (!i) return;
      var shown = !hide || (revealed[row._a.id] && revealed[row._a.id] > now);
      row._code.textContent = shown ? T().format(i.code) : '••• •••';
      row._next.textContent = (shown && i.remaining <= 7) ? T().format(i.next) : '';
      row._secs.textContent = String(i.remaining);
      row._fg.setAttribute('stroke-dashoffset', String(94.25 * (1 - i.remaining / i.period)));
      row.classList.toggle('low', i.remaining <= 5);
    });
  }

  // ---------------------------------------------------------------- bottom sheets (add / row menu)
  var sheet = null;
  function closeSheet() { if (sheet) { var s = sheet; sheet = null; s.classList.remove('in'); setTimeout(function () { s.remove(); }, 250); } }
  function openSheet(title, build) {
    closeSheet();
    var wrap = el('div', 'hm-sheet-wrap'), card = el('div', 'hm-sheet');
    var h = el('div', 'hm-sheet-head'); h.appendChild(el('strong', null, title)); var x = el('button', 'hm-sheet-x', '✕'); x.type = 'button'; x.addEventListener('click', closeSheet); h.appendChild(x);
    card.appendChild(h); build(card); wrap.appendChild(card);
    wrap.addEventListener('click', function (e) { if (e.target === wrap) closeSheet(); });
    document.body.appendChild(wrap); sheet = wrap; requestAnimationFrame(function () { wrap.classList.add('in'); });
  }
  function bigBtn(icon, title, sub, fn) {
    var b = el('button', 'hm-opt'); b.type = 'button'; b.appendChild(el('span', 'hm-opt-ico', icon));
    var t = el('span', 'hm-opt-txt'); t.appendChild(el('strong', null, title)); t.appendChild(el('small', null, sub)); b.appendChild(t); b.addEventListener('click', fn); return b;
  }
  function openAddSheet() {
    if (!accounts()) { toast('🔒', 'افتح الخزنة أولًا'); return; }
    openSheet('إضافة مصادقة', function (card) {
      card.appendChild(bigBtn('📷', 'مسح رمز QR', 'وجّه الكاميرا إلى الكود الذي يعرضه الموقع', function () { closeSheet(); scan('quick'); }));
      var f = el('input'); f.type = 'file'; f.accept = 'image/*'; f.hidden = true; card.appendChild(f);
      card.appendChild(bigBtn('🖼️', 'من صورة QR', 'لقطة شاشة أو صورة محفوظة', function () { f.click(); }));
      f.addEventListener('change', function () { var file = f.files && f.files[0]; f.value = ''; if (!file) return; decodeImageFile(file).then(function (t) { if (!t) toast('⚠️', 'لم أجد كود QR في الصورة.'); else { closeSheet(); quickFromText(t); } }); });
      card.appendChild(bigBtn('⌨️', 'إدخال مفتاح الإعداد', 'اكتب اسم الخدمة والمفتاح يدويًا', function () { manualForm(); }));
    });
  }
  function manualForm() {
    openSheet('إدخال مفتاح الإعداد', function (card) {
      function f(label, ph, id, dir) { var w = el('div', 'ss-field'); w.appendChild(el('label', null, label)); var i = el('input'); i.id = id; i.placeholder = ph; i.autocomplete = 'off'; i.spellcheck = false; i.setAttribute('autocapitalize', 'off'); if (dir) i.dir = dir; w.appendChild(i); card.appendChild(w); return i; }
      var n = f('اسم الخدمة', 'GitHub', 'hmName'), m = f('الحساب (اختياري)', 'name@email.com', 'hmMail', 'ltr'), k = f('مفتاح الإعداد', 'JBSW Y3DP EHPK 3PXP', 'hmKey', 'ltr');
      var msg = el('p', 'ss-note no-rm', 'المفتاح هو النص الذي يعرضه الموقع بجانب كود QR (حروف وأرقام).');
      var go = el('button', 'pa-totp-btn ss-go', 'إضافة'); go.type = 'button';
      go.addEventListener('click', function () {
        if (!n.value.trim()) { msg.textContent = 'اكتب اسم الخدمة.'; return; }
        if (!T().parse(k.value)) { msg.textContent = '⚠️ المفتاح غير صالح. يجب أن يتكون من حروف A–Z وأرقام 2–7 (٨ رموز على الأقل).'; return; }
        createEntry(n.value.trim(), m.value.trim(), T().normalize(k.value));
      });
      card.appendChild(msg); card.appendChild(go); setTimeout(function () { n.focus(); }, 300);
    });
  }
  function rowMenu(a) {
    openSheet(a.platform || 'حساب', function (card) {
      card.appendChild(bigBtn('📋', 'نسخ الرمز', 'ينسخ الرمز الحالي', function () { closeSheet(); copy(a); }));
      card.appendChild(bigBtn('✏️', 'تعديل الحساب', 'الاسم، المفتاح، وكل التفاصيل', function () { closeSheet(); var ap = app(); if (ap && ap.openAccountModal) ap.openAccountModal(a); }));
    });
  }

  // ---------------------------------------------------------------- create a 2FA entry without a password (like an authenticator app)
  function dupe(secretText) {
    var p = T().parse(secretText); if (!p) return null;
    return (accounts() || []).filter(function (a) { var q = T().parse(a.totp); return q && q.secret === p.secret; })[0] || null;
  }
  function quickFromText(text) {
    text = String(text || '').trim();
    if (/^otpauth-migration:\/\//i.test(text)) { toast('ℹ️', 'ملف التصدير الجماعي من Google Authenticator غير مدعوم. صدّر كل حساب على حدة أو أدخل المفتاح يدويًا.'); return; }
    var p = T().parse(text); if (!p) { toast('⚠️', 'هذا الكود لا يحتوي على مفتاح مصادقة صالح.'); return; }
    createEntry(p.issuer || p.label || 'حساب', p.issuer ? p.label : '', T().normalize(text));
  }
  function createEntry(platform, email, totp) {
    var ap = app(); if (!ap || !ap.openAccountModal || !ap.saveForm) { toast('⚠️', 'تعذر إضافة الحساب الآن.'); return; }
    var d = dupe(totp); if (d) { toast('ℹ️', 'هذا المفتاح مضاف بالفعل (' + (d.platform || 'حساب') + ').'); closeSheet(); return; }
    closeSheet();
    var root = document.documentElement; root.classList.add('pa-silent-add');
    try {
      ap.openAccountModal();
      $('platformName').value = platform; $('accountEmail').value = email || ''; $('accountPassword').value = ''; $('totpSecret').value = totp;
      ap.saveForm.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    } catch (e) { toast('⚠️', 'تعذر إضافة الحساب.'); }
    setTimeout(function () { root.classList.remove('pa-silent-add'); try { if (ap.accountModal && ap.accountModal.classList.contains('active') && !$('platformName').value) ap.closeAccountModal(); } catch (_) { } renderHome(true); }, 1400);
  }
  function quickAdd(text) { quickFromText(text); }

  function homeTile() { var b = $('homeTwoFaBtn'); if (b && !b.__pa) { b.__pa = 1; b.addEventListener('click', open); } }
  function init() { enhanceForm(); bindSettings(); entryPoints(); homeCard(); homeTile(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.PassAuraAuthenticator = { open: open, close: close, onQr: deliver, quickAdd: quickAdd, otpAutofillOn: otpAutofillOn, hideCodes: hideCodes };
})();
