/**
 * The legacy-vault unlock ladder, end to end on node (no phone, no argon2, no WebView).
 *
 *   node web_src/test/kdf-ladder.mjs
 *
 * What is being proven (review finding H2): a vault whose auth record has no recorded `kdf` must open
 * with any parameter set this app has ever written - including the 256 MiB / p=4 set from a large phone
 * and the 64 MiB / p=2 set from a small one - and must not open with anything else.
 *
 * The real crypto.js is loaded into a vm context. Only `sendToWorker` is replaced: `deriveKey` becomes a
 * deterministic stand-in for Argon2id (so the test can build proofs for any parameter set) and
 * `deriveSubKeys` is the real HKDF. Everything else that runs - the AES-GCM self-tests, the proof check,
 * the AAD, the recorded-kdf rule, the migration - is the shipping code.
 */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { webcrypto } from 'node:crypto';

const ROOT = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const JS = path.join(ROOT, 'src', 'js');

let checks = 0;
let failures = 0;
function check(name, ok, detail) {
  checks++;
  if (ok) console.log('ok    ' + name);
  else { failures++; console.log('FAIL  ' + name + (detail ? '  [' + detail + ']' : '')); }
}

// ---- load the shipping code ---------------------------------------------------------------
class FakeWorker { constructor() { this.onmessage = null; this.onerror = null; } postMessage() {} terminate() {} }
const sandbox = {
  console,
  Worker: FakeWorker,
  crypto: webcrypto,
  TextEncoder,
  TextDecoder,
  performance,
  navigator: { deviceMemory: 4, hardwareConcurrency: 4 },
  setTimeout,
  clearTimeout
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(JS, 'kdf-ladder.js'), 'utf8'), sandbox, { filename: 'kdf-ladder.js' });
vm.runInContext(fs.readFileSync(path.join(JS, 'crypto.js'), 'utf8'), sandbox, { filename: 'crypto.js' });
vm.runInContext('globalThis.__cm = CryptoManager;', sandbox);
const CryptoManager = sandbox.__cm;
const Ladder = sandbox.window.PassAuraKdfLadder;

