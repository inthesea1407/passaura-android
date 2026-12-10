// Local biometric/platform-authenticator unlock, implemented properly with the
// WebAuthn PRF extension. This does NOT just gate the UI (an assertion alone
// proves nothing cryptographically about the vault) — instead the PRF output
// (a secret derived by the authenticator itself, tied to this credential and
// the biometric/PIN check) is used as an HKDF input to derive a wrapping key
// that encrypts the vault's real encryption/MAC keys. Only a successful
// biometric assertion on this exact device/credential can ever unwrap them.
const WebAuthnManager = {
    isSupported() {
        return !!(window.PublicKeyCredential && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable && window.crypto && window.crypto.subtle);
    },
    async isPlatformAuthenticatorAvailable() {
        try { return this.isSupported() && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); }
        catch (e) { return false; }
    },
    // Explains WHY biometric unlock isn't available, instead of the old
    // one-size-fits-all "جهازك لا يدعم البصمة". The most common real cause is
    // that the page is being opened over an insecure context (file://, or
    // http:// on a LAN IP instead of localhost) — browsers disable
    // navigator.credentials and window.crypto.subtle entirely in that case,
    // which looks identical to "no fingerprint hardware" unless you check
    // isSecureContext specifically.
    getUnavailableReason() {
        if (!window.isSecureContext) return 'الدخول بالبصمة غير متوفر حاليًا على هذا الجهاز.';
        if (!window.PublicKeyCredential) return 'Android لا يدعم هذه الميزة على هذا الجهاز.';
        if (!(window.crypto && window.crypto.subtle)) return 'هذه الميزة غير متوفرة حاليًا.';
        return 'جهازك لا يوجد به بصمة/Face ID مسجّلة على مستوى النظام، أو لا يحتوي على مستشعر متوافق. تأكد من تسجيل بصمتك في إعدادات الهاتف أولاً.';
    },
    bufferToBase64URL(buffer) {
        const bytes = new Uint8Array(buffer);
        let str = '';
        for (const charCode of bytes) str += String.fromCharCode(charCode);
        return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
    },
    base64URLToBuffer(str) {
        return Uint8Array.from(atob(str.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    },
    async deriveWrapKey(prfOutput, salt) {
        const keyMaterial = await crypto.subtle.importKey('raw', prfOutput, 'HKDF', false, ['deriveKey']);
        return crypto.subtle.deriveKey(
            { name: 'HKDF', hash: 'SHA-256', salt, info: new TextEncoder().encode('passaura-biometric-wrap-v1') },
            keyMaterial, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
        );
    },
    // Registers a new platform credential and uses its PRF output to wrap the
    // vault's session keys (encryptionKey + macKey, 32 bytes each). Throws if
    // the platform/browser doesn't support the PRF extension — callers must
    // catch this and tell the user biometric unlock isn't available here.
    async registerAndWrap(keys) {
        if (!await this.isPlatformAuthenticatorAvailable()) throw new Error(this.getUnavailableReason());
        const challenge = crypto.getRandomValues(new Uint8Array(32));
        const userId = crypto.getRandomValues(new Uint8Array(16));
        const prfSalt = crypto.getRandomValues(new Uint8Array(32));
        const credential = await navigator.credentials.create({
            publicKey: {
                challenge, rp: { name: 'PassAura Enterprise', id: window.location.hostname },
                user: { id: userId, name: 'PassAuraUser', displayName: 'PassAura Vault' },
                pubKeyCredParams: [{ alg: -7, type: 'public-key' }, { alg: -257, type: 'public-key' }],
                authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'required' },
                extensions: { prf: { eval: { first: prfSalt } } },
                timeout: 60000
            }
        });
        if (!credential) throw new Error('تم إلغاء التسجيل');
        const ext = credential.getClientExtensionResults();
        const prfOutput = ext?.prf?.results?.first;
        if (!prfOutput) throw new Error('الدخول بالبصمة غير متوفر حاليًا على هذا الجهاز');
        const aesKey = await this.deriveWrapKey(prfOutput, prfSalt);
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const combined = new Uint8Array(keys.encryptionKey.length + keys.macKey.length);
        combined.set(new Uint8Array(keys.encryptionKey), 0);
        combined.set(new Uint8Array(keys.macKey), keys.encryptionKey.length);
        const wrappedData = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, combined);
        SecureMemory.wipe(combined);
        return {
            credentialId: this.bufferToBase64URL(credential.rawId),
            iv: Array.from(iv),
            data: Array.from(new Uint8Array(wrappedData)),
            prfSalt: Array.from(prfSalt),
            keyLen: keys.encryptionKey.length
        };
    },
    // Authenticates against a previously-registered credential and unwraps the
    // vault keys. Returns { encryptionKey, macKey } as plain arrays, or throws.
    async authenticateAndUnwrap(record) {
        const rawId = this.base64URLToBuffer(record.credentialId);
        const challenge = crypto.getRandomValues(new Uint8Array(32));
        const prfSalt = new Uint8Array(record.prfSalt);
        const assertion = await navigator.credentials.get({
            publicKey: {
                challenge,
                allowCredentials: [{ id: rawId, type: 'public-key', transports: ['internal'] }],
                userVerification: 'required',
                extensions: { prf: { eval: { first: prfSalt } } },
                timeout: 60000
            }
        });
        if (!assertion) throw new Error('تم إلغاء المصادقة');
        const ext = assertion.getClientExtensionResults();
        const prfOutput = ext?.prf?.results?.first;
        if (!prfOutput) throw new Error('تعذر الحصول على مفتاح الجهاز الآمن');
        const aesKey = await this.deriveWrapKey(prfOutput, prfSalt);
        const decrypted = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(record.iv) }, aesKey, new Uint8Array(record.data)));
        const keyLen = record.keyLen || 32;
        const encryptionKey = Array.from(decrypted.slice(0, keyLen));
        const macKey = Array.from(decrypted.slice(keyLen));
        SecureMemory.wipe(decrypted);
        return { encryptionKey, macKey };
    }
};
