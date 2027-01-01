import com.inthesea.passaura.autofill.AutofillMirrorStore;
import com.inthesea.passaura.autofill.AutofillPolicy;
import com.inthesea.passaura.autofill.AutofillSeal;
import com.inthesea.passaura.autofill.TrustGuard;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Arrays;

/**
 * PassAura 3.13 - the Autofill mirror is sealed, and nothing in it is readable without the user.
 *
 *   sh tools/test_autofill_mirror.sh
 *
 * What went wrong in 3.12 (reported 1 Jan 2027): the Autofill service kept a plaintext copy of every
 * username, password and 2FA secret inside the vault container, encrypted with a device Keystore key that
 * had no user-authentication requirement. The master password protected the web vault only. So on an
 * unlocked phone - and with any code running as the app - the whole credential list was available with no
 * prompt, and the service read it before it asked the user for anything.
 *
 * The fix has three parts, and each one has a check below:
 *   1. the mirror is sealed under its own DEK, and the DEK only exists wrapped by a key that needs the
 *      user (Android Keystore, setUserAuthenticationRequired) - without that unwrap the file is opaque;
 *   2. reading it is an explicit step that fails when the user has not authenticated;
 *   3. the file on disk holds no username, password or TOTP secret in readable form.
 *
 * The negative control at the bottom rebuilds the 3.12 shape (one key, no wrap step) and requires it to
 * hand the credentials over. If that control ever fails, this test can no longer see the bug it guards.
 *
 * AutofillSeal and AutofillMirrorStore have no Android imports, so this runs with javac/java only.
 */
public final class AutofillMirrorTest {

    private static int passed = 0;
    private static int failed = 0;

    private static final String MIRROR = "["
            + "{\"id\":\"a1\",\"name\":\"البنك الأهلي\",\"username\":\"mohamed@example.com\","
            + "\"password\":\"Tr0ub4dor&3-كلمة\",\"url\":\"https://nbe.com.eg\",\"domain\":\"nbe.com.eg\","
            + "\"packageName\":\"\",\"category\":\"بنوك\",\"totp\":\"JBSWY3DPEHPK3PXP\",\"pending\":false},"
            + "{\"id\":\"a2\",\"name\":\"GitHub\",\"username\":\"inthesea1407\",\"password\":\"gh-9f2!x\\\"q\","
            + "\"url\":\"https://github.com\",\"domain\":\"github.com\",\"packageName\":\"com.github.android\","
            + "\"category\":\"\",\"totp\":\"\",\"pending\":false}"
            + "]";

    private static final String SECRETS[] = {"Tr0ub4dor&3-كلمة", "gh-9f2!x", "JBSWY3DPEHPK3PXP", "mohamed@example.com"};

    public static void main(String[] args) throws Exception {
        roundTripKeepsEveryByte();
        wrongKeyCannotOpen();
        oneChangedByteCannotOpen();
        aWrapCannotBeMovedToAnotherField();
        envelopeRejectsBrokenFiles();
        twoWrapsReachTheSamePayload();
        storeWritesASealedFileWithNoReadableSecrets();
        storeRefusesToOpenBeforeTheUserAuthenticates();
        storeSurvivesATamperedFile();
        storeWriteIsVerifiedAndKeepsTheOldMirrorOnFailure();
        sessionExpires();
        threeMinuteSessionRule();
        noUserKeyMeansNoMirrorAtAll();
        wipingLeavesNothing();
        negativeControl312HandsOverTheCredentials();

        System.out.println();
        System.out.println("passed " + passed + "  failed " + failed);
        if (failed > 0) {
            System.out.println("FAIL");
            System.exit(1);
        }
        System.out.println("PASS");
    }

    // ---------------------------------------------------------------- the seal

