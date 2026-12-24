const SecureMemory = { wipe(array) { if (array instanceof Uint8Array || array instanceof Uint32Array) array.fill(0); } };

function constantTimeEqual(a, b) {
    if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array)) return false;
    if (a.length !== b.length) return false;
    let mismatch = 0;
    for (let i = 0; i < a.length; i++) mismatch |= a[i] ^ b[i];
    return mismatch === 0;
}

function hexToBytes(hex) {
    if (!hex) return new Uint8Array(0);
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) {
        bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    }
    return bytes;
}

function bytesToHex(bytes) {
    let hex = '';
    for (let i = 0; i < bytes.length; i++) {
        hex += bytes[i].toString(16).padStart(2, '0');
    }
    return hex;
}

let localRfcTestVectorVerified = false;

async function verifyRfc9106TestVectorLocal(argon) {
    if (localRfcTestVectorVerified) return;

    // RFC 9106 §5.3 Test Vector:
    // Argon2id, version 19, m=32 KiB, t=3, p=4, tagLen=32
    // password = 32 x 0x01, salt = 16 x 0x02, secret = 8 x 0x03, ad = 12 x 0x04
    // Expected tag: 0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659
    const password = new Uint8Array(32).fill(0x01);
    const salt = new Uint8Array(16).fill(0x02);
    const secret = new Uint8Array(8).fill(0x03);
    const ad = new Uint8Array(12).fill(0x04);
    const expectedTag = '0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659';

    try {
        const res = await argon.hash({
            pass: password,
            salt: salt,
            time: 3,
            mem: 32,
            parallelism: 4,
            hashLen: 32,
            type: argon.ArgonType.Argon2id,
            secret: secret,
            key: secret,
            ad: ad,
            data: ad
        });

        const actualTag = Array.from(res.hash || [])
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');

        if (res.hash instanceof Uint8Array) {
            SecureMemory.wipe(res.hash);
        }

        if (actualTag !== expectedTag) {
            throw new Error('Argon2id RFC 9106 §5.3 test vector validation failed');
        }

        localRfcTestVectorVerified = true;
    } finally {
        SecureMemory.wipe(password);
        SecureMemory.wipe(salt);
        SecureMemory.wipe(secret);
        SecureMemory.wipe(ad);
    }
}

const NIST_CAVP_GCM_VECTORS = [
    {
        id: 'V1',
        key: '31bdadd96698c204aa9ce1448ea94ae1fb4a9a0b3c9d773b51bb1822666b8f22',
        iv: '0d18e06c7c725ac9e362e1ce',
        aad: '',
        pt: '2db5168e932556f8089a0622981d017d',
        ct: 'fa4362189661d163fcd6a56d8bf0405a',
        tag: 'd636ac1bbedd5cc3ee727dc2ab4a9489'
    },
    {
        id: 'V2',
        key: '92e11dcdaa866f5ce790fd24501f92509aacf4cb8b1339d50c9c1240935dd08b',
        iv: 'ac93a1a6145299bde902f21a',
        aad: '1e0889016f67601c8ebea4943bc23ad6',
        pt: '2d71bcfa914e4ac045b2aa60955fad24',
        ct: '8995ae2e6df3dbf96fac7b7137bae67f',
        tag: 'eca5aa77d51d4a0a14d9c51e1da474ab'
    },
    {
        id: 'V3',
        key: '83688deb4af8007f9b713b47cfa6c73e35ea7a3aa4ecdb414dded03bf7a0fd3a',
        iv: '0b459724904e010a46901cf3',
        aad: '794a14ccd178c8ebfd1379dc704c5e208f9d8424',
        pt: '33d893a2114ce06fc15d55e454cf90c3',
        ct: 'cc66bee423e3fcd4c0865715e9586696',
        tag: '0fb291bd3dba94a1dfd8b286cfb97ac5'
    },
    {
        id: 'V4',
        key: 'e4fed339c7b0cd267305d11ab0d5c3273632e8872d35bdc367a1363438239a35',
        iv: '0365882cf75432cfd23cbd42',
        aad: '8a97d2af5d41160ac2ff7dd8ba098e7aa4d618f0f455957d6a6d0801796747ba57c32dfbaaaf15176528fe3a0e4550c9',
        pt: 'fff39a087de39a03919fbd2f2fa5f513',
        ct: '8d9e68f03f7e5f4a0ffaa7650d026d08',
        tag: '3554542c478c0635285a61d1b51f6afa'
    },
    {
        id: 'V5',
        key: '80d755e24d129e68a5259ec2cf618e39317074a83c8961d3768ceb2ed8d5c3d7',
        iv: '7598c07ba7b16cd12cf50813',
        aad: '0e94f4c48fd0c9690c853ad2a5e197c5de262137b69ed0cdfa28d8d12413e4ffff15374e1cccb0423e8ed829a954a335ed705a272ad7f9abd1057c849bb0d54b768e9d79879ec552461cc04adb6ca0040c5dd5bc733d21a93702',
        pt: '5e7fd1298c4f15aa0f1c1e47217aa7a9',
        ct: '5762a38cf3f2fdf3645d2f6696a7eead',
        tag: '8a6708e69468915c5367573924fe1ae3'
    }
];

