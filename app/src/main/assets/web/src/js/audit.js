const AuditManager = {
    async log(action, details = {}, macKey = null) {
        const lastEntry = await this.getLastEntry();
        const prevHash = lastEntry ? lastEntry.hash : 'GENESIS';
        const payload = { timestamp: Date.now(), action, details, prevHash };
        const payloadString = JSON.stringify(payload);
        let hmac = null;
        if (macKey) {
            // Coerce defensively: importKey('raw', ...) demands a real
            // BufferSource (Uint8Array/ArrayBuffer), not a plain JS array. A
            // caller once passed a plain array here (see crypto.js
            // verifyPassword's history) and it took down every login. Wrapping
            // here means that class of bug can't resurface even if a future
            // caller forgets to wrap its own key first.
            const hmacKey = await crypto.subtle.importKey('raw', new Uint8Array(macKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
            const signature = await crypto.subtle.sign('HMAC', hmacKey, new TextEncoder().encode(payloadString));
            hmac = Array.from(new Uint8Array(signature));
        }
        const entry = { payload: payloadString, hmac: hmac, hash: await this.calculateHash(payloadString, prevHash) };
        await DBManager.saveRecord('audit', entry);
    },
    async calculateHash(payload, prevHash) {
        const dataToHash = new TextEncoder().encode(prevHash + payload);
        const hashBuffer = await crypto.subtle.digest('SHA-256', dataToHash);
        return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join('');
    },
    async getLastEntry() {
        const entries = await DBManager.getAllRecords('audit');
        return entries.length > 0 ? entries[entries.length - 1] : null;
    },
    async getAll() { return await DBManager.getAllRecords('audit'); },
    async verifyIntegrity(macKey = null) {
        const entries = await DBManager.getAllRecords('audit');
        let prevHash = 'GENESIS';
        for (const entry of entries) {
            const calculatedHash = await this.calculateHash(entry.payload, prevHash);
            if (calculatedHash !== entry.hash) return false;
            if (macKey && entry.hmac) {
                const hmacKey = await crypto.subtle.importKey('raw', new Uint8Array(macKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
                const isValid = await crypto.subtle.verify('HMAC', hmacKey, new Uint8Array(entry.hmac), new TextEncoder().encode(entry.payload));
                if (!isValid) return false;
            }
            prevHash = entry.hash;
        }
        return true;
    }
};