    private static void roundTripKeepsEveryByte() throws Exception {
        byte[] dek = AutofillSeal.newKey();
        String sealed = AutofillSeal.sealPayload(dek, MIRROR);
        check("the payload comes back byte for byte", MIRROR.equals(AutofillSeal.openPayload(dek, sealed)));
        check("Arabic, quotes and TOTP survive the round trip", AutofillSeal.openPayload(dek, sealed).contains("JBSWY3DPEHPK3PXP"));
        check("the sealed payload does not contain the password", !sealed.contains("Tr0ub4dor"));
        String envelope = AutofillSeal.envelope(AutofillSeal.wrapKey(dek, dek), "", sealed);
        check("the envelope is recognised", AutofillSeal.isEnvelope(envelope));
        AutofillSeal.Envelope parsed = AutofillSeal.parse(envelope);
        check("the envelope keeps one device wrap and no master wrap",
                parsed.hasDeviceWrap() && !parsed.hasKeyWrap());
        check("a fingerprint of the payload is stable",
                AutofillSeal.fingerprint(MIRROR).equals(AutofillSeal.fingerprint(MIRROR)));
        check("a different payload has a different fingerprint",
                !AutofillSeal.fingerprint(MIRROR).equals(AutofillSeal.fingerprint(MIRROR + " ")));
    }

    private static void wrongKeyCannotOpen() throws Exception {
        byte[] dek = AutofillSeal.newKey();
        String sealed = AutofillSeal.sealPayload(dek, MIRROR);
        expectFailure("another DEK cannot open the payload", () -> AutofillSeal.openPayload(AutofillSeal.newKey(), sealed));
        expectFailure("another KEK cannot unwrap the DEK",
                () -> AutofillSeal.unwrapKey(AutofillSeal.wrapKey(dek, dek), AutofillSeal.newKey()));
    }

    private static void oneChangedByteCannotOpen() throws Exception {
        byte[] dek = AutofillSeal.newKey();
        String sealed = AutofillSeal.sealPayload(dek, MIRROR);
        char[] chars = sealed.toCharArray();
        int at = chars.length / 2;
        chars[at] = chars[at] == 'A' ? 'B' : 'A';
        final String tampered = new String(chars);
        expectFailure("a changed payload byte is rejected", () -> AutofillSeal.openPayload(dek, tampered));

        String wrapped = AutofillSeal.wrapKey(dek, dek);
        char[] w = wrapped.toCharArray();
        w[w.length - 2] = w[w.length - 2] == 'A' ? 'B' : 'A';
        final String tamperedWrap = new String(w);
        expectFailure("a changed wrap byte is rejected", () -> AutofillSeal.unwrapKey(tamperedWrap, dek));
    }

    private static void aWrapCannotBeMovedToAnotherField() throws Exception {
        // The DEK wrap and the payload are authenticated with different AAD strings, so a payload
        // cannot be pasted where a wrap belongs (and the other way round).
        byte[] dek = AutofillSeal.newKey();
        final String sealedPayload = AutofillSeal.sealPayload(dek, MIRROR);
        expectFailure("a payload is not accepted as a DEK wrap", () -> AutofillSeal.unwrapKey(sealedPayload, dek));
        final String wrapped = AutofillSeal.wrapKey(dek, dek);
        expectFailure("a DEK wrap is not accepted as a payload", () -> AutofillSeal.openPayload(dek, wrapped));
    }

    private static void envelopeRejectsBrokenFiles() throws Exception {
        byte[] dek = AutofillSeal.newKey();
        String payload = AutofillSeal.sealPayload(dek, MIRROR);
        String wrap = AutofillSeal.wrapKey(dek, dek);
        expectFailure("a file without the magic is rejected", () -> AutofillSeal.parse("{\"vault\":[]}"));
        expectFailure("an empty file is rejected", () -> AutofillSeal.parse(""));
        expectFailure("a null file is rejected", () -> AutofillSeal.parse(null));
        expectFailure("a file with no payload is rejected",
                () -> AutofillSeal.parse(AutofillSeal.MAGIC + "\nd=" + wrap + "\nk=\np=\n"));
        expectFailure("a file with no key wrap is rejected",
                () -> AutofillSeal.parse(AutofillSeal.MAGIC + "\nd=\nk=\np=" + payload + "\n"));
        expectFailure("a file with a bad field is rejected",
                () -> AutofillSeal.parse(AutofillSeal.MAGIC + "\nd=" + wrap + "\nk=\np=" + payload + "\nz=1\n"));
        expectFailure("a file with garbage base64 is rejected",
                () -> AutofillSeal.parse(AutofillSeal.MAGIC + "\nd=***\nk=\np=" + payload + "\n"));
        expectFailure("an envelope cannot be built without any wrap",
                () -> AutofillSeal.envelope("", "", payload));
        // A truncated file (a write killed halfway) must not be mistaken for a valid mirror.
        String full = AutofillSeal.envelope(wrap, "", payload);
        final String truncated = full.substring(0, full.length() - 8);
        expectFailure("a truncated file is rejected", () -> AutofillSeal.parse(truncated));
    }

