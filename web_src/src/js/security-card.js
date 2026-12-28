/* PassAura Security Card — one tap turns the security score into a 1080x1920 PNG for a story.
 *
 * The renderer takes THREE NUMBERS and nothing else: score, accounts, duplicates. It never sees
 * decryptedAccounts, so no site name, username, password or URL can reach the image by accident.
 * The numbers are the ones the security screen already computed (same score formula, same duplicate
 * count), passed in by main.js — never recomputed here, so the card and the app cannot disagree.
 *
 * Free for everyone: it is a sharing tool, not a paid feature.
 */
(function () {
  'use strict';

  var W = 1080, H = 1920;
  var FILE_NAME = 'passaura-security.png';
  var GRAD_FROM = '#245cc1', GRAD_TO = '#74a2ef';
  var BG_TOP = '#0a1020', BG_BOTTOM = '#101a2e';

  function t(key, fallback) {
    try {
      var v = window.PassAuraI18n.t(key);
      return v === key && fallback ? fallback : v;
    } catch (_) { return fallback || key; }
  }
  function isAr() {
    try { return window.PassAuraI18n.current !== 'en'; } catch (_) { return true; }
  }

  function font(size, weight) {
    return (weight || 800) + ' ' + size + 'px system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans Arabic", "Noto Kufi Arabic", sans-serif';
  }

  function loadLogo() {
    if (typeof Image !== 'function') return Promise.resolve(null);
    return new Promise(function (resolve) {
      var img = new Image();
      var done = false;
      var finish = function (v) { if (!done) { done = true; resolve(v); } };
      img.onload = function () { finish(img); };
      img.onerror = function () { finish(null); };
      setTimeout(function () { finish(null); }, 1500);
      try { img.src = 'logo.png'; } catch (_) { finish(null); }
    });
  }

  // draw text centred, shrinking the size until it fits the card (English labels are longer)
  function fillFit(ctx, text, x, y, maxW, size, weight) {
    var s = size;
    ctx.font = font(s, weight);
    while (s > 18 && ctx.measureText(text).width > maxW) {
      s -= 2;
      ctx.font = font(s, weight);
    }
    ctx.fillText(text, x, y);
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function shield(ctx, cx, cy, size) {
    // Vector PassAura mark: rounded shield in the brand gradient with a check.
    var g = ctx.createLinearGradient(cx - size / 2, cy - size / 2, cx + size / 2, cy + size / 2);
    g.addColorStop(0, GRAD_FROM);
    g.addColorStop(1, GRAD_TO);
    ctx.save();
    ctx.translate(cx, cy);
    var s = size / 24;
    ctx.scale(s, s);
    ctx.beginPath();
    ctx.moveTo(0, -10.5);
    ctx.lineTo(7.5, -7.5);
    ctx.lineTo(7.5, -2.2);
    ctx.bezierCurveTo(7.5, 2.6, 4.4, 6, 0, 7.5);
    ctx.bezierCurveTo(-4.4, 6, -7.5, 2.6, -7.5, -2.2);
    ctx.lineTo(-7.5, -7.5);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.lineWidth = 0.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-3.2, 0);
    ctx.lineTo(-1, 2.2);
    ctx.lineTo(3.2, -2.2);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }

  function draw(ctx, score, accounts, duplicates, ar, logo) {
    var dir = ar ? 'rtl' : 'ltr';
    ctx.direction = dir;
    ctx.textAlign = 'center';

    var bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, BG_TOP);
    bg.addColorStop(1, BG_BOTTOM);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // soft brand glow behind the score
    var glow = ctx.createRadialGradient(W / 2, 780, 60, W / 2, 780, 620);
    glow.addColorStop(0, 'rgba(36,92,193,.55)');
    glow.addColorStop(1, 'rgba(36,92,193,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 160, W, 1240);

    // header: logo + wordmark
    if (logo) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(W / 2, 210, 72, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(logo, W / 2 - 72, 210 - 72, 144, 144);
      ctx.restore();
      ctx.beginPath();
      ctx.arc(W / 2, 210, 72, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,.35)';
      ctx.lineWidth = 4;
      ctx.stroke();
    } else {
      shield(ctx, W / 2, 210, 168);
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = font(64, 900);
    ctx.fillText('PassAura', W / 2, 372);

    ctx.fillStyle = 'rgba(255,255,255,.66)';
    ctx.font = font(34, 600);
    ctx.fillText(t('securityCardEyebrow', ar ? 'بطاقة الأمان' : 'Security card'), W / 2, 430);

    // score ring
    var cx = W / 2, cy = 780, r = 250;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,.12)';
    ctx.lineWidth = 34;
    ctx.stroke();

    var arc = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    arc.addColorStop(0, GRAD_FROM);
    arc.addColorStop(1, GRAD_TO);
    ctx.beginPath();
    ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (Math.max(0, Math.min(100, score)) / 100));
    ctx.strokeStyle = arc;
    ctx.lineWidth = 34;
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = font(230, 900);
    ctx.fillText(String(Math.round(score)), cx, cy + 60);
    ctx.fillStyle = 'rgba(255,255,255,.6)';
    ctx.font = font(44, 700);
    ctx.direction = 'ltr';            // "/100" must not flip to "100/" in Arabic
    ctx.fillText('/100', cx, cy + 140);
    ctx.direction = dir;

    ctx.fillStyle = 'rgba(255,255,255,.9)';
    fillFit(ctx, t('securityScoreTitle', ar ? 'درجة أمان خزنتك' : 'Your vault security score'), cx, cy + 330, W - 140, 48, 800);

    // two stat tiles
    var tiles = [
      { n: Math.round(accounts), label: t('securityMetricAccounts', ar ? 'حسابات' : 'Accounts') },
      { n: Math.round(duplicates), label: t('securityMetricDuplicates', ar ? 'باسورد مكرر' : 'Reused passwords') }
    ];
    var tw = 400, th = 220, gap = 40;
    var startX = (W - (tw * 2 + gap)) / 2;
    tiles.forEach(function (tile, i) {
      // in Arabic the first tile sits on the right
      var x = startX + (ar ? (tiles.length - 1 - i) : i) * (tw + gap), y = 1230;
      roundRect(ctx, x, y, tw, th, 36);
      ctx.fillStyle = 'rgba(255,255,255,.06)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.14)';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = font(96, 900);
      ctx.fillText(String(tile.n), x + tw / 2, y + 118);
      ctx.fillStyle = 'rgba(255,255,255,.66)';
      ctx.font = font(32, 600);
      ctx.fillText(tile.label, x + tw / 2, y + 176);
    });

    // footer
    ctx.fillStyle = 'rgba(255,255,255,.72)';
    fillFit(ctx, t('securityCardFooter', ar ? 'خزنتك على جهازك، مشفرة، من غير سحابة' : 'Your vault stays on your device, encrypted, no cloud'), W / 2, 1640, W - 120, 36, 700);
    ctx.fillStyle = 'rgba(255,255,255,.42)';
    ctx.font = font(30, 600);
    ctx.fillText('passaura.vercel.app', W / 2, 1710);
  }

  function makeCanvas() {
    var c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    return c;
  }

  /** {score, accounts, duplicates} -> PNG Blob. Rejects 'empty-vault' when there is nothing to show. */
  function render(stats) {
    stats = stats || {};
    var score = Number(stats.score), accounts = Number(stats.accounts), duplicates = Number(stats.duplicates);
    if (!isFinite(score) || !isFinite(accounts) || !isFinite(duplicates)) return Promise.reject(new Error('bad-stats'));
    if (accounts <= 0) return Promise.reject(new Error('empty-vault'));
    return loadLogo().then(function (logo) {
      var canvas = makeCanvas();
      var ctx = canvas.getContext('2d');
      draw(ctx, score, accounts, duplicates, isAr(), logo);
      return new Promise(function (resolve, reject) {
        if (canvas.toBlob) canvas.toBlob(function (b) { b ? resolve(b) : reject(new Error('encode-failed')); }, 'image/png');
        else reject(new Error('encode-failed'));
      });
    });
  }

  /** Render, then hand the PNG to the system share sheet, or download it. */
  function save(stats) {
    return render(stats).then(function (blob) {
      var file = null;
      try { file = new File([blob], FILE_NAME, { type: 'image/png' }); } catch (_) {}
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        return navigator.share({ files: [file] }).catch(function () { download(blob); });
      }
      download(blob);
    });
  }

  function download(blob) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = FILE_NAME;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); if (a.parentNode) a.parentNode.removeChild(a); }, 2000);
  }

  window.PassAuraSecurityCard = {
    render: render,
    save: save,
    FILE_NAME: FILE_NAME,
    WIDTH: W,
    HEIGHT: H
  };
})();
