package com.inthesea.passaura.autofill;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/**
 * The sealed Autofill mirror on disk: every saved login and 2FA secret the Autofill service may need,
 * protected by a key the app cannot use without the user.
 *
 * 3.12 stored this list as plaintext inside the vault container, under a device Keystore key with no
 * authentication requirement, so an unlocked phone could be made to give up every password. Here the
 * payload is sealed under its own DEK (see {@link AutofillSeal}) and the DEK is only stored wrapped by a
 * {@link KeyWrapper} - on Android a Keystore key created with setUserAuthenticationRequired(true), which
 * refuses to work until the user passed the device lock (fingerprint / PIN / pattern).
 *
 * Consequence on purpose: while the phone is locked, and until the user authenticates, the service cannot
 * read a single username, password or TOTP secret from this file. That is the whole point of the change.
 *
 * No Android imports: the file format, the wrap step, the session and the "did the write land" check are
 * exercised by tools/autofill_mirror_test on a plain JVM with a stand-in KeyWrapper.
 */
public final class AutofillMirrorStore {

    // Names live in StorageFiles so "delete all data" and this writer can never drift apart.
    public static final String FILE = com.inthesea.passaura.StorageFiles.AUTOFILL_MIRROR;
    public static final String TMP_FILE = com.inthesea.passaura.StorageFiles.AUTOFILL_MIRROR_TMP;
    public static final String BAK_FILE = com.inthesea.passaura.StorageFiles.AUTOFILL_MIRROR_BAK;

    /**
     * How long one authentication keeps filling without another prompt.
     *
     * The owner's decision (1 Jan 2027): a 3-minute session after the fingerprint, then the next
     * fill asks for authentication again. Short enough that a phone left on a desk does not stay
     * open, long enough that filling a login and its 2FA code does not ask twice.
     */
    public static final long SESSION_TTL_MS = 180_000L;

    /** Wraps and unwraps the mirror DEK. On Android this is the user-authentication Keystore key. */
    public interface KeyWrapper {
        /** False when no such key can exist on this device (e.g. no secure lock screen). */
        boolean available();

        /** Wraps the DEK. Throws when the user has not authenticated recently enough. */
        String wrap(byte[] dek) throws Exception;

        /** Recovers the DEK. Throws when the user has not authenticated, or the key was invalidated. */
        byte[] unwrap(String blob) throws Exception;

        /** Short label for the audit log, e.g. "device-auth". */
        String label();
    }

    private final File dir;
    private final KeyWrapper keys;
    private final java.time.Clock clock;

    private volatile String lastError = "";
    private byte[] sessionDek;
    private long sessionExpiresAt;

    public AutofillMirrorStore(File dir, KeyWrapper keys) {
        this(dir, keys, java.time.Clock.systemUTC());
    }

    /** Clock is injectable so the session window can be tested without waiting three minutes. */
    public AutofillMirrorStore(File dir, KeyWrapper keys, java.time.Clock clock) {
        this.dir = dir;
        this.keys = keys;
        this.clock = clock == null ? java.time.Clock.systemUTC() : clock;
    }

    private long now() { return clock.millis(); }

    public File file() { return new File(dir, FILE); }

    public boolean exists() { return file().exists(); }

    public String lastError() { return lastError; }

    public boolean keyAvailable() {
        try { return keys != null && keys.available(); } catch (Exception e) { return false; }
    }

