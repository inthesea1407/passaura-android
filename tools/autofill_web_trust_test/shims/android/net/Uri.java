package android.net;

/** Test-only shim: enough of android.net.Uri for LoginMatcher.normalize on a plain JVM. */
public final class Uri {
    private final String host;

    private Uri(String host) { this.host = host; }

    public static Uri parse(String s) { return new Uri(hostOf(s)); }

    public String getHost() { return host; }

    private static String hostOf(String s) {
        if (s == null) return null;
        String t = s;
        int scheme = t.indexOf("://");
        if (scheme >= 0) t = t.substring(scheme + 3);
        int slash = t.indexOf('/');
        if (slash >= 0) t = t.substring(0, slash);
        int at = t.indexOf('@');
        if (at >= 0) t = t.substring(at + 1);
        int colon = t.indexOf(':');
        if (colon >= 0) t = t.substring(0, colon);
        return t;
    }
}
