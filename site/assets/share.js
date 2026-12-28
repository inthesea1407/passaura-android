/* PassAura share link — recipient side (https://passaura.vercel.app/s).
 *
 * The page is static. Nothing is burned by loading it: a WhatsApp or Telegram link preview fetches
 * this file, and if that consumed the link the person it was sent to would find it already used.
 * The row is burned only when the visitor presses "افتح" and this script POSTs to share_open.
 *
 * The key never reaches this server: it is in the URL fragment (#k=...), which browsers do not send.
 * Decryption happens here, in the browser, with Web Crypto.
 */
(function () {
  'use strict';

  var API = 'https://oduuhfeqcthfkebyuyyi.supabase.co/rest/v1/rpc';
  var PUBLISHABLE = ['sb_publishable_', 'JM2hWYIG5rC88_-vs14zfQ', '_O1O_PxWc'].join('');
  var LABELS = {
    ar: { platform: 'الموقع', email: 'اسم المستخدم', pass: 'كلمة المرور', url: 'الرابط', notes: 'ملاحظات', totp: 'رمز 2FA' },
    en: { platform: 'Site', email: 'Username', pass: 'Password', url: 'URL', notes: 'Notes', totp: '2FA code' }
  };

  var enc = new TextEncoder();
  var dec = new TextDecoder();

  function b64u(buf) {
    var b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    var s = '';
    for (var i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function unb64u(text) {
    // Postgres encode(bytea,'base64') inserts a newline every 76 characters, and the server may
    // hand back standard base64 while the link carries base64url: accept both, ignore whitespace.
    var t = String(text).replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    while (t.length % 4) t += '=';
    var s = atob(t), out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  function aad(id, exp) { return enc.encode(String(id) + '|' + String(exp)); }

  /** "#<id>.<blob>#k=<key>" -> {id, blob, keyB64} */
  function parse(hash) {
    var h = String(hash || '');
    var mark = h.indexOf('#');
    if (mark >= 0) h = h.slice(mark + 1);
    var at = h.indexOf('#k=');
    if (at < 0) throw new Error('bad-link');
    var payload = h.slice(0, at);
    var dot = payload.indexOf('.');
    if (dot < 0) throw new Error('bad-link');
    var out = { id: payload.slice(0, dot), blob: payload.slice(dot + 1), keyB64: h.slice(at + 3) };
    if (!out.id || !out.blob || !out.keyB64) throw new Error('bad-link');
    return out;
  }

  /** blob + key -> the fields the sender picked. Throws 'bad-key' when the key or the AAD is wrong. */
  function decrypt(blob, keyB64, id, exp) {
    var raw = unb64u(blob);
    if (raw.length < 13) return Promise.reject(new Error('bad-link'));
    var iv = raw.subarray(0, 12), ct = raw.subarray(12);
    return crypto.subtle.importKey('raw', unb64u(keyB64), 'AES-GCM', false, ['decrypt']).then(function (k) {
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv, additionalData: aad(id, exp) }, k, ct);
    }).then(function (pt) {
      return JSON.parse(dec.decode(pt)).f;
    }, function () { throw new Error('bad-key'); });
  }

  function rpc(fn, payload) {
    return fetch(API + '/' + fn, {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      headers: { apikey: PUBLISHABLE, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (_) {}
        if (!res.ok) throw new Error((data && (data.message || data.error)) || 'http');
        return data;
      });
    });
  }

  /** POST once, then decrypt locally. Returns {fields, exp}. */
  function openLink(link) {
    var p = parse(link);
    return rpc('share_open', { p_id: p.id }).then(function (reply) {
      if (!reply || reply.status !== 'ok') throw new Error((reply && reply.status) || 'gone');
      return decrypt(p.blob, p.keyB64, p.id, reply.exp).then(function (fields) {
        return { fields: fields, exp: reply.exp };
      });
    });
  }

  // ------------------------------------------------------------------ page
  function lang() {
    // The page ships in Arabic. A browser that asks for English gets the English
    // wording and the English download link; everything else stays Arabic.
    var nav = (navigator.languages && navigator.languages[0]) || navigator.language || '';
    if (/^en/i.test(nav)) return 'en';
    var l = (document.documentElement.lang || '').toLowerCase();
    return l.indexOf('en') === 0 ? 'en' : 'ar';
  }
  function $(id) { return document.getElementById(id); }
  function text(id, value) { var e = $(id); if (e) e.textContent = value; }

  var STRINGS = {
    ar: {
      title: 'رسالة آمنة من PassAura', hint: 'ده لينك مشاركة يفتح مرة واحدة. اضغط «افتح» لعرض البيانات.',
      open: 'افتح', opening: 'جاري الفتح...', used: 'اللينك ده اتفتح قبل كده ومينفعش يفتح تاني.',
      expired: 'انتهى وقت اللينك.', missing: 'اللينك مش موجود أو اتشال.', badKey: 'اللينك ناقص أو متعدل.',
      failed: 'تعذر الفتح. جرّب تاني.', app: 'نزّل PassAura', warn: 'اللي يفتح اللينك يقدر يعمل سكرين شوت.'
    },
    en: {
      title: 'A secure message from PassAura', hint: 'This share link opens once. Press "Open" to show it.',
      open: 'Open', opening: 'Opening...', used: 'This link was already opened and cannot be opened again.',
      expired: 'This link has expired.', missing: 'This link does not exist any more.', badKey: 'This link is incomplete or was modified.',
      failed: 'Could not open. Try again.', app: 'Get PassAura', warn: 'Whoever opens this link can screenshot it.'
    }
  };

  function message(code) {
    var s = STRINGS[lang()];
    if (code === 'opened') return s.used;
    if (code === 'expired') return s.expired;
    if (code === 'missing') return s.missing;
    if (code === 'bad-key' || code === 'bad-link') return s.badKey;
    return s.failed;
  }

  function render(fields) {
    var box = $('fields');
    var labels = LABELS[lang()];
    box.textContent = '';
    Object.keys(fields).forEach(function (k) {
      var row = document.createElement('div');
      row.className = 'row';
      var name = document.createElement('span');
      name.className = 'k';
      name.textContent = labels[k] || k;
      var value = document.createElement('code');
      value.className = 'v';
      // values are shown left-to-right and isolated, so an Arabic password keeps its real order
      value.setAttribute('dir', 'ltr');
      value.style.display = 'block';
      value.style.textAlign = lang() === 'ar' ? 'right' : 'left';
      value.textContent = fields[k];
      row.appendChild(name);
      row.appendChild(value);
      box.appendChild(row);
    });
    box.hidden = false;
  }

  function boot() {
    var code = lang();
    var s = STRINGS[code];
    if (code === 'en') {
      document.documentElement.lang = 'en';
      document.documentElement.dir = 'ltr';
    }
    document.title = s.title;
    text('title', s.title);
    text('hint', s.hint);
    text('warn', s.warn);
    var btn = $('openBtn');
    var appBtn = $('appBtn');
    if (appBtn) {
      appBtn.textContent = s.app;
      appBtn.href = code === 'en' ? '/en/download' : '/download';
    }
    if (!btn) return;
    btn.textContent = s.open;

    var parsed = null;
    try { parsed = parse(location.hash); } catch (_) { parsed = null; }
    if (!parsed) {
      btn.hidden = true;
      text('status', message('bad-link'));
      return;
    }

    btn.addEventListener('click', function () {
      btn.disabled = true;
      btn.textContent = s.opening;
      text('status', '');
      openLink(location.href).then(function (out) {
        render(out.fields);
        btn.hidden = true;
        text('status', '');
      }).catch(function (e) {
        text('status', message(e && e.message));
        btn.disabled = false;
        btn.textContent = s.open;
      });
    });
  }

  window.PassAuraSharePage = { parse: parse, decrypt: decrypt, openLink: openLink, boot: boot, b64u: b64u, unb64u: unb64u };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
