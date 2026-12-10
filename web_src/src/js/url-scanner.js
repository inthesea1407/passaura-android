/* PassAura local URL scanner.
 *
 * Fully offline: nothing is ever sent over the network.
 *   1) Rules engine (always available): lookalike domains, punycode, IP hosts, URL tricks, brand impersonation,
 *      and similarity to the domains saved in the user's own vault.
 *   2) On-device ML model, run by plain JavaScript (no ONNX Runtime / WASM needed). It is loaded lazily the first
 *      time a link is scanned. If the model files are missing, the scanner keeps working on rules alone.
 *
 * Model files (assets/web/models/url-scanner/):
 *   model.json   vocabulary + calibration (word tokens and character 1-5-grams)
 *   weights.bin  5 calibrated linear classifiers, float32, one row of `dim` weights each
 *   Exported from pirocheto/phishing-url-detection (MIT) by tools/export_url_model.py. The result matches the
 *   original ONNX model to about 1e-7 (the ONNX file needs ONNX operators that ONNX Runtime Web does not ship).
 */
(function () {
  'use strict';

  const MODEL_URL = 'models/url-scanner/model.json';
  const WEIGHTS_URL = 'models/url-scanner/weights.bin';

  // ------------------------------------------------------------------ data

  // brand token -> registrable domains that really belong to it
  const BRANDS = {
    google: ['google.com', 'gmail.com', 'youtube.com', 'goo.gl', 'google.com.eg', 'google.com.sa'],
    facebook: ['facebook.com', 'fb.com', 'messenger.com'],
    instagram: ['instagram.com'],
    whatsapp: ['whatsapp.com', 'whatsapp.net'],
    telegram: ['telegram.org', 't.me'],
    paypal: ['paypal.com', 'paypal.me'],
    apple: ['apple.com', 'icloud.com'],
    icloud: ['icloud.com', 'apple.com'],
    microsoft: ['microsoft.com', 'live.com', 'office.com', 'outlook.com', 'microsoftonline.com'],
    outlook: ['outlook.com', 'live.com', 'office.com'],
    office365: ['office.com', 'microsoft.com'],
    amazon: ['amazon.com', 'amazon.eg', 'amazon.sa', 'amazon.ae', 'amazonaws.com'],
    netflix: ['netflix.com'],
    spotify: ['spotify.com'],
    binance: ['binance.com'],
    coinbase: ['coinbase.com'],
    metamask: ['metamask.io'],
    github: ['github.com', 'github.io'],
    linkedin: ['linkedin.com'],
    twitter: ['twitter.com', 'x.com', 't.co'],
    tiktok: ['tiktok.com'],
    snapchat: ['snapchat.com'],
    steam: ['steampowered.com', 'steamcommunity.com'],
    dropbox: ['dropbox.com'],
    adobe: ['adobe.com'],
    dhl: ['dhl.com'],
    fedex: ['fedex.com'],
    aramex: ['aramex.com'],
    vodafone: ['vodafone.com', 'vodafone.com.eg'],
    etisalat: ['etisalat.com', 'etisalat.eg', 'etisalat.ae'],
    stcpay: ['stcpay.com.sa'],
    alrajhi: ['alrajhibank.com.sa'],
    fawry: ['fawry.com'],
    instapay: ['instapay.eg'],
    paymob: ['paymob.com'],
    careem: ['careem.com'],
    uber: ['uber.com'],
    noon: ['noon.com'],
    jumia: ['jumia.com', 'jumia.com.eg']
  };

  const FREE_HOSTS = ['weebly.com', '000webhostapp.com', 'blogspot.com', 'github.io', 'netlify.app', 'pages.dev',
    'web.app', 'firebaseapp.com', 'vercel.app', 'glitch.me', 'herokuapp.com', 'workers.dev', 'ngrok.io',
    'duckdns.org', 'wixsite.com', 'sites.google.com', 'weeblysite.com', 'myshopify.com'];
  const SHORTENERS = ['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'is.gd', 'cutt.ly', 'rb.gy', 'shorturl.at',
    'ow.ly', 't.ly', 'buff.ly', 'rebrand.ly', 'tiny.cc', 'lnkd.in', 'bl.ink'];
  const BAD_TLDS = ['zip', 'mov', 'xyz', 'top', 'tk', 'ml', 'ga', 'cf', 'gq', 'click', 'country', 'work', 'support',
    'loan', 'rest', 'cam', 'icu', 'buzz', 'monster', 'cyou', 'sbs', 'bond', 'cfd', 'live', 'lol'];
  const KEYWORDS = ['login', 'signin', 'sign-in', 'verify', 'verification', 'secure', 'account', 'update', 'confirm',
    'password', 'passcode', 'wallet', 'bank', 'otp', 'suspend', 'suspended', 'unlock', 'recover', 'billing', 'invoice',
    'authenticate', 'validate', 'security-alert', 'claim', 'reward', 'gift', 'prize'];
  const SLD2 = new Set(['co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.au', 'net.au', 'org.au', 'co.in', 'com.br',
    'co.jp', 'com.cn', 'co.za', 'com.eg', 'gov.eg', 'edu.eg', 'org.eg', 'net.eg', 'com.sa', 'gov.sa', 'edu.sa',
    'com.ae', 'gov.ae', 'co.ae', 'com.tr', 'com.mx', 'com.sg', 'co.nz', 'com.pk', 'com.ng', 'co.ke', 'com.qa',
    'com.kw', 'com.bh', 'com.om', 'com.jo', 'com.lb', 'com.ly', 'com.dz', 'com.ma', 'co.ma']);

  // ------------------------------------------------------------------ helpers

  function registrable(host) {
    const p = String(host || '').toLowerCase().replace(/\.$/, '').split('.');
    if (p.length <= 2) return p.join('.');
    const last2 = p.slice(-2).join('.');
    if (SLD2.has(last2)) return p.slice(-3).join('.');
    return last2;
  }
  function tldOf(host) { const p = String(host).split('.'); return p[p.length - 1]; }
  function labelOf(reg) {
    const p = reg.split('.');
    if (p.length >= 3 && SLD2.has(p.slice(-2).join('.'))) return p.slice(0, -2).join('.');
    return p.slice(0, -1).join('.');
  }
  function isIpHost(h) { return /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || /^\[.*\]$/.test(h) || /^0x[0-9a-f]+$/i.test(h); }

  function leet(s) {
    return s.replace(/0/g, 'o').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't')
      .replace(/8/g, 'b').replace(/\$/g, 's').replace(/@/g, 'a');
  }
  function variants(s) {
    const base = leet(String(s).toLowerCase());
    return [base.replace(/1/g, 'l'), base.replace(/1/g, 'i'), base.replace(/rn/g, 'm'), base.replace(/vv/g, 'w')];
  }
  function distance(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    if (!m) return n; if (!n) return m;
    let prev = new Array(n + 1), cur = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      cur[0] = i;
      for (let j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      const t = prev; prev = cur; cur = t;
    }
    return prev[n];
  }
  function allowed(len) { return len >= 8 ? 2 : (len >= 4 ? 1 : 0); }
  function hostOf(raw) {
    try { return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : 'https://' + raw).hostname.toLowerCase(); }
    catch (_) { return ''; }
  }

  // ------------------------------------------------------------------ parsing

  function parse(raw) {
    let text = String(raw || '').trim();
    if (!text) throw new Error('اكتب الرابط أولًا.');
    if (/\s/.test(text)) throw new Error('الرابط يحتوي مسافات. انسخه كاملًا بدون مسافات.');
    let assumedScheme = false;
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
      if (/^(javascript|data|file|vbscript|blob|intent):/i.test(text)) throw new Error('هذا ليس رابط ويب (HTTP/HTTPS).');
      text = 'https://' + text; assumedScheme = true;
    }
    let u;
    try { u = new URL(text); } catch (_) { throw new Error('الرابط غير صالح. تأكد من كتابته كاملًا.'); }
    if (!['http:', 'https:'].includes(u.protocol)) throw new Error('يسمح فقط بروابط HTTP أو HTTPS.');
    if (!u.hostname || u.hostname.length > 253) throw new Error('اسم النطاق غير صالح.');
    return { url: u, text, assumedScheme };
  }

  // ------------------------------------------------------------------ rules

  function runRules(p, knownDomains) {
    const u = p.url, host = u.hostname.toLowerCase().replace(/\.$/, '');
    const reg = registrable(host), label = labelOf(reg), tld = tldOf(host);
    const signals = [];
    // imp = this signal means the link IMITATES a known site (the only thing the local stage may call "danger")
    const add = (w, t, kind, imp) => signals.push({ w, t, kind: kind || (w > 0 ? 'bad' : 'good'), imp: !!imp });
    let trustedBrand = null, brandHit = null, lookalikeOfVault = null;

    // scheme / credentials / port
    if (u.protocol === 'http:' && !p.assumedScheme) add(15, 'الرابط لا يستخدم HTTPS، فالاتصال غير مشفّر.');
    if (u.username || u.password) add(55, 'الرابط يحتوي اسم مستخدم/كلمة مرور قبل النطاق (@) وهي حيلة شائعة لإخفاء الوجهة الحقيقية.');
    if (u.port && !['80', '443'].includes(u.port)) add(8, 'يستخدم منفذًا غير معتاد (' + u.port + ').');

    // host shape
    if (isIpHost(host)) add(35, 'يستخدم عنوان IP بدل اسم نطاق.');
    if (host.split('.').some(l => l.startsWith('xn--'))) add(55, 'النطاق يحتوي حروفًا غير لاتينية (Punycode)، وقد يكون تقليدًا بصريًا لموقع معروف.', null, true);
    else if (/[^\x00-\x7f]/.test(p.text.split('/')[2] || '')) add(55, 'النطاق يحتوي رموزًا غير لاتينية قد تشبه حروفًا معروفة.', null, true);
    const depth = host.split('.').length - reg.split('.').length;
    if (!isIpHost(host) && depth >= 3) add(15, 'عدد كبير من النطاقات الفرعية (' + depth + ') لإخفاء النطاق الحقيقي.');
    if ((host.match(/-/g) || []).length >= 3) add(10, 'النطاق يحتوي شرطات كثيرة.');
    if (host.length > 40) add(8, 'اسم النطاق طويل بشكل مريب.');
    if (BAD_TLDS.includes(tld)) add(15, 'امتداد النطاق (.' + tld + ') شائع في المواقع المشبوهة.');
    if (SHORTENERS.includes(reg)) add(28, 'رابط مختصر يخفي الوجهة الحقيقية. افتحه بحذر أو اطلب الرابط الكامل.');

    // brand impersonation
    const tokens = host.split(/[.\-]/).filter(Boolean);
    const labelRaw = label.replace(/[.\-]/g, '');
    const labelAlpha = variants(labelRaw);
    for (const brand of Object.keys(BRANDS)) {
      const legit = BRANDS[brand];
      if (legit.includes(reg)) { trustedBrand = brand; break; }
    }
    if (!trustedBrand) {
      for (const brand of Object.keys(BRANDS)) {
        const legit = BRANDS[brand];
        const shortBrand = brand.length < 5;
        // 5-letter brands (apple, steam...) only count when the rest of the word is tiny, so "applesauce" is not flagged
        const direct = shortBrand ? tokens.includes(brand)
          : tokens.some(t => t === brand || (t.includes(brand) && (brand.length >= 6 || t.length - brand.length <= 3)));
        const squat = !shortBrand && labelAlpha.some(v => {
          const d = distance(v, brand);
          // d === 0 after de-obfuscation (faceb00k -> facebook) is still a lookalike unless the label is the brand itself
          return d <= allowed(brand.length) && !(d === 0 && labelRaw === brand);
        }) || (!shortBrand && tokens.some(t => t.length >= 5 && variants(t).some(v => {
          // one part of a longer name: "paypa1-login", "g00gle-support"
          const d = distance(v, brand);
          return (d === 0 && t !== brand) || (brand.length >= 7 && d === 1);
        })));
        const sameLabelOtherTld = label === brand;
        if (direct || squat || sameLabelOtherTld) {
          brandHit = { brand, legit, squat: squat && !direct };
          break;
        }
      }
      if (brandHit) {
        add(brandHit.squat ? 55 : 45, brandHit.squat
          ? 'النطاق يشبه اسم «' + brandHit.brand + '» بتغيير حرف أو أكثر (تقليد إملائي)، والنطاق الحقيقي: ' + brandHit.legit[0] + '.'
          : 'يذكر اسم «' + brandHit.brand + '» لكنه ليس نطاقه الرسمي (' + brandHit.legit[0] + ').', null, true);
      }
    } else if (u.protocol === 'https:') {
      add(-25, 'النطاق هو النطاق الرسمي المعروف لـ «' + trustedBrand + '».');
    }

    // lookalike of domains saved in the user's vault
    const seen = {};
    for (const k of knownDomains || []) {
      const kh = hostOf(k); if (!kh) continue;
      const kr = registrable(kh); if (!kr || seen[kr]) continue; seen[kr] = 1;
      if (kr === reg) { if (!trustedBrand) add(-20, 'النطاق مطابق لموقع محفوظ في خزنتك (' + kr + ').'); continue; }
      const kl = labelOf(kr).replace(/[.\-]/g, '');
      const cl = label.replace(/[.\-]/g, '');
      if (kl.length < 4) continue;
      const near = variants(cl).some(v => distance(v, kl) <= allowed(kl.length));
      const wraps = cl !== kl && cl.includes(kl) && kl.length >= 5;
      if (near || wraps) { lookalikeOfVault = kr; break; }
    }
    if (lookalikeOfVault) add(50, 'يشبه موقعًا محفوظًا في خزنتك (' + lookalikeOfVault + ') لكنه نطاق مختلف. قد يكون محاولة تقليد.', null, true);

    // path / query tricks
    const pathq = (u.pathname + u.search).toLowerCase();
    const hits = KEYWORDS.filter(k => pathq.includes(k) || host.includes(k));
    if (!trustedBrand) {
      if (hits.length >= 2) add(14, 'يحتوي كلمات تحفيز على إدخال بيانات (' + hits.slice(0, 3).join('، ') + ').');
      else if (hits.length === 1) add(6, 'يحتوي كلمة حساسة (' + hits[0] + ').');
    }
    if (FREE_HOSTS.some(h => host === h || host.endsWith('.' + h)) && (brandHit || hits.length)) {
      add(12, 'مستضاف على منصة مجانية تُستغل كثيرًا في التصيّد.');
    }
    if (p.text.length > 200) add(12, 'الرابط طويل جدًا (' + p.text.length + ' حرفًا).');
    else if (p.text.length > 100) add(6, 'الرابط طويل.');
    if ((p.text.match(/%[0-9a-f]{2}/gi) || []).length >= 5) add(8, 'يحتوي ترميزًا كثيفًا (%) قد يخفي محتوى الرابط.');
    if (/[?&](url|redirect|redir|next|continue|dest|goto|return|target)=https?%?3?a?\/?\/?/i.test(u.search)) {
      add(12, 'يحتوي معامل إعادة توجيه إلى موقع آخر.');
    }
    if (/\/\/.*https?:\/\//i.test(u.pathname)) add(10, 'يحتوي رابطًا آخر داخل المسار.');

    let score = 0;
    for (const s of signals) score += s.w;
    return { score: Math.max(0, Math.min(100, score)), signals, trustedBrand, host, reg };
  }

  // ------------------------------------------------------------------ ML (pure JavaScript)

  const ml = { state: 'idle', model: null, weights: null, promise: null, error: '' };

  function loadModel() {
    if (ml.promise) return ml.promise;
    ml.state = 'loading';
    ml.promise = (async () => {
      try {
        const [r1, r2] = await Promise.all([fetch(MODEL_URL), fetch(WEIGHTS_URL)]);
        if (!r1.ok || !r2.ok) throw new Error('model files missing');
        const model = await r1.json();
        const buf = await r2.arrayBuffer();
        const rows = model && model.format === 'passaura-url-model-2' ? 1 : (model && model.format === 'passaura-url-model-1' ? 5 : 0);
        if (!rows || buf.byteLength !== 4 * rows * model.dim) throw new Error('model files do not match');
        ml.model = model;
        ml.weights = new Float32Array(buf);
        ml.state = 'ready';
        return true;
      } catch (e) {
        ml.state = 'unavailable';
        ml.error = String((e && e.message) || e);
        ml.model = null; ml.weights = null;
        return false;
      }
    })();
    return ml.promise;
  }

  // TF counts -> L2 norm, for one vocabulary table. Returns [[featureIndex, value], ...].
  function tfVector(table, grams) {
    const counts = new Map();
    for (const g of grams) {
      const i = table[g];
      if (typeof i === 'number') counts.set(i, (counts.get(i) || 0) + 1);
    }
    let sq = 0;
    counts.forEach(v => { sq += v * v; });
    const norm = Math.sqrt(sq) || 1;
    const out = [];
    counts.forEach((v, i) => out.push([i, v / norm]));
    return out;
  }

  // ---- format 2 (stacked): linear n-gram score + structural features -> gradient-boosted trees.
  // Feature code must stay identical to struct_feats() in tools/train_url_stack.py.
  const KW_PATH = ['login', 'signin', 'verify', 'secure', 'account', 'update', 'confirm', 'password', 'wallet', 'bank', 'otp', 'webscr', 'paypal', 'support'];
  const KW_HOST = ['login', 'secure', 'account', 'verify', 'update', 'bank', 'wallet', 'support', 'service', 'online', 'pay', 'free'];
  function splitUrl(u) {
    const i = u.indexOf('://'); const scheme = u.slice(0, i); const rest = u.slice(i + 3);
    let j = rest.length;
    for (const ch of '/?#') { const k = rest.indexOf(ch); if (k !== -1 && k < j) j = k; }
    const auth = rest.slice(0, j); let tail = rest.slice(j);
    const at = auth.lastIndexOf('@'); const hostport = auth.slice(at + 1);
    const m = /^(.*?)(?::(\d+))?$/.exec(hostport); const host = m[1], port = m[2] || '';
    const h = tail.indexOf('#'); if (h !== -1) tail = tail.slice(0, h);
    const q = tail.indexOf('?');
    return { scheme, hasAt: at !== -1, host, port, path: q !== -1 ? tail.slice(0, q) : tail, query: q !== -1 ? tail.slice(q + 1) : '' };
  }
  function entropyOf(s) {
    if (!s) return 0;
    const c = new Map(); let n = 0;
    for (const ch of s) { c.set(ch, (c.get(ch) || 0) + 1); n++; }
    let e = 0; c.forEach(v => { const p = v / n; e -= p * Math.log2(p); });
    return e;
  }
  function longestRun(s, re) { let b = 0; const r = s.match(re); if (r) for (const x of r) if (x.length > b) b = x.length; return b; }
  function countKw(list, s) { let n = 0; for (const k of list) if (s.indexOf(k) !== -1) n++; return n; }
  function structFeats(u, m) {
    const p = splitUrl(u), host = p.host, labels = host.split('.');
    const pq = p.path + (p.query ? '?' + p.query : '');
    const tld = labels[labels.length - 1];
    const last = p.path.slice(p.path.lastIndexOf('/') + 1);
    let ext = 0;
    if (/\.(php|html?|aspx?|jsp|cgi)$/.test(last)) ext = 1;
    else if (/\.(exe|apk|zip|rar|mips|sh|bin|msi|dll|jar|scr)$/.test(last)) ext = 2;
    let digits = 0; for (const ch of u) if (ch >= '0' && ch <= '9') digits++;
    let hostDigits = 0; for (const ch of host) if (ch >= '0' && ch <= '9') hostDigits++;
    let pathSym = 0; for (const ch of p.path) if (!/[a-z0-9]/i.test(ch)) pathSym++;
    let ulen = 0; for (const ch of u) ulen++;
    let topRank = 5, topDepth = -1;
    for (let i = 0; i < labels.length - 1; i++) {
      const r = m.top[labels.slice(i).join('.')];
      if (r) { topRank = Math.log10(r); topDepth = i; break; }
    }
    return [ulen, host.length, p.path.length, p.query.length, labels.length - 1, (host.match(/-/g) || []).length, hostDigits,
      digits / Math.max(1, ulen), /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ? 1 : 0, p.hasAt ? 1 : 0, p.port ? 1 : 0, p.scheme === 'https' ? 1 : 0,
      (p.path.match(/\//g) || []).length, p.query ? (p.query.match(/&/g) || []).length + 1 : 0, (u.match(/%/g) || []).length,
      pathSym, entropyOf(host), entropyOf(pq), longestRun(host, /\d+/g), longestRun(p.path, /\d+/g),
      countKw(KW_PATH, pq), countKw(KW_HOST, host), (m.tldTE[tld] !== undefined ? m.tldTE[tld] : m.prior), tld.length,
      labels[0].length, Math.max.apply(null, labels.map(x => x.length)), labels.slice(1).indexOf('www') !== -1 ? 1 : 0,
      p.path.indexOf('//') !== -1 ? 1 : 0, (p.path.match(/\./g) || []).length, (u.match(/=/g) || []).length,
      host.indexOf('xn--') !== -1 ? 1 : 0, ext, longestRun(pq, /[0-9a-f]{16,}/g), labels.length, topRank, topDepth];
  }
  function stackProbability(u, m, W) {
    const words = u.match(/[a-z0-9_]+/g) || [];
    const chars = Array.from(u);
    const grams = [];
    for (let n = 1; n <= m.charN; n++) {
      for (let p = 0; p + n <= chars.length; p++) grams.push(n === 1 ? chars[p] : chars.slice(p, p + n).join(''));
    }
    const feats = tfVector(m.word, words);
    const cf = tfVector(m.char, grams);
    for (let k = 0; k < cf.length; k++) feats.push([m.wordDim + cf[k][0], cf[k][1]]);
    let s = m.icpt;
    for (let k = 0; k < feats.length; k++) s += W[feats[k][0]] * feats[k][1];
    const x = [s].concat(structFeats(u, m));
    let raw = m.baseline;
    for (const t of m.trees) {
      let k = 0;
      while (t.f[k] !== -1) k = x[t.f[k]] <= t.t[k] ? t.l[k] : t.r[k];
      raw += t.v[k];
    }
    return 1 / (1 + Math.exp(-raw));
  }

  function mlProbabilitySync(url) {
    const m = ml.model, W = ml.weights;
    const u = String(url).toLowerCase().slice(0, 2048);
    if (m.format === 'passaura-url-model-2') return stackProbability(u, m, W);
    const words = u.match(/[a-z0-9_]+/g) || [];
    const chars = Array.from(u);
    const grams = [];
    for (let n = 1; n <= m.charN; n++) {
      for (let p = 0; p + n <= chars.length; p++) grams.push(n === 1 ? chars[p] : chars.slice(p, p + n).join(''));
    }
    const feats = tfVector(m.word, words);
    const cf = tfVector(m.char, grams);
    for (let k = 0; k < cf.length; k++) feats.push([m.wordDim + cf[k][0], cf[k][1]]);
    let total = 0;
    for (let c = 0; c < 5; c++) {
      let s = m.icpt[c];
      const base = c * m.dim;
      for (let k = 0; k < feats.length; k++) s += W[base + feats[k][0]] * feats[k][1];
      total += 1 / (1 + Math.exp(m.a[c] * s + m.b[c]));   // Platt calibration, then averaged over the 5 classifiers
    }
    return total / 5;
  }

  async function mlProbability(url) {
    if (!ml.model) return null;
    try {
      const p = mlProbabilitySync(url);
      return isFinite(p) ? Math.max(0, Math.min(1, p)) : null;
    } catch (e) {
      ml.error = String((e && e.message) || e);
      return null;
    }
  }

  // ------------------------------------------------------------------ public API

  function level(score) { return score >= 55 ? 'high' : (score >= 25 ? 'medium' : 'low'); }

  // PassAura's own sites: always low risk. The on-device model reads only the URL text and was scoring "*.vercel.app" as dangerous.
  const OWN_HOSTS = ['passaura.vercel.app', 'inthesea.vercel.app'];
  function ownSite(p) {
    try { return p.url.protocol === 'https:' && OWN_HOSTS.indexOf(p.url.hostname.toLowerCase().replace(/^www\./, '')) >= 0; } catch (_) { return false; }
  }
  function ownResult(p) {
    return { url: p.url.href, assumedScheme: p.assumedScheme, score: 3, risk: 'low', official: true, impersonation: false, needsDeepCheck: false, mlScore: null, modelState: ml.state, modelError: ml.error, engine: 'rules',
      signals: [{ w: 0, kind: 'good', t: 'هذا موقع PassAura الرسمي.' }] };
  }
  async function scan(raw, opts) {
    opts = opts || {};
    const p = parse(raw);
    if (ownSite(p)) return ownResult(p);
    const rules = runRules(p, opts.knownDomains || []);
    let mlScore = null;
    if (opts.useModel !== false) {
      await loadModel();
      const prob = await mlProbability(p.url.href);
      if (prob !== null) mlScore = Math.round(prob * 100);
    }
    const signals = rules.signals.slice();
    // Policy: the local stage calls a link DANGEROUS only when it imitates a known site. The on-device model reads the URL text
    // only (it scored plain "*.vercel.app" links as dangerous), so it is information, never a verdict. Everything else is
    // opened in the background and inspected (see page-analyzer.js / phishing-check.js).
    const impersonation = rules.signals.some(x => x.imp);
    let score = rules.score;
    if (mlScore !== null && mlScore >= 60) signals.push({ w: 0, kind: 'info', t: 'نموذج الجهاز يرى أن شكل الرابط غير معتاد (للعلم فقط، لا يحدد النتيجة).' });
    if (impersonation) score = Math.max(score, 55);
    else score = Math.min(score, 54);          // a high score from anything but imitation stays "medium": the page itself decides
    return {
      url: p.url.href,
      assumedScheme: p.assumedScheme,
      score,
      risk: level(score),
      impersonation,
      needsDeepCheck: !impersonation,
      signals,
      engine: mlScore !== null ? 'model+rules' : 'rules',
      mlScore,
      modelState: ml.state,
      modelError: ml.error
    };
  }

  window.PassAuraUrlScanner = {
    scan,
    loadModel,
    modelState() { return ml.state; },
    /** pure rules, synchronous; handy for tests and for scanning many saved links */
    scanRules(raw, knownDomains) { const p = parse(raw); if (ownSite(p)) { const o = ownResult(p); return { score: o.score, risk: o.risk, signals: o.signals }; } const r = runRules(p, knownDomains || []); return { score: r.score, risk: level(r.score), signals: r.signals }; },
    _internals: { registrable, distance, variants, _setModel(m, w) { ml.model = m; ml.weights = w; ml.state = 'ready'; }, _prob: mlProbabilitySync }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = window.PassAuraUrlScanner;
})();
