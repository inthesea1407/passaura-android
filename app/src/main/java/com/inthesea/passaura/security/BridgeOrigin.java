package com.inthesea.passaura.security;

/**
 * Where a JavaScript call into the native bridge is allowed to come from.
 *
 * The bridge has 90 methods and hands out the vault, the export and the transfer path, so the page
 * that calls it matters. PassAura serves its UI from one fixed local origin; the WebView refuses to
 * navigate anywhere else (MainActivity.shouldOverrideUrlLoading) and serves no remote document
 * (shouldInterceptRequest). This class is the third line: the bridge asks it before running a
 * sensitive method, so a page that somehow ended up in the WebView cannot use the bridge just because
 * it is inside it.
 *
 * No Android imports: tools/bridge_origin_test checks the rules on a plain JVM.
 */
public final class BridgeOrigin {

    public static final String APP_HOST = "appassets.androidplatform.net";
    public static final String APP_PATH_PREFIX = "/assets/web/";

    /** Hosts the update flow may open in a real browser. Anything else is refused. */
    private static final String[] UPDATE_HOSTS = {
            "passaura.vercel.app",
            "inthesea.vercel.app",
            "github.com",
            "objects.githubusercontent.com",
            "api.github.com"
    };

    private BridgeOrigin() { }

    /**
     * True only for the app's own UI: https, the fixed host, and a path under the packed UI.
     * A null or empty URL (the WebView before the first page commits) is treated as the app itself,
     * because the guard exists to stop a foreign page, not to break the first paint.
     */
    public static boolean isAppOrigin(String url) {
        if (url == null || url.isEmpty()) return true;
        String lower = url.trim().toLowerCase(java.util.Locale.ROOT);
        if (!lower.startsWith("https://")) return false;
        String rest = lower.substring("https://".length());
        int slash = rest.indexOf('/');
        if (slash < 0) return false;
        String host = rest.substring(0, slash);
        if (host.indexOf(':') >= 0) {
            String port = host.substring(host.indexOf(':') + 1);
            if (!"443".equals(port)) return false;   // only the default port, never a proxy port
            host = host.substring(0, host.indexOf(':'));
        }
        if (!APP_HOST.equals(host)) return false;
        String path = rest.substring(slash);
        int query = path.indexOf('?');
        if (query >= 0) path = path.substring(0, query);
        int hash = path.indexOf('#');
        if (hash >= 0) path = path.substring(0, hash);
        return path.startsWith(APP_PATH_PREFIX);
    }

    /** The update flow's host allowlist: https only, exact host, no credentials, no port games. */
    public static boolean isAllowedUpdateUrl(String url) {
        if (url == null || url.isEmpty()) return false;
        String lower = url.trim().toLowerCase(java.util.Locale.ROOT);
        if (!lower.startsWith("https://")) return false;
        String rest = lower.substring("https://".length());
        if (rest.indexOf('@') >= 0) return false;          // userinfo: never
        int slash = rest.indexOf('/');
        String host = slash < 0 ? rest : rest.substring(0, slash);
        if (host.indexOf(':') >= 0) {
            String port = host.substring(host.indexOf(':') + 1);
            if (!"443".equals(port)) return false;
            host = host.substring(0, host.indexOf(':'));
        }
        if (host.isEmpty() || host.equals("localhost") || host.endsWith(".local")) return false;
        for (String allowed : UPDATE_HOSTS) {
            if (allowed.equals(host) || host.endsWith("." + allowed)) return true;
        }
        return false;
    }
}
