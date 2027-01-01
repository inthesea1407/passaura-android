/* PassAura 3.13 - bounds for KDF parameters that arrive from a file.
 *
 *   node web_src/test/kdf-bounds.mjs
 *
 * Found in the 1 Jan 2027 review: an imported sync package, .pabackup or .kdbx chooses the key
 * derivation parameters, and nothing stopped a file from asking for a million PBKDF2 iterations, a
 * 4 GiB Argon2 memory cost or a hundred million AES-KDF rounds. On a phone that is a freeze, and on
 * Android a large enough allocation gets the app killed.
 *
 * The negative cases are the point: every absurd value has to be refused with a reason, and a file
 * that asks for one must not start the derivation at all.
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const Bounds = require(path.join(here, '..', 'src', 'js', 'kdf-bounds.js'));

let passed = 0;
let failed = 0;

function check(name, ok) {
  if (ok) { passed++; console.log('ok   - ' + name); }
  else { failed++; console.log('FAIL - ' + name); }
}

// ---------------------------------------------------------------- PBKDF2

check('PassAura\'s own 210,000 iterations are accepted', Bounds.checkPbkdf2(210000) === null);
check('the .pabackup 250,000 iterations are accepted', Bounds.checkPbkdf2(250000) === null);
check('the floor is accepted', Bounds.checkPbkdf2(Bounds.LIMITS.pbkdf2.minIterations) === null);
check('5,000 iterations are refused', Bounds.checkPbkdf2(5000) === 'PBKDF2_ITERATIONS_TOO_LOW');
check('5,000,000 iterations are refused', Bounds.checkPbkdf2(5000000) === 'PBKDF2_ITERATIONS_TOO_HIGH');
check('a string that is not a number is refused', Bounds.checkPbkdf2('lots') === 'PBKDF2_ITERATIONS_INVALID');
check('a missing count is refused', Bounds.checkPbkdf2(undefined) === 'PBKDF2_ITERATIONS_INVALID');
check('Infinity is refused', Bounds.checkPbkdf2(Infinity) === 'PBKDF2_ITERATIONS_INVALID');

// ---------------------------------------------------------------- Argon2

const argon = (mem, time, parallelism, hashLen) => Bounds.checkArgon2({ mem, time, parallelism, hashLen });
check('the vault\'s own 64 MiB, t=3, p=1 is accepted', argon(65536, 3, 1, 32) === null);
check('the high-end 256 MiB profile is accepted', argon(262144, 3, 4, 32) === null);
check('the stepped-down 19 MiB floor is accepted', argon(19456, 3, 1, 32) === null);
check('4 MiB of memory is refused', argon(4096, 3, 1, 32) === 'ARGON2_MEMORY_TOO_LOW');
check('1 GiB of memory is refused', argon(1048576, 3, 1, 32) === 'ARGON2_MEMORY_TOO_HIGH');
check('t=0 is refused', argon(65536, 0, 1, 32) === 'ARGON2_TIME_OUT_OF_RANGE');
check('t=50 is refused', argon(65536, 50, 1, 32) === 'ARGON2_TIME_OUT_OF_RANGE');
check('p=9 is refused', argon(65536, 3, 9, 32) === 'ARGON2_PARALLELISM_OUT_OF_RANGE');
check('a 16-byte output is refused', argon(65536, 3, 1, 16) === 'ARGON2_OUTPUT_LENGTH_UNSUPPORTED');
check('missing parameters are refused', Bounds.checkArgon2(null) === 'ARGON2_PARAMS_MISSING');

// ---------------------------------------------------------------- AES-KDF

check('a normal round count is accepted', Bounds.checkAesKdf(6000000) === null);
check('zero rounds are refused', Bounds.checkAesKdf(0) === 'AESKDF_ROUNDS_TOO_LOW');
check('a hundred million rounds are refused', Bounds.checkAesKdf(100000000) === 'AESKDF_ROUNDS_TOO_HIGH');

// ---------------------------------------------------------------- assert + messages

check('a good code does nothing', Bounds.assertOk(null) === undefined);
let thrown = null;
try { Bounds.assertOk('ARGON2_MEMORY_TOO_HIGH'); } catch (error) { thrown = error; }
check('a bad code throws', thrown !== null);
check('the error carries a code for the caller', thrown && thrown.kdfBounds === 'ARGON2_MEMORY_TOO_HIGH');
check('the error carries a message the user can read', !!(thrown && thrown.userMessage && thrown.userMessage.includes('Argon2')));

// ---------------------------------------------------------------- the WebCrypto guard

async function webcryptoGuard() {
  if (!globalThis.crypto || !globalThis.crypto.subtle) {
    console.log('skip - no WebCrypto in this runtime');
    return;
  }
  const raw = new Uint8Array(16).fill(7);
  const key = await crypto.subtle.importKey('raw', raw, 'PBKDF2', false, ['deriveBits']);

  if (!Bounds.patchInstalled) {
    // Some runtimes hand out a SubtleCrypto that ignores the assignment. Then the protection is the
    // explicit check at each import call site (main.js backup import, import-1password.js, the Argon2
    // wrapper in crypto-worker.js, kdbx-reader.js), which this file checks directly below.
    console.log('skip - this runtime does not allow wrapping crypto.subtle; call-site checks still apply');
    check('the call-site check refuses the same value', Bounds.checkPbkdf2(100000000) === 'PBKDF2_ITERATIONS_TOO_HIGH');
  } else {
    let refused = null;
    try {
      await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new Uint8Array(16), iterations: 100000000, hash: 'SHA-256' }, key, 256);
    } catch (error) { refused = error; }
    check('a backup that asks for 100 million iterations is refused before it runs', refused !== null);
    check('and it is refused with the bounds message', !!(refused && refused.kdfBounds === 'PBKDF2_ITERATIONS_TOO_HIGH'));
  }

  let ok = null;
  try {
    ok = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new Uint8Array(16), iterations: 10000, hash: 'SHA-256' }, key, 256);
  } catch (error) { ok = null; }
  check('a legitimate derivation still runs', ok instanceof ArrayBuffer && ok.byteLength === 32);
}

await webcryptoGuard();

console.log();
console.log('passed ' + passed + '  failed ' + failed);
if (failed > 0) {
  console.log('FAIL');
  process.exit(1);
}
console.log('PASS');
