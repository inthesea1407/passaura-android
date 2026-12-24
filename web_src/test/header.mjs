import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const headerJsPath = resolve(__dirname, '../src/js/vault-header.js');
const headerJsCode = readFileSync(headerJsPath, 'utf8');

// Isolate execution inside node:vm with exact browser-like globals
const sandbox = {
  crypto: webcrypto,
  TextEncoder,
  TextDecoder,
  Uint8Array,
  DataView,
  ArrayBuffer,
  console,
  window: {}
};
sandbox.globalThis = sandbox;
sandbox.window.crypto = webcrypto;

vm.createContext(sandbox);
vm.runInContext(headerJsCode, sandbox);

const VaultHeader = sandbox.VaultHeader || sandbox.window.VaultHeader;
if (!VaultHeader) {
  console.error('FAIL: VaultHeader object not exposed on globalThis / window');
  process.exit(1);
}

let totalPassed = 0;
let totalFailed = 0;

console.log('--- Running VaultHeader.runSelfTests() ---');
const selfTests = VaultHeader.runSelfTests();

for (const t of selfTests.details.tests) {
  if (t.status === 'PASS') {
    console.log(`[PASS] ${t.name}`);
    totalPassed++;
  } else {
    console.error(`[FAIL] ${t.name} -> ${t.error}`);
    totalFailed++;
  }
}

console.log(`\nSelf-tests result: unique nonces = ${selfTests.details.unique}/1000`);

// Extra independent test: 1000 buildEnvelope calls must yield 1000 distinct nonces
console.log('\n--- Running Independent Envelope Nonce Collision Test ---');
try {
  const kdf = { m: 65536, t: 3, p: 1 };
  const salt = new Uint8Array(16);
  const tag = new Uint8Array(16);
  const ct = new Uint8Array(32);
  const envelopeNonces = new Set();

  for (let i = 0; i < 1000; i++) {
    const env = VaultHeader.buildEnvelope({ kdf, salt, ct, tag });
    const parsed = VaultHeader.parseEnvelope(env);

    let hex = '';
    for (let j = 0; j < parsed.header.nonce.length; j++) {
      const b = parsed.header.nonce[j];
      hex += (b < 16 ? '0' : '') + b.toString(16);
    }
    envelopeNonces.add(hex);
  }

  if (envelopeNonces.size === 1000) {
    console.log('[PASS] 1000 buildEnvelope() invocations yielded 1000 distinct nonces');
    totalPassed++;
  } else {
    console.error(`[FAIL] Nonce collision detected: expected 1000 unique, got ${envelopeNonces.size}`);
    totalFailed++;
  }
} catch (err) {
  console.error(`[FAIL] Independent envelope test error: ${err.message}`);
  totalFailed++;
}

const total = totalPassed + totalFailed;
console.log(`\n========================================`);
console.log(`PASS ${totalPassed}/${total}`);
console.log(`========================================`);

if (totalFailed > 0 || selfTests.failed > 0) {
  process.exit(1);
}