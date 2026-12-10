/**
 * Storage Adapter (V8).
 *
 * The rest of the app only ever talks to `DBManager` with the same API it
 * always has (open/saveRecord/getRecord/getAllRecords/deleteRecord/
 * clearDatabase/initMetadata) — it does not know or care where the data
 * actually lives. Underneath, this file picks one of two backends:
 *
 *   - NativeBackend:   when running inside the PassAura Android shell
 *                       (window.PassAuraAndroid present). Data is handed to
 *                       the Java layer as one JSON blob and stored in the
 *                       Android Keystore-encrypted vault file.
 *   - IndexedDBBackend: the original browser/PWA storage, used whenever
 *                       there's no native bridge (desktop/mobile browser).
 *
 * All records that reach either backend are already end-to-end encrypted by
 * CryptoManager before DBManager ever sees them — the adapter just moves
 * opaque blobs around; it does not add or remove encryption.
 */

// ---- Backend 1: original IndexedDB implementation (browser / PWA) ----
const IndexedDBBackend = {
    dbName: 'PassAuraDB',
    dbVersion: 5,
    db: null,

    async open() {
        if (this.db) return this.db;
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(this.dbName, this.dbVersion);
            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                if (!db.objectStoreNames.contains('vault')) db.createObjectStore('vault', { keyPath: 'id' });
                if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
                if (!db.objectStoreNames.contains('security')) db.createObjectStore('security', { keyPath: 'key' });
                if (!db.objectStoreNames.contains('audit')) db.createObjectStore('audit', { keyPath: 'id', autoIncrement: true });
            };
            request.onsuccess = (event) => { this.db = event.target.result; resolve(this.db); };
            request.onerror = () => reject(request.error);
        });
    },

    async saveRecord(storeName, data) {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, 'readwrite');
            const request = tx.objectStore(storeName).put(data);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    },

    async getRecord(storeName, key) {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, 'readonly');
            const request = tx.objectStore(storeName).get(key);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    },

    async getAllRecords(storeName) {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, 'readonly');
            const request = tx.objectStore(storeName).getAll();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    },

    async deleteRecord(storeName, key) {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(storeName, 'readwrite');
            const request = tx.objectStore(storeName).delete(key);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    },

    async clearDatabase() {
        const db = await this.open();
        for (const storeName of ['vault', 'settings', 'security', 'audit']) {
            await new Promise((resolve, reject) => {
                const tx = db.transaction(storeName, 'readwrite');
                const request = tx.objectStore(storeName).clear();
                request.onsuccess = () => resolve();
                request.onerror = () => reject(request.error);
            });
        }
    },

    async hasAnyData() {
        try {
            const [vault, settings] = await Promise.all([this.getAllRecords('vault'), this.getAllRecords('settings')]);
            return (vault && vault.length > 0) || (settings && settings.length > 0);
        } catch (_) { return false; }
    }
};

// ---- Backend 2: native Android Keystore-backed vault ----
// Everything lives in one JSON blob: { vault: [], settings: [], security: [], audit: [], _auditSeq: n }
const NativeBackend = {
    state: null,
    broken: false, // true when the stored vault exists but could not be read (never overwrite it then)
    STORES: ['vault', 'settings', 'security', 'audit'],
    READ_ERROR: '__PA_READ_ERROR__',

    emptyState() { return { vault: [], settings: [], security: [], audit: [], _auditSeq: 1 }; },

    readRaw() {
        try { return window.PassAuraAndroid.getVault() || ''; } catch (_) { return this.READ_ERROR; }
    },

    reportError(kind) {
        let detail = '';
        try { detail = window.PassAuraAndroid.getStorageError ? window.PassAuraAndroid.getStorageError() : ''; } catch (_) { /* ignore */ }
        try { window.dispatchEvent(new CustomEvent('passaura-storage-error', { detail: { kind, detail } })); } catch (_) { /* ignore */ }
    },

    async open() {
        if (this.state && !this.broken) return this.state;
        const raw = this.readRaw();
        if (raw === this.READ_ERROR) {
            // A native read failure is not an empty vault. Never initialize metadata or write over it.
            this.broken = true;
            this.reportError('read');
            if (!this.state) this.state = this.emptyState();
            return this.state;
        }
        this.broken = false;
        let parsed = null;
        if (raw) { try { parsed = JSON.parse(raw); } catch (_) { parsed = null; } }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) parsed = this.emptyState();
        for (const s of this.STORES) if (!Array.isArray(parsed[s])) parsed[s] = [];
        if (typeof parsed._auditSeq !== 'number') parsed._auditSeq = 1;
        this.state = parsed;
        return this.state;
    },

    keyField(storeName) { return storeName === 'settings' || storeName === 'security' ? 'key' : 'id'; },

    async persist() {
        if (this.broken) {
            // Try once more; if the vault became readable, reload it and ask the caller to retry.
            const raw = this.readRaw();
            if (raw === this.READ_ERROR) { this.reportError('read'); throw new Error('storage-read-failed'); }
            this.state = null; this.broken = false;
            await this.open();
            throw new Error('storage-reloaded-retry');
        }
        let ok = false;
        try { ok = !!window.PassAuraAndroid.saveVault(JSON.stringify(this.state)); } catch (_) { ok = false; }
        if (!ok) { try { ok = !!window.PassAuraAndroid.saveVault(JSON.stringify(this.state)); } catch (_) { ok = false; } }
        if (!ok) { this.reportError('write'); throw new Error('storage-write-failed'); }
    },

    async safePersist(storeName) {
        // Audit-log writes must never break a user action; everything else must surface a failure.
        if (storeName === 'audit') { try { await this.persist(); } catch (_) { /* best-effort */ } return; }
        await this.persist();
    },

    async saveRecord(storeName, data) {
        await this.open();
        const field = this.keyField(storeName);
        const arr = this.state[storeName];
        if (storeName === 'audit' && (data[field] === undefined || data[field] === null)) {
            data = { ...data, id: this.state._auditSeq++ };
        }
        const idx = arr.findIndex(r => r[field] === data[field]);
        if (idx >= 0) arr[idx] = data; else arr.push(data);
        await this.safePersist(storeName);
    },

    async getRecord(storeName, key) {
        await this.open();
        const field = this.keyField(storeName);
        return this.state[storeName].find(r => r[field] === key);
    },

    async getAllRecords(storeName) {
        await this.open();
        return this.state[storeName].slice();
    },

    async deleteRecord(storeName, key) {
        await this.open();
        const field = this.keyField(storeName);
        this.state[storeName] = this.state[storeName].filter(r => r[field] !== key);
        await this.safePersist(storeName);
    },

    async clearDatabase() {
        await this.open();
        for (const s of this.STORES) this.state[s] = [];
        this.state._auditSeq = 1;
        await this.persist();
    },

    async hasAnyData() {
        await this.open();
        return this.state.vault.length > 0 || this.state.settings.length > 0;
    }
};