let localAesGcmVerified = false;

async function verifyAesGcmSelfTests() {
    if (localAesGcmVerified) return;

    // 1. Verify NIST CAVP gcmEncryptExtIV256 test vectors
    for (const vec of NIST_CAVP_GCM_VECTORS) {
        const keyBytes = hexToBytes(vec.key);
        const ivBytes = hexToBytes(vec.iv);
        const aadBytes = hexToBytes(vec.aad);
        const ptBytes = hexToBytes(vec.pt);

        const { ct, tag } = await CryptoManager.aesGcmEncryptRaw({
            key: keyBytes,
            iv: ivBytes,
            aad: aadBytes,
            pt: ptBytes
        });

        const actualCt = bytesToHex(ct);
        const actualTag = bytesToHex(tag);

        if (actualCt.toLowerCase() !== vec.ct.toLowerCase()) {
            throw new Error(`NIST CAVP AES-256-GCM CT mismatch on ${vec.id}: expected ${vec.ct}, got ${actualCt}`);
        }
        if (actualTag.toLowerCase() !== vec.tag.toLowerCase()) {
            throw new Error(`NIST CAVP AES-256-GCM Tag mismatch on ${vec.id}: expected ${vec.tag}, got ${actualTag}`);
        }

        const decryptedBytes = await CryptoManager.aesGcmDecryptRaw({
            key: keyBytes,
            iv: ivBytes,
            aad: aadBytes,
            ct,
            tag
        });
        if (bytesToHex(decryptedBytes).toLowerCase() !== vec.pt.toLowerCase()) {
            throw new Error(`NIST CAVP AES-256-GCM Decrypt mismatch on ${vec.id}`);
        }
    }

    // 2. 1 MB round-trip test (random data)
    const largeData = new Uint8Array(1024 * 1024);
    for (let offset = 0; offset < largeData.length; offset += 65536) {
        crypto.getRandomValues(largeData.subarray(offset, offset + 65536));
    }

    const testKeyRaw = crypto.getRandomValues(new Uint8Array(32));
    const testKey = await crypto.subtle.importKey(
        'raw',
        testKeyRaw,
        { name: 'AES-GCM' },
        false,
        ['encrypt', 'decrypt']
    );
    const testIv = crypto.getRandomValues(new Uint8Array(12));
    const testAad = new TextEncoder().encode(CryptoManager.buildRecordAad('roundtrip-1mb'));

    const { ct: encLargeCt, tag: encLargeTag } = await CryptoManager.aesGcmEncryptRaw({
        key: testKey,
        iv: testIv,
        aad: testAad,
        pt: largeData
    });

    const decLargeBytes = await CryptoManager.aesGcmDecryptRaw({
        key: testKey,
        iv: testIv,
        aad: testAad,
        ct: encLargeCt,
        tag: encLargeTag
    });

    if (decLargeBytes.length !== largeData.length) {
        throw new Error('1MB AES-GCM round-trip failed: size mismatch');
    }
    let largeMatched = true;
    for (let i = 0; i < largeData.length; i++) {
        if (largeData[i] !== decLargeBytes[i]) {
            largeMatched = false;
            break;
        }
    }
    if (!largeMatched) {
        throw new Error('1MB AES-GCM round-trip failed: content mismatch');
    }

    // 3. Single-byte tampering test -> decryption MUST fail
    const tamperPlaintext = new TextEncoder().encode('Tamper integrity validation payload');
    const tamperIv = crypto.getRandomValues(new Uint8Array(12));
    const tamperAad = new TextEncoder().encode(CryptoManager.buildRecordAad('tamper-test'));

    const { ct: tamperCt, tag: tamperTag } = await CryptoManager.aesGcmEncryptRaw({
        key: testKey,
        iv: tamperIv,
        aad: tamperAad,
        pt: tamperPlaintext
    });

    const corruptedCt = new Uint8Array(tamperCt);
    corruptedCt[0] ^= 0x5a;

    let decryptionFailed = false;
    try {
        await CryptoManager.aesGcmDecryptRaw({
            key: testKey,
            iv: tamperIv,
            aad: tamperAad,
            ct: corruptedCt,
            tag: tamperTag
        });
    } catch (_) {
        decryptionFailed = true;
    }

    if (!decryptionFailed) {
        throw new Error('AES-GCM tampering test failed: corrupted ciphertext did not throw');
    }

    // Check AAD tampering fails
    const corruptedAad = new Uint8Array(tamperAad);
    corruptedAad[0] ^= 0x5a;
    let aadDecryptionFailed = false;
    try {
        await CryptoManager.aesGcmDecryptRaw({
            key: testKey,
            iv: tamperIv,
            aad: corruptedAad,
            ct: tamperCt,
            tag: tamperTag
        });
    } catch (_) {
        aadDecryptionFailed = true;
    }

    if (!aadDecryptionFailed) {
        throw new Error('AES-GCM tampering test failed: corrupted AAD did not throw');
    }

    // 4. Cross-version AAD verification test: write with v3.13, decrypt with v3.14 -> MUST fail
    const verTestPlaintext = new TextEncoder().encode('Cross-version AAD integrity test payload');
    const verTestIv = crypto.getRandomValues(new Uint8Array(12));
    const aadV13 = new TextEncoder().encode(CryptoManager.buildRecordAad('record', 'v3.13'));
    const aadV14 = new TextEncoder().encode(CryptoManager.buildRecordAad('record', 'v3.14'));

    const { ct: verCt, tag: verTag } = await CryptoManager.aesGcmEncryptRaw({
        key: testKey,
        iv: verTestIv,
        aad: aadV13,
        pt: verTestPlaintext
    });

    let verMismatchFailed = false;
    try {
        await CryptoManager.aesGcmDecryptRaw({
            key: testKey,
            iv: verTestIv,
            aad: aadV14,
            ct: verCt,
            tag: verTag
        });
    } catch (_) {
        verMismatchFailed = true;
    }

    if (!verMismatchFailed) {
        throw new Error('Cross-version AAD validation failed: decrypting v3.13 record with v3.14 AAD did not throw');
    }

    localAesGcmVerified = true;
}

