/* PassAura QR — dependency-free QR encoder + decoder.
 * Encoder: byte mode, versions 1-10, ECC level L or M (enough for transfer pairing payloads).
 * Decoder: finder-pattern detection, perspective sampling, Reed-Solomon error correction.
 * No network, no third-party code. */
(function (root) {
  'use strict';

  /* ---------- GF(256) / Reed-Solomon ---------- */
  var EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
    for (var j = 255; j < 512; j++) EXP[j] = EXP[j - 255];
  })();
  function gmul(a, b) { return a && b ? EXP[LOG[a] + LOG[b]] : 0; }
  function ginv(a) { return EXP[255 - LOG[a]]; }

  function rsGenerator(n) {
    var g = [1];
    for (var i = 0; i < n; i++) {
      var ng = new Array(g.length + 1).fill(0);
      for (var j = 0; j < g.length; j++) { ng[j] ^= g[j]; ng[j + 1] ^= gmul(g[j], EXP[i]); }
      g = ng;
    }
    return g;
  }
  function rsEncode(data, n) {
    var g = rsGenerator(n), res = new Array(n).fill(0);
    for (var k = 0; k < data.length; k++) {
      var f = data[k] ^ res[0];
      res.shift(); res.push(0);
      if (f) for (var i = 0; i < n; i++) res[i] ^= gmul(g[i + 1], f);
    }
    return res;
  }

  /* Returns corrected codeword array, or null when uncorrectable. */
  function rsDecode(cw, nsym) {
    var n = cw.length, synd = new Array(nsym), clean = true, i, j;
    for (i = 0; i < nsym; i++) {
      var s = 0;
      for (j = 0; j < n; j++) s = gmul(s, EXP[i]) ^ cw[j];
      synd[i] = s; if (s) clean = false;
    }
    if (clean) return cw;
    // Berlekamp-Massey
    var C = [1], B = [1], L = 0, m = 1, b = 1;
    for (var r = 0; r < nsym; r++) {
      var d = synd[r];
      for (i = 1; i <= L; i++) d ^= gmul(C[i] || 0, synd[r - i]);
      if (d === 0) { m++; continue; }
      var T = C.slice(), coef = gmul(d, ginv(b));
      while (C.length < B.length + m) C.push(0);
      for (i = 0; i < B.length; i++) C[i + m] ^= gmul(coef, B[i]);
      if (2 * L <= r) { L = r + 1 - L; B = T; b = d; m = 1; } else { m++; }
    }
    if (L * 2 > nsym) return null;
    // Chien search
    var pos = [];
    for (var k = 0; k < n; k++) {
      var x = EXP[(255 - k) % 255], v = 0, xp = 1;
      for (i = 0; i < C.length; i++) { v ^= gmul(C[i], xp); xp = gmul(xp, x); }
      if (v === 0) pos.push(k);
    }
    if (pos.length !== L) return null;
    // Omega = S(x) * Lambda(x) mod x^nsym
    var omega = new Array(nsym).fill(0);
    for (i = 0; i < nsym; i++) for (j = 0; j < C.length && i + j < nsym; j++) omega[i + j] ^= gmul(synd[i], C[j]);
    var out = cw.slice();
    for (var q = 0; q < pos.length; q++) {
      var kk = pos[q], Xk = EXP[kk], Xinv = EXP[(255 - kk) % 255];
      var num = 0, xpow = 1;
      for (i = 0; i < nsym; i++) { num ^= gmul(omega[i], xpow); xpow = gmul(xpow, Xinv); }
      var den = 0; xpow = 1; // formal derivative: odd terms only
      for (i = 1; i < C.length; i += 2) { den ^= gmul(C[i], xpow); xpow = gmul(xpow, gmul(Xinv, Xinv)); }
      if (den === 0) return null;
      var e = gmul(gmul(num, ginv(den)), Xk);
      out[n - 1 - kk] ^= e;
    }
    // verify
    for (i = 0; i < nsym; i++) {
      var s2 = 0;
      for (j = 0; j < n; j++) s2 = gmul(s2, EXP[i]) ^ out[j];
      if (s2) return null;
    }
    return out;
  }

  /* ---------- tables ---------- */
  var EC = {
    L: [null, [7, [[1, 19]]], [10, [[1, 34]]], [15, [[1, 55]]], [20, [[1, 80]]], [26, [[1, 108]]], [18, [[2, 68]]], [20, [[2, 78]]], [24, [[2, 97]]], [30, [[2, 116]]], [18, [[2, 68], [2, 69]]]],
    M: [null, [10, [[1, 16]]], [16, [[1, 28]]], [26, [[1, 44]]], [18, [[2, 32]]], [24, [[2, 43]]], [16, [[4, 27]]], [18, [[4, 31]]], [22, [[2, 38], [2, 39]]], [22, [[3, 36], [2, 37]]], [26, [[4, 43], [1, 44]]]]
  };
  var LEVEL_BITS = { L: 1, M: 0 };
  var ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  var MAX_VER = 10;

  function blockList(ver, level) {
    var t = EC[level][ver], list = [];
    for (var i = 0; i < t[1].length; i++) for (var k = 0; k < t[1][i][0]; k++) list.push(t[1][i][1]);
    return { ecPer: t[0], data: list };
  }
  function bit(x, i) { return (x >>> i) & 1; }

  function formatBits(level, mask) {
    var data = (LEVEL_BITS[level] << 3) | mask, rem = data;
    for (var i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    return ((data << 10) | rem) ^ 0x5412;
  }

  /* Function-pattern layout shared by encoder and decoder. */
  function Layout(ver) {
    var size = 17 + 4 * ver;
    this.ver = ver; this.size = size;
    this.mod = new Uint8Array(size * size);
    this.fn = new Uint8Array(size * size);
    var self = this;
    function set(x, y, v) { self.mod[y * size + x] = v ? 1 : 0; self.fn[y * size + x] = 1; }
    var i, j;
    var origins = [[0, 0], [size - 7, 0], [0, size - 7]];
    for (var o = 0; o < 3; o++) {
      for (var dy = -1; dy <= 7; dy++) for (var dx = -1; dx <= 7; dx++) {
        var x = origins[o][0] + dx, y = origins[o][1] + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        var inside = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
        set(x, y, inside && (dx === 0 || dx === 6 || dy === 0 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4)));
      }
    }
    for (i = 8; i < size - 8; i++) { set(i, 6, i % 2 === 0); set(6, i, i % 2 === 0); }
    var al = ALIGN[ver], last = al.length - 1;
    for (i = 0; i < al.length; i++) for (j = 0; j < al.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
      for (var ay = -2; ay <= 2; ay++) for (var ax = -2; ax <= 2; ax++)
        set(al[i] + ax, al[j] + ay, Math.max(Math.abs(ax), Math.abs(ay)) !== 1);
    }
    this.drawFormat = function (level, mask) {
      var bits = formatBits(level, mask), k;
      for (k = 0; k <= 5; k++) set(8, k, bit(bits, k));
      set(8, 7, bit(bits, 6)); set(8, 8, bit(bits, 7)); set(7, 8, bit(bits, 8));
      for (k = 9; k < 15; k++) set(14 - k, 8, bit(bits, k));
      for (k = 0; k < 8; k++) set(size - 1 - k, 8, bit(bits, k));
      for (k = 8; k < 15; k++) set(8, size - 15 + k, bit(bits, k));
      set(8, size - 8, 1);
    };
    this.drawFormat('L', 0); // reserve the areas
    if (ver >= 7) {
      var rem = ver;
      for (i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
      var vb = (ver << 12) | rem;
      for (i = 0; i < 18; i++) {
        var a = size - 11 + (i % 3), b = Math.floor(i / 3);
        set(a, b, bit(vb, i)); set(b, a, bit(vb, i));
      }
    }
  }
  // Iterates data-module positions in zigzag order, calling fn(index, x, y).
  Layout.prototype.eachDataPos = function (cb) {
    var size = this.size, idx = 0;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) {
        for (var j = 0; j < 2; j++) {
          var x = right - j, upward = ((right + 1) & 2) === 0, y = upward ? size - 1 - vert : vert;
          if (!this.fn[y * size + x]) { if (cb(idx, x, y) === false) return; idx++; }
        }
      }
    }
  };
  function maskBit(m, x, y) {
    switch (m) {
      case 0: return (x + y) % 2 === 0;
      case 1: return y % 2 === 0;
      case 2: return x % 3 === 0;
      case 3: return (x + y) % 3 === 0;
      case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
      case 5: return (x * y) % 2 + (x * y) % 3 === 0;
      case 6: return ((x * y) % 2 + (x * y) % 3) % 2 === 0;
      default: return ((x + y) % 2 + (x * y) % 3) % 2 === 0;
    }
  }

  /* ---------- encoder ---------- */
  function utf8(str) {
    if (typeof TextEncoder !== 'undefined') return Array.from(new TextEncoder().encode(str));
    var s = unescape(encodeURIComponent(str)), out = [];
    for (var i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
    return out;
  }
  function penalty(mod, size) {
    var score = 0, x, y, run, i;
    function line(get) {
      var r = 1, s = 0, k;
      for (k = 1; k < size; k++) {
        if (get(k) === get(k - 1)) { r++; } else { if (r >= 5) s += 3 + (r - 5); r = 1; }
      }
      if (r >= 5) s += 3 + (r - 5);
      // finder-like 1011101 with 4 light modules on a side
      for (k = 0; k + 7 <= size; k++) {
        if (get(k) && !get(k + 1) && get(k + 2) && get(k + 3) && get(k + 4) && !get(k + 5) && get(k + 6)) {
          var before = k >= 4, after = k + 11 <= size, okB = before, okA = after;
          for (i = 1; i <= 4 && okB; i++) if (get(k - i)) okB = false;
          for (i = 7; i < 11 && okA; i++) if (get(k + i)) okA = false;
          if (okB || okA) s += 40;
        }
      }
      return s;
    }
    for (y = 0; y < size; y++) score += line(function (k) { return mod[y * size + k]; });
    for (x = 0; x < size; x++) score += line(function (k) { return mod[k * size + x]; });
    for (y = 0; y < size - 1; y++) for (x = 0; x < size - 1; x++) {
      var c = mod[y * size + x];
      if (c === mod[y * size + x + 1] && c === mod[(y + 1) * size + x] && c === mod[(y + 1) * size + x + 1]) score += 3;
    }
    var dark = 0; for (i = 0; i < mod.length; i++) dark += mod[i];
    var total = size * size, k2 = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
    score += Math.max(0, k2) * 10;
    return score;
  }

  function encode(text, level) {
    level = level || 'M';
    var bytes = utf8(String(text)), ver, bl, capBits;
    for (ver = 1; ver <= MAX_VER; ver++) {
      bl = blockList(ver, level);
      capBits = bl.data.reduce(function (a, b) { return a + b; }, 0) * 8;
      if (4 + (ver < 10 ? 8 : 16) + bytes.length * 8 <= capBits) break;
    }
    if (ver > MAX_VER) throw new Error('QR payload too long');
    var bits = [];
    function push(v, n) { for (var i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); }
    push(4, 4); push(bytes.length, ver < 10 ? 8 : 16);
    bytes.forEach(function (b) { push(b, 8); });
    push(0, Math.min(4, capBits - bits.length));
    while (bits.length % 8) bits.push(0);
    var cw = [];
    for (var i = 0; i < bits.length; i += 8) { var v = 0; for (var k = 0; k < 8; k++) v = (v << 1) | bits[i + k]; cw.push(v); }
    for (var pad = 0xEC; cw.length < capBits / 8; pad ^= 0xEC ^ 0x11) cw.push(pad);
    // blocks
    var blocks = [], off = 0;
    bl.data.forEach(function (dc) {
      var d = cw.slice(off, off + dc); off += dc;
      blocks.push({ d: d, e: rsEncode(d, bl.ecPer) });
    });
    var inter = [], maxD = Math.max.apply(null, bl.data);
    for (i = 0; i < maxD; i++) blocks.forEach(function (b) { if (i < b.d.length) inter.push(b.d[i]); });
    for (i = 0; i < bl.ecPer; i++) blocks.forEach(function (b) { inter.push(b.e[i]); });
    // place
    var lay = new Layout(ver), size = lay.size;
    lay.eachDataPos(function (idx, x, y) {
      lay.mod[y * size + x] = idx < inter.length * 8 ? bit(inter[idx >>> 3], 7 - (idx & 7)) : 0;
    });
    var best = null, bestScore = Infinity, bestMask = 0;
    for (var m = 0; m < 8; m++) {
      var l2 = new Layout(ver); l2.mod.set(lay.mod);
      for (var y = 0; y < size; y++) for (var x = 0; x < size; x++)
        if (!l2.fn[y * size + x] && maskBit(m, x, y)) l2.mod[y * size + x] ^= 1;
      l2.drawFormat(level, m);
      var sc = penalty(l2.mod, size);
      if (sc < bestScore) { bestScore = sc; best = l2; bestMask = m; }
    }
    return { size: size, version: ver, mask: bestMask, modules: best.mod, get: function (x, y) { return best.mod[y * size + x] === 1; } };
  }

  /* Draws a QR on a canvas (white quiet zone included). */
  function draw(canvas, text, opts) {
    opts = opts || {};
    var qr = encode(text, opts.level || 'M'), quiet = 4;
    var px = Math.max(2, Math.floor((opts.size || 300) / (qr.size + quiet * 2)));
    var dim = (qr.size + quiet * 2) * px;
    canvas.width = dim; canvas.height = dim;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, dim, dim);
    ctx.fillStyle = '#000';
    for (var y = 0; y < qr.size; y++) for (var x = 0; x < qr.size; x++)
      if (qr.get(x, y)) ctx.fillRect((x + quiet) * px, (y + quiet) * px, px, px);
    return qr;
  }

  /* ---------- decoder ---------- */
  function binarize(gray, w, h, mode) {
    var out = new Uint8Array(w * h), i, x, y;
    if (mode === 'otsu') {
      var hist = new Array(256).fill(0); for (i = 0; i < gray.length; i++) hist[gray[i]]++;
      var total = gray.length, sum = 0; for (i = 0; i < 256; i++) sum += i * hist[i];
      var sB = 0, wB = 0, best = 0, thr = 127;
      for (i = 0; i < 256; i++) {
        wB += hist[i]; if (!wB) continue; var wF = total - wB; if (!wF) break;
        sB += i * hist[i]; var mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
        if (v > best) { best = v; thr = i; }
      }
      for (i = 0; i < gray.length; i++) out[i] = gray[i] <= thr ? 1 : 0;
      return out;
    }
    var integ = new Float64Array((w + 1) * (h + 1));
    for (y = 0; y < h; y++) {
      var rowSum = 0;
      for (x = 0; x < w; x++) { rowSum += gray[y * w + x]; integ[(y + 1) * (w + 1) + x + 1] = integ[y * (w + 1) + x + 1] + rowSum; }
    }
    var s = Math.max(8, Math.floor(Math.min(w, h) / 6)) | 1, half = s >> 1;
    for (y = 0; y < h; y++) {
      var y0 = Math.max(0, y - half), y1 = Math.min(h, y + half + 1);
      for (x = 0; x < w; x++) {
        var x0 = Math.max(0, x - half), x1 = Math.min(w, x + half + 1);
        var area = (x1 - x0) * (y1 - y0);
        var m = (integ[y1 * (w + 1) + x1] - integ[y0 * (w + 1) + x1] - integ[y1 * (w + 1) + x0] + integ[y0 * (w + 1) + x0]) / area;
        out[y * w + x] = gray[y * w + x] < m * 0.9 ? 1 : 0;
      }
    }
    return out;
  }

  // Find 1:1:3:1:1 (finder) or 1:1:1:1:1 (alignment) cross-checked patterns.
  function findPatterns(bin, w, h, kind, region) {
    var found = [];
    var x0 = region ? region.x0 : 0, x1 = region ? region.x1 : w, y0 = region ? region.y0 : 0, y1 = region ? region.y1 : h;
    var weights = kind === 'finder' ? [1, 1, 3, 1, 1] : [1, 1, 1, 1, 1], units = kind === 'finder' ? 7 : 5;
    function ratio(c) {
      var t = 0, i;
      for (i = 0; i < 5; i++) { if (c[i] === 0) return 0; t += c[i]; }
      if (t < units) return 0;
      if (kind === 'align') {
        // inner three runs (white, black, white) must be ~equal; outer black runs may merge with data modules
        var mi = (c[1] + c[2] + c[3]) / 3, tl = mi * 0.5;
        if (Math.abs(c[1] - mi) > tl || Math.abs(c[2] - mi) > tl || Math.abs(c[3] - mi) > tl) return 0;
        if (c[0] < mi * 0.5 || c[4] < mi * 0.5 || c[0] > mi * 3.5 || c[4] > mi * 3.5) return 0;
        return mi;
      }
      var m = t / units, tol = m * 0.65;
      for (i = 0; i < 5; i++) if (Math.abs(c[i] - weights[i] * m) > weights[i] * tol) return 0;
      return m;
    }
    function crossV(cx, cy, total) {
      var c = [0, 0, 0, 0, 0], y = cy;
      while (y >= 0 && bin[y * w + cx]) { c[2]++; y--; }
      var yTop = y + 1;
      if (y < 0) return null;
      while (y >= 0 && !bin[y * w + cx]) { c[1]++; y--; }
      if (y < 0) return null;
      while (y >= 0 && bin[y * w + cx]) { c[0]++; y--; }
      y = cy + 1;
      while (y < h && bin[y * w + cx]) { c[2]++; y++; }
      var yBot = y;
      if (y >= h) return null;
      while (y < h && !bin[y * w + cx]) { c[3]++; y++; }
      if (y >= h) return null;
      while (y < h && bin[y * w + cx]) { c[4]++; y++; }
      var t = c[0] + c[1] + c[2] + c[3] + c[4];
      if (kind === 'finder' && 5 * Math.abs(t - total) >= 2 * total) return null;
      var m = ratio(c); if (!m) return null;
      return { y: (yTop + yBot) / 2, m: m };
    }
    function crossH(cx, cy) {
      var c = [0, 0, 0, 0, 0], x = Math.round(cx), yy = Math.round(cy);
      while (x >= 0 && bin[yy * w + x]) { c[2]++; x--; }
      var xl = x + 1;
      if (x < 0) return null;
      while (x >= 0 && !bin[yy * w + x]) { c[1]++; x--; }
      if (x < 0) return null;
      while (x >= 0 && bin[yy * w + x]) { c[0]++; x--; }
      x = Math.round(cx) + 1;
      while (x < w && bin[yy * w + x]) { c[2]++; x++; }
      var xr = x;
      if (x >= w) return null;
      while (x < w && !bin[yy * w + x]) { c[3]++; x++; }
      if (x >= w) return null;
      while (x < w && bin[yy * w + x]) { c[4]++; x++; }
      var m = ratio(c); if (!m) return null;
      return { x: (xl + xr) / 2, m: m };
    }
    for (var y = y0; y < y1; y++) {
      var runs = [], cur = bin[y * w + x0], len = 0;
      for (var xx = x0; xx < x1; xx++) {
        var v = bin[y * w + xx];
        if (v === cur) len++; else { runs.push([cur, len, xx]); cur = v; len = 1; }
      }
      runs.push([cur, len, x1]);
      for (var r = 0; r + 4 < runs.length; r++) {
        if (!runs[r][0]) continue;
        var cc = [runs[r][1], runs[r + 1][1], runs[r + 2][1], runs[r + 3][1], runs[r + 4][1]];
        var m = ratio(cc); if (!m) continue;
        var cx = runs[r + 2][2] - cc[2] / 2;
        var tot = cc[0] + cc[1] + cc[2] + cc[3] + cc[4];
        var v1 = crossV(Math.floor(cx), y, tot); if (!v1) continue;
        var h1 = crossH(cx, v1.y); if (!h1) continue;
        var ms = (m + v1.m + h1.m) / 3, fx = h1.x, fy = v1.y, merged = false;
        for (var f = 0; f < found.length; f++) {
          if (Math.abs(found[f].x - fx) < ms * 2 && Math.abs(found[f].y - fy) < ms * 2 && Math.abs(found[f].ms - ms) < ms * 0.6) {
            var n = found[f].n;
            found[f].x = (found[f].x * n + fx) / (n + 1); found[f].y = (found[f].y * n + fy) / (n + 1);
            found[f].ms = (found[f].ms * n + ms) / (n + 1); found[f].n = n + 1; merged = true; break;
          }
        }
        if (!merged) found.push({ x: fx, y: fy, ms: ms, n: 1 });
      }
    }
    return found;
  }

  function solveHomography(src, dst) {
    var A = [], i, j, k;
    for (i = 0; i < 4; i++) {
      var x = src[i][0], y = src[i][1], u = dst[i][0], v = dst[i][1];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
    }
    for (i = 0; i < 8; i++) {
      var p = i;
      for (j = i + 1; j < 8; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j;
      if (Math.abs(A[p][i]) < 1e-12) return null;
      var tmp = A[i]; A[i] = A[p]; A[p] = tmp;
      for (j = i + 1; j < 8; j++) {
        var f = A[j][i] / A[i][i];
        for (k = i; k < 9; k++) A[j][k] -= f * A[i][k];
      }
    }
    var hh = new Array(8);
    for (i = 7; i >= 0; i--) {
      var s = A[i][8];
      for (j = i + 1; j < 8; j++) s -= A[i][j] * hh[j];
      hh[i] = s / A[i][i];
    }
    return hh;
  }
  function applyH(H, x, y) {
    var d = H[6] * x + H[7] * y + 1;
    return [(H[0] * x + H[1] * y + H[2]) / d, (H[3] * x + H[4] * y + H[5]) / d];
  }

  var FORMAT_TABLE = (function () {
    var t = [];
    ['L', 'M'].forEach(function (lv) { for (var m = 0; m < 8; m++) t.push({ level: lv, mask: m, bits: formatBits(lv, m) }); });
    return t;
  })();
  function popcount(v) { var c = 0; while (v) { c += v & 1; v >>>= 1; } return c; }

  function readFormat(get, size) {
    var a = 0, b = 0, k;
    for (k = 0; k <= 5; k++) a |= get(8, k) << k;
    a |= get(8, 7) << 6; a |= get(8, 8) << 7; a |= get(7, 8) << 8;
    for (k = 9; k < 15; k++) a |= get(14 - k, 8) << k;
    for (k = 0; k < 8; k++) b |= get(size - 1 - k, 8) << k;
    for (k = 8; k < 15; k++) b |= get(8, size - 15 + k) << k;
    var best = null, bd = 99;
    FORMAT_TABLE.forEach(function (e) {
      var d = Math.min(popcount(e.bits ^ a), popcount(e.bits ^ b));
      if (d < bd) { bd = d; best = e; }
    });
    return bd <= 3 ? best : null;
  }

  function extractData(get, ver) {
    var size = 17 + 4 * ver, fmt = readFormat(get, size);
    if (!fmt) return null;
    var lay = new Layout(ver), bits = [];
    lay.eachDataPos(function (idx, x, y) {
      var v = get(x, y); if (maskBit(fmt.mask, x, y)) v ^= 1; bits.push(v);
    });
    var bl = blockList(ver, fmt.level), nBlocks = bl.data.length;
    var totalCw = bl.data.reduce(function (a, b) { return a + b; }, 0) + bl.ecPer * nBlocks;
    if (bits.length < totalCw * 8) return null;
    var cw = [], i, k;
    for (i = 0; i < totalCw; i++) { var v = 0; for (k = 0; k < 8; k++) v = (v << 1) | bits[i * 8 + k]; cw.push(v); }
    var blocks = bl.data.map(function (dc) { return { d: [], e: [], dc: dc }; }), p = 0, maxD = Math.max.apply(null, bl.data);
    for (i = 0; i < maxD; i++) blocks.forEach(function (b) { if (i < b.dc) b.d.push(cw[p++]); });
    for (i = 0; i < bl.ecPer; i++) blocks.forEach(function (b) { b.e.push(cw[p++]); });
    var data = [];
    for (i = 0; i < blocks.length; i++) {
      var fixed = rsDecode(blocks[i].d.concat(blocks[i].e), bl.ecPer);
      if (!fixed) return null;
      for (k = 0; k < blocks[i].dc; k++) data.push(fixed[k]);
    }
    return parseData(data, ver);
  }

  function parseData(data, ver) {
    var pos = 0, total = data.length * 8;
    function read(n) { var v = 0; for (var i = 0; i < n; i++) { v = (v << 1) | ((data[pos >> 3] >> (7 - (pos & 7))) & 1); pos++; } return v; }
    var out = [];
    while (pos + 4 <= total) {
      var mode = read(4);
      if (mode === 0) break;
      if (mode === 4) {
        var n = read(ver < 10 ? 8 : 16);
        if (pos + n * 8 > total) return null;
        for (var i = 0; i < n; i++) out.push(read(8));
      } else if (mode === 7) { read(8); } else { return null; }
    }
    var u8 = new Uint8Array(out);
    if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(u8);
    var s = ''; for (var j = 0; j < u8.length; j++) s += String.fromCharCode(u8[j]);
    return decodeURIComponent(escape(s));
  }

  // Distance (in pixels) from a finder centre to its outer edge along (dx,dy); = 3.5 modules.
  function edgeDist(bin, w, h, p, dx, dy, limit) {
    var trans = 0, last = 1;
    for (var t = 0.3; t < limit; t += 0.3) {
      var x = Math.floor(p.x + dx * t), y = Math.floor(p.y + dy * t);
      if (x < 0 || y < 0 || x >= w || y >= h) return null;
      var v = bin[y * w + x];
      if (v !== last) { trans++; last = v; if (trans === 3) return t; }
    }
    return null;
  }
  function median(a) { a = a.slice().sort(function (x, y) { return x - y; }); return a[a.length >> 1]; }

  function tryTriple(bin, w, h, a, b, c) {
    var d = function (p, q) { return Math.hypot(p.x - q.x, p.y - q.y); };
    var ab = d(a, b), bc = d(b, c), ac = d(a, c), tl, p1, p2;
    if (bc >= ab && bc >= ac) { tl = a; p1 = b; p2 = c; }
    else if (ac >= ab && ac >= bc) { tl = b; p1 = a; p2 = c; }
    else { tl = c; p1 = a; p2 = b; }
    var cross = (p1.x - tl.x) * (p2.y - tl.y) - (p1.y - tl.y) * (p2.x - tl.x);
    var tr = cross > 0 ? p1 : p2, bl = cross > 0 ? p2 : p1;
    var dTR = d(tl, tr), dBL = d(tl, bl);
    if (dTR < 1 || dBL < 1 || Math.abs(dTR - dBL) > 0.35 * Math.max(dTR, dBL)) return null;
    // Module size measured along the code axes (independent of rotation).
    var ux = (tr.x - tl.x) / dTR, uy = (tr.y - tl.y) / dTR, vx = (bl.x - tl.x) / dBL, vy = (bl.y - tl.y) / dBL;
    var ms0 = (tl.ms + tr.ms + bl.ms) / 3, lim = ms0 * 6, list = [];
    [[tl, ux, uy], [tl, vx, vy], [tr, ux, uy], [tr, vx, vy], [bl, ux, uy], [bl, vx, vy]].forEach(function (e) {
      var p = e[0], q1 = edgeDist(bin, w, h, p, e[1], e[2], lim), q2 = edgeDist(bin, w, h, p, -e[1], -e[2], lim);
      if (q1) list.push(q1 / 3.5); if (q2) list.push(q2 / 3.5);
    });
    if (list.length < 5) return null;
    var ms = median(list), dimF = ((dTR + dBL) / 2) / ms + 7;
    var ver = Math.round((dimF - 17) / 4);
    if (ver < 1 || ver > MAX_VER) return null;
    var dim = 17 + 4 * ver;
    var spx = (dim - 7); // module steps between finder centres
    var mux = (tr.x - tl.x) / spx, muy = (tr.y - tl.y) / spx, mvx = (bl.x - tl.x) / spx, mvy = (bl.y - tl.y) / spx;
    var srcBR = [dim - 3.5, dim - 3.5], dstBR = [tr.x + bl.x - tl.x, tr.y + bl.y - tl.y];
    if (ver >= 2) {
      var f = (dim - 10) / (dim - 7);
      var ex = tl.x + (tr.x - tl.x) * f + (bl.x - tl.x) * f, ey = tl.y + (tr.y - tl.y) * f + (bl.y - tl.y) * f;
      var score = function (cx, cy) {
        var ok = 0, tot = 0;
        for (var j = -2; j <= 2; j++) for (var i = -2; i <= 2; i++) {
          var px = Math.floor(cx + mux * i + mvx * j), py = Math.floor(cy + muy * i + mvy * j);
          if (px < 0 || py < 0 || px >= w || py >= h) continue;
          tot++; if (bin[py * w + px] === (Math.max(Math.abs(i), Math.abs(j)) === 1 ? 0 : 1)) ok++;
        }
        return tot ? ok / tot : 0;
      };
      var best = -1, bi = 0, bj = 0, di, dj, sc;
      for (dj = -3; dj <= 3; dj += 0.5) for (di = -3; di <= 3; di += 0.5) {
        sc = score(ex + mux * di + mvx * dj, ey + muy * di + mvy * dj);
        if (sc > best + 1e-9 || (Math.abs(sc - best) < 1e-9 && Math.hypot(di, dj) < Math.hypot(bi, bj))) { best = sc; bi = di; bj = dj; }
      }
      srcBR = [dim - 6.5, dim - 6.5];
      if (best >= 0.84) {
        var sx = 0, sy = 0, cnt = 0, top = -1, cand = [];
        for (dj = bj - 0.75; dj <= bj + 0.75; dj += 0.125) for (di = bi - 0.75; di <= bi + 0.75; di += 0.125) {
          var cx2 = ex + mux * di + mvx * dj, cy2 = ey + muy * di + mvy * dj; sc = score(cx2, cy2);
          cand.push([cx2, cy2, sc]); if (sc > top) top = sc;
        }
        cand.forEach(function (q) { if (q[2] >= top - 1e-9) { sx += q[0]; sy += q[1]; cnt++; } });
        dstBR = [sx / cnt, sy / cnt];
      } else { dstBR = [ex, ey]; }
    }
    var H = solveHomography([[3.5, 3.5], [dim - 3.5, 3.5], [3.5, dim - 3.5], srcBR], [[tl.x, tl.y], [tr.x, tr.y], [bl.x, bl.y], dstBR]);
    if (!H) return null;
    var grid = new Uint8Array(dim * dim), off = [[0, 0], [-0.22, 0], [0.22, 0], [0, -0.22], [0, 0.22]];
    for (var jj = 0; jj < dim; jj++) for (var ii = 0; ii < dim; ii++) {
      var votes = 0;
      for (var o = 0; o < off.length; o++) {
        var q = applyH(H, ii + 0.5 + off[o][0], jj + 0.5 + off[o][1]), px2 = Math.floor(q[0]), py2 = Math.floor(q[1]);
        if (px2 >= 0 && py2 >= 0 && px2 < w && py2 < h) votes += bin[py2 * w + px2];
      }
      grid[jj * dim + ii] = votes >= 3 ? 1 : 0;
    }
    return extractData(function (x, y) { return grid[y * dim + x]; }, ver);
  }

  function decodeBinary(bin, w, h) {
    var fs = findPatterns(bin, w, h, 'finder');
    fs = fs.filter(function (f) { return f.n >= 2; }).sort(function (p, q) { return q.n - p.n; }).slice(0, 9);
    for (var i = 0; i < fs.length; i++) for (var j = i + 1; j < fs.length; j++) for (var k = j + 1; k < fs.length; k++) {
      var a = fs[i], b = fs[j], c = fs[k], mm = (a.ms + b.ms + c.ms) / 3;
      if (Math.abs(a.ms - mm) > mm * 0.6 || Math.abs(b.ms - mm) > mm * 0.6 || Math.abs(c.ms - mm) > mm * 0.6) continue;
      var res = null;
      try { res = tryTriple(bin, w, h, a, b, c); } catch (e) { res = null; }
      if (res) return res;
    }
    return null;
  }

  /* gray: Uint8Array/Uint8ClampedArray of w*h luminance values. Returns decoded string or null. */
  function decode(gray, w, h) {
    return decodeBinary(binarize(gray, w, h, 'local'), w, h) || decodeBinary(binarize(gray, w, h, 'otsu'), w, h);
  }
  function rgbaToGray(rgba, w, h) {
    var g = new Uint8Array(w * h);
    for (var i = 0, p = 0; i < g.length; i++, p += 4) g[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
    return g;
  }

  var api = { encode: encode, draw: draw, decode: decode, rgbaToGray: rgbaToGray };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PassAuraQR = api;
})(typeof window !== 'undefined' ? window : globalThis);