const isNative = () => typeof window !== 'undefined' && !!window.PassAuraAndroid;

/**
 * One-time, non-destructive migration (V10): if we're running natively and
 * the native vault is still empty but the browser's IndexedDB has data from
 * before the Android shell existed, copy it into the native vault. The
 * IndexedDB copy is left untouched — nothing is deleted automatically here.
 */
async function migrateFromIndexedDBIfNeeded() {
    if (!isNative()) return { migrated: false };
    try {
        const nativeHasData = await NativeBackend.hasAnyData();
        if (nativeHasData) return { migrated: false };
        const idbHasData = await IndexedDBBackend.hasAnyData();
        if (!idbHasData) return { migrated: false };

        let movedVault = 0, movedSettings = 0, movedSecurity = 0, movedAudit = 0;
        for (const rec of await IndexedDBBackend.getAllRecords('vault')) { await NativeBackend.saveRecord('vault', rec); movedVault++; }
        for (const rec of await IndexedDBBackend.getAllRecords('settings')) { await NativeBackend.saveRecord('settings', rec); movedSettings++; }
        for (const rec of await IndexedDBBackend.getAllRecords('security')) { await NativeBackend.saveRecord('security', rec); movedSecurity++; }
        for (const rec of await IndexedDBBackend.getAllRecords('audit')) { await NativeBackend.saveRecord('audit', rec); movedAudit++; }

        return { migrated: true, movedVault, movedSettings, movedSecurity, movedAudit };
    } catch (e) {
        return { migrated: false, error: String(e) };
    }
}

const DBManager = {
    backend: isNative() ? NativeBackend : IndexedDBBackend,
    lastMigration: null,

    async open() {
        const result = await this.backend.open();
        if (isNative() && this.backend.broken) {
            const detail = (() => { try { return window.PassAuraAndroid.getStorageError ? window.PassAuraAndroid.getStorageError() : ''; } catch (_) { return ''; } })();
            const error = new Error('native-vault-read-failed' + (detail ? ': ' + detail : ''));
            error.code = 'PASSAURA_NATIVE_VAULT_READ_FAILED';
            throw error;
        }
        if (isNative() && this.lastMigration === null) {
            this.lastMigration = await migrateFromIndexedDBIfNeeded();
        }
        return result;
    },
    saveRecord(storeName, data) { return this.backend.saveRecord(storeName, data); },
    getRecord(storeName, key) { return this.backend.getRecord(storeName, key); },
    getAllRecords(storeName) { return this.backend.getAllRecords(storeName); },
    deleteRecord(storeName, key) { return this.backend.deleteRecord(storeName, key); },
    clearDatabase() { return this.backend.clearDatabase(); },

    async initMetadata() {
        const existing = await this.getRecord('settings', 'db_metadata');
        if (!existing) {
            await this.saveRecord('settings', {
                key: 'db_metadata',
                dbId: crypto.randomUUID(),
                createdAt: Date.now(),
                schemaVersion: IndexedDBBackend.dbVersion,
                lastModified: Date.now(),
                storageBackend: isNative() ? 'native' : 'indexeddb'
            });
        }
    }
};
