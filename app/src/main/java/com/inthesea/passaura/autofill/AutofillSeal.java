package com.inthesea.passaura.autofill;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * The Autofill mirror's envelope: one random data key (DEK), the payload under it, and the DEK
 * wrapped under keys that the app cannot use on its own.
 *
 * Why this class exists (3.13 security fix, 1 Jan 2027):
 * 3.12 kept a plaintext copy of every username, password and 2FA secret in the same container as the
 * vault, encrypted with a device Keystore key that has no user-authentication requirement. The master
 * password only protected the web vault, so the native copy was readable by anything that could run as
 * the app on an unlocked phone - and the Autofill service read it before asking the user for anything.
 *
 * Now the payload is sealed under its own DEK and the DEK is only stored wrapped by a key that needs
 * the user (an Android Keystore key with setUserAuthenticationRequired, or a key derived from the
 * master password). Without that unwrap step the file is opaque, so a locked device exposes nothing.
 *
 * Format (text, one field per line, so a human can tell a truncated file from a forged one):
 *
 *   PAURAAF1
 *   d=&lt;base64url&gt;   DEK wrapped by the device-authentication key
 *   k=&lt;base64url&gt;   DEK wrapped by the master-password key (optional, empty when absent)
 *   p=&lt;base64url&gt;   payload: 12-byte nonce + AES-256-GCM ciphertext and tag
 *
 * Every field is authenticated: the AAD strings below are fixed per use, so a payload cannot be moved
 * into a DEK wrap, and a wrap from another install cannot be substituted.
 *
 * No Android imports: the whole format is exercised by tools/autofill_mirror_test on a plain JVM.
 */
public final class AutofillSeal {

    public static final String MAGIC = "PAURAAF1";
    public static final int KEY_BYTES = 32;

    private static final int NONCE_BYTES = 12;
    private static final int TAG_BITS = 128;
    private static final String AAD_PAYLOAD = "PassAura|autofill-mirror|payload|v1";
    private static final String AAD_DEK = "PassAura|autofill-mirror|dek|v1";

    private static final SecureRandom RNG = new SecureRandom();
    private static final Base64.Encoder B64 = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder UNB64 = Base64.getUrlDecoder();

    private AutofillSeal() { }

    /** A fresh 32-byte data key. */
    public static byte[] newKey() {
        byte[] key = new byte[KEY_BYTES];
        RNG.nextBytes(key);
        return key;
    }

    /** Seals the mirror JSON under the DEK. Returns "nonce|ciphertext" as base64url. */
    public static String sealPayload(byte[] dek, String json) throws GeneralSecurityException {
        if (dek == null || dek.length != KEY_BYTES) throw new GeneralSecurityException("BAD_DEK");
        if (json == null) throw new GeneralSecurityException("NO_PAYLOAD");
        return encrypt(dek, json.getBytes(StandardCharsets.UTF_8), AAD_PAYLOAD);
    }

    /** Opens the payload, or throws when the DEK is wrong or the bytes were changed. */
    public static String openPayload(byte[] dek, String sealed) throws GeneralSecurityException {
        if (dek == null || dek.length != KEY_BYTES) throw new GeneralSecurityException("BAD_DEK");
        return new String(decrypt(dek, sealed, AAD_PAYLOAD), StandardCharsets.UTF_8);
    }

    /** Wraps the DEK under another key (the device-authentication key, or a master-password key). */
    public static String wrapKey(byte[] dek, byte[] kek) throws GeneralSecurityException {
        if (kek == null || kek.length != KEY_BYTES) throw new GeneralSecurityException("BAD_KEK");
        if (dek == null || dek.length != KEY_BYTES) throw new GeneralSecurityException("BAD_DEK");
        return encrypt(kek, dek, AAD_DEK);
    }

    /** Recovers the DEK, or throws when the key is wrong / the wrap was changed. */
    public static byte[] unwrapKey(String wrapped, byte[] kek) throws GeneralSecurityException {
        if (kek == null || kek.length != KEY_BYTES) throw new GeneralSecurityException("BAD_KEK");
        byte[] dek = decrypt(kek, wrapped, AAD_DEK);
        if (dek.length != KEY_BYTES) throw new GeneralSecurityException("BAD_DEK");
        return dek;
    }

    /** Builds the file text. At least one wrap has to be present, otherwise nothing could ever open it. */
    public static String envelope(String deviceWrap, String keyWrap, String payload) {
        String d = deviceWrap == null ? "" : deviceWrap;
        String k = keyWrap == null ? "" : keyWrap;
        if (d.isEmpty() && k.isEmpty()) throw new IllegalArgumentException("no key wrap");
        if (payload == null || payload.isEmpty()) throw new IllegalArgumentException("no payload");
        return MAGIC + "\n" + "d=" + d + "\n" + "k=" + k + "\n" + "p=" + payload + "\n";
    }

