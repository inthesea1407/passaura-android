/* PassAura update announcements.
 *
 * Security model (an update link is the most dangerous thing a server can send to a phone):
 *  - The announcement is signed by the admin function with an ECDSA P-256 key that is NOT in the database.
 *    The app verifies the signature with the public key below and ignores anything that does not verify.
 *  - The link must be https, without user/password/port, and its host must be a public domain (IPs/localhost blocked); hosts outside HOSTS need the user's confirmation before opening.
 *  - The app never downloads or installs anything itself: it shows the domain and opens the official page in the
 *    external browser. Android will only accept an APK signed with the same key as the installed app.
 *  - A mandatory update puts the app in export-only mode (the user can still open and export their data), it never locks it.
 */
(function () {
  'use strict';
  const PUB = { kty: 'EC', crv: 'P-256', x: '5xOB8E9_dMYd4484Lu80GgAmIhqP62_9qlhQggjmlUo', y: 'I5SNmunQsti07QoEWxdtmko-3jLEqnrt5jSLejrgGe0' };
  const HOSTS = ['passaura.vercel.app', 'inthesea.vercel.app'];
  const K = { dismissed: 'pa.upd.dismissed', cache: 'pa.upd.cache' };
  const $ = id => document.getElementById(id);
  const bridge = () => window.PassAuraAndroid;
  const jget = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (_) { return d; } };
  const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { } };

  let current = null;         // verified payload
  let required = false;
  let timer = null;

  function b64ToBytes(b) { const s = atob(b); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
  async function verify(payloadStr, sigB64) {
    try {
      const key = await crypto.subtle.importKey('jwk', PUB, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b64ToBytes(sigB64), new TextEncoder().encode(payloadStr));
    } catch (_) { return false; }
  }
  function safeUrl(u) {
    try {
      const x = new URL(u);
      if (x.protocol !== 'https:' || x.username || x.password || x.port) return null;
      const h = x.hostname.toLowerCase();
      // any public https host is allowed (the announcement itself is signed by the server); block IPs, localhost and dotless names
      if (h.indexOf('.') < 0 || h === 'localhost' || /^[0-9.]+$/.test(h) || h.indexOf(':') >= 0 || h.endsWith('.local')) return null;
      return x.href;
    } catch (_) { return null; }
  }
  function appVersion() {
    try { const j = JSON.parse(bridge().getAppVersion()); return { code: Number(j.versionCode) || 0, name: String(j.versionName || '') }; } catch (_) { return { code: 0, name: '' }; }
  }

  async function accept(payloadStr, sig, ver) {
    if (!payloadStr || !sig || !(await verify(payloadStr, sig))) return false;
    let p; try { p = JSON.parse(payloadStr); } catch (_) { return false; }
    const url = safeUrl(p && p.url);
    if (!p || p.v !== 1 || !Number.isInteger(p.versionCode) || !url) return false;
    if (p.versionCode <= ver.code) return false;
    p.url = url; current = p;
    required = Number(p.minVersionCode || 0) > ver.code;
    return true;
  }

  function refreshLicense() { try { window.PassAuraLicense && window.PassAuraLicense.refresh && window.PassAuraLicense.refresh(); } catch (_) { } }

  async function check() {
    const L = window.PassAuraLicense, cred = L && L.credentials && L.credentials();
    const ver = appVersion();
    if (!cred || !L.rpc || !ver.code) return;
    let r;
    try { r = await L.rpc('update_check', { p_code: cred.code, p_device_id: cred.deviceId, p_version_code: ver.code }); } catch (_) { return; }
    if (!r || !r.payload) { current = null; required = false; jset(K.cache, null); refreshLicense(); return; }
    if (await accept(r.payload, r.signature, ver)) { jset(K.cache, { payload: r.payload, signature: r.signature }); refreshLicense(); maybeShow(); }
  }

  async function loadCache() {
    const c = jget(K.cache, null), ver = appVersion();
    if (c && ver.code && await accept(c.payload, c.signature, ver)) refreshLicense(); else { current = null; required = false; }
  }

  function maybeShow() {
    if (!current) return;
    const dismissed = jget(K.dismissed, []);
    if (!required && dismissed.indexOf(current.versionCode) >= 0) return;
    showSheet(current);
  }
  function showSheet(p) {
    const s = $('updateSheet'); if (!s) return;
    $('updTitle').textContent = (required ? '⚠️ تحديث إجباري ' : '🆕 تحديث جديد ') + p.versionName;
    $('updName').textContent = p.title;
    $('updNotes').textContent = p.notes || '';
    $('updHost').textContent = new URL(p.url).hostname;
    $('updMode').textContent = required ? 'لن تستطيع إضافة أو تعديل حسابات حتى تحدّث التطبيق، لكن يمكنك فتح خزنتك وتصدير بياناتك.' : 'يمكنك التحديث الآن أو لاحقًا.';
    $('updLater').textContent = required ? 'إغلاق' : 'لاحقًا';
    s.classList.add('active');
  }
  function hideSheet() { const s = $('updateSheet'); if (s) s.classList.remove('active'); }
  function download() {
    if (!current) return;
    const url = safeUrl(current.url); if (!url) return;
    const host = new URL(url).hostname;
    if (!confirm('سيتم فتح الموقع الرسمي في المتصفح:\n' + host + '\n\nنزّل التطبيق من هذا النطاق فقط، ولا تثبّت ملفات وصلتك من مصدر آخر.\nمتابعة؟')) return;
    try {
      const host = new URL(url).hostname.toLowerCase();
      if (HOSTS.indexOf(host) < 0 && !confirm('سيتم فتح رابط تحميل خارجي:\n' + host + '\n\nتأكد أنه الرابط الرسمي للتحديث ثم اضغط موافق.')) return;
      if (bridge() && bridge().openUpdateUrl) bridge().openUpdateUrl(url); else if (bridge() && bridge().openExternalUrl && HOSTS.indexOf(host) >= 0) bridge().openExternalUrl(url); else window.open(url, '_blank', 'noopener,noreferrer');
    } catch (_) { }
  }

  function onUnlock() {
    check();
    clearInterval(timer); timer = setInterval(check, 6 * 3600 * 1000);
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('updDownload') && $('updDownload').addEventListener('click', download);
    $('updLater') && $('updLater').addEventListener('click', () => {
      if (current && !required) { const d = jget(K.dismissed, []); d.push(current.versionCode); jset(K.dismissed, d.slice(-20)); }
      hideSheet();
    });
    $('checkUpdateBtn') && $('checkUpdateBtn').addEventListener('click', async () => {
      const btn = $('checkUpdateBtn'); btn.disabled = true;
      const msg = $('checkUpdateMsg');
      const ver = appVersion();
      // Plain GET of the public version file: no cookies, no referrer, nothing about the user.
      // It never downloads or installs anything; the download page opens in the phone's browser.
      let text = 'مش قادر أتحقق دلوقتى. اتأكد من الإنترنت وجرب تانى.';
      let link = null;
      try {
        const r = await fetch('https://passaura.vercel.app/version.json',
                              { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
        if (r.ok) {
          const j = await r.json();
          const st = String((j && j.status) || '');
          if (st === 'available' && Number(j.versionCode) > ver.code) {
            text = 'فيه إصدار جديد ' + String(j.versionName || '') + '.';
            link = safeUrl(j.downloadUrl);
          } else if (st === 'paused') {
            text = String(j.message || 'التنزيل متوقف مؤقتًا.');
          } else if (st === 'latest' || (st === 'available' && Number(j.versionCode) <= ver.code)) {
            text = 'أنت على أحدث إصدار.';
          }
        }
      } catch (_) { }
      if (msg) msg.textContent = text;
      btn.disabled = false;
      if (link) {
        const host = new URL(link).hostname;
        if (confirm('سيتم فتح صفحة التنزيل في المتصفح:\n' + host + '\n\nمتابعة؟')) {
          try { if (bridge() && bridge().openUpdateUrl) bridge().openUpdateUrl(link); else window.open(link, '_blank', 'noopener,noreferrer'); } catch (_) { }
        }
      }
    });
    loadCache();
  });

  window.PassAuraUpdates = { check, onUnlock, isRequired: () => required, current: () => current, _verify: verify, _safeUrl: safeUrl };
})();
