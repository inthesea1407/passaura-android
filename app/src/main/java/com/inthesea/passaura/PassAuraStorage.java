package com.inthesea.passaura;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Android-side encrypted container.
 *
 * The Web layer still owns the application's master-password encryption.
 * This layer adds an OS-keystore-backed AES-GCM envelope around the whole
 * native store. The key itself is never written to the filesystem.
 *
 * Writes are atomic: data is written to a temporary file, flushed, then
 * renamed into place. This prevents a power loss during a write from leaving
 * a half-written vault.
 */
public final class PassAuraStorage {
    private static final String KS = "AndroidKeyStore";
    private static final String ALIAS = "PassAuraVaultKey.v2";
    private static final String LEGACY_ALIAS = "PassAuraVaultKey.v1";
    // The names live in StorageFiles so the erase path and the write path can never drift apart.
    private static final String FILE = StorageFiles.VAULT;
    private static final String TMP_FILE = StorageFiles.VAULT_TMP;
    private static final String BAK_FILE = StorageFiles.VAULT_BAK;
    private static final String UNREADABLE_FILE = StorageFiles.VAULT_UNREADABLE;
    public static final String READ_ERROR_MARKER = "__PA_READ_ERROR__";
    private static final String AUDIT_FILE = StorageFiles.AUTOFILL_AUDIT;
    private static final String AUDIT_TMP_FILE = StorageFiles.AUTOFILL_AUDIT_TMP;
    private static final String AUDIT_MAGIC = "PAURA_AUD1";
    private static final String MAGIC = "PAURA2";

    private final Context context;
    private final File externalDir;

    private volatile String lastError = "";
    private volatile String ramCache;
    private volatile long cacheExpiresAt;

    private static PassAuraStorage instance;

    /** Single shared instance so the WebView bridge, the Autofill service and the
     *  save/auth activities always see the same file and the same cache. */
    public static synchronized PassAuraStorage get(Context context) {
        if (instance == null) instance = new PassAuraStorage(context);
        return instance;
    }

    public PassAuraStorage(Context context) {
        this.context = context.getApplicationContext();
        File ext = this.context.getExternalFilesDir("PassAura");
        externalDir = ext;
        if (ext != null) ext.mkdirs();
    }

    private SecretKey getOrCreateKey(String alias) throws Exception {
        KeyStore ks = KeyStore.getInstance(KS);
        ks.load(null);

        if (ks.containsAlias(alias)) {
            java.security.Key existing = ks.getKey(alias, null);
            if (existing instanceof SecretKey) return (SecretKey) existing;
        }

        // AndroidKeyStore only accepts a KeyGenParameterSpec; KeyGenerator.init(256)
        // throws there, which made every save fail silently (nothing persisted on disk).
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KS);
        kg.init(new KeyGenParameterSpec.Builder(
                alias, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return kg.generateKey();
    }

    private SecretKey currentKey() throws Exception {
        return getOrCreateKey(ALIAS);
    }

    private SecretKey legacyKey() throws Exception {
        KeyStore ks = KeyStore.getInstance(KS);
        ks.load(null);
        if (!ks.containsAlias(LEGACY_ALIAS)) return null;
        return ((KeyStore.SecretKeyEntry) ks.getEntry(LEGACY_ALIAS, null))
                .getSecretKey();
    }

    /**
     * Web-facing save. The web layer never sees the native "autofill" list, so
     * whatever it sends must not overwrite it: the list already on disk is
     * carried over into the new payload.
     */
    public synchronized void save(String json) throws Exception {
        if (json == null || json.isEmpty()) throw new IOException("Empty vault");
        JSONObject parsed = new JSONObject(json);
        // 3.12 kept the Autofill mirror in this file as plaintext. 3.13 keeps it sealed in its own file,
        // so a write from the web layer must first move what is still here, then drop the key: carrying it
        // over (as this method used to) would put every password back into the Keystore-only container.
        try {
            AutofillMigration.migrate(context);
        } catch (Exception loadFailure) {
            // An existing file we cannot decrypt must never be overwritten without a copy.
            preserveUnreadable();
        }
        parsed.remove(AutofillMigration.LEGACY_KEY);
        commit(parsed.toString());
    }

    private void preserveUnreadable() {
        try {
            File main = new File(context.getFilesDir(), FILE);
            File keepCopy = new File(context.getFilesDir(), UNREADABLE_FILE);
            if (main.exists() && !keepCopy.exists()) copyFile(main, keepCopy);
        } catch (Exception ignored) { }
    }

    private static void copyFile(File from, File to) throws IOException {
        try (FileInputStream in = new FileInputStream(from);
             FileOutputStream out = new FileOutputStream(to, false)) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            out.getFD().sync();
        }
    }

