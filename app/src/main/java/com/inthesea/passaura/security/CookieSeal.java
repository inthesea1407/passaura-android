package com.inthesea.passaura.security;

/**
 * The short, device-confirmed window in which the sealed cookie snapshots can be read.
 *
 * Why this exists: a saved cookie is a logged-in session, so the Cookie Vault needs the same gate the
 * Autofill mirror got in 3.13 - one device authentication (fingerprint / PIN / pattern) opens a window
 * of {@link #WINDOW_MS}, and after that the snapshots are unreadable again until the next one.
 *
 * Android-free on purpose: the rule is testable on a plain JVM (tools/cookie_seal_test) instead of only
 * on a phone, and the Keystore key in {@link com.inthesea.passaura.CookieVault} is bound to the same
 * window length.
 *
 * Fail-closed rules: a window that never expires is not a window, and a clock that moved backwards must
 * not extend one.
 */
public final class CookieSeal {
    /** Length of one confirmed window. The Keystore key uses the same value as its auth validity. */
    public static final long WINDOW_MS = 180_000L;

    private static volatile long openedAt = 0L;

    private CookieSeal() { }

    /** Starts a window now. Called only after the system device-confirmation screen returned OK. */
    public static synchronized void open() { openedAt = System.currentTimeMillis(); }

    /** Ends the window (leaving the browser, locking, wiping). */
    public static synchronized void end() { openedAt = 0L; }

    public static boolean isOpen() { return isOpenAt(System.currentTimeMillis()); }

    /** Milliseconds left in the current window, or 0 when closed. */
    public static long remainingMs() {
        long t = openedAt;
        long now = System.currentTimeMillis();
        return isOpenAt(now) ? WINDOW_MS - (now - t) : 0L;
    }

    /** The rule with the clock supplied, so the expiry can be tested without sleeping. */
    public static boolean isOpenAt(long now) {
        long t = openedAt;
        if (t <= 0L) return false;
        if (now < t) return false;              // clock moved backwards: do not trust the window
        return (now - t) < WINDOW_MS;
    }

    /** Test hook: pretends a window opened at {@code at} (0 closes it). */
    public static synchronized void openAt(long at) { openedAt = at > 0L ? at : 0L; }
}