    public static boolean isEnvelope(String text) {
        return text != null && (text.startsWith(MAGIC + "\n") || text.equals(MAGIC));
    }

    /** Parsed envelope. Fields are still base64; use the unwrap/open methods to use them. */
    public static Envelope parse(String text) throws GeneralSecurityException {
        if (text == null || !isEnvelope(text)) throw new GeneralSecurityException("NOT_A_MIRROR");
        String[] lines = text.split("\n", -1);
        String d = null, k = null, p = null;
        for (int i = 1; i < lines.length; i++) {
            String line = lines[i];
            if (line.isEmpty()) continue;
            if (line.startsWith("d=") && d == null) d = line.substring(2);
            else if (line.startsWith("k=") && k == null) k = line.substring(2);
            else if (line.startsWith("p=") && p == null) p = line.substring(2);
            else throw new GeneralSecurityException("BAD_FIELD");
        }
        if (p == null || p.isEmpty()) throw new GeneralSecurityException("NO_PAYLOAD");
        if ((d == null || d.isEmpty()) && (k == null || k.isEmpty())) throw new GeneralSecurityException("NO_KEY_WRAP");
        // Reject anything that is not decodable base64 now, so a corrupt file fails at parse time
        // instead of surfacing later as "wrong password".
        decodeChecked(d);
        decodeChecked(k);
        decodeChecked(p);
        return new Envelope(d == null ? "" : d, k == null ? "" : k, p);
    }

    /** Stable fingerprint of a mirror payload, for "did the migration keep every byte" checks and logs. */
    public static String fingerprint(String json) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest((json == null ? "" : json).getBytes(StandardCharsets.UTF_8));
            StringBuilder out = new StringBuilder(digest.length * 2);
            for (byte b : digest) out.append(String.format(java.util.Locale.ROOT, "%02x", b & 0xff));
            return out.toString();
        } catch (Exception e) {
            return "";
        }
    }

    /** Zeroes a key buffer after use. Best effort: the JVM may already have copied it. */
    public static void wipe(byte[] bytes) {
        if (bytes != null) Arrays.fill(bytes, (byte) 0);
    }

    public static final class Envelope {
        public final String deviceWrap;
        public final String keyWrap;
        public final String payload;

        Envelope(String deviceWrap, String keyWrap, String payload) {
            this.deviceWrap = deviceWrap == null ? "" : deviceWrap;
            this.keyWrap = keyWrap == null ? "" : keyWrap;
            this.payload = payload == null ? "" : payload;
        }

        public boolean hasDeviceWrap() { return !deviceWrap.isEmpty(); }
        public boolean hasKeyWrap() { return !keyWrap.isEmpty(); }
    }

    // ---------------------------------------------------------------- internals

    private static String encrypt(byte[] key, byte[] plain, String aad) throws GeneralSecurityException {
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"));
            cipher.updateAAD(aad.getBytes(StandardCharsets.UTF_8));
            byte[] iv = cipher.getIV();
            if (iv == null || iv.length != NONCE_BYTES) throw new GeneralSecurityException("BAD_IV");
            byte[] ct = cipher.doFinal(plain);
            byte[] out = new byte[iv.length + ct.length];
            System.arraycopy(iv, 0, out, 0, iv.length);
            System.arraycopy(ct, 0, out, iv.length, ct.length);
            return B64.encodeToString(out);
        } catch (GeneralSecurityException e) {
            throw e;
        } catch (Exception e) {
            throw new GeneralSecurityException("ENCRYPT_FAILED:" + e.getClass().getSimpleName());
        }
    }

    private static byte[] decrypt(byte[] key, String sealed, String aad) throws GeneralSecurityException {
        byte[] all = decode(sealed);
        if (all.length < NONCE_BYTES + TAG_BITS / 8) throw new GeneralSecurityException("TRUNCATED");
        byte[] iv = Arrays.copyOfRange(all, 0, NONCE_BYTES);
        byte[] ct = Arrays.copyOfRange(all, NONCE_BYTES, all.length);
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(TAG_BITS, iv));
            cipher.updateAAD(aad.getBytes(StandardCharsets.UTF_8));
            return cipher.doFinal(ct);
        } catch (GeneralSecurityException e) {
            throw e;
        } catch (Exception e) {
            throw new GeneralSecurityException("DECRYPT_FAILED:" + e.getClass().getSimpleName());
        }
    }

    private static byte[] decode(String value) throws GeneralSecurityException {
        if (value == null || value.isEmpty()) throw new GeneralSecurityException("EMPTY");
        try {
            return UNB64.decode(value);
        } catch (IllegalArgumentException e) {
            throw new GeneralSecurityException("BAD_BASE64");
        }
    }

    private static void decodeChecked(String value) throws GeneralSecurityException {
        if (value != null && !value.isEmpty()) decode(value);
    }
}
