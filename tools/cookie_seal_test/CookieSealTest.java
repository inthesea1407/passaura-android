import com.inthesea.passaura.security.CookieSeal;

/**
 * The cookie-vault window on a plain JVM (no Android, no phone).
 *
 *   sh tools/test_cookie_seal.sh
 *
 * CookieSeal is deliberately Android-free so the expiry rule can be proven here instead of only on a
 * device. Every check has a negative control: a window that never expires, a window that survives
 * end(), or a window that a backwards clock can extend would each fail one of these.
 */
public final class CookieSealTest {
    private static int checks = 0;
    private static int failures = 0;

    private static void check(String name, boolean ok) {
        checks++;
        if (!ok) { failures++; System.out.println("FAIL  " + name); }
        else System.out.println("ok    " + name);
    }

    public static void main(String[] args) {
        // 1. Closed by default: nothing readable before a device confirmation.
        CookieSeal.end();
        check("closed by default", !CookieSeal.isOpen());
        check("remaining is 0 when closed", CookieSeal.remainingMs() == 0L);

        // 2. Open -> open for the whole window, not one millisecond longer.
        long t0 = 1_000_000L;
        CookieSeal.openAt(t0);
        check("open at the start of the window", CookieSeal.isOpenAt(t0));
        check("open one ms before expiry", CookieSeal.isOpenAt(t0 + CookieSeal.WINDOW_MS - 1));
        check("closed exactly at expiry", !CookieSeal.isOpenAt(t0 + CookieSeal.WINDOW_MS));
        check("closed after expiry", !CookieSeal.isOpenAt(t0 + CookieSeal.WINDOW_MS + 1));

        // 3. The window length is the documented three minutes (the Keystore key uses the same value).
        check("window is 180 seconds", CookieSeal.WINDOW_MS == 180_000L);

        // 4. A clock that moved backwards does not extend a window.
        check("closed when the clock is before the window start", !CookieSeal.isOpenAt(t0 - 1));

        // 5. open() then end() closes it again (leaving the browser).
        CookieSeal.open();
        check("open() opens", CookieSeal.isOpen());
        check("remaining is positive while open", CookieSeal.remainingMs() > 0L);
        CookieSeal.end();
        check("end() closes", !CookieSeal.isOpen());

        // 6. openAt(0) is a closed window, not an open one at the epoch.
        CookieSeal.openAt(0L);
        check("openAt(0) is closed", !CookieSeal.isOpen());
        CookieSeal.openAt(-5L);
        check("openAt(negative) is closed", !CookieSeal.isOpen());

        System.out.println();
        System.out.println(checks + " checks, " + failures + " failure(s)");
        if (failures > 0) System.exit(1);
    }
}