    private static void twoWrapsReachTheSamePayload() throws Exception {
        byte[] dek = AutofillSeal.newKey();
        byte[] masterKey = AutofillSeal.newKey();
        String payload = AutofillSeal.sealPayload(dek, MIRROR);
        String envelope = AutofillSeal.envelope(AutofillSeal.wrapKey(dek, dek), AutofillSeal.wrapKey(dek, masterKey), payload);
        AutofillSeal.Envelope parsed = AutofillSeal.parse(envelope);
        check("both wraps are kept", parsed.hasDeviceWrap() && parsed.hasKeyWrap());
        String viaDevice = AutofillSeal.openPayload(AutofillSeal.unwrapKey(parsed.deviceWrap, dek), parsed.payload);
        String viaMaster = AutofillSeal.openPayload(AutofillSeal.unwrapKey(parsed.keyWrap, masterKey), parsed.payload);
        check("either wrap opens the same payload", MIRROR.equals(viaDevice) && MIRROR.equals(viaMaster));
    }

    // ---------------------------------------------------------------- the store

    private static void storeWritesASealedFileWithNoReadableSecrets() throws Exception {
        File dir = tempDir();
        FakeKey device = new FakeKey();
        AutofillMirrorStore store = new AutofillMirrorStore(dir, device);
        check("save succeeds while the user is authenticated", store.save(MIRROR));
        check("the mirror file exists", store.exists());
        String onDisk = new String(Files.readAllBytes(new File(dir, AutofillMirrorStore.FILE).toPath()), StandardCharsets.ISO_8859_1);
        check("the file is an envelope", AutofillSeal.isEnvelope(onDisk));
        for (String secret : SECRETS) {
            check("the file does not contain \"" + shorten(secret) + "\"", !onDisk.contains(secret));
        }
        check("the file does not contain the field name \"password\"", !onDisk.contains("password"));
        check("a copy of the file alone is not a vault", !onDisk.contains("vault"));
    }

    private static void storeRefusesToOpenBeforeTheUserAuthenticates() throws Exception {
        File dir = tempDir();
        FakeKey device = new FakeKey();
        AutofillMirrorStore store = new AutofillMirrorStore(dir, device);
        store.save(MIRROR);
        store.endSession();

        device.authenticated = false;
        check("opening fails while the user has not authenticated", store.openWithUserAuth() == null);
        check("the failure is reported as NOT_AUTH", "NOT_AUTH".equals(store.lastError()));
        check("no session is left behind", store.sessionPayload() == null);

        device.authenticated = true;
        String opened = store.openWithUserAuth();
        check("opening succeeds right after authentication", MIRROR.equals(opened));
        check("the session can serve the fill that follows", MIRROR.equals(store.sessionPayload()));
        store.endSession();
        check("closing the session closes the data", store.sessionPayload() == null);
    }

    private static void storeSurvivesATamperedFile() throws Exception {
        File dir = tempDir();
        FakeKey device = new FakeKey();
        AutofillMirrorStore store = new AutofillMirrorStore(dir, device);
        store.save(MIRROR);
        File file = new File(dir, AutofillMirrorStore.FILE);
        byte[] bytes = Files.readAllBytes(file.toPath());
        // Flip a character in the middle of the payload line.
        int at = bytes.length / 2;
        bytes[at] = (byte) (bytes[at] == 'A' ? 'B' : 'A');
        Files.write(file.toPath(), bytes);
        store.endSession();
        check("a tampered file does not open", store.openWithUserAuth() == null);
        check("the tamper is reported", store.lastError() != null && !store.lastError().isEmpty());
    }

