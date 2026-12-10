package com.inthesea.passaura;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URL;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.SSLException;

/**
 * Follows a link's redirects WITHOUT rendering it: no WebView, no JavaScript executed, no cookies stored, nothing saved.
 * It reads HTTP 3xx Location headers, plus a meta-refresh or a plain "location = '...'" in the first 32 KB of HTML.
 * The FINAL page's HTML (max 256 KB) is returned as out.page so the app can analyse, on the device, what the page would send.
 * Nothing from the page is executed, no external script/image is fetched, no cookie is stored.
 * Only HTTPS is contacted (the app's network policy forbids cleartext); an http:// link is tried as https://.
 * Call from a background thread.
 */
public final class RedirectTracer {
    private RedirectTracer() { }

    private static final int MAX_HOPS = 8;
    private static final int BODY_LIMIT = 32 * 1024;       // redirect detection only looks at the first 32 KB
    private static final int PAGE_LIMIT = 256 * 1024;      // the final page is kept (up to 256 KB) for the on-device page analyzer
    private static final long TOTAL_MS = 25000L;
    private static final String UA = "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";

    private static final Pattern META = Pattern.compile(
        "<meta[^>]+http-equiv\\s*=\\s*[\"']?refresh[\"']?[^>]*content\\s*=\\s*[\"']?\\s*\\d+\\s*;\\s*url\\s*=\\s*['\"]?([^\"'>\\s]+)",
        Pattern.CASE_INSENSITIVE);
    private static final Pattern JSLOC = Pattern.compile(
        "(?:window\\.|document\\.|top\\.|self\\.)?location(?:\\.href)?\\s*=\\s*[\"']([^\"']{4,})[\"']|location\\.(?:replace|assign)\\(\\s*[\"']([^\"']{4,})[\"']\\s*\\)",
        Pattern.CASE_INSENSITIVE);

    private static void hop(JSONArray hops, String url, int status, String kind) throws Exception {
        JSONObject o = new JSONObject();
        o.put("url", url); o.put("status", status); o.put("kind", kind);
        hops.put(o);
    }

    private static boolean isPrivate(String host) {
        try {
            for (InetAddress a : InetAddress.getAllByName(host)) {
                if (a.isAnyLocalAddress() || a.isLoopbackAddress() || a.isLinkLocalAddress() || a.isSiteLocalAddress() || a.isMulticastAddress()) return true;
            }
        } catch (Exception ignored) { }
        return false;
    }

    public static JSONObject trace(String startUrl) {
        JSONObject out = new JSONObject();
        JSONArray hops = new JSONArray();
        String error = "", note = "";
        String current = null;
        String pageBody = null, pageType = "";
        boolean pageTrunc = false;
        int pageCookies = 0;
        try {
            long t0 = System.currentTimeMillis();
            current = startUrl == null ? "" : startUrl.trim();
            if (!current.matches("(?i)^https?://[^\\s]+$")) throw new IllegalArgumentException("not-web");
            for (int i = 0; i <= MAX_HOPS; i++) {
                if (System.currentTimeMillis() - t0 > TOTAL_MS) { error = "timeout"; break; }
                if (i == MAX_HOPS) { error = "too-many"; break; }
                URL u = new URL(current);
                if ("http".equalsIgnoreCase(u.getProtocol())) {
                    u = new URL("https", u.getHost(), u.getPort() == 80 ? -1 : u.getPort(), u.getFile());
                    note = "upgraded";
                    current = u.toString();
                }
                if (u.getUserInfo() != null) { error = "userinfo"; break; }
                if (isPrivate(u.getHost())) { error = "private"; hop(hops, current, 0, "blocked"); break; }
                HttpURLConnection c = (HttpURLConnection) u.openConnection();
                c.setInstanceFollowRedirects(false);
                c.setUseCaches(false);
                c.setConnectTimeout(6000);
                c.setReadTimeout(6000);
                c.setRequestMethod("GET");
                c.setRequestProperty("User-Agent", UA);
                c.setRequestProperty("Accept", "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5");
                c.setRequestProperty("Accept-Encoding", "identity");
                String next = null, kind = "";
                int code;
                try {
                    code = c.getResponseCode();
                    if (code >= 300 && code < 400) {
                        String loc = c.getHeaderField("Location");
                        if (loc != null && loc.length() > 0) { next = new URL(u, loc.trim()).toString(); kind = "http"; }
                    } else if (code == 200) {
                        String type = String.valueOf(c.getContentType()).toLowerCase();
                        String disp = String.valueOf(c.getHeaderField("Content-Disposition")).toLowerCase();
                        if (disp.contains("attachment") || !(type.contains("html") || type.equals("null"))) {
                            hop(hops, current, code, "file");
                            c.disconnect();
                            break;
                        }
                        InputStream in = c.getInputStream();
                        ByteArrayOutputStream buf = new ByteArrayOutputStream();
                        byte[] b = new byte[4096];
                        int n;
                        while (buf.size() < PAGE_LIMIT && (n = in.read(b)) != -1) buf.write(b, 0, n);
                        String body = new String(buf.toByteArray(), "UTF-8");
                        String head = body.length() > BODY_LIMIT ? body.substring(0, BODY_LIMIT) : body;
                        Matcher m = META.matcher(head);
                        if (m.find()) { next = new URL(u, m.group(1)).toString(); kind = "meta"; }
                        else {
                            Matcher j = JSLOC.matcher(head);
                            if (j.find()) {
                                String target = j.group(1) != null ? j.group(1) : j.group(2);
                                if (target.matches("(?i)^(https?://|/)[^\\s]*")) { next = new URL(u, target).toString(); kind = "js"; }
                            }
                        }
                        if (next == null) {            // this is the final page: keep it for analysis
                            pageBody = body; pageType = type; pageTrunc = buf.size() >= PAGE_LIMIT;
                            List<String> sc = c.getHeaderFields().get("Set-Cookie");
                            pageCookies = sc == null ? 0 : sc.size();
                        }
                    }
                } catch (SSLException e) {
                    hop(hops, current, 0, "ssl");
                    error = "ssl";
                    c.disconnect();
                    break;
                }
                hop(hops, current, code, next == null ? "final" : kind);
                c.disconnect();
                if (next == null) break;
                if (!next.matches("(?i)^https?://[^\\s]+$")) { error = "non-web"; break; }
                current = next;
            }
        } catch (IllegalArgumentException e) {
            error = "not-web";
        } catch (java.net.UnknownHostException e) {
            error = "dns";
        } catch (java.net.SocketTimeoutException e) {
            error = "timeout";
        } catch (Exception e) {
            error = "network";
        }
        try {
            out.put("hops", hops);
            out.put("finalUrl", hops.length() > 0 ? hops.getJSONObject(hops.length() - 1).getString("url") : "");
            out.put("error", error);
            out.put("note", note);
            if (pageBody != null) {
                JSONObject pg = new JSONObject();
                pg.put("html", pageBody); pg.put("truncated", pageTrunc); pg.put("cookies", pageCookies); pg.put("contentType", pageType);
                out.put("page", pg);
            }
        } catch (Exception ignored) { }
        return out;
    }
}
