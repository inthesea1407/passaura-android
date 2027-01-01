package com.inthesea.passaura.security;

import java.util.HashMap;
import java.util.Map;

/**
 * Security headers added to every page the app serves to its own WebView (the "web-security top 5" checklist):
 *  - Content-Security-Policy without 'unsafe-inline' for scripts (XSS: injected script cannot run),
 *    connect-src limited to our two Supabase projects (injected code cannot send data anywhere else),
 *  - frame-ancestors 'none' + X-Frame-Options (clickjacking),
 *  - nosniff and no-referrer.
 */
public final class WebHeaders {
    private WebHeaders() { }

    private static final String COMMON =
            "default-src 'none'; "
            + "script-src 'self' 'wasm-unsafe-eval'; "
            + "style-src 'self' 'unsafe-inline'; "
            + "img-src 'self' data: blob:; "
            + "font-src 'self'; "
            + "manifest-src 'self'; "
            + "worker-src 'self' blob:; "
            + "media-src 'self' blob:; "
            + "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; frame-src 'none'";

    private static final String CONNECT_APP =
            "; connect-src 'self' https://oduuhfeqcthfkebyuyyi.supabase.co https://qdjwtcvnixlhjchddeva.supabase.co https://api.pwnedpasswords.com https://passaura.vercel.app";
    private static final String CONNECT_NONE = "; connect-src 'none'";

    private static Map<String, String> build(String connect) {
        Map<String, String> h = new HashMap<String, String>();
        h.put("Content-Security-Policy", COMMON + connect);
        h.put("X-Content-Type-Options", "nosniff");
        h.put("X-Frame-Options", "DENY");
        h.put("Referrer-Policy", "no-referrer");
        return h;
    }

    /** Main app page. */
    public static Map<String, String> secure() { return build(CONNECT_APP); }

    /** Pages that never need the network (QR screen). */
    public static Map<String, String> secureLocal() { return build(CONNECT_NONE); }
}
