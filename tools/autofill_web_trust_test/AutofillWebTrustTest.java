import com.inthesea.passaura.VaultRecord;
import com.inthesea.passaura.autofill.LoginMatcher;
import com.inthesea.passaura.autofill.LoginRecord;
import com.inthesea.passaura.autofill.TrustGuard;
import com.inthesea.passaura.autofill.WebTrust;

import java.util.ArrayList;
import java.util.List;

/**
 * PassAura 3.12.10 - the Autofill web-domain trust rule (CWE-290 / CWE-345).
 *
 *   sh tools/test_autofill_web_trust.sh
 *
 * The report of 1 Jan 2027: Android hands {@code node.getWebDomain()} to the Autofill service
 * straight from the requesting app's own AssistStructure, and nothing stops an app from calling
 * {@code structure.setWebDomain("bank.example")} on its own login form. Before this fix a saved
 * login for that domain came back EXACT_DOMAIN / AUTO, and with "fingerprint before autofill"
 * switched off it was filled into the attacker's fields with no prompt at all.
 *
 * The rule now: a domain is evidence only when a browser asserted it. The package name is set by
 * the system and cannot be claimed by another app, so it is the part that can be trusted.
 *
 * The negative control at the bottom runs the pre-fix decision and requires it to come out AUTO.
 * If that control ever fails, this test has stopped being able to see the bug it is guarding.
 *
 * WebTrust, TrustGuard, LoginMatcher, LoginRecord and VaultRecord have no Android imports beyond
 * android.net.Uri and the catalog's Context, which shims/ stands in for, so this runs with
 * javac/java only - no SDK, no emulator.
 */
public final class AutofillWebTrustTest {

    private static int passed = 0;
    private static int failed = 0;

    private static final String CHROME = "com.android.chrome";
    private static final String FIREFOX = "org.mozilla.firefox";
    private static final String ATTACKER = "com.attacker.forms";
    private static final String BANK = "bank.example";

    public static void main(String[] args) {
        browserPackagesAreTrusted();
        lookalikePackagesAreNotBrowsers();
        attackerCannotReachASavedWebLogin();
        attackerCannotEvenSelectTheRecord();
        fingerprintOffDoesNotReleaseThePassword();
        realBrowserStillWorks();
        financialRecordNeedsConfirmationEvenInABrowser();
        browserOnTheWrongSiteIsBlocked();
        subdomainStillConfirms();
        nativeAppPackageMatchStillConfirms();
        savePathRefusesAForeignDomain();
        negativeControlTheOldDecisionLeaked();

        System.out.println();
        System.out.println("passed " + passed + "  failed " + failed);
        if (failed > 0) {
            System.out.println("FAIL");
            System.exit(1);
        }
        System.out.println("PASS");
    }

    // ---------------------------------------------------------------- the rule

    private static void browserPackagesAreTrusted() {
        check("Chrome is a browser", WebTrust.isBrowser(CHROME));
        check("Firefox is a browser", WebTrust.isBrowser(FIREFOX));
        check("Samsung Internet is a browser", WebTrust.isBrowser("com.sec.android.app.sbrowser"));
        check("package match ignores case and spaces", WebTrust.isBrowser(" COM.Android.Chrome "));
        check("a browser keeps its claimed domain", "example.com".equals(WebTrust.trustedDomain(CHROME, "example.com")));
        check("empty claim stays empty", "".equals(WebTrust.trustedDomain(CHROME, "")));
        check("null claim stays empty", "".equals(WebTrust.trustedDomain(CHROME, null)));
    }

    private static void lookalikePackagesAreNotBrowsers() {
        check("an ordinary app is not a browser", !WebTrust.isBrowser(ATTACKER));
        check("a label cannot make a package a browser", !WebTrust.isBrowser("Chrome"));
        check("a null package is not a browser", !WebTrust.isBrowser(null));
        check("an empty package is not a browser", !WebTrust.isBrowser("  "));
        check("an ordinary app gets no domain", "".equals(WebTrust.trustedDomain(ATTACKER, BANK)));
    }

    private static void attackerCannotReachASavedWebLogin() {
        VaultRecord saved = record("My bank", BANK, "");
        TrustGuard.Decision d = TrustGuard.evaluate(saved, BANK, ATTACKER);
        check("attacker claiming a saved domain is blocked", d.level == TrustGuard.BLOCK);
        check("attacker code is NO_TRUST_CONTEXT", "NO_TRUST_CONTEXT".equals(d.code));
        check("attacker is not offered anything", !d.allowed());
    }

    private static void attackerCannotEvenSelectTheRecord() {
        List<LoginRecord> records = new ArrayList<>();
        records.add(new LoginRecord(record("My bank", BANK, ""), BANK, ""));
        check("matcher selects nothing for the attacker", LoginMatcher.match(records, BANK, ATTACKER).isEmpty());
        check("matcher still selects it for a browser", LoginMatcher.match(records, BANK, CHROME).size() == 1);
    }