// ---- deterministic stand-in for Argon2id, and the real HKDF -------------------------------
const enc = new TextEncoder();
function fakeArgon2(password, salt, params) {
  const material = JSON.stringify({
    pw: Array.from(password),
    salt: Array.from(salt),
    t: params.time, m: params.mem, p: params.parallelism, l: params.hashLen, ty: params.type
  });
  // 32 bytes, deterministic, different for every parameter set (that is the whole point here).
  const out = new Uint8Array(32);
  let h = 2166136261;
  for (let i = 0; i < material.length; i++) { h ^= material.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  for (let i = 0; i < 32; i++) { out[i] = (h >>> ((i % 4) * 8)) & 0xff; h = Math.imul(h ^ (i + 1), 2654435761) >>> 0; }
  return out;
}
async function deriveSubKeys(payload) {
  const km = await webcrypto.subtle.importKey('raw', new Uint8Array(payload.masterKey), 'HKDF', false, ['deriveKey']);
  const encKey = await webcrypto.subtle.deriveKey(
    { name: 'HKDF', salt: new Uint8Array(payload.hkdfSalt), info: enc.encode('encryption-key'), hash: 'SHA-256' },
    km, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const macKey = await webcrypto.subtle.deriveKey(
    { name: 'HKDF', salt: new Uint8Array(payload.hkdfSalt), info: enc.encode('mac-key'), hash: 'SHA-256' },
    km, { name: 'HMAC', hash: 'SHA-256' }, true, ['sign', 'verify']);
  return {
    encryptionKey: Array.from(new Uint8Array(await webcrypto.subtle.exportKey('raw', encKey))),
    macKey: Array.from(new Uint8Array(await webcrypto.subtle.exportKey('raw', macKey)))
  };
}
const derived = [];
CryptoManager.sendToWorker = async function (action, payload) {
  if (action === 'deriveKey') {
    derived.push(payload.params);
    return Array.from(fakeArgon2(payload.password, payload.salt, payload.params));
  }
  if (action === 'deriveSubKeys') return deriveSubKeys(payload);
  throw new Error('unexpected worker action in this test: ' + action);
};

// ---- build an auth record exactly the way setupVault() does ------------------------------
async function buildRecord(password, params, opts) {
  opts = opts || {};
  const hkdfSalt = webcrypto.getRandomValues(new Uint8Array(32));
  const authSalt = webcrypto.getRandomValues(new Uint8Array(16));
  const master = fakeArgon2(Array.from(enc.encode(password)), authSalt, params);
  const keys = await deriveSubKeys({ masterKey: master, hkdfSalt });
  const key = await webcrypto.subtle.importKey('raw', new Uint8Array(keys.encryptionKey), { name: 'AES-GCM' }, false, ['encrypt']);
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const aad = enc.encode('PA|v3.13|auth');
  const data = new Uint8Array(await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, enc.encode('AUTH_PROOF_V1')));
  const record = {
    authSalt: Array.from(authSalt),
    hkdfSalt: Array.from(hkdfSalt),
    proof: { iv: Array.from(iv), data: Array.from(data), aad: 'PA|v3.13|auth' }
  };
  if (opts.recordKdf !== false) record.kdf = params;
  return record;
}

const P_HIGH = { time: 3, mem: 262144, parallelism: 4, hashLen: 32, type: 2 };
const P_LOW = { time: 3, mem: 65536, parallelism: 2, hashLen: 32, type: 2 };
const P_BASE = { time: 3, mem: 65536, parallelism: 1, hashLen: 32, type: 2 };
const P_REDUCED = { time: 3, mem: 20736, parallelism: 1, hashLen: 32, type: 2 };
const P_FLOOR = { time: 3, mem: 19456, parallelism: 2, hashLen: 32, type: 2 };

async function main() {
  // ---- the pure rule ---------------------------------------------------------------------
  check('the module is loaded and wired into the page', !!Ladder && !!Ladder.candidates);
  check('a recorded kdf is the only candidate (no silent fallback)',
    (() => { const c = Ladder.candidates({ kdf: P_BASE }); return c.length === 1 && c[0].legacy === false && c[0].params.mem === 65536; })());
  const legacy = Ladder.candidates({});
  check('a legacy record gets the whole known list', legacy.length >= 8);
  check('every legacy candidate is marked for migration', legacy.every(c => c.legacy === true));
  check('the list carries the large-device set', legacy.some(c => c.params.mem === 262144 && c.params.parallelism === 4));
  check('the list carries the small-device set', legacy.some(c => c.params.mem === 65536 && c.params.parallelism === 2));
  check('the list carries the reduce-memory steps', legacy.some(c => c.params.mem === 49152) && legacy.some(c => c.params.mem === 20736));
  check('the list has no duplicates',
    new Set(legacy.map(c => Ladder.key(c.params))).size === legacy.length);
  check('the baseline set comes first', legacy[0].params.mem === 65536 && legacy[0].params.parallelism === 1);

  // ---- the unlock path ------------------------------------------------------------------
  const cases = [
    ['recorded kdf (normal vault)', P_BASE, true],
    ['legacy vault from a large phone (256 MiB, p=4)', P_HIGH, false],
    ['legacy vault from a small phone (64 MiB, p=2)', P_LOW, false],
    ['legacy vault from the reduce-memory loop', P_REDUCED, false],
    ['legacy vault at the adaptive floor (19 MiB, p=2)', P_FLOOR, false]
  ];
  for (const [name, params, recordKdf] of cases) {
    derived.length = 0;
    const record = await buildRecord('correct horse battery staple', params, { recordKdf });
    const keys = await CryptoManager.verifyPassword('correct horse battery staple', record);
    check('opens: ' + name, !!keys && !!keys.encryptionKey && keys.encryptionKey.length === 32);
    if (!recordKdf) {
      check('  ...and records the parameters it matched',
        !!keys && !!keys.migratedKdf && keys.migratedKdf.mem === params.mem
        && keys.migratedKdf.parallelism === params.parallelism, JSON.stringify(keys && keys.migratedKdf));
      check('  ...and writes the kdf back onto the record', record.kdf && record.kdf.mem === params.mem);
    } else {
      check('  ...and tries exactly one parameter set', derived.length === 1, String(derived.length));
    }
  }

  // ---- negatives ------------------------------------------------------------------------
  {
    const record = await buildRecord('correct horse battery staple', P_HIGH, { recordKdf: false });
    const keys = await CryptoManager.verifyPassword('wrong password entirely', record);
    check('a wrong password still fails', keys === null);
  }
  {
    // A parameter set this app never wrote must not be accepted: the ladder is a list, not a search.
    const stranger = { time: 3, mem: 1024, parallelism: 1, hashLen: 32, type: 2 };
    const record = await buildRecord('correct horse battery staple', stranger, { recordKdf: false });
    const keys = await CryptoManager.verifyPassword('correct horse battery staple', record);
    check('an unknown parameter set is not accepted', keys === null);
  }
  {
    // A recorded kdf that does not match the proof must fail rather than fall back to the ladder.
    const record = await buildRecord('correct horse battery staple', P_HIGH, { recordKdf: false });
    record.kdf = P_BASE;
    const keys = await CryptoManager.verifyPassword('correct horse battery staple', record);
    check('a mismatched recorded kdf does not fall back', keys === null);
  }

  console.log('\n' + checks + ' checks, ' + failures + ' failure(s)');
  process.exit(failures ? 1 : 0);
}

main().catch(e => { console.error('harness error:', e); process.exit(2); });
