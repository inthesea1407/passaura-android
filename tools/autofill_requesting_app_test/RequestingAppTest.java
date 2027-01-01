import com.inthesea.passaura.autofill.RequestingApp;

/**
 * PassAura 3.13 - which app may receive a fill.
 *
 *   sh tools/test_autofill_requesting_app.sh
 *
 * Review item (1 Jan 2027): the fill path trusted the requesting package name and nothing else. A
 * debuggable package can be attached to, a test-only package is not something a user runs, and a
 * package whose signing certificate changed since the last fill is a clone or a re-install by someone
 * else. Each of those has to end in "no fill".
 *
 * The signature is compared only with what this device saw before (trust on first use); there is no
 * published signature list for third-party apps, and this test says so by checking that an unknown
 * package is accepted once and then held to that signer.
 *
 * RequestingApp has no Android imports, so this runs with javac/java only.
 */
public final class RequestingAppTest {

    private static int passed = 0;
    private static int failed = 0;

    private static final String SIGNER_A = "ba2d1f0ca1f450fbd525578020bc338293287f54eecf5d8c7e4434675d4b2c16";
    private static final String SIGNER_B = "1111111111111111111111111111111111111111111111111111111111111111";

    public static void main(String[] args) {
        cleanAppIsAllowed();
        debuggableIsRefused();
        testOnlyIsRefused();
        aChangedSignerIsRefused();
        aMissingSignerIsRefused();
        casingDoesNotChangeTheSigner();
        messagesAreReadable();

        System.out.println();
        System.out.println("passed " + passed + "  failed " + failed);
        if (failed > 0) {
            System.out.println("FAIL");
            System.exit(1);
        }
        System.out.println("PASS");
    }

    private static void cleanAppIsAllowed() {
        check("a package seen for the first time is allowed", RequestingApp.OK.equals(
                RequestingApp.decide(false, false, "", SIGNER_A)));
        check("the same signer later is allowed", RequestingApp.OK.equals(
                RequestingApp.decide(false, false, SIGNER_A, SIGNER_A)));
        check("allowed() agrees", RequestingApp.allowed(RequestingApp.OK));
    }

    private static void debuggableIsRefused() {
        check("a debuggable package is refused", RequestingApp.DEBUGGABLE.equals(
                RequestingApp.decide(true, false, SIGNER_A, SIGNER_A)));
        check("and it is not allowed", !RequestingApp.allowed(RequestingApp.decide(true, false, "", SIGNER_A)));
    }

    private static void testOnlyIsRefused() {
        check("a test-only package is refused", RequestingApp.TEST_ONLY.equals(
                RequestingApp.decide(false, true, SIGNER_A, SIGNER_A)));
    }

    private static void aChangedSignerIsRefused() {
        check("a different signer for a known package is refused", RequestingApp.SIGNER_CHANGED.equals(
                RequestingApp.decide(false, false, SIGNER_A, SIGNER_B)));
        check("and it is not allowed", !RequestingApp.allowed(RequestingApp.decide(false, false, SIGNER_A, SIGNER_B)));
    }

    private static void aMissingSignerIsRefused() {
        check("a package whose signer cannot be read is refused", RequestingApp.SIGNER_MISSING.equals(
                RequestingApp.decide(false, false, SIGNER_A, "")));
        check("null is refused too", RequestingApp.SIGNER_MISSING.equals(
                RequestingApp.decide(false, false, SIGNER_A, null)));
    }

    private static void casingDoesNotChangeTheSigner() {
        check("an upper-case hex signer is the same signer", RequestingApp.OK.equals(
                RequestingApp.decide(false, false, SIGNER_A.toUpperCase(java.util.Locale.ROOT), SIGNER_A)));
        check("surrounding spaces are ignored", RequestingApp.OK.equals(
                RequestingApp.decide(false, false, "  " + SIGNER_A + " ", SIGNER_A)));
    }

    private static void messagesAreReadable() {
        for (String code : new String[]{RequestingApp.OK, RequestingApp.DEBUGGABLE, RequestingApp.TEST_ONLY,
                RequestingApp.SIGNER_CHANGED, RequestingApp.SIGNER_MISSING}) {
            check("a message exists for " + code, RequestingApp.describe(code).length() > 10);
        }
    }

    private static void check(String name, boolean ok) {
        if (ok) { passed++; System.out.println("ok   - " + name); }
        else { failed++; System.out.println("FAIL - " + name); }
    }
}
