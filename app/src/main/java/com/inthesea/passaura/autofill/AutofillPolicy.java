package com.inthesea.passaura.autofill;

/**
 * When Autofill may fill without asking the user again.
 *
 * The owner's decision (1 Jan 2027): one successful authentication buys a 3-minute session; inside
 * that window a fill does not ask again, and the first fill after it expires asks for the fingerprint
 * (or the device lock) again. The session is a key in memory, never a file: locking the phone, or the
 * process dying, ends it.
 *
 * Kept free of Android imports so tools/autofill_mirror_test can hold it to the rule on a plain JVM.
 */
public final class AutofillPolicy {

    /** The session window, and the only place it is defined. */
    public static final long SESSION_WINDOW_MS = AutofillMirrorStore.SESSION_TTL_MS;

    private AutofillPolicy() { }

    /** True while an authentication is still recent enough to cover a fill. */
    public static boolean sessionValid(long remainingMs) {
        return remainingMs > 0L;
    }

    /** The fill has to start with an authentication (fingerprint / device lock / master password). */
    public static boolean needsAuthentication(long remainingMs) {
        return !sessionValid(remainingMs);
    }

    /**
     * A fill inside the session needs no new prompt when the match is exact (same site or same app).
     * Anything less certain - a subdomain, a related site, a financial account, a manual pick - still
     * shows its confirmation, because the trust decision is about the page, not about the user's identity.
     */
    public static boolean mayFillWithoutPrompt(long remainingMs, int trustLevel) {
        return sessionValid(remainingMs) && trustLevel == TrustGuard.AUTO;
    }

    /** The 2FA code path always shows a row the user taps, inside the session or not. */
    public static boolean otpNeedsAuthentication(long remainingMs) {
        return needsAuthentication(remainingMs);
    }

    /** Human-readable reason for the audit log, so a fill can be explained afterwards. */
    public static String reason(long remainingMs) {
        if (sessionValid(remainingMs)) return "SESSION_" + (remainingMs / 1000L) + "s_LEFT";
        return "AUTH_REQUIRED";
    }
}
