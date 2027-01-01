import com.inthesea.passaura.security.BridgeOrigin;

/**
 * PassAura 3.13 (P1) - who may call the JavaScript bridge, and where the update flow may open.
 *
 *   sh tools/test_bridge_origin.sh
 *
 * The bridge exposes 90 native methods to the page, including the vault, the encrypted export and the
 * transfer path. The page is served from one fixed local origin, and this class is the rule the bridge
 * consults before running a sensitive method. The negative cases matter most: a lookalike host, a
 * different scheme, a path outside the packed UI, a URL carrying credentials, and a port other than
 * 443 all have to be refused.
 *
 * BridgeOrigin has no Android imports, so this runs with javac/java only.
 */
public final class BridgeOriginTest {

    private static int passed = 0;
    private static int failed = 0;

    public static void main(String[] args) {
        appOriginAccepted();
        foreignOriginsRefused();
        updateHosts();

        System.out.println();
        System.out.println("passed " + passed + "  failed " + failed);
        if (failed > 0) {
            System.out.println("FAIL");
            System.exit(1);
        }
        System.out.println("PASS");
    }

    private static void appOriginAccepted() {
        check("the UI index page is the app", BridgeOrigin.isAppOrigin("https://appassets.androidplatform.net/assets/web/index.html"));
        check("a deeper asset path is the app", BridgeOrigin.isAppOrigin("https://appassets.androidplatform.net/assets/web/src/js/main.js"));
        check("a query string does not change the origin",
                BridgeOrigin.isAppOrigin("https://appassets.androidplatform.net/assets/web/index.html?tab=vault"));
        check("upper case is still the app", BridgeOrigin.isAppOrigin("HTTPS://APPASSETS.ANDROIDPLATFORM.NET/assets/web/index.html"));
        check("no URL yet (first paint) is allowed", BridgeOrigin.isAppOrigin(null));
        check("an empty URL is allowed", BridgeOrigin.isAppOrigin(""));
    }

    private static void foreignOriginsRefused() {
        check("a remote page is refused", !BridgeOrigin.isAppOrigin("https://example.com/"));
        check("plain http is refused", !BridgeOrigin.isAppOrigin("http://appassets.androidplatform.net/assets/web/index.html"));
        check("a lookalike host is refused", !BridgeOrigin.isAppOrigin("https://appassets.androidplatform.net.evil.example/assets/web/index.html"));
        check("a prefixed host is refused", !BridgeOrigin.isAppOrigin("https://evilappassets.androidplatform.net/assets/web/index.html"));
        check("a path outside the packed UI is refused", !BridgeOrigin.isAppOrigin("https://appassets.androidplatform.net/other/index.html"));
        check("a file URL is refused", !BridgeOrigin.isAppOrigin("file:///data/data/com.inthesea.passaura/files/x.html"));
        check("a javascript URL is refused", !BridgeOrigin.isAppOrigin("javascript:alert(1)"));
        check("a data URL is refused", !BridgeOrigin.isAppOrigin("data:text/html,<script>alert(1)</script>"));
        check("an about:blank frame is refused", !BridgeOrigin.isAppOrigin("about:blank"));
        check("a host with a port is refused", !BridgeOrigin.isAppOrigin("https://appassets.androidplatform.net:8443/assets/web/index.html"));
    }

    private static void updateHosts() {
        check("the project site is allowed", BridgeOrigin.isAllowedUpdateUrl("https://passaura.vercel.app/"));
        check("a page on the project site is allowed", BridgeOrigin.isAllowedUpdateUrl("https://passaura.vercel.app/security-audit"));
        check("a GitHub release is allowed", BridgeOrigin.isAllowedUpdateUrl("https://github.com/inthesea1407/passaura-android/releases/latest"));
        check("a subdomain of an allowed host is allowed", BridgeOrigin.isAllowedUpdateUrl("https://objects.githubusercontent.com/x"));
        check("an unknown host is refused", !BridgeOrigin.isAllowedUpdateUrl("https://evil.example/update"));
        check("a lookalike host is refused", !BridgeOrigin.isAllowedUpdateUrl("https://passaura.vercel.app.evil.example/"));
        check("plain http is refused", !BridgeOrigin.isAllowedUpdateUrl("http://passaura.vercel.app/"));
        check("credentials in the URL are refused", !BridgeOrigin.isAllowedUpdateUrl("https://passaura.vercel.app@evil.example/"));
        check("a non-443 port is refused", !BridgeOrigin.isAllowedUpdateUrl("https://passaura.vercel.app:8080/"));
        check("localhost is refused", !BridgeOrigin.isAllowedUpdateUrl("https://localhost/"));
        check("a .local name is refused", !BridgeOrigin.isAllowedUpdateUrl("https://passaura.local/"));
        check("empty is refused", !BridgeOrigin.isAllowedUpdateUrl(""));
        check("null is refused", !BridgeOrigin.isAllowedUpdateUrl(null));
    }

    private static void check(String name, boolean ok) {
        if (ok) { passed++; System.out.println("ok   - " + name); }
        else { failed++; System.out.println("FAIL - " + name); }
    }
}
