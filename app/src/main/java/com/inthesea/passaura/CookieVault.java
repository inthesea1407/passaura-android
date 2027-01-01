package com.inthesea.passaura;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import org.json.JSONArray;
import org.json.JSONObject;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.UUID;

/**
 * Encrypted snapshots of cookies the user chose to keep from PassAura's isolated browser.
 *
 * Two things changed in 3.13 (review finding C2, "the cookie vault had the same weakness as Autofill"):
 *  - the key is auth-bound ({@code PassAuraCookieVault.v2}, {@code setUserAuthenticationRequired(true)})
 *    and is usable only inside a short device-confirmed window ({@link com.inthesea.passaura.security.CookieSeal}).
 *    A saved cookie is a logged-in account: it must not be readable just because the phone is unlocked;
 *  - a snapshot is stored only when the user presses «حفظ Cookies». Up to 3.12 the browser snapshotted
 *    on every page load, so merely visiting a site put its session token in the vault.
 *
 * Snapshots written by 3.12 and earlier are migrated on the first authenticated read: decrypt with the
 * old unprotected key, re-encrypt under the auth-bound one, then delete the old key so the unprotected
 * copy cannot be opened again. Nothing is migrated while the window is closed, and a failed migration
 * leaves the original file untouched.
 */
public final class CookieVault {
    private static final String ALIAS = "PassAuraCookieVault.v2";
    private static final String LEGACY_ALIAS = "PassAuraCookieVault.v1";
    private static final String FILE = "passaura.cookies.enc";
    private static final String MAGIC = "PACOOK1";
    private CookieVault() {}

    /** True when no device-confirmed window is open: nothing in this class can be read or written. */
    public static boolean isLocked() { return !com.inthesea.passaura.security.CookieSeal.isOpen(); }

    private static void requireOpen() {
        if (isLocked()) throw new SecurityException("AUTH_REQUIRED");
    }

