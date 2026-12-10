package com.inthesea.passaura.security;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Holds the "shadow" list used by the decoy vault (names, usernames, sites + a random seed).
 * It is encrypted with an Android Keystore key. It deliberately is NOT protected by the master password,
 * because the decoy vault must open without knowing it. It never contains real passwords or 2FA secrets.
 */
public final class DecoyStore {
    private static final String ALIAS = "PassAuraDecoyKey.v1";
    private static final String FILE = "decoy.shadow";
    private static final int MAX_BYTES = 1024 * 1024;
    private static DecoyStore instance;
    private final Context context;

    public static synchronized DecoyStore get(Context c) {
        if (instance == null) instance = new DecoyStore(c.getApplicationContext());
        return instance;
    }

    private DecoyStore(Context c) { this.context = c; }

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

    public synchronized String get() {
        try {
            File f = new File(context.getFilesDir(), FILE);
            if (!f.isFile() || f.length() < 29 || f.length() > MAX_BYTES + 64) return "";
            byte[] all = new byte[(int) f.length()];
            FileInputStream in = new FileInputStream(f);
            try {
                int off = 0, n;
                while (off < all.length && (n = in.read(all, off, all.length - off)) > 0) off += n;
            } finally { in.close(); }
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, all, 0, 12));
            return new String(c.doFinal(all, 12, all.length - 12), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return "";
        }
    }

    /** An empty string deletes the shadow. */
    public synchronized boolean set(String json) {
        try {
            File dst = new File(context.getFilesDir(), FILE);
            if (json == null || json.length() == 0) return !dst.exists() || dst.delete();
            byte[] plain = json.getBytes(StandardCharsets.UTF_8);
            if (plain.length > MAX_BYTES) return false;
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, key());
            byte[] iv = c.getIV();
            byte[] ct = c.doFinal(plain);
            File tmp = new File(context.getFilesDir(), FILE + ".tmp");
            FileOutputStream out = new FileOutputStream(tmp);
            try { out.write(iv); out.write(ct); out.getFD().sync(); } finally { out.close(); }
            if (dst.exists() && !dst.delete()) return false;
            return tmp.renameTo(dst);
        } catch (Exception e) {
            return false;
        }
    }
}
