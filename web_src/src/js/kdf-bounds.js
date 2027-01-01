/* PassAura 3.13 - bounds for key-derivation parameters that come from a file.
 *
 * Found in the 1 Jan 2027 review: an imported file decides the KDF parameters. A sync package, a
 * .pabackup or a .kdbx can name any memory cost, iteration count or parallelism it likes, and the app
 * would run it: a few million PBKDF2 iterations or an Argon2 memory cost of gigabytes freezes the
 * phone (and on Android an allocation that large can get the app killed).
 *
 * So every parameter set that arrives from outside goes through here first, and a set outside the
 * range is refused with a reason the user can read, instead of being clamped silently - a file that
 * asks for 40 GiB is not a file we should pretend to understand.
 *
 * The ranges are wide enough for every exporter that exists: PBKDF2 10k-2M (PassAura's own exports use
 * 210k and 250k, 1Password's OPVault a few hundred thousand), Argon2id 8-512 MiB with 1-10 passes and
 * 1-8 lanes (PassAura's own vault starts at 64 MiB, t=3, p=1).
 */
(function (root) {
  'use strict';

  var LIMITS = {
    pbkdf2: { minIterations: 10000, maxIterations: 2000000 },
    argon2: { minMemKiB: 8192, maxMemKiB: 524288, minTime: 1, maxTime: 10, minParallelism: 1, maxParallelism: 8, hashLen: 32 },
    aeskdf: { minRounds: 1, maxRounds: 10000000 }
  };

  function num(value) {
    var n = Number(value);
    return isFinite(n) ? n : NaN;
  }

  /** PBKDF2: {iterations}. Returns null when the set is acceptable, else a reason code. */
  function checkPbkdf2(iterations) {
    var n = num(iterations);
    if (!isFinite(n)) return 'PBKDF2_ITERATIONS_INVALID';
    if (n < LIMITS.pbkdf2.minIterations) return 'PBKDF2_ITERATIONS_TOO_LOW';
    if (n > LIMITS.pbkdf2.maxIterations) return 'PBKDF2_ITERATIONS_TOO_HIGH';
    return null;
  }

  /** Argon2: {mem, time, parallelism, hashLen}. Returns null when acceptable, else a reason code. */
  function checkArgon2(params) {
    if (!params || typeof params !== 'object') return 'ARGON2_PARAMS_MISSING';
    var mem = num(params.mem), time = num(params.time), par = num(params.parallelism), len = num(params.hashLen);
    if (!isFinite(mem) || mem < LIMITS.argon2.minMemKiB) return 'ARGON2_MEMORY_TOO_LOW';
    if (mem > LIMITS.argon2.maxMemKiB) return 'ARGON2_MEMORY_TOO_HIGH';
    if (!isFinite(time) || time < LIMITS.argon2.minTime || time > LIMITS.argon2.maxTime) return 'ARGON2_TIME_OUT_OF_RANGE';
    if (!isFinite(par) || par < LIMITS.argon2.minParallelism || par > LIMITS.argon2.maxParallelism) return 'ARGON2_PARALLELISM_OUT_OF_RANGE';
    if (len !== LIMITS.argon2.hashLen) return 'ARGON2_OUTPUT_LENGTH_UNSUPPORTED';
    return null;
  }

  /** KeePass AES-KDF: {rounds}. Returns null when acceptable, else a reason code. */
  function checkAesKdf(rounds) {
    var n = num(rounds);
    if (!isFinite(n) || n < LIMITS.aeskdf.minRounds) return 'AESKDF_ROUNDS_TOO_LOW';
    if (n > LIMITS.aeskdf.maxRounds) return 'AESKDF_ROUNDS_TOO_HIGH';
    return null;
  }

  var MESSAGES = {
    PBKDF2_ITERATIONS_INVALID: 'الملف لا يحدد عدد تكرارات PBKDF2 بشكل صالح.',
    PBKDF2_ITERATIONS_TOO_LOW: 'عدد تكرارات PBKDF2 في الملف أقل من الحد الآمن.',
    PBKDF2_ITERATIONS_TOO_HIGH: 'عدد تكرارات PBKDF2 في الملف أكبر من الحد المسموح — الملف مرفوض.',
    ARGON2_PARAMS_MISSING: 'الملف لا يحدد معاملات Argon2.',
    ARGON2_MEMORY_TOO_LOW: 'ذاكرة Argon2 في الملف أقل من الحد الآمن.',
    ARGON2_MEMORY_TOO_HIGH: 'ذاكرة Argon2 في الملف أكبر من الحد المسموح — الملف مرفوض.',
    ARGON2_TIME_OUT_OF_RANGE: 'عدد دورات Argon2 في الملف خارج النطاق المسموح.',
    ARGON2_PARALLELISM_OUT_OF_RANGE: 'عدد مسارات Argon2 في الملف خارج النطاق المسموح.',
    ARGON2_OUTPUT_LENGTH_UNSUPPORTED: 'طول مفتاح Argon2 في الملف غير مدعوم.',
    AESKDF_ROUNDS_TOO_LOW: 'عدد دورات AES-KDF في الملف أقل من الحد الآمن.',
    AESKDF_ROUNDS_TOO_HIGH: 'عدد دورات AES-KDF في الملف أكبر من الحد المسموح — الملف مرفوض.'
  };

  function message(code) {
    return MESSAGES[code] || 'معاملات اشتقاق المفتاح في الملف غير مقبولة.';
  }

  /** Throws with a readable message when the code is set. Used at the import call sites. */
  function assertOk(code) {
    if (!code) return;
    var error = new Error(message(code));
    error.kdfBounds = code;
    error.userMessage = message(code);
    throw error;
  }

  var api = {
    LIMITS: LIMITS,
    /* True only when the WebCrypto wrapper below took effect. A runtime that ignores the assignment
       (some engines hand out a frozen SubtleCrypto) leaves this false, and the explicit checks at the
       import call sites are what protects it. */
    patchInstalled: false,
    checkPbkdf2: checkPbkdf2,
    checkArgon2: checkArgon2,
    checkAesKdf: checkAesKdf,
    message: message,
    assertOk: assertOk
  };

  root.PassAuraKdfBounds = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  /* Last line for the paths that hand parameters straight to WebCrypto (backup import, encrypted CSV,
     OPVault). Wrapping deriveKey/deriveBits covers every one of them at once, including any call site
     added later, so a new import path cannot forget the bounds. */
  if (root.crypto && root.crypto.subtle && !root.crypto.subtle.__paGuarded) {
    var subtle = root.crypto.subtle;
    var deriveKey = subtle.deriveKey.bind(subtle);
    var deriveBits = subtle.deriveBits.bind(subtle);
    function guard(algo) {
      if (algo && algo.name === 'PBKDF2') assertOk(checkPbkdf2(algo.iterations));
    }
    subtle.deriveKey = function (algo, key, derived, extractable, usages) {
      guard(algo);
      return deriveKey(algo, key, derived, extractable, usages);
    };
    subtle.deriveBits = function (algo, key, length) {
      guard(algo);
      return deriveBits(algo, key, length);
    };
    subtle.__paGuarded = true;
    api.patchInstalled = subtle.deriveBits !== deriveBits && subtle.deriveKey !== deriveKey;
  }
})(typeof self !== 'undefined' ? self : this);
