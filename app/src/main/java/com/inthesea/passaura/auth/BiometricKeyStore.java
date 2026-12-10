package com.inthesea.passaura.auth;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.Charset;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Wraps the vault session keys with an Android Keystore key that can only be
 * used shortly after the user passed the device lock (fingerprint / PIN /
 * pattern). The wrapped blob is useless without that Keystore key, which never
 * leaves the secure hardware. Framework-only: no AndroidX.
 *
 * Usage: the caller first runs the system confirm-credential screen
 * (AuthActivity). Only then, within AUTH_WINDOW_SECONDS, wrap()/unwrap() work.
 */
public final class BiometricKeyStore {
    private static final String KS = "AndroidKeyStore";
    private static final String ALIAS = "PassAuraBiometricWrap.v1";
    private static final int AUTH_WINDOW_SECONDS = 30;
    private static final Charset UTF8 = Charset.forName("UTF-8");

    private static volatile String lastError = "";

    private BiometricKeyStore() {}

    /** Short reason for the last wrap()/unwrap() failure, e.g. "NOT_AUTH". Empty when none. */
    public static String lastError() { return lastError; }

    private static String codeFor(Exception e) {
        String n = e.getClass().getSimpleName();
        if (n.contains("UserNotAuthenticated")) return "NOT_AUTH";
        if (n.contains("KeyPermanentlyInvalidated")) return "KEY_INVALID";
        return n.length() == 0 ? "UNKNOWN" : n;
    }

    public static synchronized void clear() {
        try {
            KeyStore ks = KeyStore.getInstance(KS);
            ks.load(null);
            if (ks.containsAlias(ALIAS)) ks.deleteEntry(ALIAS);
        } catch (Exception ignored) {}
    }

    private static SecretKey createKey() throws Exception {
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KS);
        kg.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setUserAuthenticationRequired(true)
                .setUserAuthenticationValidityDurationSeconds(AUTH_WINDOW_SECONDS)
                .build());
        return kg.generateKey();
    }

    /** Returns "ivBase64:cipherBase64", or null on any failure. */
    public static synchronized String wrap(String secret) {
        lastError = "";
        if (secret == null || secret.length() == 0) { lastError = "EMPTY_SECRET"; return null; }
        try {
            clear(); // always start from a fresh key when (re)enabling
            SecretKey key = createKey();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key);
            byte[] iv = cipher.getIV();
            byte[] ct = cipher.doFinal(secret.getBytes(UTF8));
            return Base64.encodeToString(iv, Base64.NO_WRAP) + ":"
                    + Base64.encodeToString(ct, Base64.NO_WRAP);
        } catch (Exception e) {
            lastError = codeFor(e);
            clear();
            return null;
        }
    }

    /** Returns the original secret, or null (not authenticated / key invalidated / bad blob). */
    public static synchronized String unwrap(String blob) {
        lastError = "";
        if (blob == null) { lastError = "NO_BLOB"; return null; }
        try {
            int sep = blob.indexOf(':');
            if (sep <= 0) { lastError = "BAD_BLOB"; return null; }
            byte[] iv = Base64.decode(blob.substring(0, sep), Base64.NO_WRAP);
            byte[] ct = Base64.decode(blob.substring(sep + 1), Base64.NO_WRAP);
            KeyStore ks = KeyStore.getInstance(KS);
            ks.load(null);
            if (!ks.containsAlias(ALIAS)) { lastError = "KEY_MISSING"; return null; }
            SecretKey key = (SecretKey) ks.getKey(ALIAS, null);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, iv));
            return new String(cipher.doFinal(ct), UTF8);
        } catch (Exception e) {
            lastError = codeFor(e);
            return null;
        }
    }
}