    /**
     * Seals and writes the mirror. The DEK is wrapped by the user-authentication key, so this only works
     * while the user has authenticated recently (the caller runs the system confirmation first).
     *
     * The write is verified by opening it again before the old file is dropped: a mirror that cannot be
     * read back is not a mirror, and the previous file is restored instead.
     */
    public synchronized boolean save(String jsonArray) {
        lastError = "";
        if (jsonArray == null || jsonArray.isEmpty()) { lastError = "EMPTY_MIRROR"; return false; }
        if (!keyAvailable()) { lastError = "NO_USER_KEY"; return false; }

        byte[] dek = AutofillSeal.newKey();
        File target = new File(dir, FILE);
        File tmp = new File(dir, TMP_FILE);
        File bak = new File(dir, BAK_FILE);
        try {
            String wrapped = keys.wrap(dek);
            if (wrapped == null || wrapped.isEmpty()) { lastError = "WRAP_FAILED"; return false; }
            String payload = AutofillSeal.sealPayload(dek, jsonArray);
            String text = AutofillSeal.envelope(wrapped, "", payload);

            if (!dir.exists() && !dir.mkdirs()) { lastError = "NO_DIR"; return false; }
            FileOutputStream out = new FileOutputStream(tmp, false);
            try {
                out.write(text.getBytes(StandardCharsets.US_ASCII));
                out.getFD().sync();
            } finally {
                out.close();
            }

            // Read the new file back before it replaces anything.
            String check = readSealed(tmp);
            AutofillSeal.Envelope written = AutofillSeal.parse(check);
            String roundTrip = AutofillSeal.openPayload(keys.unwrap(written.deviceWrap), written.payload);
            if (!jsonArray.equals(roundTrip)) {
                lastError = "VERIFY_FAILED";
                tmp.delete();
                return false;
            }

            if (target.exists()) copy(target, bak);
            if (!replace(tmp, target)) { lastError = "COMMIT_FAILED"; return false; }
            startSession(dek);
            lastError = "";
            return true;
        } catch (Exception e) {
            lastError = code(e);
            tmp.delete();
            return false;
        } finally {
            AutofillSeal.wipe(dek);
        }
    }

    /**
     * Opens the mirror after the user authenticated. Returns the mirror JSON, or null (and sets
     * {@link #lastError()}) when the user did not authenticate, the key was invalidated, the file is
     * missing or the bytes were changed.
     */
    public synchronized String openWithUserAuth() {
        lastError = "";
        File target = new File(dir, FILE);
        if (!target.exists()) { lastError = "NO_MIRROR"; return null; }
        byte[] dek = null;
        try {
            AutofillSeal.Envelope env = AutofillSeal.parse(readSealed(target));
            if (!env.hasDeviceWrap()) { lastError = "NO_DEVICE_WRAP"; return null; }
            dek = keys.unwrap(env.deviceWrap);
            String json = AutofillSeal.openPayload(dek, env.payload);
            startSession(dek);
            return json;
        } catch (Exception e) {
            lastError = code(e);
            return null;
        } finally {
            AutofillSeal.wipe(dek);
        }
    }

    /**
     * Opens the mirror with a key the caller holds (the master-password key handed over by the unlocked
     * web layer). Used only when a second wrap exists; the device wrap stays the normal route.
     */
    public synchronized String openWithKey(byte[] kek) {
        lastError = "";
        File target = new File(dir, FILE);
        if (!target.exists()) { lastError = "NO_MIRROR"; return null; }
        byte[] dek = null;
        try {
            AutofillSeal.Envelope env = AutofillSeal.parse(readSealed(target));
            if (!env.hasKeyWrap()) { lastError = "NO_KEY_WRAP"; return null; }
            dek = AutofillSeal.unwrapKey(env.keyWrap, kek);
            String json = AutofillSeal.openPayload(dek, env.payload);
            startSession(dek);
            return json;
        } catch (Exception e) {
            lastError = code(e);
            return null;
        } finally {
            AutofillSeal.wipe(dek);
        }
    }