const CryptoManager = {
    worker: null, requestId: 0, pendingRequests: new Map(), currentAlgoVersion: 'argon2id-aes256gcm-v1',
    formatVersion: 'v3.13',
    workerAvailable: false, localSessionKey: null,
    buildRecordAad(recordType = 'record', version = this.formatVersion) {
        return `PA|${version}|${recordType}`;
    },
    async aesGcmEncryptRaw({ key, iv, aad, pt }) {
        let cryptoKey = key;
        if (key instanceof Uint8Array || Array.isArray(key)) {
            cryptoKey = await crypto.subtle.importKey(
                'raw',
                key instanceof Uint8Array ? key : new Uint8Array(key),
                { name: 'AES-GCM' },
                false,
                ['encrypt', 'decrypt']
            );
        }
        const algorithm = { name: 'AES-GCM', iv, tagLength: 128 };
        if (aad !== undefined && aad !== null) {
            algorithm.additionalData = aad;
        }
        const encryptedBuffer = await crypto.subtle.encrypt(
            algorithm,
            cryptoKey,
            pt
        );
        const encryptedBytes = new Uint8Array(encryptedBuffer);
        const ct = encryptedBytes.subarray(0, encryptedBytes.length - 16);
        const tag = encryptedBytes.subarray(encryptedBytes.length - 16);
        return { ct, tag };
    },
    async aesGcmDecryptRaw({ key, iv, aad, ct, tag }) {
        let cryptoKey = key;
        if (key instanceof Uint8Array || Array.isArray(key)) {
            cryptoKey = await crypto.subtle.importKey(
                'raw',
                key instanceof Uint8Array ? key : new Uint8Array(key),
                { name: 'AES-GCM' },
                false,
                ['encrypt', 'decrypt']
            );
        }
        const combined = new Uint8Array(ct.length + tag.length);
        combined.set(ct, 0);
        combined.set(tag, ct.length);
        const algorithm = { name: 'AES-GCM', iv, tagLength: 128 };
        if (aad !== undefined && aad !== null) {
            algorithm.additionalData = aad;
        }
        const decryptedBuffer = await crypto.subtle.decrypt(
            algorithm,
            cryptoKey,
            combined
        );
        return new Uint8Array(decryptedBuffer);
    },
    // Production constants based on RFC 9106 §4 (first recommended option for memory-constrained environments)
    // and OWASP Password Storage Cheat Sheet recommendations for Argon2id (m=64 MiB, t=3, p=1).
    kdfConstants: {
        time: 3,
        mem: 65536, // 64 MiB in KiB
        parallelism: 1,
        hashLen: 32,
        type: 2 // Argon2id
    },
    init() {
        try {
            verifyAesGcmSelfTests().catch((err) => {
                console.error('فشل اختبار التحقق الذاتي لـ AES-GCM:', err);
            });
            this.worker = new Worker('src/js/crypto-worker.js');
        } catch (constructErr) {
            console.warn('تعذر إنشاء Worker، سيتم تنفيذ التشفير على الخيط الرئيسي بدلاً منه:', constructErr);
            this.workerAvailable = false;
            return;
        }
        this.workerAvailable = true;
        this.worker.onmessage = (e) => {
            const { id, success, result, error } = e.data;
            const pending = this.pendingRequests.get(id);
            if (pending) { clearTimeout(pending.timeoutId); if (success) pending.resolve(result); else pending.reject(new Error(error)); this.pendingRequests.delete(id); }
        };
        this.worker.onerror = (err) => {
            const cause = [err && err.message, err && err.filename ? '(' + String(err.filename).split('/').pop() + ':' + (err.lineno || 0) + ')' : ''].filter(Boolean).join(' ');
            const message = 'خطأ في وحدة التشفير' + (cause ? ': ' + cause : '') + '. أعد المحاولة.';
            for (const [id, pending] of this.pendingRequests) { clearTimeout(pending.timeoutId); pending.reject(new Error(message)); }
            this.pendingRequests.clear();
            console.error('CryptoManager worker error:', err);
            try { if (this.worker) this.worker.terminate(); } catch (_) { /* ignore */ }
            this.worker = null;
            setTimeout(() => { try { this.init(); } catch (_) { this.workerAvailable = false; } }, 0);
        };
    },
    cancelPending(reason) {
        for (const [id, pending] of this.pendingRequests) {
            clearTimeout(pending.timeoutId);
            const e = new Error(reason || 'SESSION_CLOSED');
            e.silent = true;
            pending.reject(e);
        }
        this.pendingRequests.clear();
    },
    async sendToWorker(action, payload) {
        if (!this.workerAvailable || !this.worker) {
            if (!this.worker && typeof Worker !== 'undefined') { try { this.init(); } catch (_) { /* fall through */ } }
            if (!this.workerAvailable || !this.worker) return this.runLocally(action, payload);
        }
        return new Promise((resolve, reject) => {
            const id = this.requestId++;
            const timeoutId = setTimeout(() => {
                if (this.pendingRequests.has(id)) {
                    this.pendingRequests.delete(id);
                    reject(new Error(`انتهت مهلة الانتظار من وحدة التشفير أثناء تنفيذ "${action}". قد يكون ملف crypto-worker.js أو مكتبة argon2 لم تُحمّل بشكل صحيح.`));
                }
            }, 60000);
            this.pendingRequests.set(id, { resolve, reject, timeoutId });
            this.worker.postMessage({ id, action, payload });
        });
    },
    async runLocally(action, payload) {
        await verifyAesGcmSelfTests();
        if (action === 'initSession') {
            this.localSessionKey = await crypto.subtle.importKey('raw', new Uint8Array(payload.rawKey), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
            payload.rawKey.fill(0);
            return { status: 'Session Initialized (main thread)' };
        } else if (action === 'destroySession') {
            this.localSessionKey = null;
            return { status: 'Session Destroyed (main thread)' };
        } else if (action === 'encryptWithSession') {
            if (!this.localSessionKey) throw new Error('No active session');
            const iv = crypto.getRandomValues(new Uint8Array(12));
            const aadString = payload.aad || (payload.recordType ? this.buildRecordAad(payload.recordType) : this.buildRecordAad('record'));
            const aad = new TextEncoder().encode(aadString);
            const encoded = new TextEncoder().encode(JSON.stringify(payload.data));
            const { ct, tag } = await this.aesGcmEncryptRaw({
                key: this.localSessionKey,
                iv,
                aad,
                pt: encoded
            });
            const encData = new Uint8Array(ct.length + tag.length);
            encData.set(ct, 0);
            encData.set(tag, ct.length);
            return { iv: Array.from(iv), data: Array.from(encData), aad: aadString };
        } else if (action === 'decryptWithSession') {
            if (!this.localSessionKey) throw new Error('No active session');
            const aadString = payload.aad || (payload.recordType ? this.buildRecordAad(payload.recordType) : (payload.encrypted && payload.encrypted.aad ? payload.encrypted.aad : this.buildRecordAad('record')));
            const aad = new TextEncoder().encode(aadString);
            const encData = new Uint8Array(payload.encrypted.data);
            const ct = encData.subarray(0, encData.length - 16);
            const tag = encData.subarray(encData.length - 16);
            const decrypted = await this.aesGcmDecryptRaw({
                key: this.localSessionKey,
                iv: new Uint8Array(payload.encrypted.iv),
                aad,
                ct,
                tag
            });
            return JSON.parse(new TextDecoder().decode(decrypted));
        } else if (action === 'deriveKey') {
            if (typeof argon2 === 'undefined') throw new Error('مكتبة argon2 غير محمّلة (تحقق من الاتصال بالإنترنت أو من CSP)');
            await verifyRfc9106TestVectorLocal(argon2);
            const res = await argon2.hash({ pass: new Uint8Array(payload.password), salt: new Uint8Array(payload.salt), time: payload.params?.time || 3, mem: payload.params?.mem || 65536, parallelism: payload.params?.parallelism || 1, hashLen: payload.params?.hashLen || 32, type: payload.params?.type !== undefined ? payload.params.type : argon2.ArgonType.Argon2id });
            return Array.from(res.hash);
        } else if (action === 'deriveSubKeys') {
            const keyMaterial = await crypto.subtle.importKey('raw', new Uint8Array(payload.masterKey), 'HKDF', false, ['deriveKey']);
            const encKey = await crypto.subtle.deriveKey({ name: 'HKDF', salt: new Uint8Array(payload.hkdfSalt), info: new TextEncoder().encode('encryption-key'), hash: 'SHA-256' }, keyMaterial, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
            const macKey = await crypto.subtle.deriveKey({ name: 'HKDF', salt: new Uint8Array(payload.hkdfSalt), info: new TextEncoder().encode('mac-key'), hash: 'SHA-256' }, keyMaterial, { name: 'HMAC', hash: 'SHA-256' }, true, ['sign', 'verify']);
            return { encryptionKey: Array.from(new Uint8Array(await crypto.subtle.exportKey('raw', encKey))), macKey: Array.from(new Uint8Array(await crypto.subtle.exportKey('raw', macKey))) };
        } else if (action === 'hashPassword') {
            if (typeof argon2 === 'undefined') throw new Error('مكتبة argon2 غير محمّلة (تحقق من الاتصال بالإنترنت أو من CSP)');
            await verifyRfc9106TestVectorLocal(argon2);
            const res = await argon2.hash({ pass: new Uint8Array(payload.password), salt: new Uint8Array(payload.salt), time: 3, mem: 65536, parallelism: 1, hashLen: 32, type: argon2.ArgonType.Argon2id });
            return Array.from(res.hash);
        }
        throw new Error('Unknown action: ' + action);
    },
    async getAdaptiveArgon2Params() {
        const isHighEnd = (navigator.deviceMemory || 4) >= 8 && (navigator.hardwareConcurrency || 4) >= 8;
        return { time: 3, mem: isHighEnd ? 262144 : 65536, parallelism: isHighEnd ? 4 : 2, hashLen: 32, type: 2 };
    },
    async setupVault(password) {
        await verifyAesGcmSelfTests();
        const hkdfSalt = crypto.getRandomValues(new Uint8Array(32));
        const authSalt = crypto.getRandomValues(new Uint8Array(16));
        const passwordUint8 = new TextEncoder().encode(password);

        // Production baseline: RFC 9106 §4 & OWASP: m=64 MiB (65536 KiB), t=3, p=1
        const targetKdf = {
            time: this.kdfConstants.time,
            mem: this.kdfConstants.mem,
            parallelism: this.kdfConstants.parallelism,
            hashLen: this.kdfConstants.hashLen,
            type: this.kdfConstants.type
        };

        const minMem = 19456; // RFC 9106 §4 minimum recommended memory limit
        let masterKey = null;

        while (true) {
            const start = performance.now();
            masterKey = await this.sendToWorker('deriveKey', {
                password: Array.from(passwordUint8),
                salt: Array.from(authSalt),
                params: targetKdf
            });
            const duration = performance.now() - start;

            // Target ≤ 1.5 seconds. If slower, reduce memory (m), never iterations (t).
            if (duration <= 1500 || targetKdf.mem <= minMem) {
                break;
            }

            SecureMemory.wipe(new Uint8Array(masterKey));
            targetKdf.mem = Math.max(minMem, Math.floor(targetKdf.mem * 0.75));
        }

        SecureMemory.wipe(passwordUint8);
        const keys = await this.sendToWorker('deriveSubKeys', { masterKey, hkdfSalt: Array.from(hkdfSalt) });
        SecureMemory.wipe(new Uint8Array(masterKey));
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const tempKey = await crypto.subtle.importKey('raw', new Uint8Array(keys.encryptionKey), { name: 'AES-GCM' }, true, ['encrypt']);
        const encoded = new TextEncoder().encode('AUTH_PROOF_V1');
        const authAad = new TextEncoder().encode(this.buildRecordAad('auth'));
        const { ct, tag } = await this.aesGcmEncryptRaw({
            key: tempKey,
            iv,
            aad: authAad,
            pt: encoded
        });
        const encData = new Uint8Array(ct.length + tag.length);
        encData.set(ct, 0);
        encData.set(tag, ct.length);
        SecureMemory.wipe(new Uint8Array(keys.encryptionKey));
        return {
            algoVersion: this.currentAlgoVersion,
            hkdfSalt: Array.from(hkdfSalt),
            authSalt: Array.from(authSalt),
            iv: Array.from(iv),
            proof: { iv: Array.from(iv), data: Array.from(encData), aad: this.buildRecordAad('auth') },
            encryptionKeyBackup: Array.from(new Uint8Array(await crypto.subtle.exportKey('raw', tempKey))),
            macKeyBackup: Array.from(new Uint8Array(keys.macKey)),
            kdf: {
                time: targetKdf.time,
                mem: targetKdf.mem,
                parallelism: targetKdf.parallelism,
                hashLen: targetKdf.hashLen,
                type: targetKdf.type
            }
        };
    },
    async verifyPassword(password, storedRecord) {
        try {
            await verifyAesGcmSelfTests();
            const passwordUint8 = new TextEncoder().encode(password);
            const authSalt = new Uint8Array(storedRecord.authSalt);

            let params = storedRecord.kdf;
            let isLegacyMigration = false;

            if (!params) {
                isLegacyMigration = true;
                params = await this.getAdaptiveArgon2Params();
            }

            const masterKey = await this.sendToWorker('deriveKey', {
                password: Array.from(passwordUint8),
                salt: Array.from(authSalt),
                params
            });
            SecureMemory.wipe(passwordUint8);
            const keys = await this.sendToWorker('deriveSubKeys', { masterKey, hkdfSalt: storedRecord.hkdfSalt });
            SecureMemory.wipe(new Uint8Array(masterKey));
            const tempKey = await crypto.subtle.importKey('raw', new Uint8Array(keys.encryptionKey), { name: 'AES-GCM' }, false, ['decrypt']);
            const authAad = new TextEncoder().encode(this.buildRecordAad('auth'));
            const encData = new Uint8Array(storedRecord.proof.data);
            const ct = encData.subarray(0, encData.length - 16);
            const tag = encData.subarray(encData.length - 16);
            let decrypted;
            try {
                decrypted = await this.aesGcmDecryptRaw({
                    key: tempKey,
                    iv: new Uint8Array(storedRecord.proof.iv),
                    aad: authAad,
                    ct,
                    tag
                });
            } catch (_) {
                // Backward-compatibility fallback for records created without AAD
                decrypted = await this.aesGcmDecryptRaw({
                    key: tempKey,
                    iv: new Uint8Array(storedRecord.proof.iv),
                    ct,
                    tag
                });
            }
            if (new TextDecoder().decode(decrypted) === 'AUTH_PROOF_V1') {
                let resolvedKdf = storedRecord.kdf;
                if (isLegacyMigration) {
                    resolvedKdf = {
                        time: params.time,
                        mem: params.mem,
                        parallelism: params.parallelism,
                        hashLen: params.hashLen || 32,
                        type: params.type !== undefined ? params.type : 2
                    };
                    storedRecord.kdf = resolvedKdf;
                    if (typeof DBManager !== 'undefined' && DBManager.saveRecord) {
                        try {
                            await DBManager.saveRecord('settings', {
                                key: 'auth_record',
                                ...storedRecord,
                                kdf: resolvedKdf
                            });
                        } catch (_) { /* ignore DB error */ }
                    }
                }
                return {
                    encryptionKey: new Uint8Array(keys.encryptionKey),
                    macKey: new Uint8Array(keys.macKey),
                    migratedKdf: isLegacyMigration ? resolvedKdf : undefined
                };
            }
            return null;
        } catch (error) { return null; }
    },
    async verifyPanicPassword(inputPassword, storedRecord) {
        const inputUint8 = new TextEncoder().encode(inputPassword);
        const hash = await this.sendToWorker('hashPassword', { password: Array.from(inputUint8), salt: storedRecord.salt });
        SecureMemory.wipe(inputUint8);
        return constantTimeEqual(new Uint8Array(hash), new Uint8Array(storedRecord.hash));
    }
};
CryptoManager.init();