    private static SecretKey key() throws Exception {
        requireOpen();
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null);
        if (ks.containsAlias(ALIAS)) return (SecretKey) ks.getKey(ALIAS, null);
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        kg.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setUserAuthenticationRequired(true)
                .setUserAuthenticationValidityDurationSeconds((int) (com.inthesea.passaura.security.CookieSeal.WINDOW_MS / 1000L))
                .build());
        return kg.generateKey();
    }

    private static SecretKey legacyKey() {
        try {
            KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null);
            if (!ks.containsAlias(LEGACY_ALIAS)) return null;
            return (SecretKey) ks.getKey(LEGACY_ALIAS, null);
        } catch (Exception e) { return null; }
    }

    private static void dropLegacyKey() {
        try {
            KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null);
            if (ks.containsAlias(LEGACY_ALIAS)) ks.deleteEntry(LEGACY_ALIAS);
        } catch (Exception ignored) { }
    }

    private static File file(Context c) { return new File(c.getFilesDir(), FILE); }

    private static byte[] readAll(File f) throws Exception {
        byte[] all = new byte[(int) f.length()];
        try (FileInputStream in = new FileInputStream(f)) {
            int p = 0, n;
            while (p < all.length && (n = in.read(all, p, all.length - p)) > 0) p += n;
        }
        return all;
    }

    private static JSONArray decode(byte[] all, SecretKey k) throws Exception {
        int h = MAGIC.length();
        if (all.length < h + 12 + 16 || !MAGIC.equals(new String(all, 0, h, StandardCharsets.US_ASCII)))
            throw new Exception("ملف الكوكيز غير صالح");
        byte[] iv = java.util.Arrays.copyOfRange(all, h, h + 12), ct = java.util.Arrays.copyOfRange(all, h + 12, all.length);
        Cipher cp = Cipher.getInstance("AES/GCM/NoPadding");
        cp.init(Cipher.DECRYPT_MODE, k, new GCMParameterSpec(128, iv));
        return new JSONObject(new String(cp.doFinal(ct), StandardCharsets.UTF_8)).optJSONArray("items");
    }

    private static JSONArray read(Context c) throws Exception {
        requireOpen();
        File f = file(c);
        if (!f.exists()) return new JSONArray();
        byte[] all = readAll(f);
        try {
            return decode(all, key());
        } catch (Exception currentFailure) {
            // 3.12 and earlier sealed this file with a key that needed no user authentication.
            SecretKey old = legacyKey();
            if (old == null) throw currentFailure;
            JSONArray items = decode(all, old);     // wrong key / damaged file throws: the file stays as it is
            write(c, items);                        // re-seal under the auth-bound key
            dropLegacyKey();                        // the unprotected key must not outlive the migration
            return items;
        }
    }

    private static void write(Context c, JSONArray a) throws Exception {
        requireOpen();
        JSONObject root = new JSONObject(); root.put("items", a);
        Cipher cp = Cipher.getInstance("AES/GCM/NoPadding");
        cp.init(Cipher.ENCRYPT_MODE, key());
        byte[] iv = cp.getIV(), ct = cp.doFinal(root.toString().getBytes(StandardCharsets.UTF_8));
        File f = file(c), tmp = new File(c.getFilesDir(), FILE + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(MAGIC.getBytes(StandardCharsets.US_ASCII));
            out.write(iv);
            out.write(ct);
            out.getFD().sync();
        }
        try {
            java.nio.file.Files.move(tmp.toPath(), f.toPath(),
                    java.nio.file.StandardCopyOption.REPLACE_EXISTING,
                    java.nio.file.StandardCopyOption.ATOMIC_MOVE);
        } catch (Exception atomicFailure) {
            if (!tmp.renameTo(f)) throw new Exception("تعذر حفظ ملف الكوكيز");
        }
    }

    /** Migrates a 3.12 file (if any) to the auth-bound key. Needs an open window; safe to call often. */
    public static synchronized boolean migrateIfNeeded(Context c) {
        try { read(c); return true; } catch (Exception e) { return false; }
    }

    public static synchronized String save(Context c, String url, String cookies) throws Exception {
        if (url == null || !url.startsWith("https://") || cookies == null || cookies.trim().isEmpty())
            throw new Exception("لا توجد Cookies صالحة للحفظ");
        requireOpen();
        android.net.Uri u = android.net.Uri.parse(url); String host = u.getHost();
        if (host == null) throw new Exception("عنوان الموقع غير صالح");
        JSONArray a = read(c); JSONObject found = null;
        for (int i = 0; i < a.length(); i++) { JSONObject x = a.optJSONObject(i); if (x != null && host.equalsIgnoreCase(x.optString("host"))) { found = x; break; } }
        if (found == null) { found = new JSONObject(); found.put("id", UUID.randomUUID().toString()); a.put(found); }
        found.put("host", host.toLowerCase(java.util.Locale.ROOT));
        found.put("url", "https://" + host + (u.getPort() > 0 ? ":" + u.getPort() : ""));
        found.put("cookies", cookies);
        found.put("updatedAt", System.currentTimeMillis());
        write(c, a);
        return found.optString("id");
    }

    /** Metadata only: host, timestamp and how many cookies. Never the cookie values. */
    public static synchronized String list(Context c) throws Exception {
        JSONArray a = read(c), out = new JSONArray();
        for (int i = 0; i < a.length(); i++) {
            JSONObject x = a.optJSONObject(i); if (x == null) continue;
            JSONObject m = new JSONObject();
            m.put("id", x.optString("id"));
            m.put("host", x.optString("host"));
            m.put("updatedAt", x.optLong("updatedAt"));
            m.put("cookieCount", x.optString("cookies").split(";\\s*").length);
            out.put(m);
        }
        return out.toString();
    }

    public static synchronized JSONObject get(Context c, String id) throws Exception {
        JSONArray a = read(c);
        for (int i = 0; i < a.length(); i++) { JSONObject x = a.optJSONObject(i); if (x != null && id.equals(x.optString("id"))) return x; }
        return null;
    }

    public static synchronized boolean delete(Context c, String id) throws Exception {
        requireOpen();
        JSONArray a = read(c), b = new JSONArray(); boolean removed = false;
        for (int i = 0; i < a.length(); i++) {
            JSONObject x = a.optJSONObject(i);
            if (x != null && id.equals(x.optString("id"))) { removed = true; continue; }
            if (x != null) b.put(x);
        }
        if (removed) write(c, b);
        return removed;
    }

    /** 0 while the window is closed: the home-screen widget shows a count, not a secret. */
    public static synchronized int count(Context c) {
        try { return read(c).length(); } catch (Exception e) { return 0; }
    }
}