    private static void storeWriteIsVerifiedAndKeepsTheOldMirrorOnFailure() throws Exception {
        File dir = tempDir();
        FakeKey device = new FakeKey();
        AutofillMirrorStore store = new AutofillMirrorStore(dir, device);
        check("first save works", store.save(MIRROR));

        // The key stops working in the middle of a write (fingerprint removed, device re-locked).
        device.authenticated = false;
        check("a save without authentication is refused", !store.save("[{\"id\":\"b1\"}]"));
        check("the refusal is reported as NOT_AUTH", "NOT_AUTH".equals(store.lastError()));

        device.authenticated = true;
        store.endSession();
        check("the previous mirror is still the one that opens", MIRROR.equals(store.openWithUserAuth()));
    }

    private static void sessionExpires() throws Exception {
        File dir = tempDir();
        FakeKey device = new FakeKey();
        AutofillMirrorStore store = new AutofillMirrorStore(dir, device);
        store.save(MIRROR);
        store.endSession();
        // A DEK whose window has already passed must not open anything.
        store.startSession(new byte[32]);
        check("a session with a wrong DEK does not open the mirror", store.sessionPayload() == null);
        check("the bad session is dropped", !store.sessionOpen());
    }

    /**
     * The owner's rule (1 Jan 2027): one authentication buys three minutes; inside that window a fill
     * does not ask again, and the first fill after it does. These are the acceptance checks for it.
     */
    private static void threeMinuteSessionRule() throws Exception {
        check("the session window is three minutes", AutofillPolicy.SESSION_WINDOW_MS == 180_000L);

        MutableClock clock = new MutableClock();
        File dir = tempDir();
        FakeKey device = new FakeKey();
        AutofillMirrorStore store = new AutofillMirrorStore(dir, device, clock);
        check("the mirror saves with the device key", store.save(MIRROR));
        check("a fill right after the fingerprint is inside the session", store.sessionOpen());
        check("the session reports close to three minutes left",
                store.sessionRemainingMs() > 179_000L && store.sessionRemainingMs() <= 180_000L);
        check("an exact match fills without a second prompt",
                AutofillPolicy.mayFillWithoutPrompt(store.sessionRemainingMs(), TrustGuard.AUTO));
        check("a related site still shows its confirmation",
                !AutofillPolicy.mayFillWithoutPrompt(store.sessionRemainingMs(), TrustGuard.CONFIRM));
        check("a blocked record is never filled",
                !AutofillPolicy.mayFillWithoutPrompt(store.sessionRemainingMs(), TrustGuard.BLOCK));

        clock.advance(179_000L);   // 2:59
        check("at 2:59 the session still holds", store.sessionOpen());
        check("at 2:59 no new prompt is needed", AutofillPolicy.needsAuthentication(store.sessionRemainingMs()) == false);

        clock.advance(1_000L);     // exactly 3:00
        check("at 3:00 the session is over", !store.sessionOpen());
        check("at 3:00 the next fill asks for authentication again",
                AutofillPolicy.needsAuthentication(store.sessionRemainingMs()));
        check("at 3:00 no data can be read from the session", store.sessionPayload() == null);
        check("at 3:00 an exact match no longer fills on its own",
                !AutofillPolicy.mayFillWithoutPrompt(store.sessionRemainingMs(), TrustGuard.AUTO));
        check("the audit reason says authentication is required",
                "AUTH_REQUIRED".equals(AutofillPolicy.reason(store.sessionRemainingMs())));

        // And a fresh authentication starts a new window.
        String again = store.openWithUserAuth();
        check("authenticating again opens the mirror", MIRROR.equals(again));
        check("and starts a new three-minute session", store.sessionRemainingMs() > 179_000L);
    }

    private static void noUserKeyMeansNoMirrorAtAll() throws Exception {
        File dir = tempDir();
        FakeKey device = new FakeKey();
        device.available = false;
        AutofillMirrorStore store = new AutofillMirrorStore(dir, device);
        check("without a user key nothing is stored", !store.save(MIRROR));
        check("the reason is NO_USER_KEY", "NO_USER_KEY".equals(store.lastError()));
        check("no mirror file was created", !store.exists());
    }

