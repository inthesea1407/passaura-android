package com.inthesea.passaura;

import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.util.Base64;

import com.inthesea.passaura.autofill.AppCatalogNative;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URL;
import java.security.MessageDigest;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Icons for the accounts list.
 *  - appIcon(): the launcher icon of the INSTALLED app (by package, or by the catalog package of a site). 100% local.
 *  - fetchSite(): the site's own favicon, requested directly from that site (never from a third-party icon service),
 *    https only, public addresses only, size-limited, then cached on the phone as a 64 px PNG. A miss is remembered for 7 days.
 * Returned values are "data:image/png;base64,..." strings (the page's CSP allows data: images only). No lambdas (AIDE).
 */
public final class AppIcons {
    private AppIcons() {}

    public interface Callback { void done(String domain, String dataUrl); }

    private static final ExecutorService POOL = Executors.newFixedThreadPool(2);
    private static final int SIZE = 64;
    private static final long MISS_TTL_MS = 7L * 24 * 3600 * 1000;
    private static final Pattern LINK = Pattern.compile("<link\\s[^>]*>", Pattern.CASE_INSENSITIVE);
    private static final Pattern REL = Pattern.compile("rel\\s*=\\s*[\"']([^\"']*)[\"']", Pattern.CASE_INSENSITIVE);
    private static final Pattern HREF = Pattern.compile("href\\s*=\\s*[\"']([^\"']*)[\"']", Pattern.CASE_INSENSITIVE);

    // ---------------------------------------------------------------- installed apps (local)
    public static String appIcon(Context c, String pkg, String domain) {
        PackageManager pm = c.getPackageManager();
        if (pkg != null && pkg.trim().length() > 0) {
            String r = iconOf(pm, pkg.trim());
            if (r.length() > 0) return r;
        }
        if (domain != null && domain.trim().length() > 0) {
            List<String> pk = AppCatalogNative.get(c).packagesForDomain(domain);
            for (int i = 0; i < pk.size(); i++) {
                String r = iconOf(pm, pk.get(i));
                if (r.length() > 0) return r;
            }
        }
        return "";
    }

    /** Same lookup as appIcon() but returns the Bitmap (for RemoteViews), or null. */
    public static Bitmap appIconBitmap(Context c, String pkg, String domain) {
        PackageManager pm = c.getPackageManager();
        if (pkg != null && pkg.trim().length() > 0) { Bitmap b = bitmapOf(pm, pkg.trim()); if (b != null) return b; }
        if (domain != null && domain.trim().length() > 0) {
            List<String> pk = AppCatalogNative.get(c).packagesForDomain(domain);
            for (int i = 0; i < pk.size(); i++) { Bitmap b = bitmapOf(pm, pk.get(i)); if (b != null) return b; }
        }
        return null;
    }

    /** The cached favicon of a site as a Bitmap, or null (never fetches anything). */
    public static Bitmap cachedSiteBitmap(Context c, String domain) {
        String d = cleanDomain(domain);
        if (d.length() == 0) return null;
        try {
            File f = new File(dir(c), key(d) + ".png");
            return f.isFile() ? BitmapFactory.decodeFile(f.getAbsolutePath()) : null;
        } catch (Throwable t) { return null; }
    }

    private static Bitmap bitmapOf(PackageManager pm, String pkg) {
        try {
            Drawable d = pm.getApplicationIcon(pkg);
            Bitmap b = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888);
            Canvas cv = new Canvas(b);
            d.setBounds(0, 0, SIZE, SIZE);
            d.draw(cv);
            return b;
        } catch (Throwable t) { return null; }
    }

    private static String iconOf(PackageManager pm, String pkg) {
        try {
            Drawable d = pm.getApplicationIcon(pkg);
            Bitmap b = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888);
            Canvas cv = new Canvas(b);
            d.setBounds(0, 0, SIZE, SIZE);
            d.draw(cv);
            return toDataUrl(b);
        } catch (Throwable t) { return ""; }
    }

    // ---------------------------------------------------------------- site favicons (cached, fetched from the site itself)
    public static String cachedSite(Context c, String domain) {
        String d = cleanDomain(domain);
        if (d.length() == 0) return "";
        try {
            File f = new File(dir(c), key(d) + ".png");
            if (!f.isFile()) return "";
            FileInputStream in = new FileInputStream(f);
            try {
                byte[] buf = new byte[(int) Math.min(f.length(), 200000L)];
                int n = 0, r;
                while (n < buf.length && (r = in.read(buf, n, buf.length - n)) > 0) n += r;
                return "data:image/png;base64," + Base64.encodeToString(buf, 0, n, Base64.NO_WRAP);
            } finally { in.close(); }
        } catch (Throwable t) { return ""; }
    }

    public static void fetchSite(final Context c, final String domain, final Callback cb) {
        final String d = cleanDomain(domain);
        if (d.length() == 0) { cb.done(domain, ""); return; }
        POOL.execute(new Runnable() { @Override public void run() {
            String out = "";
            try {
                File png = new File(dir(c), key(d) + ".png");
                File miss = new File(dir(c), key(d) + ".none");
                if (png.isFile()) { out = cachedSite(c, d); }
                else if (miss.isFile() && System.currentTimeMillis() - miss.lastModified() < MISS_TTL_MS) { out = ""; }
                else {
                    Bitmap b = download(d);
                    if (b != null) {
                        FileOutputStream fo = new FileOutputStream(png);
                        try { b.compress(Bitmap.CompressFormat.PNG, 100, fo); } finally { fo.close(); }
                        out = toDataUrl(b);
                    } else {
                        try { new FileOutputStream(miss).close(); } catch (Exception ignored) { }
                    }
                }
            } catch (Throwable ignored) { out = ""; }
            cb.done(d, out);
        } });
    }

    private static Bitmap download(String domain) {
        // 1) /favicon.ico   2) <link rel="icon|apple-touch-icon"> of the home page
        Bitmap b = fetchBitmap("https://" + domain + "/favicon.ico", domain);
        if (b != null) return b;
        try {
            String html = fetchText("https://" + domain + "/", domain);
            if (html != null) {
                String best = null; int bestScore = 0;
                Matcher m = LINK.matcher(html);
                while (m.find()) {
                    String tag = m.group();
                    Matcher rm = REL.matcher(tag), hm = HREF.matcher(tag);
                    if (!rm.find() || !hm.find()) continue;
                    String rel = rm.group(1).toLowerCase(Locale.ROOT);
                    int score = rel.contains("apple-touch-icon") ? 3 : rel.contains("icon") ? 2 : 0;
                    if (score > bestScore) { bestScore = score; best = hm.group(1); }
                }
                if (best != null) {
                    String abs = new URL(new URL("https://" + domain + "/"), best.trim()).toString();
                    return fetchBitmap(abs, domain);
                }
            }
        } catch (Throwable ignored) { }
        return null;
    }

    private static Bitmap fetchBitmap(String url, String domain) {
        byte[] data = fetchBytes(url, domain, 300000);
        if (data == null || data.length < 16) return null;
        try {
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(data, 0, data.length, o);
            if (o.outWidth <= 0 || o.outHeight <= 0 || o.outWidth > 2048 || o.outHeight > 2048) return null;
            Bitmap src = BitmapFactory.decodeByteArray(data, 0, data.length);
            if (src == null) return null;
            Bitmap out = Bitmap.createBitmap(SIZE, SIZE, Bitmap.Config.ARGB_8888);
            Canvas cv = new Canvas(out);
            float sc = Math.min((float) SIZE / src.getWidth(), (float) SIZE / src.getHeight());
            int w = Math.max(1, Math.round(src.getWidth() * sc)), h = Math.max(1, Math.round(src.getHeight() * sc));
            Bitmap scaled = Bitmap.createScaledBitmap(src, w, h, true);
            cv.drawBitmap(scaled, (SIZE - w) / 2f, (SIZE - h) / 2f, null);
            return out;
        } catch (Throwable t) { return null; }
    }

    private static String fetchText(String url, String domain) {
        byte[] data = fetchBytes(url, domain, 150000);
        if (data == null) return null;
        try { return new String(data, "UTF-8"); } catch (Exception e) { return null; }
    }

    /** https only; redirects only to the same site; public IP addresses only; hard size cap. */
    private static byte[] fetchBytes(String url, String domain, int max) {
        String cur = url;
        try {
            for (int hop = 0; hop < 4; hop++) {
                URL u = new URL(cur);
                if (!"https".equals(u.getProtocol())) return null;
                String host = u.getHost().toLowerCase(Locale.ROOT);
                if (!sameSite(host, domain)) return null;
                InetAddress[] addrs = InetAddress.getAllByName(host);
                for (int i = 0; i < addrs.length; i++) {
                    InetAddress a = addrs[i];
                    if (a.isLoopbackAddress() || a.isAnyLocalAddress() || a.isSiteLocalAddress() || a.isLinkLocalAddress() || a.isMulticastAddress()) return null;
                }
                HttpURLConnection con = (HttpURLConnection) u.openConnection();
                con.setInstanceFollowRedirects(false);
                con.setConnectTimeout(5000);
                con.setReadTimeout(6000);
                con.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) PassAuraIcon");
                con.setRequestProperty("Accept", "image/*,text/html;q=0.8");
                int code = con.getResponseCode();
                if (code >= 300 && code < 400) {
                    String loc = con.getHeaderField("Location");
                    con.disconnect();
                    if (loc == null) return null;
                    cur = new URL(u, loc).toString();
                    continue;
                }
                if (code != 200) { con.disconnect(); return null; }
                InputStream in = con.getInputStream();
                try {
                    ByteArrayOutputStream bo = new ByteArrayOutputStream();
                    byte[] buf = new byte[8192];
                    int r, total = 0;
                    while ((r = in.read(buf)) > 0) {
                        total += r;
                        if (total > max) return null;
                        bo.write(buf, 0, r);
                    }
                    return bo.toByteArray();
                } finally { try { in.close(); } catch (Exception ignored) { } con.disconnect(); }
            }
        } catch (Throwable ignored) { }
        return null;
    }

    private static boolean sameSite(String host, String domain) {
        return host.equals(domain) || host.endsWith("." + domain) || domain.endsWith("." + host) || host.equals("www." + domain);
    }

    private static String cleanDomain(String d) {
        if (d == null) return "";
        String s = d.trim().toLowerCase(Locale.ROOT);
        if (s.startsWith("www.")) s = s.substring(4);
        if (s.length() < 4 || s.length() > 100 || s.indexOf('.') < 0) return "";
        if (!s.matches("[a-z0-9.-]+") || s.startsWith(".") || s.endsWith(".") || s.contains("..")) return "";
        if (s.matches("[0-9.]+")) return "";                                 // IP literals are never fetched
        return s;
    }

    private static File dir(Context c) {
        File f = new File(c.getFilesDir(), "site_icons");
        if (!f.isDirectory()) f.mkdirs();
        return f;
    }

    private static String key(String domain) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] h = md.digest(domain.getBytes("UTF-8"));
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < h.length; i++) sb.append(String.format("%02x", h[i] & 0xff));
        return sb.toString();
    }

    private static String toDataUrl(Bitmap b) {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        b.compress(Bitmap.CompressFormat.PNG, 100, bo);
        return "data:image/png;base64," + Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP);
    }
}
