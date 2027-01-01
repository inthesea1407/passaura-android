/**
 * Which Argon2id parameters to try when a vault's auth record has no recorded `kdf`.
 *
 * Why this file exists (review finding H2): a vault created before the parameters were recorded can
 * only be opened with the exact parameters it was created with. The old code guessed one set from the
 * current device (`getAdaptiveArgon2Params`) and then tried a list of memory sizes that all used
 * parallelism 1. So a vault made on a phone with 8 GB of RAM (256 MiB, p=4) and restored onto a
 * smaller phone could never be opened, and a vault made on a small phone (64 MiB, p=2) had the same
 * problem in the other direction. The user was told "wrong password" while the data sat there intact.
 *
 * The list below is every parameter set this app has ever written for a new vault, in the order most
 * likely to match. It is a closed list on purpose: trying arbitrary values would turn unlocking into a
 * brute-force search, and a wrong guess costs a full derivation.
 *
 * Kept in a readable file (not in the minified build) so the rule can be tested on node without a
 * phone: see web_src/test/kdf-ladder.mjs.
 */
(function () {
  'use strict';

  /** Every set setupVault()/getAdaptiveArgon2Params() has produced, most likely first. */
  var KNOWN = [
    // 3.12 baseline (kdfConstants: 64 MiB, t=3, p=1)
    { time: 3, mem: 65536, parallelism: 1, hashLen: 32, type: 2 },
    // adaptive on a small device (navigator.deviceMemory < 8 or < 8 cores): same memory, p=2
    { time: 3, mem: 65536, parallelism: 2, hashLen: 32, type: 2 },
    // adaptive floor on a small device
    { time: 3, mem: 19456, parallelism: 2, hashLen: 32, type: 2 },
    // the reduce-memory-until-fast loop in setupVault: 65536 * 0.75 repeatedly, down to the RFC floor
    { time: 3, mem: 49152, parallelism: 1, hashLen: 32, type: 2 },
    { time: 3, mem: 36864, parallelism: 1, hashLen: 32, type: 2 },
    { time: 3, mem: 27648, parallelism: 1, hashLen: 32, type: 2 },
    { time: 3, mem: 20736, parallelism: 1, hashLen: 32, type: 2 },
    { time: 3, mem: 19456, parallelism: 1, hashLen: 32, type: 2 },
    // adaptive on a large device: 256 MiB, p=4
    { time: 3, mem: 262144, parallelism: 4, hashLen: 32, type: 2 }
  ];

  function normalize(p) {
    if (!p) return null;
    var time = Number(p.time), mem = Number(p.mem), parallelism = Number(p.parallelism);
    if (!(time > 0) || !(mem > 0) || !(parallelism > 0)) return null;
    return {
      time: time,
      mem: mem,
      parallelism: parallelism,
      hashLen: Number(p.hashLen) > 0 ? Number(p.hashLen) : 32,
      type: p.type === undefined || p.type === null ? 2 : Number(p.type)
    };
  }

  function key(p) {
    return [p.time, p.mem, p.parallelism, p.hashLen, p.type].join(':');
  }

  /**
   * Candidates for one unlock attempt, as [{ params, legacy }].
   *  - a recorded `kdf` is authoritative: it is the only candidate (no silent fallback, because a
   *    fallback would let a tampered record unlock with weaker parameters);
   *  - without one, the whole known list, marked legacy so the match is recorded for next time.
   */
  function candidates(storedRecord) {
    var recorded = normalize(storedRecord && storedRecord.kdf);
    if (recorded) return [{ params: recorded, legacy: false }];
    var out = [], seen = {}, i;
    for (i = 0; i < KNOWN.length; i++) {
      var p = normalize(KNOWN[i]);
      if (!p) continue;
      var k = key(p);
      if (seen[k]) continue;
      seen[k] = 1;
      out.push({ params: p, legacy: true });
    }
    return out;
  }

  var api = { KNOWN: KNOWN, candidates: candidates, normalize: normalize, key: key };

  if (typeof window !== 'undefined') window.PassAuraKdfLadder = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
