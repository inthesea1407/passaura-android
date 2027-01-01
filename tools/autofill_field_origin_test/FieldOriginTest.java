import com.inthesea.passaura.autofill.FieldOrigin;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * PassAura 3.13 - every Autofill field carries its own source, and mixed sources are never filled.
 *
 *   sh tools/test_autofill_field_origin.sh
 *
 * Found in the 1 Jan 2027 review: the service judged the whole form by the first WebDomain in the
 * AssistStructure. A page with a cross-origin iframe could put the password box in the frame while the
 * outer page carried the domain of a saved login, and the password would be typed into the frame.
 *
 * The negative cases are the point of this file: two different domains, a browser field with no
 * domain, and a field domain that is not the page's domain all have to end in "no fill".
 *
 * FieldOrigin has no Android imports, so this runs with javac/java only.
 */
public final class FieldOriginTest {

    private static int passed = 0;
    private static int failed = 0;

    private static final String BANK = "bank.example";
    private static final String EVIL = "evil.example";

    public static void main(String[] args) {
        sameSourceFills();
        crossOriginFrameIsRefused();
        unknownSourceNeedsAPick();
        fieldDomainMustMatchThePage();
        nativeAppFormsStillWork();
        effectiveDomainFollowsTheFields();
        manualPickFollowsTheSameRule();

        System.out.println();
        System.out.println("passed " + passed + "  failed " + failed);
        if (failed > 0) {
            System.out.println("FAIL");
            System.exit(1);
        }
        System.out.println("PASS");
    }

    private static void sameSourceFills() {
        List<String> fields = Arrays.asList(BANK, BANK, BANK);
        check("username, password and code on one page fill", FieldOrigin.OK.equals(FieldOrigin.verdict(fields, true, BANK)));
        check("and it may fill without a prompt inside a session", FieldOrigin.allowsAutomaticFill(FieldOrigin.verdict(fields, true, BANK)));
        check("a www prefix does not split the source",
                FieldOrigin.OK.equals(FieldOrigin.verdict(Arrays.asList("www.bank.example", BANK), true, BANK)));
        check("a URL form and a bare host are the same source",
                FieldOrigin.OK.equals(FieldOrigin.verdict(Arrays.asList("https://bank.example/login", BANK), true, BANK)));
    }

    private static void crossOriginFrameIsRefused() {
        // The outer page is the saved login's site; the password box lives in another frame.
        List<String> fields = Arrays.asList(BANK, EVIL);
        check("a password field from another frame is refused", FieldOrigin.MIXED.equals(FieldOrigin.verdict(fields, true, BANK)));
        check("and it is never filled automatically", !FieldOrigin.allowsAutomaticFill(FieldOrigin.verdict(fields, true, BANK)));
        check("and it is not offered as a manual pick either", !FieldOrigin.allowsManualPick(FieldOrigin.verdict(fields, true, BANK)));
        check("the reason is written for the user",
                FieldOrigin.describe(FieldOrigin.MIXED).contains("أكثر من مصدر"));
        // The mirror case: the frame is the saved site and the outer page is the attacker.
        check("the frame being the saved site does not help", FieldOrigin.MIXED.equals(
                FieldOrigin.verdict(Arrays.asList(EVIL, BANK), true, EVIL)));
    }

    private static void unknownSourceNeedsAPick() {
        check("a browser field with no domain is not filled automatically",
                FieldOrigin.UNKNOWN.equals(FieldOrigin.verdict(Arrays.asList(BANK, ""), true, BANK)));
        check("a browser page with no asserted domain is not guessed",
                FieldOrigin.UNKNOWN.equals(FieldOrigin.verdict(Arrays.asList(BANK), true, "")));
        check("no fields at all is not a fill", FieldOrigin.UNKNOWN.equals(FieldOrigin.verdict(new ArrayList<String>(), true, BANK)));
        check("null is not a fill", FieldOrigin.UNKNOWN.equals(FieldOrigin.verdict(null, true, BANK)));
    }

    private static void fieldDomainMustMatchThePage() {
        check("a field from a different domain than the page is refused",
                FieldOrigin.MISMATCH.equals(FieldOrigin.verdict(Arrays.asList(EVIL), true, BANK)));
        check("and it cannot be filled automatically",
                !FieldOrigin.allowsAutomaticFill(FieldOrigin.verdict(Arrays.asList(EVIL), true, BANK)));
        check("the reason names the page",
                FieldOrigin.describe(FieldOrigin.MISMATCH).contains("صفحة المتصفح"));
    }

    private static void nativeAppFormsStillWork() {
        // A native app has no web domain at all; the package match decides, and that path is unchanged.
        check("an app form with no domains is allowed", FieldOrigin.OK.equals(
                FieldOrigin.verdict(Arrays.asList("", ""), false, "")));
        check("an app form with one domain-less field is allowed", FieldOrigin.OK.equals(
                FieldOrigin.verdict(Arrays.asList(""), false, "")));
    }

    private static void effectiveDomainFollowsTheFields() {
        check("the fields' domain is what the fill is judged by",
                BANK.equals(FieldOrigin.effectiveDomain(Arrays.asList(BANK, BANK), true, BANK)));
        check("a mixed form has no domain to trust",
                "".equals(FieldOrigin.effectiveDomain(Arrays.asList(BANK, EVIL), true, BANK)));
        check("an app form keeps the request domain",
                "".equals(FieldOrigin.effectiveDomain(Arrays.asList(""), false, "")));
    }

    private static void manualPickFollowsTheSameRule() {
        check("a clean form may be picked by hand", FieldOrigin.allowsManualPick(FieldOrigin.OK));
        check("an unknown source may not", !FieldOrigin.allowsManualPick(FieldOrigin.UNKNOWN));
    }

    private static void check(String name, boolean ok) {
        if (ok) { passed++; System.out.println("ok   - " + name); }
        else { failed++; System.out.println("FAIL - " + name); }
    }
}
