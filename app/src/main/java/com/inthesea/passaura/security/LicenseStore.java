package com.inthesea.passaura.security;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.UUID;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Keeps the license state and this install's random device id in a file encrypted with an Android Keystore key.
 * The state itself (code, last verification time...) is produced and interpreted by the web layer (license.js);
 * this class only stores it safely. The device id is random per install: uninstalling frees nothing on the server,
 * the admin can remove the old device from the dashboard to free a slot.
 */
public final class LicenseStore {
    private static final String ALIAS = "PassAuraLicenseKey.v1";
    private static final String FILE = "license.state";
    private static LicenseStore instance;

    private final Context context;

    public static synchronized LicenseStore get(Context c) {
        if (instance == null) instance = new LicenseStore(c.getApplicationContext());
        return instance;
    }

    private LicenseStore(Context c) { this.context = c; }

    private SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (!ks.containsAlias(ALIAS)) {
            KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            kg.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build());
            return kg.generateKey();
        }
        return (SecretKey) ks.getKey(ALIAS, null);
    }

    private synchronized JSONObject load() {
        try {
            File f = new File(context.getFilesDir(), FILE);
            if (!f.isFile() || f.length() < 29) return new JSONObject();
            byte[] all = new byte[(int) f.length()];
            FileInputStream in = new FileInputStream(f);
            try {
                int off = 0, n;
                while (off < all.length && (n = in.read(all, off, all.length - off)) > 0) off += n;
            } finally { in.close(); }
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, all, 0, 12));
            byte[] plain = c.doFinal(all, 12, all.length - 12);
            return new JSONObject(new String(plain, StandardCharsets.UTF_8));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    private synchronized boolean save(JSONObject o) {
        try {
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, key());   // the Keystore generates the IV
            byte[] iv = c.getIV();
            byte[] ct = c.doFinal(o.toString().getBytes(StandardCharsets.UTF_8));
            File tmp = new File(context.getFilesDir(), FILE + ".tmp");
            FileOutputStream out = new FileOutputStream(tmp);
            try { out.write(iv); out.write(ct); out.getFD().sync(); } finally { out.close(); }
            File dst = new File(context.getFilesDir(), FILE);
            if (dst.exists() && !dst.delete()) return false;
            return tmp.renameTo(dst);
        } catch (Exception e) {
            return false;
        }
    }

    /** Random id for this install, created on first use. */
    public synchronized String deviceId() {
        JSONObject o = load();
        String id = o.optString("deviceId", "");
        if (id.length() < 16) {
            id = UUID.randomUUID().toString() + UUID.randomUUID().toString().substring(0, 8);
            try { o.put("deviceId", id); } catch (Exception ignored) { }
            save(o);
        }
        return id;
    }

    public synchronized String getState() { return load().optString("state", ""); }

    public synchronized boolean setState(String state) {
        if (state == null || state.length() > 8192) return false;
        JSONObject o = load();
        try { o.put("state", state); } catch (Exception e) { return false; }
        if (o.optString("deviceId", "").length() < 16) {
            try { o.put("deviceId", UUID.randomUUID().toString() + UUID.randomUUID().toString().substring(0, 8)); } catch (Exception ignored) { }
        }
        return save(o);
    }
}