    private static void fingerprintOffDoesNotReleaseThePassword() {
        // The service fills directly only when require_auth is off AND the decision is AUTO or
        // PACKAGE_MATCH. An attacker must not reach either, whatever the setting.
        VaultRecord saved = record("Mail", "example.com", "");
        TrustGuard.Decision d = TrustGuard.evaluate(saved, "example.com", ATTACKER);
        boolean directFill = d.level == TrustGuard.AUTO || "PACKAGE_MATCH".equals(d.code);
        check("no direct fill for a spoofed domain", !directFill);
    }

    // ---------------------------------------------------------------- no regression

    private static void realBrowserStillWorks() {
        VaultRecord saved = record("Example", "example.com", "");
        TrustGuard.Decision d = TrustGuard.evaluate(saved, "example.com", CHROME);
        check("browser on the saved site is AUTO", d.level == TrustGuard.AUTO);
        check("browser code is EXACT_DOMAIN", "EXACT_DOMAIN".equals(d.code));
    }

    private static void financialRecordNeedsConfirmationEvenInABrowser() {
        VaultRecord saved = record("PayPal", "paypal.com", "");
        TrustGuard.Decision d = TrustGuard.evaluate(saved, "paypal.com", CHROME);
        check("financial site still asks the user", d.level == TrustGuard.CONFIRM);
        check("financial code is FINANCIAL_CONFIRM", "FINANCIAL_CONFIRM".equals(d.code));
        check("financial site is blocked for an app", TrustGuard.evaluate(saved, "paypal.com", ATTACKER).level == TrustGuard.BLOCK);
    }

    private static void browserOnTheWrongSiteIsBlocked() {
        VaultRecord saved = record("Example", "example.com", "");
        TrustGuard.Decision d = TrustGuard.evaluate(saved, "example.net", CHROME);
        check("a different domain is blocked", d.level == TrustGuard.BLOCK);
        check("mismatch code is DOMAIN_MISMATCH", "DOMAIN_MISMATCH".equals(d.code));
    }

    private static void subdomainStillConfirms() {
        VaultRecord saved = record("Example", "example.com", "");
        TrustGuard.Decision d = TrustGuard.evaluate(saved, "mail.example.com", CHROME);
        check("subdomain still confirms", d.level == TrustGuard.CONFIRM);
        check("subdomain code is SUBDOMAIN", "SUBDOMAIN".equals(d.code));
    }

    private static void nativeAppPackageMatchStillConfirms() {
        VaultRecord saved = record("Spotify", "", "com.spotify.music");
        // An app that also declares a web domain must not be judged on that domain.
        TrustGuard.Decision d = TrustGuard.evaluate(saved, "spotify.com", "com.spotify.music");
        check("package match still offers the login", d.allowed());
        check("package match always confirms", d.level == TrustGuard.CONFIRM);
        check("package match code is PACKAGE_MATCH", "PACKAGE_MATCH".equals(d.code));
    }

    private static void savePathRefusesAForeignDomain() {
        // onSaveRequest stores the domain the same way; an app must not be able to create or
        // overwrite a saved login under a site it does not own.
        check("save keeps a browser's domain", "example.com".equals(WebTrust.trustedDomain(CHROME, "example.com")));
        check("save drops an app's domain", "".equals(WebTrust.trustedDomain(ATTACKER, "example.com")));
    }

    // ---------------------------------------------------------------- control

    /**
     * The pre-fix decision, copied from TrustGuard before this change: trust the domain, no
     * package check. It has to come out AUTO for the attacker, otherwise the cases above prove
     * nothing.
     */
    private static void negativeControlTheOldDecisionLeaked() {
        VaultRecord saved = record("My bank", BANK, "");
        check("control: the old code filled for the attacker", legacyLevel(saved, BANK, ATTACKER) == TrustGuard.AUTO);
        check("control: the new code does not", TrustGuard.evaluate(saved, BANK, ATTACKER).level != TrustGuard.AUTO);
    }

    private static int legacyLevel(VaultRecord record, String currentDomain, String currentPackage) {
        String savedDomain = LoginMatcher.normalize(record.domain == null || record.domain.isEmpty() ? record.url : record.domain);
        String current = LoginMatcher.normalize(currentDomain);
        if (!current.isEmpty() && !savedDomain.isEmpty() && savedDomain.equals(current)) return TrustGuard.AUTO;
        return TrustGuard.BLOCK;
    }

    // ---------------------------------------------------------------- helpers

    private static VaultRecord record(String name, String domain, String packageName) {
        VaultRecord r = new VaultRecord();
        r.id = "id-" + name;
        r.name = name;
        r.username = "user@example.com";
        r.password = "secret";
        r.domain = domain;
        r.url = domain;
        r.packageName = packageName;
        return r;
    }

    private static void check(String what, boolean ok) {
        if (ok) {
            passed++;
            System.out.println("  ok   " + what);
        } else {
            failed++;
            System.out.println("  FAIL " + what);
        }
    }

    private AutofillWebTrustTest() {}
}
