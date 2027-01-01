package com.inthesea.passaura.security;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Seals the pre-restore safety copy of the vault.
 *
 * Why: before a restore, PassAura keeps a copy of the current vault so a wrong file can be undone. Up
 * to 3.12 that copy was written as plain JSON - records plus the auth record with its salts - next to
 * the vault but outside its Keystore envelope, so anyone who could read the app folder had a ready
 * target for an offline dictionary attack on the master password (review finding M4).
 *
 * The copy is now AES-256-GCM under a dedicated Keystore key with a magic header, and the restore path
 * still reads 3.12's plaintext copies so an upgrade loses nothing.
 */
public final class SafetyCopy {
    private static final String KS = "AndroidKeyStore";
    private static final String ALIAS = "PassAuraSafetyCopy.v1";
    private static final byte[] MAGIC = "PASAFE1".getBytes(StandardCharsets.US_ASCII);
    private static final int IV_LEN = 12;
    private static final int TAG_LEN = 16;

    private SafetyCopy() { }

    private static SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance(KS);
        ks.load(null);
        if (ks.containsAlias(ALIAS)) return (SecretKey) ks.getKey(ALIAS, null);
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KS);
        kg.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return kg.generateKey();
    }

    /** MAGIC | 12-byte IV | ciphertext+tag. */
    public static byte[] seal(byte[] plain) throws Exception {
        if (plain == null || plain.length == 0) throw new IllegalArgumentException("empty");
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, key());
        byte[] iv = c.getIV();
        if (iv == null || iv.length != IV_LEN) throw new IllegalStateException("unexpected GCM IV");
        byte[] ct = c.doFinal(plain);
        byte[] out = new byte[MAGIC.length + IV_LEN + ct.length];
        System.arraycopy(MAGIC, 0, out, 0, MAGIC.length);
        System.arraycopy(iv, 0, out, MAGIC.length, IV_LEN);
        System.arraycopy(ct, 0, out, MAGIC.length + IV_LEN, ct.length);
        return out;
    }

    /** Reverse of {@link #seal}; throws on a wrong key, a damaged file or a foreign header. */
    public static byte[] open(byte[] sealed) throws Exception {
        int h = MAGIC.length;
        if (sealed == null || sealed.length < h + IV_LEN + TAG_LEN) throw new IllegalArgumentException("short");
        for (int i = 0; i < h; i++) if (sealed[i] != MAGIC[i]) throw new IllegalArgumentException("magic");
        byte[] iv = new byte[IV_LEN];
        System.arraycopy(sealed, h, iv, 0, IV_LEN);
        byte[] ct = new byte[sealed.length - h - IV_LEN];
        System.arraycopy(sealed, h + IV_LEN, ct, 0, ct.length);
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, iv));
        return c.doFinal(ct);
    }
}