    private static void wipingLeavesNothing() throws Exception {
        File dir = tempDir();
        FakeKey device = new FakeKey();
        AutofillMirrorStore store = new AutofillMirrorStore(dir, device);
        store.save(MIRROR);
        check("wipe reports success", store.wipe());
        check("no mirror file is left", !store.exists());
        check("no temporary file is left", !new File(dir, AutofillMirrorStore.TMP_FILE).exists());
        check("no backup is left", !new File(dir, AutofillMirrorStore.BAK_FILE).exists());
    }

    // ---------------------------------------------------------------- negative control

    /**
     * The 3.12 shape, rebuilt on purpose: one device key, no wrap step, the plaintext list inside the
     * file. It has to hand the credentials over - that is what the old build did on an unlocked phone.
     */
    private static void negativeControl312HandsOverTheCredentials() throws Exception {
        File dir = tempDir();
        FakeKey device = new FakeKey();
        device.authenticated = false;   // the phone is locked; 3.12 did not care
        byte[] key = device.rawKey();
        String oldFile = AutofillSeal.sealPayload(key, MIRROR);   // 3.12: one key, payload only
        File file = new File(dir, "passaura.vault.enc");
        Files.write(file.toPath(), oldFile.getBytes(StandardCharsets.US_ASCII));
        String fromDisk = new String(Files.readAllBytes(file.toPath()), StandardCharsets.US_ASCII);
        String recovered = AutofillSeal.openPayload(key, fromDisk);
        check("negative control: the 3.12 file gives up the credentials with no user authentication",
                recovered.contains("Tr0ub4dor&3-كلمة"));
        check("negative control: and the 2FA secret with them", recovered.contains("JBSWY3DPEHPK3PXP"));
    }

    // ---------------------------------------------------------------- helpers

    /** Stand-in for the Android Keystore key that needs the user: refuses to work until authenticated. */
    private static final class FakeKey implements AutofillMirrorStore.KeyWrapper {
        final byte[] key = new byte[32];
        boolean available = true;
        boolean authenticated = true;
        private final SecureRandom rng = new SecureRandom();

        FakeKey() { rng.nextBytes(key); }

        byte[] rawKey() { return key.clone(); }

        @Override public boolean available() { return available; }

        @Override public String wrap(byte[] dek) throws Exception {
            if (!available) throw new IllegalStateException("no key");
            if (!authenticated) throw new FakeUserNotAuthenticatedException();
            return AutofillSeal.wrapKey(dek, key);
        }

        @Override public byte[] unwrap(String blob) throws Exception {
            if (!available) throw new IllegalStateException("no key");
            if (!authenticated) throw new FakeUserNotAuthenticatedException();
            return AutofillSeal.unwrapKey(blob, key);
        }

        @Override public String label() { return "fake-device-auth"; }
    }

    /** The class name matters: AutofillMirrorStore maps it to NOT_AUTH, like the real Keystore exception. */
    private static final class FakeUserNotAuthenticatedException extends GeneralSecurityException {
        FakeUserNotAuthenticatedException() { super("UserNotAuthenticated"); }
    }

    /** A clock the test can move, so the three-minute rule is checked without waiting. */
    private static final class MutableClock extends java.time.Clock {
        private long millis = 1_800_000_000_000L;

        void advance(long by) { millis += by; }

        @Override public java.time.ZoneId getZone() { return java.time.ZoneOffset.UTC; }

        @Override public java.time.Clock withZone(java.time.ZoneId zone) { return this; }

        @Override public long millis() { return millis; }

        @Override public java.time.Instant instant() { return java.time.Instant.ofEpochMilli(millis); }
    }

    private interface Check { void run() throws Exception; }

    private static void check(String name, boolean ok) {
        if (ok) { passed++; System.out.println("ok   - " + name); }
        else { failed++; System.out.println("FAIL - " + name); }
    }

    private static void expectFailure(String name, Check check) {
        try {
            check.run();
            failed++;
            System.out.println("FAIL - " + name + " (no exception)");
        } catch (Exception expected) {
            passed++;
            System.out.println("ok   - " + name);
        }
    }

    private static File tempDir() throws Exception {
        File dir = Files.createTempDirectory("passaura-mirror-").toFile();
        return dir;
    }

    private static String shorten(String s) {
        return s.length() <= 6 ? s : s.substring(0, 6) + "…";
    }
}
