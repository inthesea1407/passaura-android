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

    /** True when the native side has a vault file, whatever the web layer could read. */
    vaultFileExists() {
        try {
            const info = window.PassAuraAndroid.getStorageInfo ? window.PassAuraAndroid.getStorageInfo() : '';
            return !!(info && JSON.parse(info).hasVault);
        } catch (_) { return false; }
    },

    readRaw() {
        try {
            const raw = window.PassAuraAndroid.getVault() || '';
            // An empty answer is ambiguous: "no vault yet" and "the bridge refused this caller" both look
            // like "". Showing the first-time setup screen over a real vault is how a user invents a new
            // password and loses the old one, so ask the native side whether a vault file exists: if it
            // does, this is a read failure, never an empty vault.
            if (raw === '' && this.vaultFileExists()) return this.READ_ERROR;
            return raw;
        } catch (_) { return this.READ_ERROR; }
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
        if (raw && !parsed) {
            // Something came back but it is not a vault. Treat it as unreadable, never as an empty vault:
            // the next write would otherwise persist that emptiness over the real data.
            this.broken = true;
            this.reportError('read');
            if (!this.state) this.state = this.emptyState();
            return this.state;
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) parsed = this.emptyState();
        for (const s of this.STORES) if (!Array.isArray(parsed[s])) parsed[s] = [];
        if (typeof parsed._auditSeq !== 'number') parsed._auditSeq = 1;
        this.state = parsed;
        return this.state;
    },

    keyField(storeName) { return storeName === 'settings' || storeName === 'security' ? 'key' : 'id'; },

    async persist(allowEmpty) {
        if (this.broken) {
            // Try once more; if the vault became readable, reload it and ask the caller to retry.
            const raw = this.readRaw();
            if (raw === this.READ_ERROR) { this.reportError('read'); throw new Error('storage-read-failed'); }
            this.state = null; this.broken = false;
            await this.open();
            throw new Error('storage-reloaded-retry');
        }
        const json = JSON.stringify(this.state);
        const api = window.PassAuraAndroid;
        // allowEmpty is only passed by the writes that may legitimately leave the vault empty (erase all,
        // deleting the last account). Every other write goes through saveVault(), which the native layer
        // refuses when it would replace a vault that still holds accounts with one that holds none.
        const write = () => (allowEmpty && typeof api.saveVaultAllowEmpty === 'function')
            ? !!api.saveVaultAllowEmpty(json)
            : !!api.saveVault(json);
        let ok = false;
        try { ok = write(); } catch (_) { ok = false; }
        if (!ok) { try { ok = write(); } catch (_) { ok = false; } }
        if (!ok) { this.reportError('write'); throw new Error('storage-write-failed'); }
    },

    async safePersist(storeName, allowEmpty) {
        // Audit-log writes must never break a user action; everything else must surface a failure.
        if (storeName === 'audit') { try { await this.persist(allowEmpty); } catch (_) { /* best-effort */ } return; }
        await this.persist(allowEmpty);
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
        await this.safePersist(storeName, storeName === 'vault');
    },

    async clearDatabase() {
        await this.open();
        for (const s of this.STORES) this.state[s] = [];
        this.state._auditSeq = 1;
        await this.persist(true);
    },

    /** Erases every file the app wrote, in the native layer. An empty write is NOT a wipe: save() puts
     *  the Autofill list back (the native copy the Autofill service reads) and commit() keeps the
     *  previous vault as .bak. Throws when anything is still on disk. */
    async eraseEverything() {
        const api = window.PassAuraAndroid;
        if (!api || typeof api.eraseAllData !== 'function') throw new Error('erase-unsupported');
        let ok = false;
        try { ok = !!api.eraseAllData(); } catch (_) { ok = false; }
        // The in-memory copy is dropped either way, so nothing writes the old vault back on the reload.
        this.state = this.emptyState();
        this.broken = false;
        if (!ok) throw new Error('erase-failed');
        return true;
    },

    /** Merges a parsed backup into the current vault instead of replacing it.
     *  Accounts are added only when their id is not already present, so importing the same file
     *  twice adds nothing. Settings and security records are added only for keys the vault does not
     *  have yet - never the records that bind the master password or the local security state, and
     *  never the audit log. Returns how many accounts were actually added. */
    async mergeAll(json) {
        const parsed = JSON.parse(json);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Array.isArray(parsed.vault)) {
            throw new Error('invalid-vault-json');
        }
        await this.open();
        const seen = new Set();
        for (const r of this.state.vault) if (r && r.id !== undefined && r.id !== null) seen.add(String(r.id));
        let added = 0;
        for (const rec of parsed.vault) {
            if (!rec || typeof rec !== 'object') continue;
            if (rec.id !== undefined && rec.id !== null) {
                const key = String(rec.id);
                if (seen.has(key)) continue;
                seen.add(key);
            }
            this.state.vault.push(rec);
            added++;
        }
        const KEEP_LOCAL = ['auth_record', 'biometric_record', 'panic_record', 'travel_mode_archive', 'deleted_vault_items', 'db_metadata'];
        for (const store of ['settings', 'security']) {
            if (!Array.isArray(parsed[store])) continue;
            const have = new Set(this.state[store].map(r => r && r.key));
            for (const rec of parsed[store]) {
                if (!rec || rec.key === undefined || rec.key === null) continue;
                if (KEEP_LOCAL.indexOf(rec.key) >= 0 || have.has(rec.key)) continue;
                this.state[store].push(rec);
                have.add(rec.key);
            }
        }
        await this.persist();
        return { added };
    },

    /** Replaces the whole vault with a parsed backup, IN MEMORY TOO, then writes it.
     *  Writing the file behind the backend's back (a bare saveVault() call) is not enough: the next
     *  persist() - the lock audit entry, a settings write, the reload itself - puts the old in-memory
     *  state back, and the imported accounts are gone. */
    async replaceAll(json) {
        const parsed = JSON.parse(json);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)
                || !Array.isArray(parsed.vault) || !Array.isArray(parsed.settings)) {
            throw new Error('invalid-vault-json');
        }
        for (const s of this.STORES) if (!Array.isArray(parsed[s])) parsed[s] = [];
        if (typeof parsed._auditSeq !== 'number') parsed._auditSeq = 1;
        this.state = parsed;
        this.broken = false;
        await this.persist();
        return true;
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
    /** True when the vault holds at least one account. The first-screen rule needs this apart from
     *  "a vault file exists": the app writes its own bootstrap settings into that file on the very
     *  first launch, so a brand-new install already has a file and still has no vault. */
    hasAccounts() {
        try {
            const st = this.backend && this.backend.state;
            return !!(st && Array.isArray(st.vault) && st.vault.length > 0);
        } catch (_) { return false; }
    },
    getRecord(storeName, key) { return this.backend.getRecord(storeName, key); },
    getAllRecords(storeName) { return this.backend.getAllRecords(storeName); },
    deleteRecord(storeName, key) { return this.backend.deleteRecord(storeName, key); },
    clearDatabase() { return this.backend.clearDatabase(); },
    /** "Delete all data": erase the files (native) or the IndexedDB stores (browser). Rejects when the
     *  native layer reports that something is still on disk, so the screen never says "destroyed" falsely. */
    eraseEverything() {
        if (typeof this.backend.eraseEverything === 'function') return this.backend.eraseEverything();
        return this.clearDatabase();
    },
    /** Used by the import: merge a backup into the current vault, in memory and on disk. */
    mergeAll(json) {
        if (typeof this.backend.mergeAll !== 'function') return Promise.reject(new Error('storage-backend-cannot-merge'));
        return this.backend.mergeAll(json);
    },
    /** Used by the .pax import: swap the whole vault, in memory and on disk, in one step. */
    replaceAll(json) {
        if (typeof this.backend.replaceAll !== 'function') return Promise.reject(new Error('storage-backend-cannot-replace'));
        return this.backend.replaceAll(json);
    },
    /** Re-reads the vault from storage into memory WITHOUT writing anything, and returns how many
     *  accounts it holds. Needed after a native restore: the file is new, the in-memory copy is old,
     *  and the next write (an audit entry, a settings save) would put the old vault back over it. */
    async reloadFromStorage() {
        if (isNative()) {
            NativeBackend.state = null;
            NativeBackend.broken = false;
            await NativeBackend.open();
            return (NativeBackend.state.vault || []).length;
        }
        return (await IndexedDBBackend.getAllRecords('vault')).length;
    },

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
