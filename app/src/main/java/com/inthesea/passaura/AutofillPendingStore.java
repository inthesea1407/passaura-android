package com.inthesea.passaura;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Set;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Logins that Android Autofill captured and the web vault has not imported yet.
 *
 * Why this file exists: the sealed mirror needs the user's authentication to open, but "save this
 * password?" arrives while the app is in the background and the phone may be locked, so a save cannot
 * wait for a fingerprint without losing the password the user just typed. Keeping the whole mirror
 * under the device key is what 3.12 did, and it is what made every password readable at rest.
 *
 * So only the records that exist nowhere else - the ones just captured - live here, in a small file
 * under a Keystore key with no authentication requirement, and they leave as soon as the unlocked web
 * layer imports them. Everything else is in the sealed mirror.
 *
 * Bounded on purpose: at most {@link #MAX_RECORDS} entries, oldest dropped first.
 */
public final class AutofillPendingStore {

    public static final String FILE = StorageFiles.AUTOFILL_PENDING;
    public static final String TMP_FILE = StorageFiles.AUTOFILL_PENDING_TMP;

    private static final String MAGIC = "PAURAPD1";
    private static final String ALIAS = "PassAuraAutofillPending.v1";
    private static final int MAX_RECORDS = 100;

    private final Context context;

    public AutofillPendingStore(Context context) {
        this.context = context.getApplicationContext();
    }

    public synchronized JSONArray all() {
        try {
            return read();
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    public synchronized int size() {
        return all().length();
    }

    /** Adds records that are not already stored (by id). Returns how many were added. */
    public synchronized int merge(JSONArray records) {
        if (records == null) return 0;
        try {
            JSONArray current = read();
            Set<String> ids = new java.util.HashSet<>();
            for (int i = 0; i < current.length(); i++) ids.add(current.optJSONObject(i) == null ? "" : current.optJSONObject(i).optString("id"));
            int added = 0;
            for (int i = 0; i < records.length(); i++) {
                JSONObject record = records.optJSONObject(i);
                if (record == null) continue;
                String id = record.optString("id");
                if (!id.isEmpty() && ids.contains(id)) continue;
                record.put("pending", true);
                current.put(record);
                if (!id.isEmpty()) ids.add(id);
                added++;
            }
            trim(current);
            write(current);
            return added;
        } catch (Exception e) {
            return 0;
        }
    }

    /** Save Login: replace the entry for this id (or add it), always marked pending. */
    public synchronized void upsert(VaultRecord record) {
        if (record == null || record.id == null || record.id.isEmpty()) return;
        try {
            JSONArray current = read();
            JSONArray next = new JSONArray();
            boolean replaced = false;
            for (int i = 0; i < current.length(); i++) {
                JSONObject existing = current.optJSONObject(i);
                if (existing == null) continue;
                if (record.id.equals(existing.optString("id"))) {
                    JSONObject row = VaultRepository.to(record);
                    row.put("pending", true);
                    next.put(row);
                    replaced = true;
                } else {
                    next.put(existing);
                }
            }
            if (!replaced) {
                JSONObject row = VaultRepository.to(record);
                row.put("pending", true);
                next.put(row);
            }
            trim(next);
            write(next);
        } catch (Exception ignored) { }
    }

    public synchronized void markSynced(Set<String> ids) {
        if (ids == null || ids.isEmpty()) return;
        try {
            JSONArray current = read();
            JSONArray next = new JSONArray();
            for (int i = 0; i < current.length(); i++) {
                JSONObject row = current.optJSONObject(i);
                if (row == null) continue;
                if (!ids.contains(row.optString("id"))) next.put(row);
            }
            write(next);
        } catch (Exception ignored) { }
    }

    public synchronized void delete(String id) {
        if (id == null) return;
        try {
            JSONArray current = read();
            JSONArray next = new JSONArray();
            for (int i = 0; i < current.length(); i++) {
                JSONObject row = current.optJSONObject(i);
                if (row == null) continue;
                if (!id.equals(row.optString("id"))) next.put(row);
            }
            write(next);
        } catch (Exception ignored) { }
    }

    public synchronized void wipe() {
        File file = new File(context.getFilesDir(), FILE);
        if (file.exists()) file.delete();
        File tmp = new File(context.getFilesDir(), TMP_FILE);
        if (tmp.exists()) tmp.delete();
    }

    // ---------------------------------------------------------------- storage

    private static void trim(JSONArray records) {
        while (records.length() > MAX_RECORDS) records.remove(0);
    }

    private JSONArray read() throws Exception {
        File file = new File(context.getFilesDir(), FILE);
        if (!file.exists()) return new JSONArray();
        byte[] all = readAll(file);
        int header = MAGIC.length();
        if (all.length < header + 12 + 16) throw new IllegalStateException("Invalid pending store");
        if (!MAGIC.equals(new String(all, 0, header, StandardCharsets.US_ASCII))) {
            throw new IllegalStateException("Unknown pending format");
        }
        byte[] iv = java.util.Arrays.copyOfRange(all, header, header + 12);
        byte[] ct = java.util.Arrays.copyOfRange(all, header + 12, all.length);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, iv));
        return new JSONArray(new String(cipher.doFinal(ct), StandardCharsets.UTF_8));
    }

    private void write(JSONArray records) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        byte[] iv = cipher.getIV();
        byte[] ct = cipher.doFinal(records.toString().getBytes(StandardCharsets.UTF_8));
        File tmp = new File(context.getFilesDir(), TMP_FILE);
        FileOutputStream out = new FileOutputStream(tmp, false);
        try {
            out.write(MAGIC.getBytes(StandardCharsets.US_ASCII));
            out.write(iv);
            out.write(ct);
            out.getFD().sync();
        } finally {
            out.close();
        }
        File target = new File(context.getFilesDir(), FILE);
        if (!tmp.renameTo(target)) {
            if (!(target.delete() && tmp.renameTo(target))) throw new IllegalStateException("Could not commit pending store");
        }
    }

    private static byte[] readAll(File file) throws Exception {
        FileInputStream in = new FileInputStream(file);
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toByteArray();
        } finally {
            in.close();
        }
    }

    private SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(ALIAS)) {
            java.security.Key existing = ks.getKey(ALIAS, null);
            if (existing instanceof SecretKey) return (SecretKey) existing;
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        kg.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return kg.generateKey();
    }
}
