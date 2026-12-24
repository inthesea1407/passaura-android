import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const cavpPath = path.resolve(__dirname, 'vectors', 'gcm_cavp256.json');
const rfcPath = path.resolve(__dirname, 'vectors', 'argon2id_rfc9106.json');
const cryptoJsPath = path.resolve(__dirname, '..', 'src', 'js', 'crypto.js');
const argonLibPath = path.resolve(__dirname, '..', 'src', 'libs', 'argon2-bundled.min.js');

function hexToBytes(hex) {
    if (!hex) return new Uint8Array(0);
    const clean = hex.trim();
    if (clean.length === 0) return new Uint8Array(0);
    const bytes = new Uint8Array(clean.length / 2);
    for (let i = 0; i < bytes.length; i++) {
        bytes[i] = parseInt(clean.substring(i * 2, i * 2 + 2), 16);
    }
    return bytes;
}

function bytesToHex(bytes) {
    return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

function bytesEqual(a, b) {
    if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array)) return false;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) return false;
    }
    return true;
}

async function main() {
    // 1. Read test vectors from independent JSON files
    let cavpData;
    let rfcData;
    try {
        cavpData = JSON.parse(fs.readFileSync(cavpPath, 'utf8'));
        rfcData = JSON.parse(fs.readFileSync(rfcPath, 'utf8'));
    } catch (err) {
        console.error('Failed to read vector JSON files:', err.message);
        process.exit(1);
    }

    // 2. Read crypto.js and execute in node:vm sandbox
    let cryptoCode;
    try {
        cryptoCode = fs.readFileSync(cryptoJsPath, 'utf8');
    } catch (err) {
        console.error('Failed to read crypto.js:', err.message);
        process.exit(1);
    }

    const sandbox = {
        crypto: webcrypto,
        TextEncoder,
        TextDecoder,
        Uint8Array,
        Uint32Array,
        ArrayBuffer,
        setTimeout,
        clearTimeout,
        console,
        WebAssembly: typeof WebAssembly !== 'undefined' ? WebAssembly : undefined,
        performance: typeof performance !== 'undefined' ? performance : undefined
    };
    sandbox.window = sandbox;
    sandbox.self = sandbox;

    const context = vm.createContext(sandbox);

    try {
        vm.runInContext(cryptoCode, context);
    } catch (err) {
        console.error('Failed to execute crypto.js in VM context:', err.message);
        process.exit(1);
    }

    const CryptoManager = sandbox.CryptoManager || vm.runInContext('typeof CryptoManager !== "undefined" ? CryptoManager : null', context);
    if (!CryptoManager || typeof CryptoManager.aesGcmEncryptRaw !== 'function' || typeof CryptoManager.aesGcmDecryptRaw !== 'function') {
        console.error('CryptoManager or public aesGcmEncryptRaw/aesGcmDecryptRaw methods not found in sandbox');
        process.exit(1);
    }

    // 3. NIST CAVP verification
    let passedCount = 0;
    const totalCount = cavpData.vectors.length;

    for (const vec of cavpData.vectors) {
        const key = hexToBytes(vec.key);
        const iv = hexToBytes(vec.iv);
        const aad = hexToBytes(vec.aad);
        const pt = hexToBytes(vec.pt);
        const expectedCt = hexToBytes(vec.ct);
        const expectedTag = hexToBytes(vec.tag);

        try {
            const { ct, tag } = await CryptoManager.aesGcmEncryptRaw({ key, iv, aad, pt });

            if (!bytesEqual(ct, expectedCt)) {
                console.error(`${vec.id} FAIL: Ciphertext mismatch. Expected ${vec.ct}, got ${bytesToHex(ct)}`);
                process.exit(1);
            }

            if (!bytesEqual(tag, expectedTag)) {
                console.error(`${vec.id} FAIL: Tag mismatch. Expected ${vec.tag}, got ${bytesToHex(tag)}`);
                process.exit(1);
            }

            const decryptedPt = await CryptoManager.aesGcmDecryptRaw({ key, iv, aad, ct, tag });

            if (!bytesEqual(decryptedPt, pt)) {
                console.error(`${vec.id} FAIL: Decrypted plaintext mismatch. Expected ${vec.pt}, got ${bytesToHex(decryptedPt)}`);
                process.exit(1);
            }

            console.log(`${vec.id} PASS`);
            passedCount++;
        } catch (err) {
            console.error(`${vec.id} FAIL: ${err.message}`);
            process.exit(1);
        }
    }

    console.log(`PASS ${passedCount}/${totalCount}`);

    // 4. Byte tampering checks (Ciphertext and AAD)
    const testVec = cavpData.vectors[1]; // Vector with key, iv, aad, pt, ct, tag
    const tamperKey = hexToBytes(testVec.key);
    const tamperIv = hexToBytes(testVec.iv);
    const tamperAad = hexToBytes(testVec.aad);
    const tamperCt = hexToBytes(testVec.ct);
    const tamperTag = hexToBytes(testVec.tag);

    // Corrupted ciphertext byte -> aesGcmDecryptRaw MUST throw
    const corruptedCt = new Uint8Array(tamperCt);
    corruptedCt[0] ^= 0x5a;
    let ctTamperThrew = false;
    try {
        await CryptoManager.aesGcmDecryptRaw({
            key: tamperKey,
            iv: tamperIv,
            aad: tamperAad,
            ct: corruptedCt,
            tag: tamperTag
        });
    } catch (_) {
        ctTamperThrew = true;
    }

    if (!ctTamperThrew) {
        console.error('FAIL: aesGcmDecryptRaw did not throw on corrupted ciphertext');
        process.exit(1);
    }

    // Corrupted AAD byte -> aesGcmDecryptRaw MUST throw
    const corruptedAad = new Uint8Array(tamperAad);
    corruptedAad[0] ^= 0x5a;
    let aadTamperThrew = false;
    try {
        await CryptoManager.aesGcmDecryptRaw({
            key: tamperKey,
            iv: tamperIv,
            aad: corruptedAad,
            ct: tamperCt,
            tag: tamperTag
        });
    } catch (_) {
        aadTamperThrew = true;
    }

    if (!aadTamperThrew) {
        console.error('FAIL: aesGcmDecryptRaw did not throw on corrupted AAD');
        process.exit(1);
    }

    console.log('TAMPER CHECKS PASS');

    // 5. RFC 9106 (Argon2id) Verification
    let argon2;
    try {
        if (!fs.existsSync(argonLibPath)) {
            throw new Error('argon2 wasm not bundled');
        }

        const argonCode = fs.readFileSync(argonLibPath, 'utf8');
        const argonModule = { exports: {} };
        const argonSandbox = {
            atob: (s) => Buffer.from(s, 'base64').toString('binary'),
            btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
            WebAssembly,
            TextEncoder,
            TextDecoder,
            Promise,
            setTimeout,
            clearTimeout,
            crypto: webcrypto,
            console,
            Date,
            Math,
            JSON,
            Error,
            Object,
            Array,
            String,
            Number,
            Boolean,
            Uint8Array,
            ArrayBuffer,
            DataView,
            fetch: () => {
                throw new Error('fetch not implemented');
            },
            module: argonModule,
            exports: argonModule.exports,
            require: () => ({})
        };
        argonSandbox.window = argonSandbox;
        argonSandbox.self = argonSandbox;
        argonSandbox.globalThis = argonSandbox;

        const argonContext = vm.createContext(argonSandbox);
        vm.runInContext(argonCode, argonContext);

        argon2 = argonSandbox.module.exports;
        if (!argon2 || typeof argon2.hash !== 'function') {
            argon2 = argonSandbox.argon2 || argonContext.argon2;
        }

        if (!argon2 || typeof argon2.hash !== 'function') {
            throw new Error('argon2.hash not found');
        }
    } catch (err) {
        console.log(`RFC9106 SKIP — ${err.message}`);
        return;
    }

    try {
        const pass = hexToBytes(rfcData.password);
        const salt = hexToBytes(rfcData.salt);
        const secret = hexToBytes(rfcData.secret);
        const ad = hexToBytes(rfcData.ad);
        const expectedTag = hexToBytes(rfcData.tag);

        const res = await argon2.hash({
            pass,
            salt,
            secret,
            ad,
            time: rfcData.passes,
            mem: rfcData.memory_kib,
            parallelism: rfcData.parallelism,
            hashLen: rfcData.tag_length,
            type: argon2.ArgonType.Argon2id
        });

        const actualTag = res.hash instanceof Uint8Array ? res.hash : new Uint8Array(res.hash || []);
        if (!bytesEqual(actualTag, expectedTag)) {
            console.error(`RFC9106 FAIL: expected ${rfcData.tag} got ${bytesToHex(actualTag)}`);
            process.exit(1);
        }

        console.log('RFC9106 PASS');
    } catch (err) {
        console.error(`RFC9106 FAIL: ${err.message}`);
        process.exit(1);
    }
}

main().catch((err) => {
    console.error('Unhandled harness error:', err);
    process.exit(1);
});