    /** Vault JSON handed to the WebView / exports: never contains plaintext autofill credentials. */
    public synchronized String readVaultForWeb() {
        try {
            JSONObject root = new JSONObject(load());
            root.remove("autofill");
            return root.toString();
        } catch (Exception e) {
            return "";
        }
    }

    /** Like readVaultForWeb() but tells the web layer apart "unreadable" from "empty": returns READ_ERROR_MARKER on failure. */
    public synchronized String readVaultForWebStrict() {
        try {
            JSONObject root = new JSONObject(load());
            root.remove("autofill");
            return root.toString();
        } catch (Exception e) {
            lastError = describe(e);
            return READ_ERROR_MARKER;
        }
    }

    private static String describe(Throwable e) {
        String m = e.getMessage();
        return e.getClass().getSimpleName() + (m == null ? "" : ": " + m);
    }

    public String lastError() { return lastError; }

    /** يستخدمه الجسر لما يمسك Throwable بره writeVault. */
    public void setLastError(String message) { lastError = message == null ? "" : message; }

    /** Raw commit used by the native repository (keeps the autofill list intact). */
    public synchronized void commit(String json) throws Exception {
        if (json == null || json.isEmpty()) throw new IOException("Empty vault");

        // Validate the outer structure before committing it.
        JSONObject parsed = new JSONObject(json);
        if (!parsed.has("vault") || !parsed.has("settings")) {
            throw new IOException("Invalid PassAura vault schema");
        }

        // AndroidKeyStore keys require the provider to generate the IV (randomized encryption).
        // Passing our own GCMParameterSpec on ENCRYPT throws "Caller-provided IV not permitted",
        // which made every save fail and showed "could not access the local database".
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, currentKey());
        byte[] iv = cipher.getIV();
        if (iv == null || iv.length != 12) throw new IOException("Unexpected GCM IV length");

        byte[] ciphertext = cipher.doFinal(
                json.getBytes(StandardCharsets.UTF_8));

        File target = new File(context.getFilesDir(), FILE);
        File tmp = new File(context.getFilesDir(), TMP_FILE);

        try (FileOutputStream out = new FileOutputStream(tmp, false)) {
            out.write(MAGIC.getBytes(StandardCharsets.US_ASCII));
            out.write(iv);
            out.write(ciphertext);
            out.getFD().sync();
        }

        // Keep the previous good file as a backup, then replace atomically. The old code deleted the
        // target first, so being killed between delete and rename (e.g. swiping the app away) lost the vault.
        if (target.exists()) {
            try { copyFile(target, new File(context.getFilesDir(), BAK_FILE)); } catch (Exception ignored) { }
        }
        try {
            java.nio.file.Files.move(tmp.toPath(), target.toPath(),
                    java.nio.file.StandardCopyOption.REPLACE_EXISTING,
                    java.nio.file.StandardCopyOption.ATOMIC_MOVE);
        } catch (Exception atomicFailure) {
            try {
                java.nio.file.Files.move(tmp.toPath(), target.toPath(),
                        java.nio.file.StandardCopyOption.REPLACE_EXISTING);
            } catch (Exception moveFailure) {
                if (!tmp.renameTo(target)) throw new IOException("Could not commit vault");
            }
        }

