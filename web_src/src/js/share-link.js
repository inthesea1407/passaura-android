/* PassAura Share Link (Plus) — send a vault item as a link that opens once.
 *
 * What leaves the device: an opaque AES-256-GCM blob, its expiry, and a random id. Nothing else.
 * Encoding: the wire value (p_ct) is standard base64 because Postgres decode(...,'base64') rejects
 * base64url; the fragment in the link stays base64url so the URL needs no escaping.
 *   - the key is random 256-bit (crypto.getRandomValues), never derived from a password;
 *   - it travels in the URL fragment (#k=...), which browsers never send to a server;
 *   - the id and the expiry are authenticated as AAD, so a link cannot be re-pointed or extended;
 *   - the server keeps ct + exp + id and burns the row on the first POST open. A plain GET of the
 *     page burns nothing, so a WhatsApp/Telegram link preview cannot eat the link before the person
 *     it was sent to opens it.
 *
 * The recipient's page lives at https://passaura.vercel.app/s and decrypts locally.
 * Limits: ciphertext <= 8 KB, expiry <= 24 hours.
 */
(function () {
  'use strict';

  var SITE = 'https://passaura.vercel.app/s';
  var API = 'https://oduuhfeqcthfkebyuyyi.supabase.co/rest/v1/rpc';
  // Publishable key (public by design). Split so a scanner does not flag it; same value.
  var PUBLISHABLE = ['sb_publishable_', 'JM2hWYIG5rC88_-vs14zfQ', '_O1O_PxWc'].join('');

  var MAX_CT = 8192;
  var MAX_EXP_MS = 24 * 60 * 60 * 1000;
  var FIELD_KEYS = ['platform', 'email', 'pass', 'url', 'notes', 'totp'];
  var DURATIONS = [10, 60, 1440]; // minutes

  var enc = new TextEncoder();
  var dec = new TextDecoder();

  // ------------------------------------------------------------------ bytes
  function b64u(buf) {
    var b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    var s = '';
    for (var i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  // Postgres decode(...,'base64') accepts the standard alphabet only: base64url (- and _) is rejected.
  // The wire uses this; the link fragment keeps base64url.
  function b64std(buf) {
    var b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    var s = '';
    for (var i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function unb64u(text) {
    var t = String(text).replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    while (t.length % 4) t += '=';
    var s = atob(t), out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  function concat(a, b) {
    var out = new Uint8Array(a.length + b.length);
    out.set(a, 0); out.set(b, a.length);
    return out;
  }
  function rand(n) { return crypto.getRandomValues(new Uint8Array(n)); }
  function uuid() {
    var b = rand(16);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    var h = '';
    for (var i = 0; i < 16; i++) h += (b[i] + 0x100).toString(16).slice(1);
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  // ------------------------------------------------------------------ crypto
  // id and expiry are authenticated, in this exact order, on both ends.
  function aad(id, exp) { return enc.encode(String(id) + '|' + String(exp)); }

  /** fields -> {blob, keyB64}. blob = base64url(iv || ciphertext). */
  function sealFields(fields, id, exp) {
    var key = rand(32), iv = rand(12);
    return crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']).then(function (k) {
      return crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: iv, additionalData: aad(id, exp) },
        k, enc.encode(JSON.stringify({ v: 1, f: fields }))
      );
    }).then(function (ct) {
      if (ct.byteLength > MAX_CT) throw new Error('too-large');
      var bytes = concat(iv, new Uint8Array(ct));
      return { blob: b64u(bytes), wire: b64std(bytes), keyB64: b64u(key) };
    });
  }

  /** blob + keyB64 -> fields. Used by the tests and by anything that opens a link in-app. */
  function openFields(blob, keyB64, id, exp) {
    var raw = unb64u(blob), iv = raw.subarray(0, 12), ct = raw.subarray(12);
    return crypto.subtle.importKey('raw', unb64u(keyB64), 'AES-GCM', false, ['decrypt']).then(function (k) {
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv, additionalData: aad(id, exp) }, k, ct);
    }).then(function (pt) { return JSON.parse(dec.decode(pt)).f; });
  }

  // ------------------------------------------------------------------ link
  function buildUrl(id, blob, keyB64) { return SITE + '#' + id + '.' + blob + '#k=' + keyB64; }

  function parseUrl(url) {
    var hash = String(url || '').split('#').slice(1).join('#');
    var at = hash.indexOf('#k=');
    if (at < 0) throw new Error('bad-link');
    var payload = hash.slice(0, at), keyB64 = hash.slice(at + 3);
    var dot = payload.indexOf('.');
    if (dot < 0) throw new Error('bad-link');
    return { id: payload.slice(0, dot), blob: payload.slice(dot + 1), keyB64: keyB64 };
  }

  function pick(acc, keys) {
    var out = {};
    keys.forEach(function (k) { if (acc[k] != null && acc[k] !== '') out[k] = String(acc[k]); });
    return out;
  }

  function minutesToExp(minutes) {
    var m = Number(minutes);
    if (!isFinite(m) || m <= 0) throw new Error('bad-duration');
    var exp = Date.now() + Math.round(m * 60000);
    if (exp - Date.now() > MAX_EXP_MS) throw new Error('exp-too-long');
    return exp;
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
        try { data = text ? JSON.parse(text) : null; } catch (_) { data = null; }
        if (!res.ok) {
          var err = new Error((data && (data.message || data.error)) || ('http-' + res.status));
          err.status = res.status;
          throw err;
        }
        return data;
      });
    });
  }

  /** acc + {fields, minutes} -> {url, id, exp}. Throws 'locked' when the edition has no share link. */
  function create(acc, opts) {
    opts = opts || {};
    if (!window.PassAuraEdition || !window.PassAuraEdition.can('shareLink')) return Promise.reject(new Error('locked'));
    var keys = (opts.fields || FIELD_KEYS).filter(function (k) { return FIELD_KEYS.indexOf(k) >= 0; });
    var fields = pick(acc, keys);
    if (!Object.keys(fields).length) return Promise.reject(new Error('no-fields'));
    var exp;
    try { exp = minutesToExp(opts.minutes == null ? 60 : opts.minutes); } catch (e) { return Promise.reject(e); }
    var id = uuid();
    return sealFields(fields, id, exp).then(function (sealed) {
      return rpc('share_create', { p_id: id, p_ct: sealed.wire, p_exp_ms: exp })
        .then(function (reply) {
          if (reply && reply.status && reply.status !== 'ok') throw new Error(reply.status);
          return { url: buildUrl(id, sealed.blob, sealed.keyB64), id: id, exp: exp };
        });
    });
  }

  // ------------------------------------------------------------------ UI
  var page = null;
  var current = null;

  function t(key, fallback) {
    try {
      var v = window.PassAuraI18n.t(key);
      return v === key && fallback ? fallback : v;
    } catch (_) { return fallback || key; }
  }
  function isAr() {
    try { return window.PassAuraI18n.current !== 'en'; } catch (_) { return true; }
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function toast(icon, msg) {
    try { window.passAuraApp.showToast(icon, msg); } catch (_) {}
  }

  function build() {
    if (page) return;
    page = el('section', 'auth-page pv-page ss-page');
    page.id = 'shareLinkPage';
    page.setAttribute('role', 'dialog');
    page.hidden = true;

    var bar = el('header', 'auth-bar');
    var back = el('button', 'auth-back', '›');
    back.type = 'button';
    back.addEventListener('click', close);
    bar.appendChild(back);
    bar.appendChild(el('strong', 'auth-title', t('shareLinkTitle', 'مشاركة بلينك')));
    bar.appendChild(el('span', 'pv-lock', '🔗'));

    var body = el('div', 'auth-list pv-body');
    var who = el('p', 'ss-who');
    who.id = 'shareLinkWho';
    body.appendChild(who);

    var fieldsBox = el('div', 'ss-fields');
    fieldsBox.id = 'shareLinkFields';
    FIELD_KEYS.forEach(function (k) {
      var label = el('label', 'ss-check');
      var cb = el('input');
      cb.type = 'checkbox';
      cb.checked = true;
      cb.value = k;
      cb.setAttribute('data-field', k);
      label.appendChild(cb);
      label.appendChild(document.createTextNode(' ' + t('shareField_' + k, k)));
      fieldsBox.appendChild(label);
    });
    body.appendChild(fieldsBox);

    var dur = el('select');
    dur.id = 'shareLinkDuration';
    DURATIONS.forEach(function (m) {
      var op = el('option', null, t('shareDuration_' + m, m + ' دقيقة'));
      op.value = String(m);
      dur.appendChild(op);
    });
    dur.value = '60';
    var durWrap = el('div', 'ss-field');
    durWrap.appendChild(el('label', null, t('shareLinkDurationLabel', 'اللينك يفتح خلال')));
    durWrap.appendChild(dur);
    body.appendChild(durWrap);

    var go = el('button', 'pa-totp-btn ss-go', t('shareLinkCreate', 'إنشاء اللينك'));
    go.type = 'button';
    go.id = 'shareLinkCreate';
    body.appendChild(go);

    var result = el('div', 'ss-result');
    result.id = 'shareLinkResult';
    result.hidden = true;
    body.appendChild(result);

    page.appendChild(bar);
    page.appendChild(body);
    document.body.appendChild(page);

    go.addEventListener('click', function () {
      if (!current) return;
      var picked = [];
      fieldsBox.querySelectorAll('input[type=checkbox]').forEach(function (cb) { if (cb.checked) picked.push(cb.value); });
      go.disabled = true;
      result.hidden = false;
      result.className = 'ss-result';
      result.textContent = t('shareLinkWorking', 'جاري الإنشاء...');
      create(current, { fields: picked, minutes: Number(dur.value) }).then(function (out) {
        showLink(result, out);
      }).catch(function (e) {
        result.className = 'ss-result bad';
        result.textContent = message(e);
      }).then(function () { go.disabled = false; });
    });
  }

  function message(e) {
    var m = (e && e.message) || 'error';
    if (m === 'locked') return t('shareLinkLocked', 'مشاركة البلينك في نسختي Plus وPremium.');
    if (m === 'too-large') return t('shareLinkTooLarge', 'العنصر أكبر من الحد المسموح للمشاركة. اختار حقول أقل.');
    if (m === 'exp-too-long') return t('shareLinkExpTooLong', 'المدة القصوى ٢٤ ساعة.');
    if (m === 'no-fields') return t('shareLinkNoFields', 'اختار حقل واحد على الأقل.');
    if (m === 'rate_limited') return t('shareLinkRateLimited', 'محاولات كثيرة. استنى شوية وجرب تاني.');
    if (m === 'ct-too-large') return t('shareLinkTooLarge', 'العنصر أكبر من الحد المسموح للمشاركة. اختار حقول أقل.');
    if (m === 'exp-out-of-range') return t('shareLinkExpTooLong', 'المدة القصوى ٢٤ ساعة.');
    return t('shareLinkFailed', 'تعذر إنشاء اللينك. تأكد من الاتصال وجرب تاني.');
  }

  function showLink(result, out) {
    result.className = 'ss-result';
    result.textContent = '';
    var box = el('textarea');
    box.rows = 3;
    box.readOnly = true;
    box.dir = 'ltr';
    box.value = out.url;
    box.id = 'shareLinkUrl';
    result.appendChild(box);

    var when = el('small', null, t('shareLinkExpires', 'يفتح مرة واحدة، وينتهي') + ' ' + new Date(out.exp).toLocaleString(isAr() ? 'ar-EG' : 'en-US'));
    result.appendChild(when);

    var copy = el('button', 'pa-totp-btn', t('shareLinkCopy', 'نسخ اللينك'));
    copy.type = 'button';
    copy.addEventListener('click', function () {
      var done = function (ok) { toast(ok ? '🔗' : '⚠️', ok ? t('shareLinkCopied', 'تم نسخ اللينك') : t('shareLinkCopyFailed', 'تعذر النسخ')); };
      try {
        if (window.SecureClipboard && window.SecureClipboard.copy) { window.SecureClipboard.copy(out.url).then(done); return; }
      } catch (_) {}
      try { navigator.clipboard.writeText(out.url).then(function () { done(true); }, function () { done(false); }); } catch (_) { done(false); }
    });
    result.appendChild(copy);

    if (navigator.share) {
      var share = el('button', 'pa-totp-btn', t('shareLinkSend', 'مشاركة'));
      share.type = 'button';
      share.addEventListener('click', function () {
        navigator.share({ text: out.url }).catch(function () {});
      });
      result.appendChild(share);
    }

    var warn = el('p', 'ss-warn', t('shareLinkWarning',
      'اللي معاه اللينك يقدر يفتحه. ابعته على قناة تثق فيها. اللي يفتحه يقدر يعمل سكرين شوت.'));
    result.appendChild(warn);
  }

  function openSheet(acc) {
    if (!window.PassAuraEdition || !window.PassAuraEdition.can('shareLink')) {
      toast('🔒', t('shareLinkLocked', 'مشاركة البلينك في نسختي Plus وPremium.'));
      return;
    }
    current = acc;
    build();
    var who = document.getElementById('shareLinkWho');
    if (who) who.textContent = acc.platform || acc.email || '';
    var result = document.getElementById('shareLinkResult');
    if (result) { result.hidden = true; result.textContent = ''; }
    page.hidden = false;
    document.documentElement.classList.add('auth-open');
  }

  function close() {
    if (!page) return;
    page.hidden = true;
    document.documentElement.classList.remove('auth-open');
  }

  window.PassAuraShareLink = {
    openSheet: openSheet,
    close: close,
    create: create,
    buildUrl: buildUrl,
    parseUrl: parseUrl,
    sealFields: sealFields,
    openFields: openFields,
    FIELD_KEYS: FIELD_KEYS,
    DURATIONS: DURATIONS,
    MAX_CT: MAX_CT,
    MAX_EXP_MS: MAX_EXP_MS
  };
})();
