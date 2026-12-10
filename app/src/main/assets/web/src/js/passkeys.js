/* PassAura V3 — WebAuthn/Passkey manager.
 * This module handles PassAura's own platform passkey credential. It is kept
 * separate from the Android Credential Provider service: Android 14+ provider
 * integration requires the OS Credential Manager provider APIs and is gated
 * by native capability checks rather than being faked in the WebView.
 */
(function () {
    'use strict';
    const KEY = 'passkey_records';
    const b64 = b => {
        const a = new Uint8Array(b); let s = '';
        for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000));
        return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
    };
    const unb64 = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const PasskeyManager = {
        supported() { return !!(window.PublicKeyCredential && navigator.credentials && window.crypto?.subtle && window.isSecureContext); },
        async register() {
            if (!this.supported()) throw new Error('Passkeys غير متوفرة حاليًا على هذا الجهاز');
            const challenge = crypto.getRandomValues(new Uint8Array(32));
            const userId = crypto.getRandomValues(new Uint8Array(16));
            const rpId = location.hostname;
            const credential = await navigator.credentials.create({ publicKey: {
                challenge, rp: { id: rpId, name: 'PassAura' },
                user: { id: userId, name: 'passaura-user', displayName: 'PassAura User' },
                pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
                authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
                timeout: 60000
            }});
            if (!credential) throw new Error('تم إلغاء إنشاء Passkey');
            const record = { id: b64(credential.rawId), rpId, userId: b64(userId), createdAt: Date.now(), type: 'public-key', label: 'PassAura Passkey' };
            const existing = await DBManager.getRecord('settings', KEY);
            const records = Array.isArray(existing?.records) ? existing.records : [];
            records.push(record);
            await DBManager.saveRecord('settings', { key: KEY, records });
            await AuditManager.log('PASSKEY_REGISTERED', { credentialId: record.id.slice(0, 12), rpId }, window.passAuraApp?.sessionKeys?.macKey || null);
            return record;
        },
        async authenticate() {
            if (!this.supported()) throw new Error('Passkeys غير متاحة في هذا السياق');
            const record = (await DBManager.getRecord('settings', KEY))?.records?.[0];
            const allow = record ? [{ id: unb64(record.id), type: 'public-key' }] : undefined;
            const assertion = await navigator.credentials.get({ publicKey: {
                challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: allow,
                userVerification: 'required', rpId: location.hostname, timeout: 60000
            }});
            if (!assertion) throw new Error('تم إلغاء المصادقة');
            await AuditManager.log('PASSKEY_USED', { credentialId: b64(assertion.rawId).slice(0, 12) }, window.passAuraApp?.sessionKeys?.macKey || null);
            return true;
        },
        async count() { return ((await DBManager.getRecord('settings', KEY))?.records || []).length; }
    };
    window.PassAuraPasskeys = PasskeyManager;
})();