        setRamCache(json, 2 * 60 * 1000L);
    }

    public synchronized String load() throws Exception {
        if (ramCache != null && System.currentTimeMillis() < cacheExpiresAt) {
            return ramCache;
        }

        File file = new File(context.getFilesDir(), FILE);
        File tmp = new File(context.getFilesDir(), TMP_FILE);
        File bak = new File(context.getFilesDir(), BAK_FILE);

        if (!file.exists()) {
            // The main file is missing: an interrupted write leaves a complete, synced .tmp (or the .bak).
            String recovered = recoverFrom(tmp, file);
            if (recovered == null) recovered = recoverFrom(bak, file);
            if (recovered != null) return recovered;
            return emptyVault();
        }

        try {
            String plain = decryptFile(file, currentKey(), MAGIC);
            validate(plain);
            setRamCache(plain, 2 * 60 * 1000L);
            return plain;
        } catch (Exception currentFailure) {
            // Compatibility path for V8-V10 installations.
            SecretKey oldKey = null;
            try { oldKey = legacyKey(); } catch (Exception ignored) { }
            if (oldKey != null) {
                try {
                    String old = decryptFile(file, oldKey, "PAURA1");
                    validate(old);
                    commit(old); // migrate immediately to the current format
                    return old;
                } catch (Exception ignored) { }
            }
            // Last resort: the previous good copy.
            String fromBak = null;
            try {
                if (bak.exists()) {
                    fromBak = decryptFile(bak, currentKey(), MAGIC);
                    validate(fromBak);
                }
            } catch (Exception ignored) { fromBak = null; }
            if (fromBak != null) {
                preserveUnreadable();
                setRamCache(fromBak, 2 * 60 * 1000L);
                return fromBak;
            }
            throw currentFailure;
        }
    }

    /** Tries to read an encrypted candidate and, if valid, promotes it to the main vault file. */
    private String recoverFrom(File candidate, File mainFile) {
        if (!candidate.exists()) return null;
        try {
            String plain = decryptFile(candidate, currentKey(), MAGIC);
            validate(plain);
            copyFile(candidate, mainFile);
            setRamCache(plain, 2 * 60 * 1000L);
            return plain;
        } catch (Exception e) {
            return null;
        }
    }

    private String decryptFile(File file, SecretKey key, String expectedMagic)
            throws Exception {
        byte[] all;
        try (FileInputStream in = new FileInputStream(file);
             ByteArrayOutputStream buffer = new ByteArrayOutputStream()) {

            byte[] bytes = new byte[8192];
            int n;
            while ((n = in.read(bytes)) > 0) {
                buffer.write(bytes, 0, n);
            }
            all = buffer.toByteArray();
        }

        int header = expectedMagic.length();
        if (all.length < header + 12 + 16) {
            throw new IOException("Invalid vault");
        }

        String magic = new String(
                all, 0, header, StandardCharsets.US_ASCII);
        if (!expectedMagic.equals(magic)) {
            throw new IOException("Unknown vault format");
        }

        byte[] iv = java.util.Arrays.copyOfRange(
                all, header, header + 12);
        byte[] ciphertext = java.util.Arrays.copyOfRange(
                all, header + 12, all.length);

        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(
                Cipher.DECRYPT_MODE,
                key,
                new GCMParameterSpec(128, iv));

        return new String(
                cipher.doFinal(ciphertext),
                StandardCharsets.UTF_8);
    }

    private static void validate(String json) throws Exception {
        JSONObject root = new JSONObject(json);
        if (!root.has("vault") || !root.has("settings")) {
            throw new IOException("Invalid PassAura vault schema");
        }
        if (!(root.opt("vault") instanceof JSONArray)) {
            throw new IOException("Invalid vault array");
        }
    }

    private static String emptyVault() {
        return "{\"vault\":[],\"settings\":[],\"security\":[],\"audit\":[],\"_auditSeq\":1}";
    }

    public synchronized boolean writeVault(String json) {
        return writeVault(json, false);
    }

    /** allowEmpty=false: refuses to replace a vault that still holds accounts with one that holds none.
     *  Every legitimate empty write (erase all data, deleting the last account) passes allowEmpty=true.
     *  This is the last line of defence: a web layer that lost its state, or a write that runs after a
     *  failed import, can no longer wipe the user's accounts. */
    public synchronized boolean writeVault(String json, boolean allowEmpty) {
        try {
            if (!allowEmpty && isEmptyVaultJson(json) && currentHasAccounts()) {
                lastError = "refused-empty-vault";
                return false;
            }
            save(json);
            lastError = "";
            return true;
        } catch (Throwable e) {
            // Throwable مش Exception: أى Error (OOM، StackOverflow، AssertionError) لازم يتكتب
            // فى lastError بدل ما يتحول لرفض صامت. (١ يناير — الفحص السحابى.)
            lastError = describe(e);
            return false;
        }
    }

    private static boolean isEmptyVaultJson(String json) {
        try {
            JSONArray v = new JSONObject(json).optJSONArray("vault");
            return v == null || v.length() == 0;
        } catch (Exception e) {
            return false;   // not parseable: save() rejects it anyway
        }
    }

    /** true when the stored vault cannot be read: never overwrite what we cannot read with nothing. */
    private boolean currentHasAccounts() {
        try {
            JSONArray v = new JSONObject(load()).optJSONArray("vault");
            return v != null && v.length() > 0;
        } catch (Exception e) {
            return true;
        }
    }

    public synchronized String readVault() {
        try {
            return load();
        } catch (Exception e) {
            return "";
        }
    }

    /**
     * Erases every data file this app wrote: the vault, its .tmp/.bak/.unreadable copies, the Autofill
     * list and its audit log, the cookie vault, the decoy shadow and the in-app backups.
     *
     * This is what "delete all data" calls. An empty write is NOT a wipe: save() puts the Autofill list
     * back and commit() keeps the previous vault as .bak, so the old version left the user's logins on
     * disk after telling them everything was destroyed. Returns true only when nothing is left.
     */
    public synchronized boolean deleteVault() {
        clearCache();
        boolean ok = StorageFiles.eraseAll(context.getFilesDir(), externalDir, context.getCacheDir());
        lastError = ok ? "" : "could-not-erase-all-data";
        return ok;
    }

    public synchronized void clear() {
        deleteVault();
    }

    /** Names of the data files still on disk (empty when the wipe is complete). */
    public synchronized java.util.List<String> remainingDataFiles() {
        return StorageFiles.remaining(context.getFilesDir());
    }

    public boolean exists() {
        return new File(context.getFilesDir(), FILE).exists();
    }

    public File externalDir() {
        return externalDir;
    }

    public synchronized void setRamCache(String value, long ttlMs) {
        ramCache = value;
        cacheExpiresAt = System.currentTimeMillis()
                + Math.max(0L, ttlMs);
    }

    public synchronized void clearCache() {
        ramCache = null;
        cacheExpiresAt = 0L;
    }

    public synchronized String getCacheStatusJson() {
        JSONObject o = new JSONObject();
        try {
            boolean active = ramCache != null
                    && System.currentTimeMillis() < cacheExpiresAt;
            o.put("active", active);
            o.put("expiresAt", active ? cacheExpiresAt : 0);
        } catch (Exception ignored) {}
        return o.toString();
    }

    public String getStorageInfoJson() {
        JSONObject o = new JSONObject();
        try {
            o.put("defaultMode", "PRIVATE_ENCRYPTED_KEYSTORE");
            o.put("hasVault", exists());
            o.put("externalBackupDir",
                    externalDir == null ? "" : externalDir.getAbsolutePath());
            o.put("rootDetected", detectRoot());
            o.put("format", MAGIC);
            o.put("cacheTtlMs", 120000);
            // The honest answer to "is the key hardware-backed?" is per device, so it is read at
            // runtime instead of claimed in the docs: a key inside the TEE/StrongBox says true, a
            // software-backed Keystore on a device without one says false.
            o.put("keyInsideSecureHardware", keyInsideSecureHardware());
            o.put("keySecurityLevel", keySecurityLevel());
        } catch (Exception ignored) {}
        return o.toString();
    }

    /** True when the Android Keystore reports the vault key as living in secure hardware. */
    private boolean keyInsideSecureHardware() {
        try {
            KeyStore ks = KeyStore.getInstance(KS);
            ks.load(null);
            if (!ks.containsAlias(ALIAS)) return false;
            java.security.KeyStore.SecretKeyEntry entry =
                    (java.security.KeyStore.SecretKeyEntry) ks.getEntry(ALIAS, null);
            if (entry == null) return false;
            android.security.keystore.KeyInfo info = (android.security.keystore.KeyInfo)
                    javax.crypto.SecretKeyFactory.getInstance(entry.getSecretKey().getAlgorithm(), KS)
                            .getKeySpec(entry.getSecretKey(), android.security.keystore.KeyInfo.class);
            return info != null && info.isInsideSecureHardware();
        } catch (Throwable t) {
            return false;   // unknown is reported as "not confirmed", never as "yes"
        }
    }

    /** "strongbox" / "tee" / "software" when the Keystore can say, else "unknown". */
    private String keySecurityLevel() {
        try {
            KeyStore ks = KeyStore.getInstance(KS);
            ks.load(null);
            if (!ks.containsAlias(ALIAS)) return "missing";
            java.security.KeyStore.SecretKeyEntry entry =
                    (java.security.KeyStore.SecretKeyEntry) ks.getEntry(ALIAS, null);
            android.security.keystore.KeyInfo info = (android.security.keystore.KeyInfo)
                    javax.crypto.SecretKeyFactory.getInstance(entry.getSecretKey().getAlgorithm(), KS)
                            .getKeySpec(entry.getSecretKey(), android.security.keystore.KeyInfo.class);
            if (info == null) return "unknown";
            if (android.os.Build.VERSION.SDK_INT >= 28 && info.getSecurityLevel()
                    == android.security.keystore.KeyProperties.SECURITY_LEVEL_STRONGBOX) return "strongbox";
            return info.isInsideSecureHardware() ? "tee" : "software";
        } catch (Throwable t) {
            return "unknown";
        }
    }

    /** Append a native Autofill/TrustGuard event without mixing it into the JS vault blob. */
    public synchronized void appendAutofillAudit(String action, String trustLevel,
                                                  String domain, String packageName,
                                                  String reason) {
        try {
            JSONArray entries = readAutofillAudit();
            String prevHash = entries.length() == 0 ? "GENESIS"
                    : entries.getJSONObject(entries.length() - 1).optString("hash", "GENESIS");
            JSONObject payload = new JSONObject();
            payload.put("timestamp", System.currentTimeMillis());
            payload.put("action", action == null ? "" : action);
            payload.put("trustLevel", trustLevel == null ? "" : trustLevel);
            payload.put("domain", domain == null ? "" : domain);
            payload.put("packageName", packageName == null ? "" : packageName);
            payload.put("reason", reason == null ? "" : reason);
            String payloadText = payload.toString();
            String hash = sha256(prevHash + payloadText);
            payload.put("prevHash", prevHash);
            payload.put("hash", hash);
            entries.put(payload);
            while (entries.length() > 500) entries.remove(0);
            writeEncryptedJson(AUDIT_FILE, AUDIT_TMP_FILE, AUDIT_MAGIC, entries.toString());
        } catch (Exception ignored) {
            // Autofill must never fail because local audit logging failed.
        }
    }

    public synchronized String readAutofillAuditJson() {
        try {
            return readAutofillAudit().toString();
        } catch (Exception e) {
            return "[]";
        }
    }

    private JSONArray readAutofillAudit() throws Exception {
        File file = new File(context.getFilesDir(), AUDIT_FILE);
        if (!file.exists()) return new JSONArray();
        String json = decryptFile(file, currentKey(), AUDIT_MAGIC);
        return new JSONArray(json);
    }

    private void writeEncryptedJson(String fileName, String tmpName, String magic, String json) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, currentKey());
        byte[] iv = cipher.getIV();
        if (iv == null || iv.length != 12) throw new IOException("Unexpected GCM IV length");
        byte[] ciphertext = cipher.doFinal(json.getBytes(StandardCharsets.UTF_8));
        File target = new File(context.getFilesDir(), fileName);
        File tmp = new File(context.getFilesDir(), tmpName);
        try (FileOutputStream out = new FileOutputStream(tmp, false)) {
            out.write(magic.getBytes(StandardCharsets.US_ASCII));
            out.write(iv);
            out.write(ciphertext);
            out.getFD().sync();
        }
        if (target.exists() && !target.delete()) throw new IOException("Could not replace audit");
        if (!tmp.renameTo(target)) throw new IOException("Could not commit audit");
    }

    private static String sha256(String input) throws Exception {
        java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
        byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
        StringBuilder out = new StringBuilder(digest.length * 2);
        for (byte b : digest) out.append(String.format(java.util.Locale.ROOT, "%02x", b & 0xff));
        return out.toString();
    }

    private static boolean detectRoot() {
        String[] paths = {
                "/system/bin/su",
                "/system/xbin/su",
                "/sbin/su",
                "/data/adb/magisk"
        };
        for (String path : paths) {
            if (new File(path).exists()) return true;
        }
        return false;
    }
}
