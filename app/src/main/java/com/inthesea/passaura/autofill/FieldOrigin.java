package com.inthesea.passaura.autofill;

import java.util.List;
import java.util.Locale;

/**
 * Which page each Autofill field belongs to, and whether the set of fields may be filled at all.
 *
 * The review of 1 Jan 2027 (ChatGPT, main@97009bcd) found that the service took the first WebDomain
 * anywhere in the AssistStructure and judged the whole form by it. A page that embeds a cross-origin
 * frame can put its password box inside that frame while the outer page carries the domain the user
 * has a saved login for: the first domain says "bank.example", the password field belongs to someone
 * else, and the credential would be typed into the wrong page.
 *
 * The rule now: every field carries its own domain (nearest ViewNode.getWebDomain() at or above it),
 * and a fill happens only when the fields that would receive the username, the password and the code
 * agree on one source. Anything else is refused rather than guessed.
 *
 * No Android imports: tools/autofill_field_origin_test holds this to the rule on a plain JVM.
 */
public final class FieldOrigin {

    /** The fields agree on one source, and it is the page the user is actually on. */
    public static final String OK = "SAME_SOURCE";
    /** Two fields come from different sources: never fill. */
    public static final String MIXED = "MIXED_SOURCES";
    /** A browser request where at least one field has no domain of its own: no automatic fill. */
    public static final String UNKNOWN = "UNKNOWN_SOURCE";
    /** The field's domain is not the domain the browser asserted: never fill. */
    public static final String MISMATCH = "SOURCE_MISMATCH";

    private FieldOrigin() { }

    /**
     * @param fieldDomains every domain that would receive a value (username, password and code fields)
     * @param browserRequest true when the requesting package is a browser we accept domains from
     * @param requestDomain the domain the browser asserted for the page (already filtered by WebTrust)
     */
    public static String verdict(List<String> fieldDomains, boolean browserRequest, String requestDomain) {
        if (fieldDomains == null || fieldDomains.isEmpty()) return UNKNOWN;
        String shared = null;
        for (String raw : fieldDomains) {
            String domain = LoginMatcher.normalize(raw);
            if (domain.isEmpty()) {
                // A native app form has no domain at all, and that is normal: the package match decides.
                if (!browserRequest) continue;
                return UNKNOWN;
            }
            if (shared == null) shared = domain;
            else if (!shared.equals(domain)) return MIXED;
        }
        if (!browserRequest) return OK;                     // package-only path, handled by TrustGuard
        String page = LoginMatcher.normalize(requestDomain);
        if (page.isEmpty()) return UNKNOWN;                 // a browser with no page domain: do not guess
        if (shared == null) return UNKNOWN;
        if (!shared.equals(page)) return MISMATCH;
        return OK;
    }

    /** The domain a fill should be judged by: the fields' own source when it is known, else the page's. */
    public static String effectiveDomain(List<String> fieldDomains, boolean browserRequest, String requestDomain) {
        if (fieldDomains == null) return requestDomain;
        String shared = null;
        for (String raw : fieldDomains) {
            String domain = LoginMatcher.normalize(raw);
            if (domain.isEmpty()) continue;
            if (shared == null) shared = domain;
            else if (!shared.equals(domain)) return "";     // mixed: no single domain to trust
        }
        if (shared != null && browserRequest) return shared;
        return requestDomain;
    }

    /** True when this verdict still allows a fill after the user picks an account by hand. */
    public static boolean allowsManualPick(String verdict) {
        return OK.equals(verdict);
    }

    /** True when the verdict allows filling without a prompt (inside a live session). */
    public static boolean allowsAutomaticFill(String verdict) {
        return OK.equals(verdict);
    }

    public static String describe(String verdict) {
        if (OK.equals(verdict)) return "كل الحقول من نفس المصدر";
        if (MIXED.equals(verdict)) return "حقول النموذج من أكثر من مصدر — تم منع الملء";
        if (UNKNOWN.equals(verdict)) return "مصدر أحد الحقول غير واضح — يلزم اختيار يدوي";
        if (MISMATCH.equals(verdict)) return "مصدر الحقل مختلف عن صفحة المتصفح — تم منع الملء";
        return String.valueOf(verdict).toLowerCase(Locale.ROOT);
    }
}
