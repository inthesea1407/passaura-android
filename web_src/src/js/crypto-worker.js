'use strict';

// PassAura Crypto Worker
// Local Argon2 library — no CDN dependency.
// Worker file: src/js/crypto-worker.js
// Library file: src/libs/argon2-bundled.min.js

try {
    importScripts('../libs/argon2-bundled.min.js');
} catch (error) {
    self.postMessage({
        type: 'INIT_ERROR',
        error:
            'تعذر تحميل مكتبة Argon2 المحلية من ' +
            'src/libs/argon2-bundled.min.js: ' +
            (error.message || 'خطأ غير معروف')
    });
}

const FORMAT_VERSION = 'v3.13';

function buildRecordAad(recordType = 'record', version = FORMAT_VERSION) {
    return `PA|${version}|${recordType}`;
}

async function aesGcmEncryptRaw({ key, iv, aad, pt }) {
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
}

async function aesGcmDecryptRaw({ key, iv, aad, ct, tag }) {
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
}

let sessionEncryptionKey = null;
let rfcTestVectorVerified = false;
let aesGcmVerifiedWorker = false;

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

async function verifyAesGcmSelfTestsWorker() {
    if (aesGcmVerifiedWorker) return;

    // 1. Verify NIST CAVP gcmEncryptExtIV256 test vectors
    for (const vec of NIST_CAVP_GCM_VECTORS) {
        const keyBytes = hexToBytes(vec.key);
        const ivBytes = hexToBytes(vec.iv);
        const aadBytes = hexToBytes(vec.aad);
        const ptBytes = hexToBytes(vec.pt);

        const { ct, tag } = await aesGcmEncryptRaw({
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

        const decryptedBytes = await aesGcmDecryptRaw({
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
    const testAad = new TextEncoder().encode(buildRecordAad('roundtrip-1mb'));

    const { ct: encLargeCt, tag: encLargeTag } = await aesGcmEncryptRaw({
        key: testKey,
        iv: testIv,
        aad: testAad,
        pt: largeData
    });

    const decLargeBytes = await aesGcmDecryptRaw({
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
    const tamperAad = new TextEncoder().encode(buildRecordAad('tamper-test'));

    const { ct: tamperCt, tag: tamperTag } = await aesGcmEncryptRaw({
        key: testKey,
        iv: tamperIv,
        aad: tamperAad,
        pt: tamperPlaintext
    });

    const corruptedCt = new Uint8Array(tamperCt);
    corruptedCt[0] ^= 0x5a;

    let decryptionFailed = false;
    try {
        await aesGcmDecryptRaw({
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

    const corruptedAad = new Uint8Array(tamperAad);
    corruptedAad[0] ^= 0x5a;
    let aadDecryptionFailed = false;
    try {
        await aesGcmDecryptRaw({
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
    const aadV13 = new TextEncoder().encode(buildRecordAad('record', 'v3.13'));
    const aadV14 = new TextEncoder().encode(buildRecordAad('record', 'v3.14'));

    const { ct: verCt, tag: verTag } = await aesGcmEncryptRaw({
        key: testKey,
        iv: verTestIv,
        aad: aadV13,
        pt: verTestPlaintext
    });

    let verMismatchFailed = false;
    try {
        await aesGcmDecryptRaw({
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

    aesGcmVerifiedWorker = true;
}

function getArgon2() {
    if (
        typeof argon2 === 'undefined' ||
        typeof argon2.hash !== 'function' ||
        !argon2.ArgonType
    ) {
        throw new Error(
            'مكتبة Argon2 غير متاحة. تأكد من وجود الملف ' +
            'src/libs/argon2-bundled.min.js وصحة محتواه.'
        );
    }

    return argon2;
}

function wipe(value) {
    if (value instanceof Uint8Array || value instanceof Uint32Array) {
        value.fill(0);
    }
}

// RFC 9106 §5.3 Test Vector Verification
// Validates Argon2id against standard vector (version 19, m=32KiB, t=3, p=4, tagLen=32, secret, ad)
async function verifyRfc9106TestVector(argon) {
    if (rfcTestVectorVerified) return;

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
            wipe(res.hash);
        }

        if (actualTag !== expectedTag) {
            throw new Error('Argon2id RFC 9106 §5.3 test vector validation failed');
        }

        rfcTestVectorVerified = true;
    } finally {
        wipe(password);
        wipe(salt);
        wipe(secret);
        wipe(ad);
    }
}

self.onmessage = async (e) => {
    const { id, action, payload } = e.data || {};

    try {
        if (id === undefined || !action) {
            throw new Error('طلب التشفير غير صالح.');
        }

        if (!payload || typeof payload !== 'object') {
            throw new Error('بيانات طلب التشفير غير صالحة.');
        }

        let result;

        if (action === 'initSession') {
            await verifyAesGcmSelfTestsWorker();
            if (!Array.isArray(payload.rawKey)) {
                throw new Error('مفتاح الجلسة غير صالح.');
            }

            const rawKey = new Uint8Array(payload.rawKey);

            try {
                sessionEncryptionKey = await crypto.subtle.importKey(
                    'raw',
                    rawKey,
                    { name: 'AES-GCM' },
                    false,
                    ['encrypt', 'decrypt']
                );
            } finally {
                wipe(rawKey);
                wipe(payload.rawKey);
            }

            result = { status: 'Session Initialized' };

        } else if (action === 'destroySession') {
            sessionEncryptionKey = null;

            result = { status: 'Session Destroyed' };

        } else if (action === 'encryptWithSession') {
            if (!sessionEncryptionKey) {
                throw new Error('No active session');
            }
            await verifyAesGcmSelfTestsWorker();

            const iv = crypto.getRandomValues(new Uint8Array(12));
            const aadString = payload.aad || (payload.recordType ? buildRecordAad(payload.recordType) : buildRecordAad('record'));
            const aad = new TextEncoder().encode(aadString);
            const encoded = new TextEncoder().encode(
                JSON.stringify(payload.data)
            );

            try {
                const { ct, tag } = await aesGcmEncryptRaw({
                    key: sessionEncryptionKey,
                    iv,
                    aad,
                    pt: encoded
                });

                const combined = new Uint8Array(ct.length + tag.length);
                combined.set(ct, 0);
                combined.set(tag, ct.length);

                result = {
                    iv: Array.from(iv),
                    data: Array.from(combined),
                    aad: aadString
                };
            } finally {
                wipe(encoded);
            }

        } else if (action === 'decryptWithSession') {
            if (!sessionEncryptionKey) {
                throw new Error('No active session');
            }
            await verifyAesGcmSelfTestsWorker();

            const aadString = payload.aad || (payload.recordType ? buildRecordAad(payload.recordType) : (payload.encrypted && payload.encrypted.aad ? payload.encrypted.aad : buildRecordAad('record')));
            const aad = new TextEncoder().encode(aadString);

            const encData = new Uint8Array(payload.encrypted.data);
            const ct = encData.subarray(0, encData.length - 16);
            const tag = encData.subarray(encData.length - 16);

            const decrypted = await aesGcmDecryptRaw({
                key: sessionEncryptionKey,
                iv: new Uint8Array(payload.encrypted.iv),
                aad,
                ct,
                tag
            });

            result = JSON.parse(
                new TextDecoder().decode(decrypted)
            );

        } else if (action === 'deriveKey') {
            const argon = getArgon2();
            await verifyRfc9106TestVector(argon);

            const password = new Uint8Array(payload.password);
            const salt = new Uint8Array(payload.salt);

            try {
                const params = payload.params || {};

                // Production baseline: RFC 9106 §4 & OWASP: m=64 MiB (65536 KiB), t=3, p=1
                const res = await argon.hash({
                    pass: password,
                    salt,
                    time: params.time || 3,
                    mem: params.mem || 65536,
                    parallelism: params.parallelism || 1,
                    hashLen: params.hashLen || 32,
                    type: params.type !== undefined ? params.type : argon.ArgonType.Argon2id
                });

                result = Array.from(res.hash);

                if (res.hash instanceof Uint8Array) {
                    wipe(res.hash);
                }
            } finally {
                wipe(password);
                wipe(salt);
                wipe(payload.password);
            }

        } else if (action === 'deriveSubKeys') {
            const masterKey = new Uint8Array(payload.masterKey);
            const hkdfSalt = new Uint8Array(payload.hkdfSalt);

            try {
                const keyMaterial = await crypto.subtle.importKey(
                    'raw',
                    masterKey,
                    'HKDF',
                    false,
                    ['deriveKey']
                );

                const encKey = await crypto.subtle.deriveKey(
                    {
                        name: 'HKDF',
                        salt: hkdfSalt,
                        info: new TextEncoder().encode('encryption-key'),
                        hash: 'SHA-256'
                    },
                    keyMaterial,
                    { name: 'AES-GCM', length: 256 },
                    true,
                    ['encrypt', 'decrypt']
                );

                const macKey = await crypto.subtle.deriveKey(
                    {
                        name: 'HKDF',
                        salt: hkdfSalt,
                        info: new TextEncoder().encode('mac-key'),
                        hash: 'SHA-256'
                    },
                    keyMaterial,
                    { name: 'HMAC', hash: 'SHA-256' },
                    true,
                    ['sign', 'verify']
                );

                result = {
                    encryptionKey: Array.from(
                        new Uint8Array(
                            await crypto.subtle.exportKey('raw', encKey)
                        )
                    ),
                    macKey: Array.from(
                        new Uint8Array(
                            await crypto.subtle.exportKey('raw', macKey)
                        )
                    )
                };
            } finally {
                wipe(masterKey);
                wipe(hkdfSalt);
                wipe(payload.masterKey);
            }

        } else if (action === 'hashPassword') {
            const argon = getArgon2();
            await verifyRfc9106TestVector(argon);

            const password = new Uint8Array(payload.password);
            const salt = new Uint8Array(payload.salt);

            try {
                // Production baseline: RFC 9106 §4 & OWASP: m=64 MiB (65536 KiB), t=3, p=1
                const res = await argon.hash({
                    pass: password,
                    salt,
                    time: 3,
                    mem: 65536,
                    parallelism: 1,
                    hashLen: 32,
                    type: argon.ArgonType.Argon2id
                });

                result = Array.from(res.hash);

                if (res.hash instanceof Uint8Array) {
                    wipe(res.hash);
                }
            } finally {
                wipe(password);
                wipe(salt);
                wipe(payload.password);
            }

        } else {
            throw new Error('Unknown action: ' + action);
        }

        self.postMessage({
            id,
            success: true,
            result
        });

    } catch (error) {
        self.postMessage({
            id,
            success: false,
            error: error && error.message
                ? error.message
                : 'حدث خطأ غير معروف داخل وحدة التشفير.'
        });
    }
};