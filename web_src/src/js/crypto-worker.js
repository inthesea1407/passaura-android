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

let sessionEncryptionKey = null;
let rfcTestVectorVerified = false;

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

            const iv = crypto.getRandomValues(new Uint8Array(12));
            const encoded = new TextEncoder().encode(
                JSON.stringify(payload.data)
            );

            try {
                const encrypted = await crypto.subtle.encrypt(
                    { name: 'AES-GCM', iv },
                    sessionEncryptionKey,
                    encoded
                );

                result = {
                    iv: Array.from(iv),
                    data: Array.from(new Uint8Array(encrypted))
                };
            } finally {
                wipe(encoded);
            }

        } else if (action === 'decryptWithSession') {
            if (!sessionEncryptionKey) {
                throw new Error('No active session');
            }

            const decrypted = await crypto.subtle.decrypt(
                {
                    name: 'AES-GCM',
                    iv: new Uint8Array(payload.encrypted.iv)
                },
                sessionEncryptionKey,
                new Uint8Array(payload.encrypted.data)
            );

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
