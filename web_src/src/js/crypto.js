const SecureMemory = { wipe(array) { if (array instanceof Uint8Array || array instanceof Uint32Array) array.fill(0); } };

function constantTimeEqual(a, b) {
    if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array)) return false;
    if (a.length !== b.length) return false;
    let mismatch = 0;
    for (let i = 0; i < a.length; i++) mismatch |= a[i] ^ b[i];
    return mismatch === 0;
}

const CryptoManager = {
    worker: null, requestId: 0, pendingRequests: new Map(), currentAlgoVersion: 'argon2id-aes256gcm-v1',
    workerAvailable: false, localSessionKey: null,
    init() {
        try {
            this.worker = new Worker('src/js/crypto-worker.js');
        } catch (constructErr) {
            // Some restrictive/sandboxed preview environments (opaque/null
            // origin, iframe sandbox without allow-same-origin, etc.) throw
            // synchronously right here. Previously this left CryptoManager.worker
            // stuck at null forever with no fallback — every future crypto call
            // (setup vault, login...) would crash with "Cannot read properties
            // of null (reading 'postMessage')" the instant a button was clicked.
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
        // Without this, a worker that fails to load (404, blocked script, CSP
        // issue, sandboxed/opaque-origin preview, etc.) fails completely
        // silently: every pending request just hangs forever with no error
        // and no feedback — a button click would appear to do nothing.
        this.worker.onerror = (err) => {
            const cause = [err && err.message, err && err.filename ? '(' + String(err.filename).split('/').pop() + ':' + (err.lineno || 0) + ')' : ''].filter(Boolean).join(' ');
            const message = 'خطأ في وحدة التشفير' + (cause ? ': ' + cause : '') + '. أعد المحاولة.';
            for (const [id, pending] of this.pendingRequests) { clearTimeout(pending.timeoutId); pending.reject(new Error(message)); }
            this.pendingRequests.clear();
            console.error('CryptoManager worker error:', err);
            // Self-heal: drop the broken worker and start a fresh one for the next request.
            try { if (this.worker) this.worker.terminate(); } catch (_) { /* ignore */ }
            this.worker = null;
            setTimeout(() => { try { this.init(); } catch (_) { this.workerAvailable = false; } }, 0);
        };
    },
    // Rejects every in-flight request quietly (used when the session is closed on purpose, e.g. auto-lock),
    // so nothing is left hanging until a timeout turns into a confusing error banner later.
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
            // Guard against a worker that never responds at all (e.g. it loaded
            // but the WASM/argon2 module inside it failed silently) — without
            // this, awaiting a stuck request hangs the whole UI forever.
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
    // Mirrors crypto-worker.js exactly, but runs on the main thread. Used only
    // when a real Worker couldn't be created at all. Requires the same argon2
    // library to already be loaded in the main document (see index.html).
    async runLocally(action, payload) {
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
            const encoded = new TextEncoder().encode(JSON.stringify(payload.data));
            const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.localSessionKey, encoded);
            return { iv: Array.from(iv), data: Array.from(new Uint8Array(encrypted)) };
        } else if (action === 'decryptWithSession') {
            if (!this.localSessionKey) throw new Error('No active session');
            const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(payload.encrypted.iv) }, this.localSessionKey, new Uint8Array(payload.encrypted.data));
            return JSON.parse(new TextDecoder().decode(decrypted));
        } else if (action === 'deriveKey') {
            if (typeof argon2 === 'undefined') throw new Error('مكتبة argon2 غير محمّلة (تحقق من الاتصال بالإنترنت أو من CSP)');
            const res = await argon2.hash({ pass: new Uint8Array(payload.password), salt: new Uint8Array(payload.salt), time: payload.params?.time || 3, mem: payload.params?.mem || 65536, parallelism: payload.params?.parallelism || 2, hashLen: 32, type: argon2.ArgonType.Argon2id });
            return Array.from(res.hash);
        } else if (action === 'deriveSubKeys') {
            const keyMaterial = await crypto.subtle.importKey('raw', new Uint8Array(payload.masterKey), 'HKDF', false, ['deriveKey']);
            const encKey = await crypto.subtle.deriveKey({ name: 'HKDF', salt: new Uint8Array(payload.hkdfSalt), info: new TextEncoder().encode('encryption-key'), hash: 'SHA-256' }, keyMaterial, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
            const macKey = await crypto.subtle.deriveKey({ name: 'HKDF', salt: new Uint8Array(payload.hkdfSalt), info: new TextEncoder().encode('mac-key'), hash: 'SHA-256' }, keyMaterial, { name: 'HMAC', hash: 'SHA-256' }, true, ['sign', 'verify']);
            return { encryptionKey: Array.from(new Uint8Array(await crypto.subtle.exportKey('raw', encKey))), macKey: Array.from(new Uint8Array(await crypto.subtle.exportKey('raw', macKey))) };
        } else if (action === 'hashPassword') {
            if (typeof argon2 === 'undefined') throw new Error('مكتبة argon2 غير محمّلة (تحقق من الاتصال بالإنترنت أو من CSP)');
            const res = await argon2.hash({ pass: new Uint8Array(payload.password), salt: new Uint8Array(payload.salt), time: 3, mem: 65536, parallelism: 2, hashLen: 32, type: argon2.ArgonType.Argon2id });
            return Array.from(res.hash);
        }
        throw new Error('Unknown action: ' + action);
    },
    async getAdaptiveArgon2Params() {
        const isHighEnd = (navigator.deviceMemory || 4) >= 8 && (navigator.hardwareConcurrency || 4) >= 8;
        return { time: 3, mem: isHighEnd ? 262144 : 65536, parallelism: isHighEnd ? 4 : 2, hashLen: 32, type: 2 };
    },
    async setupVault(password) {
        const hkdfSalt = crypto.getRandomValues(new Uint8Array(32));
        const authSalt = crypto.getRandomValues(new Uint8Array(16));
        const passwordUint8 = new TextEncoder().encode(password);
        const params = await this.getAdaptiveArgon2Params();
        const masterKey = await this.sendToWorker('deriveKey', { password: Array.from(passwordUint8), salt: Array.from(authSalt), params });
        SecureMemory.wipe(passwordUint8);
        const keys = await this.sendToWorker('deriveSubKeys', { masterKey, hkdfSalt: Array.from(hkdfSalt) });
        SecureMemory.wipe(new Uint8Array(masterKey));
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const tempKey = await crypto.subtle.importKey('raw', new Uint8Array(keys.encryptionKey), { name: 'AES-GCM' }, true, ['encrypt']);
        const encoded = new TextEncoder().encode('AUTH_PROOF_V1');
        const encData = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, tempKey, encoded);
        SecureMemory.wipe(new Uint8Array(keys.encryptionKey));
        return { algoVersion: this.currentAlgoVersion, hkdfSalt: Array.from(hkdfSalt), authSalt: Array.from(authSalt), iv: Array.from(iv), proof: { iv: Array.from(iv), data: Array.from(new Uint8Array(encData)) }, encryptionKeyBackup: Array.from(new Uint8Array(await crypto.subtle.exportKey('raw', tempKey))), macKeyBackup: Array.from(new Uint8Array(keys.macKey)) };
    },
    async verifyPassword(password, storedRecord) {
        try {
            const passwordUint8 = new TextEncoder().encode(password);
            const authSalt = new Uint8Array(storedRecord.authSalt);
            const params = await this.getAdaptiveArgon2Params();
            const masterKey = await this.sendToWorker('deriveKey', { password: Array.from(passwordUint8), salt: Array.from(authSalt), params });
            SecureMemory.wipe(passwordUint8);
            const keys = await this.sendToWorker('deriveSubKeys', { masterKey, hkdfSalt: storedRecord.hkdfSalt });
            SecureMemory.wipe(new Uint8Array(masterKey));
            const tempKey = await crypto.subtle.importKey('raw', new Uint8Array(keys.encryptionKey), { name: 'AES-GCM' }, false, ['decrypt']);
            const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(storedRecord.proof.iv) }, tempKey, new Uint8Array(storedRecord.proof.data));
            if (new TextDecoder().decode(decrypted) === 'AUTH_PROOF_V1') return { encryptionKey: new Uint8Array(keys.encryptionKey), macKey: new Uint8Array(keys.macKey) };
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