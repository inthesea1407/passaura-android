package com.inthesea.passaura.auth;

import android.app.KeyguardManager;
import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.inthesea.passaura.autofill.AutofillMirrorStore;

import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * The Android Keystore key that wraps the Autofill mirror's data key, and refuses to work until the
 * user passed the device lock.
 *
 * 3.12's mistake was a Keystore key with no authentication requirement: the key was there, so any code
 * running as the app could unwrap the mirror on an unlocked phone. This key is created with
 * setUserAuthenticationRequired(true) and a 30-second validity window, so the Keystore itself refuses
 * every operation until a fingerprint / PIN / pattern was accepted moments before. The app never sees
 * the fingerprint or the PIN; the key never leaves the secure hardware.
 *
 * Consequence: a device without a secure lock screen cannot have this key at all. Then no mirror is
 * stored (AutofillMirrorStore.save() refuses), which is the fail-closed choice: rather than keep
 * passwords under a key that needs nobody, PassAura stops caching them for Autofill.
 */
public final class AutofillDeviceKey implements AutofillMirrorStore.KeyWrapper {

    private static final String KS = "AndroidKeyStore";
    private static final String ALIAS = "PassAuraAutofillWrap.v1";
    /** Same window the rest of the app uses: a fresh device unlock authorises the key for 30 s. */
    private static final int AUTH_WINDOW_SECONDS = 30;

    private final Context context;
    private static volatile String lastError = "";

    public AutofillDeviceKey(Context context) {
        this.context = context.getApplicationContext();
    }

    public static String lastError() { return lastError; }

    /** A secure lock screen is what makes an authentication-bound key possible. */
    @Override public boolean available() {
        try {
            KeyguardManager km = (KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE);
            return km != null && km.isDeviceSecure();
        } catch (Exception e) {
            return false;
        }
    }

    @Override public String label() { return "device-auth"; }

    @Override public String wrap(byte[] dek) throws Exception {
        lastError = "";
        SecretKey key = key();
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key);   // throws UserNotAuthenticatedException until the user unlocks
        byte[] iv = cipher.getIV();
        byte[] ct = cipher.doFinal(dek);
        return Base64.encodeToString(iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(ct, Base64.NO_WRAP);
    }

    @Override public byte[] unwrap(String blob) throws Exception {
        lastError = "";
        if (blob == null || blob.indexOf(':') <= 0) throw new IllegalArgumentException("BAD_BLOB");
        int sep = blob.indexOf(':');
        byte[] iv = Base64.decode(blob.substring(0, sep), Base64.NO_WRAP);
        byte[] ct = Base64.decode(blob.substring(sep + 1), Base64.NO_WRAP);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, iv));
        return cipher.doFinal(ct);
    }

    /** Drops the key. Every existing mirror becomes unreadable, so callers must re-seal first. */
    public static synchronized void clear() {
        try {
            KeyStore ks = KeyStore.getInstance(KS);
            ks.load(null);
            if (ks.containsAlias(ALIAS)) ks.deleteEntry(ALIAS);
        } catch (Exception ignored) { }
    }

    private SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance(KS);
        ks.load(null);
        if (ks.containsAlias(ALIAS)) {
            java.security.Key existing = ks.getKey(ALIAS, null);
            if (existing instanceof SecretKey) return (SecretKey) existing;
            throw new IllegalStateException("alias is not a secret key");
        }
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
}
