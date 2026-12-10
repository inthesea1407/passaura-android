/* Page analyzer: reads the HTML that the background fetch brought back and explains WHAT THE PAGE SENDS and WHAT IT DOES NOT.
 * Static analysis only: no script is executed and no external script is downloaded, so "not found" means "not found in the page's
 * own HTML / inline scripts". Pure functions (no DOM, no network): usable in the app and in tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.PassAuraPageAnalyzer = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var MULTI = /^(co|com|org|net|gov|edu|ac|or|ne|go)$/;
  function reg(host) {                                  // registrable domain (good enough without a full public-suffix list)
    var p = String(host || '').toLowerCase().replace(/\.$/, '').split('.'); if (p.length <= 2) return p.join('.');
    var last = p[p.length - 1], sec = p[p.length - 2];
    return (last.length === 2 && MULTI.test(sec)) ? p.slice(-3).join('.') : p.slice(-2).join('.');
  }
  function same(a, b) { return !!a && !!b && reg(a) === reg(b); }
  function urlOf(u, base) { try { return new URL(String(u).trim(), base); } catch (e) { return null; } }
  function attr(tag, name) { var m = new RegExp('\\b' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag); return m ? (m[2] != null ? m[2] : m[3] != null ? m[3] : m[4]) : ''; }
  function decode(s) { return String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>'); }

  var TRACKERS = [['google-analytics.com', 'Google Analytics'], ['googletagmanager.com', 'Google Tag Manager'], ['doubleclick.net', 'Google Ads'], ['googlesyndication.com', 'Google Ads'], ['connect.facebook.net', 'Meta Pixel'], ['facebook.com/tr', 'Meta Pixel'], ['analytics.tiktok.com', 'TikTok Pixel'], ['hotjar.com', 'Hotjar'], ['clarity.ms', 'Microsoft Clarity'], ['mixpanel.com', 'Mixpanel'], ['segment.com', 'Segment'], ['snap.licdn.com', 'LinkedIn Insight'], ['sc-static.net', 'Snap Pixel'], ['static.ads-twitter.com', 'X Pixel'], ['yandex.ru/metrika', 'Yandex Metrica'], ['adservice', 'إعلانات']];
  var EXFIL = [/api\.telegram\.org\/bot/i, /discord(app)?\.com\/api\/webhooks/i, /hooks\.slack\.com/i, /formspree\.io/i, /script\.google\.com\/macros/i, /webhook\.site/i, /ngrok(-free)?\.(io|app|dev)/i, /pipedream\.net/i, /requestbin/i, /pastebin\.com/i, /formsubmit\.co/i, /getform\.io/i, /web3forms\.com/i, /emailjs\.com/i];
  var BRANDS = [['google', ['google.com', 'gmail.com', 'youtube.com', 'accounts.google.com']], ['facebook', ['facebook.com', 'fb.com', 'messenger.com']], ['instagram', ['instagram.com']], ['whatsapp', ['whatsapp.com', 'whatsapp.net']],
    ['paypal', ['paypal.com']], ['apple', ['apple.com', 'icloud.com']], ['microsoft', ['microsoft.com', 'live.com', 'office.com', 'outlook.com', 'microsoftonline.com']], ['amazon', ['amazon.com', 'amazon.eg', 'amazon.sa', 'amazon.ae']],
    ['netflix', ['netflix.com']], ['binance', ['binance.com']], ['telegram', ['telegram.org', 't.me']], ['twitter', ['twitter.com', 'x.com']], ['linkedin', ['linkedin.com']], ['dropbox', ['dropbox.com']], ['steam', ['steampowered.com', 'steamcommunity.com']],
    ['vodafone', ['vodafone.com', 'vodafone.com.eg']], ['etisalat', ['etisalat.com', 'etisalat.eg']], ['فودافون', ['vodafone.com', 'vodafone.com.eg']], ['البنك الأهلي', ['nbe.com.eg']], ['فوري', ['fawry.com']], ['انستا باي', ['instapay.eg']]];
  var EXEC = /\.(apk|exe|msi|scr|bat|cmd|jar|dmg|pkg|vbs|ps1|iso)(\?|#|$)/i;

  function fieldKind(name, type, auto) {
    var t = (type || '').toLowerCase(), n = ((name || '') + ' ' + (auto || '')).toLowerCase();
    if (t === 'password' || /pass(word|wd)?\b|pwd|كلمة/.test(n)) return 'password';
    if (/cc-?(number|num|csc|cvc|exp)|card.?(num|number)|cvv|cvc|expir|iban/.test(n)) return 'card';
    if (/otp|one-time|verification|2fa|sms.?code|pin\b/.test(n)) return 'otp';
    if (t === 'email' || /e-?mail|user(name)?|login|account|phone|mobile|tel\b/.test(n) || t === 'tel') return 'account';
    if (/ssn|national|passport|id.?number|رقم قومي/.test(n)) return 'id';
    return '';
  }
  var KIND_AR = { password: 'كلمة مرور', card: 'بيانات بطاقة', otp: 'رمز تحقق', account: 'بريد/اسم مستخدم/هاتف', id: 'رقم هوية' };

  function analyze(html, finalUrl, ctx) {
    html = String(html || ''); ctx = ctx || {};
    var base = urlOf(finalUrl), host = base ? base.hostname.toLowerCase() : '';
    var out = { ok: true, host: host, forms: [], sends: [], notSent: [], signals: [], verdict: 'low', reasons: [], trackers: [], scriptHosts: [], inlineScripts: 0, truncated: !!ctx.truncated, bytes: html.length };
    var lower = html.toLowerCase();
    function bad(t, w) { out.signals.push({ kind: 'bad', t: t, w: w || 0 }); }
    function warn(t) { out.signals.push({ kind: 'warn', t: t }); }
    function good(t) { out.signals.push({ kind: 'good', t: t }); }
    function info(t) { out.signals.push({ kind: 'info', t: t }); }

    // ---- forms and fields
    var formRe = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi, m, anyPasswordInForm = false, sensitiveGlobal = {};
    var inForms = [];
    while ((m = formRe.exec(html))) {
      var ftag = m[1], inner = m[2], method = (attr(ftag, 'method') || 'get').toLowerCase(), actionRaw = decode(attr(ftag, 'action'));
      var act = actionRaw ? urlOf(actionRaw, base || undefined) : base, actHost = act ? act.hostname.toLowerCase() : host;
      var fields = [], kinds = {}, inRe = /<(input|textarea|select)\b([^>]*)>/gi, im;
      while ((im = inRe.exec(inner))) {
        var type = (attr(im[2], 'type') || (im[1] === 'input' ? 'text' : im[1])).toLowerCase(); if (/^(hidden|submit|button|image|reset|checkbox|radio)$/.test(type) && type !== 'password') { if (type === 'hidden') fields.push({ name: attr(im[2], 'name'), type: 'hidden' }); continue; }
        var k = fieldKind(attr(im[2], 'name') + ' ' + attr(im[2], 'id') + ' ' + attr(im[2], 'placeholder'), type, attr(im[2], 'autocomplete'));
        fields.push({ name: attr(im[2], 'name'), type: type, kind: k }); if (k) { kinds[k] = true; sensitiveGlobal[k] = true; }
      }
      var hasSecret = !!(kinds.password || kinds.card || kinds.otp || kinds.id);
      var f = { method: method, action: act ? act.href : '', actionHost: actHost, sameSite: same(actHost, host), https: act ? act.protocol === 'https:' : true, kinds: Object.keys(kinds), hasSecret: hasSecret, fields: fields.length };
      out.forms.push(f); inForms.push(inner); if (kinds.password) anyPasswordInForm = true;
      if (f.kinds.length || method === 'post') {
        var what = f.kinds.map(function (x) { return KIND_AR[x]; }).join(' + ') || 'بيانات النموذج';
        out.sends.push({ kind: 'form', to: actHost, what: what, same: f.sameSite, secret: hasSecret, https: f.https });
        if (hasSecret && !f.sameSite) { bad('نموذج يطلب ' + what + ' ويرسله إلى موقع آخر (' + actHost + ') غير هذا الموقع.', 60); out.reasons.push('exfil-form'); }
        else if (hasSecret && !f.https) { bad('نموذج يطلب ' + what + ' ويرسله بدون تشفير (HTTP).', 55); out.reasons.push('http-secret'); }
        else if (f.kinds.length && !f.sameSite) warn('نموذج يرسل ' + what + ' إلى موقع آخر (' + actHost + ').');
      }
    }
    // inputs outside <form> (sent by script)
    var rest = html.replace(/<form\b[\s\S]*?<\/form>/gi, ''), loose = {}, lre = /<input\b([^>]*)>/gi, lm;
    while ((lm = lre.exec(rest))) { var lt = (attr(lm[1], 'type') || 'text').toLowerCase(); var lk = fieldKind(attr(lm[1], 'name') + ' ' + attr(lm[1], 'id') + ' ' + attr(lm[1], 'placeholder'), lt, attr(lm[1], 'autocomplete')); if (lk) { loose[lk] = true; sensitiveGlobal[lk] = true; } }
    var looseSecret = loose.password || loose.card || loose.otp || loose.id;
    if (Object.keys(loose).length) { out.sends.push({ kind: 'script-form', to: host, what: Object.keys(loose).map(function (x) { return KIND_AR[x]; }).join(' + '), same: true, secret: !!looseSecret, https: true, note: 'حقول خارج نموذج: يرسلها سكربت الصفحة' }); if (looseSecret) warn('حقول حساسة خارج نموذج (' + Object.keys(loose).map(function (x) { return KIND_AR[x]; }).join(' + ') + '): ترسلها سكربتات الصفحة.'); }

    // ---- scripts
    var sre = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi, sm, inline = '', hosts = {};
    while ((sm = sre.exec(html))) {
      var src = decode(attr(sm[1], 'src'));
      if (src) { var su = urlOf(src, base || undefined); if (su && !same(su.hostname, host)) hosts[su.hostname.toLowerCase()] = 1; }
      else { out.inlineScripts++; inline += '\n' + sm[2]; }
    }
    out.scriptHosts = Object.keys(hosts);
    var allText = lower;
    TRACKERS.forEach(function (t) { if (allText.indexOf(t[0]) >= 0 && out.trackers.indexOf(t[1]) < 0) out.trackers.push(t[1]); });
    // network calls written literally in inline scripts
    var calls = [], cre = /(fetch\s*\(|\.open\s*\(\s*['"](?:POST|PUT|GET)['"]\s*,|sendBeacon\s*\(|new\s+WebSocket\s*\(|\$\.(?:post|ajax|get)\s*\(|axios\.(?:post|get|put)\s*\(|url\s*:)\s*['"`]([^'"`]{4,300})['"`]/gi, cm;
    while ((cm = cre.exec(inline))) { var cu = urlOf(cm[2], base || undefined); if (cu && /^(https?|wss?):$/.test(cu.protocol)) calls.push({ host: cu.hostname.toLowerCase(), url: cu.href, post: /post|put|beacon|socket/i.test(cm[1]) }); }
    var seenHost = {};
    calls.forEach(function (c) { if (seenHost[c.host + c.post]) return; seenHost[c.host + c.post] = 1; var s2 = same(c.host, host); out.sends.push({ kind: 'script', to: c.host, what: c.post ? 'بيانات يرسلها سكربت الصفحة' : 'طلب بيانات من سكربت الصفحة', same: s2, secret: false, https: /^(https|wss):/.test(c.url) }); });
    var exfilHit = EXFIL.filter(function (r) { return r.test(inline) || r.test(html); }).length > 0;
    if (exfilHit) { var hasSens = Object.keys(sensitiveGlobal).length > 0; out.reasons.push('exfil-endpoint'); if (hasSens) bad('الصفحة تحتوي وجهة إرسال معروفة لسرقة البيانات (بوت تيليجرام/Webhook/نموذج جاهز) بجانب حقول حساسة.', 60); else warn('الصفحة تحتوي وجهة إرسال خارجية معروفة (بوت/Webhook/نموذج جاهز).'); }

    // ---- hidden frames, redirects, downloads, obfuscation
    var ifr = [], ire = /<iframe\b([^>]*)>/gi, fm;
    while ((fm = ire.exec(html))) { var fsrc = urlOf(decode(attr(fm[1], 'src')), base || undefined), hidden = /display\s*:\s*none|visibility\s*:\s*hidden|width\s*=\s*["']?0|height\s*=\s*["']?0|width\s*:\s*0|height\s*:\s*0/i.test(fm[1]); if (fsrc) ifr.push({ host: fsrc.hostname.toLowerCase(), hidden: hidden, other: !same(fsrc.hostname, host) }); }
    out.iframes = ifr;
    ifr.forEach(function (i) { if (i.hidden && i.other) { bad('إطار مخفي يحمّل موقعًا آخر (' + i.host + ').', 35); out.reasons.push('hidden-iframe'); } });
    var meta = /<meta[^>]+http-equiv=["']?refresh["']?[^>]*content=["']?\s*\d+\s*;\s*url=([^"'>\s]+)/i.exec(html);
    if (meta) { var mu = urlOf(decode(meta[1]), base || undefined); if (mu && !same(mu.hostname, host)) { warn('الصفحة تحوّلك تلقائيًا إلى موقع آخر (' + mu.hostname + ').'); out.reasons.push('meta-redirect'); } }
    var jsr = /(?:window\.|top\.|document\.)?location(?:\.href)?\s*=\s*['"](https?:\/\/[^'"]+)['"]|location\.(?:replace|assign)\s*\(\s*['"](https?:\/\/[^'"]+)['"]/i.exec(inline);
    if (jsr) { var ju = urlOf(jsr[1] || jsr[2]); if (ju && !same(ju.hostname, host)) { warn('سكربت يحوّلك إلى موقع آخر (' + ju.hostname + ').'); out.reasons.push('js-redirect'); } }
    var dl = []; var dre = /(?:href|src)\s*=\s*["']([^"']+)["']/gi, dm; while ((dm = dre.exec(html))) { if (EXEC.test(dm[1])) dl.push(dm[1]); }
    if (dl.length) { warn('الصفحة تعرض ملفًا تنفيذيًا للتحميل (' + dl[0].split('?')[0].split('/').pop() + '). لا تثبّت ملفات من مصادر غير معروفة.'); out.reasons.push('exec-download'); }
    var obf = [];
    if (/\beval\s*\(/.test(inline)) obf.push('eval');
    if (/unescape\s*\(|String\.fromCharCode\s*\((?:[^)]*,){7,}/.test(inline)) obf.push('ترميز حروف');
    if (/atob\s*\(\s*['"][A-Za-z0-9+\/=]{200,}/.test(inline) || /['"][A-Za-z0-9+\/=]{1500,}['"]/.test(inline)) obf.push('كتلة مشفّرة كبيرة');
    if ((inline.match(/\\x[0-9a-f]{2}/gi) || []).length > 60 || (inline.match(/\\u[0-9a-f]{4}/gi) || []).length > 80) obf.push('رموز مموّهة');
    if (/document\.write\s*\(\s*unescape/.test(inline)) obf.push('document.write مموّه');
    if (obf.length) { warn('الكود داخل الصفحة مموّه (' + obf.join('، ') + ')، وهذا شائع في صفحات التصيّد وأيضًا في بعض المواقع المشروعة.'); out.reasons.push('obfuscated'); }

    // ---- imitation by CONTENT: the page says it is a known service but the address is not that service
    var title = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || ''; title = decode(title).replace(/\s+/g, ' ').trim(); out.title = title.slice(0, 120);
    var head = (title + ' ' + (html.match(/<h[12][^>]*>[\s\S]*?<\/h[12]>/gi) || []).join(' ').replace(/<[^>]+>/g, ' ')).toLowerCase();
    var hasCred = !!(sensitiveGlobal.password || sensitiveGlobal.card || sensitiveGlobal.otp);
    if (hasCred) BRANDS.some(function (b) {
      if (head.indexOf(b[0]) < 0) return false;
      var legit = b[1].some(function (d) { return same(host, d) || host === d || host.slice(-(d.length + 1)) === '.' + d; });
      if (!legit) { bad('الصفحة تدّعي أنها «' + b[0] + '» وتطلب بيانات حساسة، لكن عنوانها ليس عنوان هذه الخدمة (' + host + ').', 60); out.reasons.push('content-imitation'); return true; }
      return false;
    });

    // ---- what is sent / not sent (plain language)
    var secretSent = out.sends.filter(function (s) { return s.secret; });
    if (!out.forms.length && !Object.keys(loose).length) out.notSent.push('لم نجد نماذج أو حقول إدخال: الصفحة لا تطلب منك كتابة بيانات.');
    if (!sensitiveGlobal.password) out.notSent.push('لا توجد خانة كلمة مرور.');
    if (!sensitiveGlobal.card) out.notSent.push('لا توجد خانة بطاقة بنكية.');
    if (!out.sends.some(function (s) { return s.kind === 'script' && s.to && !s.same; })) out.notSent.push('لم نجد في كود الصفحة اتصالات بمواقع خارجية لإرسال بيانات.');
    if (!out.trackers.length) out.notSent.push('لم نجد أدوات تتبّع إعلانية معروفة.');
    if (!ifr.length) out.notSent.push('لا توجد إطارات مضمّنة.');
    if (out.trackers.length) info('أدوات تتبّع: ' + out.trackers.join('، ') + ' (تعرف أنك زرت الصفحة).');
    if (out.scriptHosts.length > 8) warn('الصفحة تحمّل سكربتات من ' + out.scriptHosts.length + ' نطاقًا خارجيًا.');
    else if (out.scriptHosts.length) info('سكربتات خارجية من: ' + out.scriptHosts.slice(0, 6).join('، ') + '.');
    if (!secretSent.length && !out.signals.some(function (s) { return s.kind === 'bad'; })) good('لم نجد في الصفحة ما يرسل بيانات حساسة.');

    // ---- verdict
    var hi = out.reasons.some(function (r) { return /^(exfil-form|http-secret|content-imitation)$/.test(r); }) || (out.reasons.indexOf('exfil-endpoint') >= 0 && Object.keys(sensitiveGlobal).length > 0) || (out.reasons.indexOf('hidden-iframe') >= 0 && out.reasons.indexOf('obfuscated') >= 0 && hasCred);
    var med = out.signals.some(function (s) { return s.kind === 'warn'; }) || out.reasons.length > 0;
    out.verdict = hi ? 'high' : (med ? 'medium' : 'low');
    out.imitation = out.reasons.indexOf('content-imitation') >= 0;
    return out;
  }
  return { analyze: analyze, registrable: reg, sameSite: same };
});
