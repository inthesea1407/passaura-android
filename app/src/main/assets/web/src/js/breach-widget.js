/* Vault-wide breach scan + numbers for the home-screen widget.
 * Breach scan: k-anonymity (Have I Been Pwned). Only the first 5 characters of each SHA-1 hash leave the phone;
 * passwords and accounts never do. Results are stored as account ids only (no passwords).
 * Widget: only COUNTS are pushed to the home screen (no names, no passwords).
 */
(function () {
  'use strict';
  var KB = 'pa.breach.result', KW = 'pa.widget.on';
  var app = function () { return window.passAuraApp; };
  var bridge = function () { return window.PassAuraAndroid; };
  function jget(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (_) { return d; } }
  function jset(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { } }

  async function sha1hex(s) {
    var buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
    return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('').toUpperCase();
  }
  async function range(prefix, cache) {
    if (cache[prefix]) return cache[prefix];
    var r = await fetch('https://api.pwnedpasswords.com/range/' + prefix, { headers: { 'Add-Padding': 'true' } });
    if (!r.ok) throw new Error('breach http ' + r.status);
    var t = await r.text(); var m = {};
    t.split('\n').forEach(function (line) { var p = line.trim().split(':'); if (p[0] && p[1]) m[p[0]] = Number(p[1]) || 0; });
    cache[prefix] = m; return m;
  }
  // Returns { at, ids:[accountIds], count }
  async function scan(accounts, onProgress) {
    accounts = accounts || (app() && app().decryptedAccounts) || [];
    var cache = {}, ids = [], done = 0;
    for (var i = 0; i < accounts.length; i++) {
      var a = accounts[i];
      if (a && a.pass) {
        var h = await sha1hex(String(a.pass));
        var m = await range(h.slice(0, 5), cache);
        if ((m[h.slice(5)] || 0) > 0) ids.push(a.id);
      }
      done++; if (onProgress) onProgress(done, accounts.length);
    }
    var res = { at: Date.now(), ids: ids, count: ids.length };
    jset(KB, res); pushWidget(); return res;
  }

  // ---- numbers (same rules as the Security Center) ----
  function stats() {
    var a = app(); if (!a || a.isDecoyMode) return null;
    var list = a.decryptedAccounts || [], total = list.length;
    var weak = 0, old = 0, noTotp = 0, counts = new Map();
    list.forEach(function (x) {
      var h = a.passwordHealth ? a.passwordHealth(x) : {};
      if (h.weak) weak++; if (h.old) old++; if (!x.totp) noTotp++;
      if (x.pass) counts.set(x.pass, (counts.get(x.pass) || 0) + 1);
    });
    var reused = 0; counts.forEach(function (n) { if (n > 1) reused += n; });
    var extra = 0; counts.forEach(function (n) { if (n > 1) extra += n - 1; });
    var noDomain = list.filter(function (x) { return !x.url; }).length;
    var favorites = list.filter(function (x) { return !!x.isFavorite; }).length;
    var withTotp = list.filter(function (x) { return !!x.totp; }).length;
    var score = total ? 100 : 0;
    if (total) {
      score -= Math.round((weak / total) * 35); score -= Math.round((old / total) * 15);
      score -= Math.min(30, Math.round((extra / total) * 30)); score -= Math.round((noTotp / total) * 15); score -= Math.round((noDomain / total) * 5);
      score = Math.max(0, Math.min(100, score));
    }
    var br = jget(KB, null);
    var live = br ? br.ids.filter(function (id) { return list.some(function (x) { return x.id === id; }); }).length : -1;   // -1 = never scanned
    return { score: score, total: total, weak: weak, reused: reused, noTotp: noTotp, old: old, favorites: favorites, withTotp: withTotp, breached: live, scannedAt: br ? br.at : 0 };
  }
  var timer = null;
  function pushWidget() {
    clearTimeout(timer);
    timer = setTimeout(function () {
      try {
        var b = bridge(); if (!b || typeof b.widgetSetStats !== 'function') return;
        var on = jget(KW, true);
        var s = on ? stats() : { hidden: true };
        if (s) { s.updatedAt = Date.now(); b.widgetSetStats(JSON.stringify(s)); }
        if (on && typeof b.widgetSetFinanceStats === 'function') {
          var a = app(), all = (a && !a.isDecoyMode && a.decryptedAccounts) || [];
          var fin = all.filter(function (x) {
            var brand = window.PassAuraBrands && window.PassAuraBrands.match ? window.PassAuraBrands.match(x) : null;
            var cat = String((x && x.category) || '').toLowerCase();
            return (brand && brand.category === 'البنوك والمحافظ') || /بنوك|محافظ|مالية|مدفوعات|bank|wallet|finance|payment/i.test(cat);
          });
          var weakFin = 0, dupFin = 0, breachedFin = 0, passCounts = new Map();
          fin.forEach(function (x) {
            try { if (a.passwordHealth && a.passwordHealth(x).weak) weakFin++; } catch (_) {}
            if (x && x.pass) passCounts.set(x.pass, (passCounts.get(x.pass) || 0) + 1);
          });
          passCounts.forEach(function (n) { if (n > 1) dupFin += n - 1; });
          var br = jget(KB, null), ids = br && Array.isArray(br.ids) ? br.ids : [];
          breachedFin = fin.filter(function (x) { return ids.indexOf(x.id) >= 0; }).length;
          b.widgetSetFinanceStats(JSON.stringify({count:fin.length,weak:weakFin,reused:dupFin,breached:breachedFin,updatedAt:Date.now(),hidden:false}));
        } else if (typeof b.widgetSetFinanceStats === 'function') {
          b.widgetSetFinanceStats(JSON.stringify({hidden:true}));
        }
      } catch (_) { }
    }, 900);
  }

  document.addEventListener('DOMContentLoaded', function () {
    var t = document.getElementById('widgetToggle'), btn = document.getElementById('breachScanBtn'), msg = document.getElementById('breachScanMsg');
    function show() { var r = jget(KB, null); if (msg) msg.textContent = r ? ('آخر فحص: ' + new Date(r.at).toLocaleDateString('ar-EG') + ' — حسابات ظهرت كلمات مرورها في تسريبات: ' + r.count) : 'لم يتم فحص التسريبات بعد.'; }
    if (t) { t.checked = jget(KW, true); t.addEventListener('change', function () { jset(KW, t.checked); pushWidget(); }); }
    if (btn) btn.addEventListener('click', async function () {
      if (!app() || app().isDecoyMode) return;
      if (!confirm('سيتم فحص كلمات المرور بطريقة آمنة: يُرسل فقط أول 5 أحرف من بصمة كل كلمة، ولا تُرسل كلمات المرور ولا الحسابات. متابعة؟')) return;
      btn.disabled = true;
      try { var r = await scan(null, function (d, n) { if (msg) msg.textContent = 'جارٍ الفحص… ' + d + ' / ' + n; }); show(); if (app().showToast) app().showToast(r.count ? '⚠️' : '✅', r.count ? ('وُجدت ' + r.count + ' كلمة مرور ظهرت في تسريبات') : 'لم تظهر أي كلمة مرور في التسريبات'); try { window.PassAuraNotify && window.PassAuraNotify.refresh(); } catch (_) { } }
      catch (_) { if (msg) msg.textContent = 'تعذر الاتصال بخدمة الفحص. تأكد من الإنترنت.'; }
      finally { btn.disabled = false; }
    });
    show();
  });
  window.PassAuraBreach = { scan: scan, stats: stats, pushWidget: pushWidget, results: function () { return jget(KB, null); } };
})();
