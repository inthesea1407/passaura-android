package com.inthesea.passaura.autofill;

import android.net.Uri;
import com.inthesea.passaura.VaultRecord;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

public final class LoginMatcher {
    private LoginMatcher() {}

    public static List<VaultRecord> match(List<LoginRecord> records, String webDomain, String packageName) {
        ArrayList<VaultRecord> result = new ArrayList<>();
        // A domain only counts when a browser asserted it (see WebTrust): any app can put any
        // domain on its own form, so for a native app the match is package-only.
        String d = WebTrust.isBrowser(packageName) ? normalize(webDomain) : "";
        String p = packageName == null ? "" : packageName.toLowerCase(Locale.ROOT);
        AppCatalogNative cat = AppCatalogNative.cached();
        String appSite = (cat != null && !p.isEmpty()) ? cat.matchDomainForPackage(p) : "";
        for (LoginRecord r : records) {
            boolean domainMatch = !d.isEmpty() && sameOrSubdomain(normalize(r.domain), d);
            boolean packageMatch = !p.isEmpty() && p.equals(r.packageName == null ? "" : r.packageName.toLowerCase(Locale.ROOT));
            // Catalog links (always confirmed later by TrustGuard): app <-> its website, and sites of one login family.
            boolean catalogMatch = false;
            if (cat != null) {
                String rd = normalize(r.domain);
                if (d.isEmpty()) {
                    if (!appSite.isEmpty() && !rd.isEmpty() && (sameOrSubdomain(rd, appSite) || cat.sameFamily(rd, appSite))) catalogMatch = true;
                } else {
                    String recSite = (r.packageName == null || r.packageName.isEmpty()) ? "" : cat.matchDomainForPackage(r.packageName);
                    if (!recSite.isEmpty() && (sameOrSubdomain(recSite, d) || cat.sameFamily(recSite, d))) catalogMatch = true;
                    if (!rd.isEmpty() && cat.sameFamily(rd, d)) catalogMatch = true;
                }
            }
            // A browser's own package (e.g. com.android.chrome) matches every saved
            // web login, so once we know the page has a domain, require the domain
            // to match too rather than trusting package alone.
            if (domainMatch || (packageMatch && d.isEmpty()) || catalogMatch) result.add(r.record);
        }
        return result;
    }

    /** Wraps vault records for {@link #match(List, String, String)}. */
    public static List<LoginRecord> from(List<VaultRecord> records) {
        ArrayList<LoginRecord> out = new ArrayList<>();
        if (records == null) return out;
        for (VaultRecord r : records) {
            out.add(new LoginRecord(r, r.domain == null || r.domain.isEmpty() ? r.url : r.domain, r.packageName));
        }
        return out;
    }

    public static String normalize(String value) {
        if (value == null) return "";
        String s = value.trim().toLowerCase(Locale.ROOT);
        try {
            if (s.contains("://")) s = Uri.parse(s).getHost();
        } catch (Exception ignored) {}
        if (s == null) return "";
        if (s.startsWith("www.")) s = s.substring(4);
        int colon = s.indexOf(':');
        if (colon >= 0) s = s.substring(0, colon);
        return s;
    }

    private static boolean sameOrSubdomain(String a, String b) {
        if (a.isEmpty() || b.isEmpty()) return false;
        return a.equals(b) || b.endsWith("." + a);
    }
}