    /**
     * Adds (or replaces) the master-password wrap next to the device wrap, keeping the same DEK so the
     * payload is not rewritten. Requires an openable mirror right now (device auth or the current key).
     * This is the hook for binding Autofill to the master password as well; until the web layer calls it,
     * the device-authentication wrap is the only one.
     */
    public synchronized boolean addKeyWrap(byte[] kek) {
        lastError = "";
        File target = new File(dir, FILE);
        if (!target.exists()) { lastError = "NO_MIRROR"; return false; }
        byte[] dek = null;
        try {
            AutofillSeal.Envelope env = AutofillSeal.parse(readSealed(target));
            dek = env.hasDeviceWrap() ? keys.unwrap(env.deviceWrap) : AutofillSeal.unwrapKey(env.keyWrap, kek);
            String wrappedKey = AutofillSeal.wrapKey(dek, kek);
            String text = AutofillSeal.envelope(env.deviceWrap, wrappedKey, env.payload);
            File tmp = new File(dir, TMP_FILE);
            FileOutputStream out = new FileOutputStream(tmp, false);
            try {
                out.write(text.getBytes(StandardCharsets.US_ASCII));
                out.getFD().sync();
            } finally {
                out.close();
            }
            if (target.exists()) copy(target, new File(dir, BAK_FILE));
            if (!replace(tmp, target)) { lastError = "COMMIT_FAILED"; return false; }
            return true;
        } catch (Exception e) {
            lastError = code(e);
            return false;
        } finally {
            AutofillSeal.wipe(dek);
        }
    }

    // ---------------------------------------------------------------- session

    /** Keeps the authenticated DEK for a short window so one fill can finish (picker + delivery). */
    public synchronized void startSession(byte[] dek) {
        endSession();
        if (dek == null || dek.length != AutofillSeal.KEY_BYTES) return;
        sessionDek = dek.clone();
        sessionExpiresAt = now() + SESSION_TTL_MS;
    }

    /** The mirror JSON while a session is open, else null. Never decrypts without an authenticated DEK. */
    public synchronized String sessionPayload() {
        if (sessionDek == null) return null;
        if (now() >= sessionExpiresAt) { endSession(); return null; }
        try {
            AutofillSeal.Envelope env = AutofillSeal.parse(readSealed(new File(dir, FILE)));
            return AutofillSeal.openPayload(sessionDek, env.payload);
        } catch (Exception e) {
            lastError = code(e);
            endSession();
            return null;
        }
    }

    public synchronized boolean sessionOpen() {
        if (sessionDek == null) return false;
        if (now() >= sessionExpiresAt) { endSession(); return false; }
        return true;
    }

    /** Milliseconds left in the current session; 0 when there is none. */
    public synchronized long sessionRemainingMs() {
        if (sessionDek == null) return 0L;
        long left = sessionExpiresAt - now();
        if (left <= 0) { endSession(); return 0L; }
        return left;
    }

    public synchronized void endSession() {
        if (sessionDek != null) AutofillSeal.wipe(sessionDek);
        sessionDek = null;
        sessionExpiresAt = 0L;
    }

    /** Deletes the mirror and its copies. Used by "delete all data" and by a key that can no longer open it. */
    public synchronized boolean wipe() {
        endSession();
        boolean ok = true;
        for (String name : new String[]{FILE, TMP_FILE, BAK_FILE}) {
            File f = new File(dir, name);
            if (f.exists() && !f.delete()) ok = false;
        }
        return ok;
    }

    // ---------------------------------------------------------------- helpers

    private static String readSealed(File file) throws IOException {
        FileInputStream in = new FileInputStream(file);
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.US_ASCII);
        } finally {
            in.close();
        }
    }

    private static void copy(File from, File to) throws IOException {
        FileInputStream in = new FileInputStream(from);
        try {
            FileOutputStream out = new FileOutputStream(to, false);
            try {
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                out.getFD().sync();
            } finally {
                out.close();
            }
        } finally {
            in.close();
        }
    }

    private static boolean replace(File from, File to) {
        try {
            java.nio.file.Files.move(from.toPath(), to.toPath(),
                    java.nio.file.StandardCopyOption.REPLACE_EXISTING);
            return true;
        } catch (Exception ignored) {
            return from.renameTo(to);
        }
    }

    private static String code(Exception e) {
        String name = e.getClass().getSimpleName();
        String message = e.getMessage();
        if (name.contains("UserNotAuthenticated")) return "NOT_AUTH";
        if (name.contains("KeyPermanentlyInvalidated")) return "KEY_INVALID";
        if (name.contains("AEADBadTag")) return "TAMPERED";
        if (name.contains("GeneralSecurityException") && message != null) return message;
        return message == null || message.isEmpty() ? name : name + ":" + message;
    }
}
