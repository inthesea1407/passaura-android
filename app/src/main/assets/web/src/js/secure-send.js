/* PassAura Secure Send — encrypt a short message with a passphrase, with an expiry time and optional "burn after reading".
 * Fully local (no server): PBKDF2-SHA256 (600k) -> AES-256-GCM. Expiry/id are authenticated (AAD), so they cannot be edited.
 * Limits (shown in the UI): expiry and burn are enforced by PassAura on the opening device; whoever keeps the original text and
 * the passphrase can still decrypt it elsewhere. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var PREFIX = 'PASEND1.', ITER = 600000, enc = new TextEncoder(), dec = new TextDecoder();
  function b64u(buf) { var s = ''; new Uint8Array(buf).forEach(function (b) { s += String.fromCharCode(b); }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function unb64u(t) { t = t.replace(/-/g, '+').replace(/_/g, '/'); while (t.length % 4) t += '='; var s = atob(t), u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
  function rand(n) { return crypto.getRandomValues(new Uint8Array(n)); }
  function passphrase() { var A = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789', o = ''; rand(20).forEach(function (b, i) { o += A[b % A.length]; if (i % 5 === 4 && i < 19) o += '-'; }); return o; }
  function key(pass, salt, usage) {
    return crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']).then(function (k) {
      return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt, iterations: ITER, hash: 'SHA-256' }, k, { name: 'AES-GCM', length: 256 }, false, [usage]);
    });
  }
  function aad(id, exp, burn) { return enc.encode(id + '|' + exp + '|' + (burn ? 1 : 0)); }

  /** -> "PASEND1...." */
  function seal(text, pass, hours, burn) {
    var salt = rand(16), iv = rand(12), id = b64u(rand(9)), exp = Date.now() + hours * 3600 * 1000;
    return key(pass, salt, 'encrypt').then(function (k) {
      return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: aad(id, exp, burn) }, k, enc.encode(text));
    }).then(function (ct) { return PREFIX + b64u(enc.encode(JSON.stringify({ v: 1, id: id, e: exp, b: burn ? 1 : 0, s: b64u(salt), i: b64u(iv), c: b64u(ct) }))); });
  }
  function burned() { try { return JSON.parse(localStorage.getItem('pa_send_burned') || '[]'); } catch (e) { return []; } }
  function markBurned(id) { try { var l = burned(); l.push(id); localStorage.setItem('pa_send_burned', JSON.stringify(l.slice(-300))); } catch (e) { } }
  /** -> {text, burn} or rejects with Error('expired'|'burned'|'bad') */
  function unseal(blob, pass) {
    var o; try { blob = String(blob).trim(); if (blob.indexOf(PREFIX) !== 0) throw 0; o = JSON.parse(dec.decode(unb64u(blob.slice(PREFIX.length)))); if (o.v !== 1) throw 0; } catch (e) { return Promise.reject(new Error('bad')); }
    if (Date.now() > o.e) return Promise.reject(new Error('expired'));
    if (o.b && burned().indexOf(o.id) >= 0) return Promise.reject(new Error('burned'));
    return key(pass, unb64u(o.s), 'decrypt').then(function (k) {
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(o.i), additionalData: aad(o.id, o.e, o.b) }, k, unb64u(o.c));
    }).then(function (pt) { if (o.b) markBurned(o.id); return { text: dec.decode(pt), burn: !!o.b, exp: o.e }; }, function () { throw new Error('bad'); });
  }

  // ------------------------------------------------------------ UI
  var page = null;
  function toast(i, m) { try { window.passAuraApp.showToast(i, m); } catch (e) { } }
  function copy(t) { try { return Promise.resolve(window.SecureClipboard.copy(t)); } catch (e) { return Promise.resolve(false); } }
  function field(label, node) { var w = el('div', 'ss-field'); w.appendChild(el('label', null, label)); w.appendChild(node); return w; }
  function build() {
    if (page) return;
    page = el('section', 'auth-page pv-page ss-page'); page.id = 'secureSendPage'; page.setAttribute('role', 'dialog'); page.hidden = true;
    var bar = el('header', 'auth-bar'), back = el('button', 'auth-back', '›'); back.type = 'button'; back.addEventListener('click', close);
    bar.appendChild(back); bar.appendChild(el('strong', 'auth-title', 'رسالة مشفّرة (Secure Send)')); bar.appendChild(el('span', 'pv-lock', '✉️'));
    var body = el('div', 'auth-list pv-body');
    var tabs = el('div', 'ss-tabs'), tc = el('button', 'pa-totp-btn on', 'إنشاء'), to = el('button', 'pa-totp-btn', 'فتح رسالة');
    tc.type = to.type = 'button'; tabs.appendChild(tc); tabs.appendChild(to);
    // create
    var cp = el('div', 'ss-pane');
    var msg = el('textarea'); msg.rows = 5; msg.placeholder = 'اكتب كلمة المرور أو الرسالة السرية'; msg.id = 'ssMsg';
    var exp = el('select'); exp.id = 'ssExp'; [['1', 'ساعة'], ['24', '24 ساعة'], ['168', '7 أيام']].forEach(function (o) { var op = el('option', null, o[1]); op.value = o[0]; exp.appendChild(op); }); exp.value = '24';
    var burnL = el('label', 'ss-check'), burn = el('input'); burn.type = 'checkbox'; burn.checked = true; burn.id = 'ssBurn'; burnL.appendChild(burn); burnL.appendChild(document.createTextNode(' تُحذف بعد أول قراءة'));
    var pw = el('input'); pw.id = 'ssPass'; pw.value = passphrase(); pw.dir = 'ltr'; pw.spellcheck = false;
    var go = el('button', 'pa-totp-btn ss-go', '🔒 تشفير'); go.type = 'button';
    var out = el('textarea'); out.rows = 4; out.readOnly = true; out.id = 'ssOut'; out.dir = 'ltr'; out.hidden = true;
    var outBtns = el('div', 'pa-totp-tools'); outBtns.hidden = true;
    var cBlob = el('button', 'pa-totp-btn', '📋 نسخ الرسالة'), cPass = el('button', 'pa-totp-btn', '🔑 نسخ العبارة'), sh = el('button', 'pa-totp-btn', '📤 مشاركة');
    [cBlob, cPass, sh].forEach(function (b) { b.type = 'button'; outBtns.appendChild(b); });
    cp.appendChild(field('الرسالة', msg)); cp.appendChild(field('صالحة لمدة', exp)); cp.appendChild(burnL); cp.appendChild(field('عبارة المرور (أرسلها بقناة منفصلة)', pw)); cp.appendChild(go); cp.appendChild(out); cp.appendChild(outBtns);
    cp.appendChild(el('p', 'ss-note', 'تُنفَّذ الصلاحية والحذف داخل PassAura على الجهاز الذي يفتح الرسالة. من يحتفظ بنسخة من النص وعبارة المرور يستطيع فك تشفيره في أي مكان، فأرسل العبارة بقناة مختلفة عن الرسالة.'));
    go.addEventListener('click', function () {
      if (!msg.value.trim()) { toast('⚠️', 'اكتب الرسالة أولًا'); return; }
      if (pw.value.length < 10) { toast('⚠️', 'عبارة المرور قصيرة (10 رموز على الأقل)'); return; }
      go.disabled = true;
      seal(msg.value, pw.value, parseInt(exp.value, 10), burn.checked).then(function (b) { out.value = b; out.hidden = false; outBtns.hidden = false; msg.value = ''; })
        .catch(function () { toast('❌', 'تعذر التشفير'); }).then(function () { go.disabled = false; });
    });
    cBlob.addEventListener('click', function () { copy(out.value).then(function (ok) { toast(ok ? '📋' : '⚠️', ok ? 'تم نسخ الرسالة المشفّرة' : 'تعذر النسخ'); }); });
    cPass.addEventListener('click', function () { copy(pw.value).then(function (ok) { toast(ok ? '🔑' : '⚠️', ok ? 'تم نسخ العبارة' : 'تعذر النسخ'); }); });
    sh.addEventListener('click', function () { if (navigator.share) navigator.share({ text: out.value }).catch(function () { }); else cBlob.click(); });
    // open
    var op = el('div', 'ss-pane'); op.hidden = true;
    var inp = el('textarea'); inp.rows = 4; inp.id = 'ssIn'; inp.dir = 'ltr'; inp.placeholder = 'الصق الرسالة (PASEND1...)';
    var ip = el('input'); ip.id = 'ssInPass'; ip.dir = 'ltr'; ip.placeholder = 'عبارة المرور'; ip.spellcheck = false;
    var ob = el('button', 'pa-totp-btn ss-go', '🔓 فتح'); ob.type = 'button';
    var res = el('div', 'ss-result'); res.id = 'ssResult'; res.hidden = true;
    op.appendChild(field('الرسالة المشفّرة', inp)); op.appendChild(field('عبارة المرور', ip)); op.appendChild(ob); op.appendChild(res);
    ob.addEventListener('click', function () {
      res.hidden = false; res.className = 'ss-result'; res.textContent = '...'; ob.disabled = true;
      unseal(inp.value, ip.value).then(function (r) {
        res.textContent = ''; res.appendChild(el('pre', null, r.text)); res.appendChild(el('small', null, r.burn ? 'هذه الرسالة لن تُفتح مرة ثانية على هذا الجهاز.' : 'تنتهي صلاحيتها ' + new Date(r.exp).toLocaleString('ar-EG')));
        var c = el('button', 'pa-totp-btn', '📋 نسخ'); c.type = 'button'; c.addEventListener('click', function () { copy(r.text).then(function (ok) { toast(ok ? '📋' : '⚠️', ok ? 'تم النسخ' : 'تعذر النسخ'); }); }); res.appendChild(c);
        inp.value = ''; ip.value = '';
      }).catch(function (e) {
        res.className = 'ss-result bad';
        res.textContent = e.message === 'expired' ? 'انتهت صلاحية هذه الرسالة.' : e.message === 'burned' ? 'فُتحت هذه الرسالة من قبل ولا يمكن فتحها مرة ثانية.' : 'تعذر الفتح: تأكد من الرسالة ومن عبارة المرور.';
      }).then(function () { ob.disabled = false; });
    });
    tc.addEventListener('click', function () { cp.hidden = false; op.hidden = true; tc.classList.add('on'); to.classList.remove('on'); });
    to.addEventListener('click', function () { cp.hidden = true; op.hidden = false; to.classList.add('on'); tc.classList.remove('on'); });
    body.appendChild(tabs); body.appendChild(cp); body.appendChild(op);
    page.appendChild(bar); page.appendChild(body); document.body.appendChild(page);
  }
  function open() { build(); page.hidden = false; document.documentElement.classList.add('auth-open'); }
  function close() { if (!page) return; page.hidden = true; document.documentElement.classList.remove('auth-open'); }
  function init() { var b = $('openSecureSendBtn'); if (b && !b.__ss) { b.__ss = 1; b.addEventListener('click', open); } }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.PassAuraSend = { open: open, close: close, seal: seal, unseal: unseal };
})();
