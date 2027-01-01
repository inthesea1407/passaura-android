package com.inthesea.passaura.autofill;

/**
 * Whether the app asking for a fill is one we are willing to fill into.
 *
 * Review item (1 Jan 2027): the fill path trusted the requesting package name and nothing else. A
 * password manager should at least refuse the shapes that a re-packaged or instrumented build takes,
 * and notice when the app behind a package name changes:
 *
 *  - a debuggable package can be attached to and its fields read by someone else, and it is how a
 *    re-signed copy of a real app usually ships;
 *  - a test-only package is not something a user installed to use;
 *  - a package whose signing certificate changed since the last accepted fill is either a re-install
 *    by someone else or a clone that took the name - either way, no credential.
 *
 * What this is not: a trust anchor. There is no list of "correct" signatures for third-party apps, so
 * a signature is only ever compared with the one this device saw before (trust on first use). Saying
 * otherwise would be a claim the code cannot back.
 *
 * No Android imports: tools/autofill_requesting_app_test holds the rules on a plain JVM.
 */
public final class RequestingApp {

    public static final String OK = "OK";
    public static final String DEBUGGABLE = "DEBUGGABLE_APP";
    public static final String TEST_ONLY = "TEST_ONLY_APP";
    public static final String SIGNER_CHANGED = "SIGNER_CHANGED";
    public static final String SIGNER_MISSING = "SIGNER_MISSING";

    private RequestingApp() { }

    /**
     * @param debuggable the package's ApplicationInfo carries FLAG_DEBUGGABLE
     * @param testOnly   the package's ApplicationInfo carries FLAG_TEST_ONLY
     * @param firstSeen  the signer recorded the last time this package was filled into ("" when none)
     * @param current    the signer reported now ("" when the package manager could not say)
     */
    public static String decide(boolean debuggable, boolean testOnly, String firstSeen, String current) {
        if (debuggable) return DEBUGGABLE;
        if (testOnly) return TEST_ONLY;
        String now = current == null ? "" : current.trim().toLowerCase(java.util.Locale.ROOT);
        String seen = firstSeen == null ? "" : firstSeen.trim().toLowerCase(java.util.Locale.ROOT);
        if (now.isEmpty()) return SIGNER_MISSING;              // cannot tell: treat as not allowed
        if (!seen.isEmpty() && !seen.equals(now)) return SIGNER_CHANGED;
        return OK;
    }

    public static boolean allowed(String decision) {
        return OK.equals(decision);
    }

    public static String describe(String decision) {
        if (OK.equals(decision)) return "التطبيق مطابق لما شوهد قبل كده";
        if (DEBUGGABLE.equals(decision)) return "التطبيق الطالب قابل للتشخيص (debuggable) — تم منع الملء";
        if (TEST_ONLY.equals(decision)) return "التطبيق الطالب نسخة اختبار — تم منع الملء";
        if (SIGNER_CHANGED.equals(decision)) return "توقيع التطبيق الطالب اتغيّر عن آخر مرة — تم منع الملء";
        if (SIGNER_MISSING.equals(decision)) return "تعذر التحقق من توقيع التطبيق الطالب — تم منع الملء";
        return "التطبيق الطالب غير مقبول — تم منع الملء";
    }
}
