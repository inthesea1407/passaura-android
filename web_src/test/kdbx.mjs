/**
 * PassAura 3.13 — KDBX 4.0 / 4.1 Integration Test Suite
 * Pure Node 20 ESM, no external npm packages.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');

// Create sandbox context with standard browser globals
const sandbox = {
    crypto: crypto.webcrypto,
    TextEncoder: TextEncoder,
    TextDecoder: TextDecoder,
    Uint8Array: Uint8Array,
    Uint32Array: Uint32Array,
    DataView: DataView,
    ArrayBuffer: ArrayBuffer,
    BigInt: BigInt,
    Number: Number,
    String: String,
    Map: Map,
    Math: Math,
    console: console,
    CompressionStream: globalThis.CompressionStream,
    DecompressionStream: globalThis.DecompressionStream,
    atob: (str) => Buffer.from(str, 'base64').toString('binary'),
    btoa: (str) => Buffer.from(str, 'binary').toString('base64'),
    WebAssembly: WebAssembly,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
sandbox.self = sandbox;

const context = vm.createContext(sandbox);

// 1. Load argon2 bundled library into VM context
const argon2Path = path.join(rootDir, 'web_src/src/libs/argon2-bundled.min.js');
if (fs.existsSync(argon2Path)) {
    const argon2Code = fs.readFileSync(argon2Path, 'utf-8');
    vm.runInContext(argon2Code, context);
}

// 2. Load ChaCha20 implementation
const chachaPath = path.join(rootDir, 'web_src/src/js/chacha20.js');
const chachaCode = fs.readFileSync(chachaPath, 'utf-8');
vm.runInContext(chachaCode, context);

// 3. Load KDBX Reader & Writer implementation
const readerPath = path.join(rootDir, 'web_src/src/js/kdbx-reader.js');
const readerCode = fs.readFileSync(readerPath, 'utf-8');
vm.runInContext(readerCode, context);

async function runTests() {
    let allPassed = true;

    // === Test 1: ChaCha20 Self Test and RFC 8439 §2.4.2 Vector ===
    try {
        const ChaCha = context.ChaCha20;
        const selfResult = ChaCha.selfTest();
        if (!selfResult.passed) {
            console.error('CHACHA20 FAIL: Self-test failed:', selfResult.failed);
            allPassed = false;
        } else {
            // Explicit RFC 8439 §2.4.2 test verification
            const key = new Uint8Array(32);
            for (let i = 0; i < 32; i++) key[i] = i;
            const nonce = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0x4a, 0, 0, 0, 0]);
            const counter = 1;
            const plaintext = new TextEncoder().encode(
                "Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it."
            );
            const expectedCiphertext = new Uint8Array([
                0x6e, 0x2e, 0x35, 0x9a, 0x25, 0x68, 0xf9, 0x80, 0x41, 0xba, 0x07, 0x28, 0xdd, 0x0d, 0x69, 0x81,
                0xe9, 0x7e, 0x7a, 0xec, 0x1d, 0x43, 0x60, 0xc2, 0x0a, 0x27, 0xaf, 0xcc, 0xfd, 0x9f, 0xae, 0x0b,
                0xf9, 0x1b, 0x65, 0xc5, 0x52, 0x47, 0x33, 0xab, 0x8f, 0x59, 0x3d, 0xab, 0xcd, 0x62, 0xb3, 0x57,
                0x16, 0x39, 0xd6, 0x24, 0xe6, 0x51, 0x52, 0xab, 0x8f, 0x53, 0x0c, 0x35, 0x9f, 0x08, 0x61, 0xd8,
                0x07, 0xca, 0x0d, 0xbf, 0x50, 0x0d, 0x6a, 0x61, 0x56, 0xa3, 0x8e, 0x08, 0x8a, 0x22, 0xb6, 0x5e,
                0x52, 0xbc, 0x51, 0x4d, 0x16, 0xcc, 0xf8, 0x06, 0x81, 0x8c, 0xe9, 0x1a, 0xb7, 0x79, 0x37, 0x36,
                0x5a, 0xf9, 0x0b, 0xbf, 0x74, 0xa3, 0x5b, 0xe6, 0xb4, 0x0b, 0x8e, 0xed, 0xf2, 0x78, 0x5e, 0x42,
                0x87, 0x4d
            ]);

            const ct = ChaCha.xor(key, counter, nonce, plaintext);
            let matches = ct.length === expectedCiphertext.length;
            for (let i = 0; i < expectedCiphertext.length && matches; i++) {
                if (ct[i] !== expectedCiphertext[i]) matches = false;
            }

            if (matches) {
                console.log('CHACHA20 PASS');
            } else {
                console.error('CHACHA20 FAIL: RFC 8439 §2.4.2 mismatch');
                allPassed = false;
            }
        }
    } catch (err) {
        console.error('CHACHA20 FAIL:', err.message);
        allPassed = false;
    }

    // === Test 2: Real KDBX 4.0 Argon2d File ===
    const fixturePath = path.join(rootDir, 'web_src/test/fixtures/sample_kdbx4.kdbx');
    if (!fs.existsSync(fixturePath)) {
        console.error(`KDBX FAIL: Fixture file not found: ${fixturePath}`);
        process.exit(1);
    }

    const fileBytes = new Uint8Array(fs.readFileSync(fixturePath));
    const password = 'PassAura-Test-2026';
    let fixtureResult = null;

    try {
        const result = await context.KdbxReader.read(fileBytes, password);
        fixtureResult = result;

        const expectedEntries = [
            { title: 'بنك مصر', password: 'B@nk-2026!' },
            { title: 'بريد جوجل', password: 'G00gle-Pass' },
            { title: 'شبكة المنزل', password: 'HomeNet#2026' }
        ];

        let entriesMatch = true;
        for (const exp of expectedEntries) {
            const found = result.entries.find(e => e.title === exp.title);
            if (!found) {
                console.error(`KDBX FAIL: Missing entry with title "${exp.title}"`);
                entriesMatch = false;
            } else if (found.password !== exp.password) {
                console.error(`KDBX FAIL: Entry "${exp.title}" password mismatch: expected "${exp.password}", got "${found.password}"`);
                entriesMatch = false;
            }
        }

        if (entriesMatch) {
            console.log('KDBX PASS');
        } else {
            console.error('KDBX FAIL: Entries verification failed');
            allPassed = false;
        }
    } catch (err) {
        console.error('KDBX FAIL:', err.message);
        allPassed = false;
    }

    // === Test 3: Corrupted / Truncated File Test ===
    try {
        const truncatedBytes = fileBytes.subarray(0, 100);
        let threwExpected = false;
        try {
            await context.KdbxReader.read(truncatedBytes, password);
        } catch (expectedErr) {
            threwExpected = true;
            const msg = expectedErr.message.toLowerCase();
            if (msg.includes('truncated') || msg.includes('hmac mismatch') || msg.includes('bad signature')) {
                console.log('CORRUPTED FILE TEST PASS (Expected error caught: ' + expectedErr.message + ')');
            } else {
                console.warn('CORRUPTED FILE TEST PASS (Error: ' + expectedErr.message + ')');
            }
        }

        if (!threwExpected) {
            console.error('CORRUPTED FILE TEST FAIL: Did not throw error on truncated file');
            allPassed = false;
        }
    } catch (err) {
        console.error('CORRUPTED FILE TEST FAIL:', err.message);
        allPassed = false;
    }

    // === Test 4: KDBX 4.0 Writer Tests (Round-trip, Re-write, Corrupted) ===
    try {
        if (!context.KdbxWriter || typeof context.KdbxWriter.write !== 'function') {
            throw new Error('KdbxWriter.write is not defined');
        }

        // 4.1 Round-trip: write(entries) -> read() -> exact 3 Arabic entries
        const writerEntries = [
            {
                title: 'الحساب البنكي',
                username: 'أحمد_محمد',
                password: 'كلمة_سر_قوية_123!@#',
                url: 'https://bank.example.com',
                notes: 'ملاحظة: حساب جاري & توفير',
                group: 'Root'
            },
            {
                title: 'البريد الإلكتروني',
                username: 'سارة.علي@example.com',
                password: 'باسوورد_عربي_2026$',
                url: 'https://mail.example.com',
                notes: 'بريد العمل',
                group: 'العمل'
            },
            {
                title: 'بوابة الخدمات',
                username: 'مستخدم_مصر',
                password: 'P@ss<عربي>&2026',
                url: 'https://services.example.eg',
                notes: '',
                group: ''
            }
        ];
        const writerPassword = 'كلمة-المرور-السرية-2026';
        const writtenBytes = await context.KdbxWriter.write(writerEntries, writerPassword, {
            iterations: 3,
            memoryKiB: 65536,
            parallelism: 2
        });

        if (!(writtenBytes instanceof Uint8Array) || writtenBytes.length === 0) {
            throw new Error('write() did not return a non-empty Uint8Array');
        }

        const roundTrip = await context.KdbxReader.read(writtenBytes, writerPassword);
        if (roundTrip.entries.length !== writerEntries.length) {
            throw new Error(`Round-trip entry count mismatch: expected ${writerEntries.length}, got ${roundTrip.entries.length}`);
        }
        for (const exp of writerEntries) {
            const found = roundTrip.entries.find(e => e.title === exp.title);
            if (!found) {
                throw new Error(`Round-trip missing entry "${exp.title}"`);
            }
            if (found.username !== exp.username) {
                throw new Error(`Round-trip username mismatch for "${exp.title}"`);
            }
            if (found.password !== exp.password) {
                throw new Error(`Round-trip password mismatch for "${exp.title}"`);
            }
            if (found.url !== exp.url || found.notes !== exp.notes) {
                throw new Error(`Round-trip url/notes mismatch for "${exp.title}"`);
            }
        }

        // 4.2 Re-write existing fixture: read(fixture) -> write() -> read() -> same entries
        const orig = fixtureResult || await context.KdbxReader.read(fileBytes, password);
        const rewrittenBytes = await context.KdbxWriter.write(orig.entries, password);
        const reread = await context.KdbxReader.read(rewrittenBytes, password);
        if (reread.entries.length !== orig.entries.length) {
            throw new Error(`Re-write entry count mismatch: expected ${orig.entries.length}, got ${reread.entries.length}`);
        }
        for (const exp of orig.entries) {
            const found = reread.entries.find(e => e.title === exp.title);
            if (!found) {
                throw new Error(`Re-write missing entry "${exp.title}"`);
            }
            if (found.username !== exp.username || found.password !== exp.password || found.url !== exp.url || found.notes !== exp.notes) {
                throw new Error(`Re-write field mismatch for "${exp.title}"`);
            }
        }

        // 4.3 Corrupted written file (cut 100 bytes) -> throws clear error
        const cutLen = Math.max(0, writtenBytes.length - 100);
        const corruptedWritten = writtenBytes.subarray(0, cutLen);
        let threwClearError = false;
        try {
            await context.KdbxReader.read(corruptedWritten, writerPassword);
        } catch (err) {
            if (err && typeof err.message === 'string' && err.message.trim().length > 0) {
                threwClearError = true;
            }
        }
        if (!threwClearError) {
            throw new Error('Corrupted written file did not throw a clear error');
        }

        console.log('WRITER PASS');
    } catch (err) {
        console.error('WRITER FAIL:', err.message);
        allPassed = false;
    }

    if (!allPassed) {
        process.exit(1);
    }
}

runTests().catch(err => {
    console.error('FATAL TEST ERROR:', err);
    process.exit(1);
});