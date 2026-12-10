/* PassAura TOTP (RFC 6238) — local only, no network.
 * Accepts a bare Base32 secret (old format, still supported) or a full otpauth://totp/... URI.
 * Supports SHA1 / SHA256 / SHA512, 6-8 digits, any period. Secrets are never logged. */
const TOTPManager = (function () {
  'use strict';
  const ALGOS = ['SHA1', 'SHA256', 'SHA512'];
  const cache = new Map();   // input string -> parsed params (small, in memory only)

  function cleanB32(s) { return String(s || '').replace(/[\s\-=]/g, '').toUpperCase(); }
  function validB32(s) { return /^[A-Z2-7]{10,}$/.test(s); }

  /** -> {secret, algorithm, digits, period, issuer, label} or null */
  function parse(input) {
    const raw = String(input || '').trim();
    if (!raw) return null;
    if (cache.has(raw)) return cache.get(raw);
    let out = null;
    try {
      if (/^otpauth:\/\//i.test(raw)) {
        const u = new URL(raw);
        if (u.hostname.toLowerCase() !== 'totp') throw new Error('type');
        const q = u.searchParams;
        const secret = cleanB32(q.get('secret'));
        if (!validB32(secret)) throw new Error('secret');
        let label = decodeURIComponent(u.pathname.replace(/^\//, ''));
        let issuer = q.get('issuer') || '';
        const c = label.indexOf(':');
        if (c >= 0) { if (!issuer) issuer = label.slice(0, c).trim(); label = label.slice(c + 1).trim(); }
        const a = String(q.get('algorithm') || 'SHA1').toUpperCase().replace('-', '');
        const d = parseInt(q.get('digits') || '6', 10), p = parseInt(q.get('period') || '30', 10);
        out = { secret, algorithm: ALGOS.includes(a) ? a : 'SHA1', digits: d >= 6 && d <= 8 ? d : 6, period: p >= 5 && p <= 300 ? p : 30, issuer, label };
      } else {
        const secret = cleanB32(raw);
        if (validB32(secret)) out = { secret, algorithm: 'SHA1', digits: 6, period: 30, issuer: '', label: '' };
      }
    } catch (e) { out = null; }
    if (cache.size > 300) cache.clear();
    cache.set(raw, out);
    return out;
  }

  function make(p) {
    return new OTPAuth.TOTP({ issuer: p.issuer || 'PassAura', label: p.label || 'Account', algorithm: p.algorithm, digits: p.digits, period: p.period, secret: OTPAuth.Secret.fromBase32(p.secret) });
  }

  /** Code for the given time (ms, default now). null when the secret is invalid. */
  function generate(input, at) {
    const p = parse(input);
    if (!p || typeof OTPAuth === 'undefined') return null;
    try { return make(p).generate({ timestamp: at == null ? Date.now() : at }); } catch (e) { return null; }
  }

  function validate(input, token, window) {
    const p = parse(input);
    if (!p || typeof OTPAuth === 'undefined') return false;
    try { return make(p).validate({ token: String(token), window: window == null ? 1 : window }) !== null; } catch (e) { return false; }
  }

  /** Everything a screen needs in one call. */
  function info(input, at) {
    const p = parse(input);
    if (!p) return null;
    const now = at == null ? Date.now() : at;
    const sec = Math.floor(now / 1000);
    const remaining = p.period - (sec % p.period);
    const code = generate(input, now);
    if (!code) return null;
    return { code, next: generate(input, now + remaining * 1000 + 1), remaining, period: p.period, digits: p.digits, algorithm: p.algorithm, issuer: p.issuer, label: p.label, progress: remaining / p.period };
  }

  /** "123456" -> "123 456" (8 digits: "1234 5678") */
  function format(code) {
    const c = String(code || '');
    if (c.length === 6) return c.slice(0, 3) + ' ' + c.slice(3);
    if (c.length === 8) return c.slice(0, 4) + ' ' + c.slice(4);
    return c;
  }

  /** Canonical otpauth URI (used when a secret is entered with non-default settings). */
  function build(p) {
    const label = encodeURIComponent((p.issuer ? p.issuer + ':' : '') + (p.label || 'Account'));
    const q = new URLSearchParams({ secret: cleanB32(p.secret) });
    if (p.issuer) q.set('issuer', p.issuer);
    if (p.algorithm && p.algorithm !== 'SHA1') q.set('algorithm', p.algorithm);
    if (p.digits && p.digits !== 6) q.set('digits', String(p.digits));
    if (p.period && p.period !== 30) q.set('period', String(p.period));
    return 'otpauth://totp/' + label + '?' + q.toString();
  }

  /** Normalizes what the user typed/scanned for storage: plain secret if default params, else the URI. */
  function normalize(input) {
    const p = parse(input);
    if (!p) return null;
    const isDefault = p.algorithm === 'SHA1' && p.digits === 6 && p.period === 30;
    if (isDefault && !/^otpauth:/i.test(String(input).trim())) return p.secret;
    return /^otpauth:/i.test(String(input).trim()) ? String(input).trim() : build(p);
  }

  return { parse, generate, validate, info, format, build, normalize };
})();
if (typeof window !== 'undefined') window.TOTPManager = TOTPManager;
