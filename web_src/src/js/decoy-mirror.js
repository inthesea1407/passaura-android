/* PassAura decoy vault that mirrors the real accounts.
 *
 * When the duress password is used (or "auto decoy on failed attempts" triggers), the decoy vault shows the SAME
 * accounts as the real vault (name, username, site) but with DIFFERENT passwords / 2FA secrets. Those fake secrets
 * are deterministic: HMAC(seed, account id), so they never change between openings.
 *
 * Where the names come from: while the real vault is unlocked, a small "shadow" list (name, username, site, category,
 * favourite flag, whether it has 2FA) is stored through the native bridge, encrypted by the Android Keystore
 * (device-bound; it is NOT protected by the master password, because the decoy must open without it).
 * No real password, note, 2FA secret or custom field is ever written to the shadow.
 * The seed is random and independent of the real data, so fake passwords reveal nothing about real ones.
 */
(function () {
  'use strict';
  const bridge = () => window.PassAuraAndroid;
  const native = () => !!(bridge() && typeof bridge().decoyShadowGet === 'function' && typeof bridge().decoyShadowSet === 'function');
  const enc = new TextEncoder();
  let timer = null;

  function readShadow() {
    try { const s = native() ? bridge().decoyShadowGet() : ''; return s ? JSON.parse(s) : null; } catch (_) { return null; }
  }
  function randomSeed() { const b = crypto.getRandomValues(new Uint8Array(32)); return Array.from(b).map(x => x.toString(16).padStart(2, '0')).join(''); }

  async function hmac(seed, text) {
    const key = await crypto.subtle.importKey('raw', enc.encode(seed), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
  }
  const U = 'ABCDEFGHJKLMNPQRSTUVWXYZ', L = 'abcdefghijkmnpqrstuvwxyz', D = '23456789', S = '!@#$%&*?';
  async function fakePassword(seed, id) {
    const b = await hmac(seed, 'pw1:' + id);
    const all = U + L + D + S, len = 14 + (b[31] % 5);
    const out = [U[b[0] % U.length], L[b[1] % L.length], D[b[2] % D.length], S[b[3] % S.length]];
    for (let i = 4; i < len; i++) out.push(all[b[i] % all.length]);
    for (let i = out.length - 1; i > 0; i--) { const j = b[16 + (i % 15)] % (i + 1); const t = out[i]; out[i] = out[j]; out[j] = t; }
    return out.join('');
  }
  const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  async function fakeTotpSecret(seed, id) {
    const b = await hmac(seed, 'totp1:' + id); let s = '';
    for (let i = 0; i < 16; i++) s += B32[b[i] % 32];
    return s;
  }

  // Called after every change of the real vault (real session only).
  function sync(accounts) {
    if (!native()) return;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        const app = window.passAuraApp;
        if (!app || app.isDecoyMode) return;
        const panic = await DBManager.getRecord('settings', 'panic_record');
        if (!panic) return;                                  // decoy not configured: store nothing
        const list = (accounts || app.decryptedAccounts || []).map(a => ({
          id: String(a.id), platform: String(a.platform || ''), email: String(a.email || ''), url: String(a.url || a.importUrl || ''),
          category: String(a.category || ''), isFavorite: !!a.isFavorite, hasTotp: !!a.totp, createdAt: Number(a.createdAt || 0)
        }));
        const old = readShadow();
        const doc = { v: 1, seed: (old && old.seed) || randomSeed(), updated: Date.now(), accounts: list, profile: (old && old.profile) || undefined };
        bridge().decoyShadowSet(JSON.stringify(doc));
      } catch (_) { }
    }, 1200);
  }
  function clear() { try { if (native()) bridge().decoyShadowSet(''); } catch (_) { } }

  // ---- Emergency profile (what the decoy vault shows / allows / says). Stored in the same Keystore-encrypted shadow so it
  //      is readable WITHOUT the master password. It holds no real secret: only your choices and the fake accounts you design.
  function getProfile() { const sh = readShadow(); return (sh && sh.profile && typeof sh.profile === 'object') ? sh.profile : {}; }
  function setProfile(profile) {
    if (!native()) return false;
    try {
      const sh = readShadow() || { v: 1, seed: randomSeed(), accounts: [] };
      sh.profile = profile; sh.updated = Date.now();
      return !!bridge().decoyShadowSet(JSON.stringify(sh));
    } catch (_) { return false; }
  }

  // Builds the account list shown inside the decoy vault. Returns null when nothing is configured (caller shows one fake entry).
  async function buildAccounts() {
    const sh = readShadow();
    const prof = (sh && sh.profile) || {};
    const out = [];
    if (sh && sh.seed && Array.isArray(sh.accounts)) {
      const mode = prof.accountsMode || 'all';
      let src = sh.accounts;
      if (mode === 'none') src = [];
      else if (mode === 'selected') { const set = new Set((prof.selectedIds || []).map(String)); src = src.filter(a => set.has(String(a.id))); }
      for (const a of src) {
        out.push({
          id: a.id, platform: a.platform, email: a.email, url: a.url, category: a.category, isFavorite: !!a.isFavorite,
          pass: await fakePassword(sh.seed, a.id), totp: a.hasTotp ? await fakeTotpSecret(sh.seed, a.id) : '',
          notes: '', tags: [], customFields: {}, createdAt: a.createdAt || 0, updatedAt: a.createdAt || 0, passwordChangedAt: a.createdAt || 0
        });
      }
    }
    // your own fake accounts (designed in Settings > Emergency system)
    const now = Date.now();
    (Array.isArray(prof.customAccounts) ? prof.customAccounts : []).forEach((c, i) => {
      if (!c || !String(c.platform || '').trim()) return;
      out.push({
        id: 'cu' + i, platform: String(c.platform), email: String(c.email || ''), url: String(c.url || ''), category: String(c.category || ''),
        isFavorite: !!c.fav, pass: String(c.pass || ''), totp: String(c.totp || ''), notes: String(c.notes || ''), tags: [], customFields: {},
        createdAt: now - (i + 1) * 86400000 * 9, updatedAt: now - (i + 1) * 86400000 * 9, passwordChangedAt: now - (i + 1) * 86400000 * 9
      });
    });
    if (!sh && !out.length) return null;
    return out;
  }
  window.PassAuraDecoy = { sync, clear, buildAccounts, getProfile, setProfile, _fakePassword: fakePassword, _fakeTotp: fakeTotpSecret };
})();
