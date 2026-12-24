/**
 * PassAura 3.13 — Vault Header & Envelope Specification
 *
 * Binary Layout (Big-Endian):
 *   magic      5 bytes  "PAVLT" (0x50, 0x41, 0x56, 0x4C, 0x54)
 *   version    1 byte   0x01
 *   kdf m      4 bytes  Memory in KiB (u32)
 *   kdf t      1 byte   Iterations (u8)
 *   kdf p      1 byte   Parallelism (u8)
 *   salt      16 bytes  CSPRNG random salt
 *   nonce     12 bytes  CSPRNG 96-bit random nonce
 *   tag       16 bytes  AES-GCM authentication tag
 *   ctLen      4 bytes  Ciphertext length in bytes (u32)
 *   ct        ...       Ciphertext bytes
 *
 * Header length before ct = 60 bytes.
 */

(function (global) {
  'use strict';

  const MAGIC = 'PAVLT';
  const MAGIC_BYTES = new Uint8Array([0x50, 0x41, 0x56, 0x4c, 0x54]);
  const VERSION = 0x01;
  const HEADER_LEN = 60;

  function isUint8Array(val) {
    return val instanceof Uint8Array || Object.prototype.toString.call(val) === '[object Uint8Array]';
  }

  function bytesToHex(bytes) {
    let hex = '';
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      hex += (b < 16 ? '0' : '') + b.toString(16);
    }
    return hex;
  }

  function arraysEqual(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  /**
   * Generates a 96-bit (12 bytes) cryptographically secure random nonce.
   * Never derived, never a counter, never Math.random.
   */
  function generateNonce() {
    const cryptoObj = (typeof crypto !== 'undefined' && crypto && typeof crypto.getRandomValues === 'function')
      ? crypto
      : (typeof window !== 'undefined' && window.crypto && typeof window.crypto.getRandomValues === 'function')
        ? window.crypto
        : (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function')
          ? globalThis.crypto
          : null;

    if (!cryptoObj) {
      throw new Error('CSPRNG unavailable: crypto.getRandomValues required');
    }

    const nonce = new Uint8Array(12);
    cryptoObj.getRandomValues(nonce);
    return nonce;
  }

  /**
   * Builds the 60-byte binary header.
   */
  function buildHeader({ kdf, salt, nonce, tag, ctLen }) {
    if (!kdf || typeof kdf.m !== 'number' || typeof kdf.t !== 'number' || typeof kdf.p !== 'number') {
      throw new Error('invalid kdf parameters');
    }
    if (!salt || !isUint8Array(salt) || salt.length !== 16) {
      throw new Error('invalid salt: expected Uint8Array(16)');
    }
    if (!nonce || !isUint8Array(nonce) || nonce.length !== 12) {
      throw new Error('invalid nonce: expected Uint8Array(12)');
    }
    if (!tag || !isUint8Array(tag) || tag.length !== 16) {
      throw new Error('invalid tag: expected Uint8Array(16)');
    }
    if (typeof ctLen !== 'number' || !Number.isInteger(ctLen) || ctLen < 0 || ctLen > 0xffffffff) {
      throw new Error('invalid ctLen: expected u32 integer');
    }

    const header = new Uint8Array(HEADER_LEN);
    // magic (5 bytes)
    header.set(MAGIC_BYTES, 0);

    // version (1 byte)
    header[5] = VERSION;

    const view = new DataView(header.buffer, header.byteOffset, header.byteLength);

    // KDF params (Big-Endian)
    view.setUint32(6, kdf.m, false);
    view.setUint8(10, kdf.t);
    view.setUint8(11, kdf.p);

    // salt (16 bytes)
    header.set(salt, 12);

    // nonce (12 bytes)
    header.set(nonce, 28);

    // tag (16 bytes)
    header.set(tag, 40);

    // ctLen (4 bytes, Big-Endian)
    view.setUint32(56, ctLen, false);

    return header;
  }

  /**
   * Parses and strictly validates a header buffer.
   */
  function parseHeader(bytes) {
    if (!bytes || !isUint8Array(bytes)) {
      throw new Error('header must be a Uint8Array');
    }
    if (bytes.length < HEADER_LEN) {
      throw new Error('header too short: expected ' + HEADER_LEN + ' bytes, got ' + bytes.length);
    }
    if (bytes.length > HEADER_LEN) {
      throw new Error('header too long: expected ' + HEADER_LEN + ' bytes, got ' + bytes.length);
    }

    // Verify magic "PAVLT"
    for (let i = 0; i < 5; i++) {
      if (bytes[i] !== MAGIC_BYTES[i]) {
        throw new Error('bad magic');
      }
    }

    // Verify version
    const version = bytes[5];
    if (version !== VERSION) {
      throw new Error('unsupported version: 0x' + (version < 16 ? '0' : '') + version.toString(16));
    }

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const m = view.getUint32(6, false);
    const t = view.getUint8(10);
    const p = view.getUint8(11);

    const salt = bytes.slice(12, 28);
    const nonce = bytes.slice(28, 40);
    const tag = bytes.slice(40, 56);
    const ctLen = view.getUint32(56, false);

    return {
      version,
      kdf: { m, t, p },
      salt,
      nonce,
      tag,
      ctLen
    };
  }

  /**
   * Builds an envelope: generates fresh nonce, builds header, attaches ciphertext.
   */
  function buildEnvelope({ kdf, salt, ct, tag }) {
    if (!ct || !isUint8Array(ct)) {
      throw new Error('ct must be a Uint8Array');
    }

    const nonce = generateNonce();
    const header = buildHeader({
      kdf,
      salt,
      nonce,
      tag,
      ctLen: ct.length
    });

    const envelope = new Uint8Array(HEADER_LEN + ct.length);
    envelope.set(header, 0);
    envelope.set(ct, HEADER_LEN);
    return envelope;
  }

  /**
   * Parses an envelope buffer into { header, ct }.
   */
  function parseEnvelope(bytes) {
    if (!bytes || !isUint8Array(bytes)) {
      throw new Error('envelope must be a Uint8Array');
    }
    if (bytes.length < HEADER_LEN) {
      throw new Error('envelope too short: expected at least ' + HEADER_LEN + ' bytes, got ' + bytes.length);
    }

    const headerBytes = bytes.subarray(0, HEADER_LEN);
    const header = parseHeader(headerBytes);

    const expectedTotal = HEADER_LEN + header.ctLen;
    if (bytes.length < expectedTotal) {
      throw new Error('envelope truncated: expected ' + expectedTotal + ' bytes, got ' + bytes.length);
    }
    if (bytes.length > expectedTotal) {
      throw new Error('envelope has trailing bytes: expected ' + expectedTotal + ' bytes, got ' + bytes.length);
    }

    const ct = bytes.slice(HEADER_LEN, expectedTotal);
    return { header, ct };
  }

  /**
   * Asserts nonce freshness across seen invocations.
   * Throws Error('nonce reuse') if already present in seenSet.
   */
  function assertNonceFresh(nonce, seenSet) {
    if (!nonce || !isUint8Array(nonce) || nonce.length !== 12) {
      throw new Error('invalid nonce: expected Uint8Array(12)');
    }
    if (!seenSet || typeof seenSet.has !== 'function' || typeof seenSet.add !== 'function') {
      throw new TypeError('seenSet must be a Set');
    }

    const hex = bytesToHex(nonce);
    if (seenSet.has(hex)) {
      throw new Error('nonce reuse');
    }
    seenSet.add(hex);
    return true;
  }

  /**
   * Runs internal self-tests and returns { passed, failed, details }.
   */
  function runSelfTests() {
    let passed = 0;
    let failed = 0;
    const details = {
      unique: 0,
      tests: []
    };

    function record(name, ok, err) {
      if (ok) {
        passed++;
        details.tests.push({ name, status: 'PASS' });
      } else {
        failed++;
        details.tests.push({ name, status: 'FAIL', error: err ? String(err.message || err) : 'assertion failed' });
      }
    }

    // 1. 1000 generateNonce() calls -> 1000 unique nonces
    try {
      const nonces = new Set();
      for (let i = 0; i < 1000; i++) {
        const n = generateNonce();
        if (n.length !== 12) {
          throw new Error('nonce length must be 12');
        }
        nonces.add(bytesToHex(n));
      }
      details.unique = nonces.size;
      record('1000 generateNonce() calls produce 1000 unique values', nonces.size === 1000);
    } catch (e) {
      record('1000 generateNonce() calls produce 1000 unique values', false, e);
    }

    // 2. assertNonceFresh rejects reused nonce
    try {
      const seen = new Set();
      const n1 = generateNonce();
      assertNonceFresh(n1, seen);

      let threwReuse = false;
      try {
        assertNonceFresh(n1, seen);
      } catch (e) {
        if (e.message === 'nonce reuse') {
          threwReuse = true;
        }
      }
      record('assertNonceFresh throws on nonce reuse', threwReuse);
    } catch (e) {
      record('assertNonceFresh throws on nonce reuse', false, e);
    }

    // 3. buildEnvelope -> parseEnvelope roundtrip preserves fields
    try {
      const kdf = { m: 65536, t: 3, p: 1 };
      const salt = new Uint8Array(16);
      for (let i = 0; i < 16; i++) salt[i] = i * 7 + 3;
      const tag = new Uint8Array(16);
      for (let i = 0; i < 16; i++) tag[i] = 0xee;
      const ct = new Uint8Array(48);
      for (let i = 0; i < 48; i++) ct[i] = i ^ 0x3c;

      const envelope = buildEnvelope({ kdf, salt, ct, tag });
      const parsed = parseEnvelope(envelope);

      const ok =
        parsed.header.version === VERSION &&
        parsed.header.kdf.m === kdf.m &&
        parsed.header.kdf.t === kdf.t &&
        parsed.header.kdf.p === kdf.p &&
        arraysEqual(parsed.header.salt, salt) &&
        parsed.header.nonce.length === 12 &&
        arraysEqual(parsed.header.tag, tag) &&
        parsed.header.ctLen === ct.length &&
        arraysEqual(parsed.ct, ct);

      record('buildEnvelope -> parseEnvelope roundtrip preserves ct and header fields', ok);
    } catch (e) {
      record('buildEnvelope -> parseEnvelope roundtrip preserves ct and header fields', false, e);
    }

    // 4. Bad magic throws 'bad magic'
    try {
      const kdf = { m: 65536, t: 3, p: 1 };
      const salt = new Uint8Array(16);
      const nonce = new Uint8Array(12);
      const tag = new Uint8Array(16);
      const h = buildHeader({ kdf, salt, nonce, tag, ctLen: 0 });
      h[0] = 0x58; // corrupt 'P' to 'X'

      let threwBadMagic = false;
      try {
        parseHeader(h);
      } catch (e) {
        if (e.message === 'bad magic') {
          threwBadMagic = true;
        }
      }
      record("altered magic throws 'bad magic'", threwBadMagic);
    } catch (e) {
      record("altered magic throws 'bad magic'", false, e);
    }

    // 5. Version 0x02 throws
    try {
      const kdf = { m: 65536, t: 3, p: 1 };
      const salt = new Uint8Array(16);
      const nonce = new Uint8Array(12);
      const tag = new Uint8Array(16);
      const h = buildHeader({ kdf, salt, nonce, tag, ctLen: 0 });
      h[5] = 0x02;

      let threwBadVer = false;
      try {
        parseHeader(h);
      } catch (e) {
        threwBadVer = true;
      }
      record('version 0x02 throws', threwBadVer);
    } catch (e) {
      record('version 0x02 throws', false, e);
    }

    // 6. 20-byte array throws
    try {
      const shortBytes = new Uint8Array(20);
      let threwShort = false;
      try {
        parseHeader(shortBytes);
      } catch (e) {
        threwShort = true;
      }
      record('20-byte short buffer throws', threwShort);
    } catch (e) {
      record('20-byte short buffer throws', false, e);
    }

    return { passed, failed, details };
  }

  const VaultHeader = {
    MAGIC,
    VERSION,
    HEADER_LEN,
    generateNonce,
    buildHeader,
    parseHeader,
    buildEnvelope,
    parseEnvelope,
    assertNonceFresh,
    runSelfTests
  };

  if (typeof globalThis !== 'undefined') {
    globalThis.VaultHeader = VaultHeader;
  }
  if (typeof window !== 'undefined') {
    window.VaultHeader = VaultHeader;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);