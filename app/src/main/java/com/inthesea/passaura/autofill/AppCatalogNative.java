package com.inthesea.passaura.autofill;

import android.content.Context;
import com.inthesea.passaura.R;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;

/**
 * Catalog of well-known apps (Android package -> name + website) loaded from res/raw/app_catalog.txt.
 *  - Naming: a login saved from an app gets the real name ("Spotify") and website instead of the bare package name.
 *  - Matching: a login saved on the website is offered inside the app of that site and the other way round
 *    (always with the user's confirmation, never automatically).
 *  - Entries flagged F (banks / wallets / crypto) or N (browsers / system apps) are used for NAMING only, never for matching.
 *  - "@" lines are families of domains that share one login (for example google.com + youtube.com + gmail.com).
 * No lambdas (AIDE-friendly). The file is parsed once per process.
 */
public final class AppCatalogNative {
    public static final class Entry {
        public final String pkg, name, domain;
        public final boolean financial, noMatch;
        Entry(String p, String n, String d, String flags) {
            pkg = p; name = n; domain = d;
            financial = flags.indexOf('F') >= 0;
            noMatch = flags.indexOf('N') >= 0;
        }
    }

    private static volatile AppCatalogNative instance;

    private final HashMap<String, Entry> byPkg = new HashMap<String, Entry>();
    private final ArrayList<Entry> all = new ArrayList<Entry>();
    private final HashMap<String, Integer> familyOf = new HashMap<String, Integer>();

    private AppCatalogNative() {}

    public static AppCatalogNative get(Context c) {
        AppCatalogNative i = instance;
        if (i != null) return i;
        synchronized (AppCatalogNative.class) {
            if (instance == null) {
                AppCatalogNative n = new AppCatalogNative();
                try { n.load(c.getApplicationContext()); } catch (Throwable ignored) { }
                instance = n;
            }
            return instance;
        }
    }

    /** Already-loaded catalog or null (LoginMatcher / TrustGuard have no Context). */
    public static AppCatalogNative cached() { return instance; }

    private void load(Context c) throws Exception {
        InputStream in = c.getResources().openRawResource(R.raw.app_catalog);
        BufferedReader br = new BufferedReader(new InputStreamReader(in, "UTF-8"));
        try {
            String line; int fam = 0;
            while ((line = br.readLine()) != null) {
                line = line.trim();
                if (line.length() == 0 || line.charAt(0) == '#') continue;
                if (line.charAt(0) == '@') {
                    fam++;
                    for (String d : line.substring(1).split(",")) {
                        String k = d.trim().toLowerCase(Locale.ROOT);
                        if (k.length() > 0 && !familyOf.containsKey(k)) familyOf.put(k, fam);
                    }
                    continue;
                }
                String[] p = line.split("\\|", -1);
                if (p.length < 3) continue;
                Entry e = new Entry(p[0].trim(), p[1].trim(), p[2].trim().toLowerCase(Locale.ROOT), p.length > 3 ? p[3].trim() : "");
                if (e.pkg.length() == 0 || byPkg.containsKey(e.pkg.toLowerCase(Locale.ROOT))) continue;
                byPkg.put(e.pkg.toLowerCase(Locale.ROOT), e);
                all.add(e);
            }
        } finally { try { br.close(); } catch (Exception ignored) { } }
    }

    public int size() { return all.size(); }
    public List<Entry> all() { return all; }

    public Entry byPackage(String pkg) {
        if (pkg == null) return null;
        return byPkg.get(pkg.trim().toLowerCase(Locale.ROOT));
    }

    /** Website of an app, only when it may be used for MATCHING (not financial, not a browser / system app). */
    public String matchDomainForPackage(String pkg) {
        Entry e = byPackage(pkg);
        return (e == null || e.financial || e.noMatch) ? "" : e.domain;
    }

    /** True when both domains belong to the same login family (e.g. gmail.com and youtube.com). Subdomains count. */
    public boolean sameFamily(String a, String b) {
        int fa = family(a), fb = family(b);
        return fa != 0 && fa == fb;
    }

    private int family(String domain) {
        if (domain == null) return 0;
        String d = domain.trim().toLowerCase(Locale.ROOT);
        while (d.length() > 0) {
            Integer f = familyOf.get(d);
            if (f != null) return f.intValue();
            int dot = d.indexOf('.');
            if (dot < 0 || d.indexOf('.', dot + 1) < 0) break;   // stop before the bare TLD
            d = d.substring(dot + 1);
        }
        return 0;
    }

    /** Packages of the catalog whose website is this domain (or a parent of it). Used to find an installed app's icon for a site login. */
    public List<String> packagesForDomain(String domain) {
        ArrayList<String> out = new ArrayList<String>();
        if (domain == null) return out;
        String d = domain.trim().toLowerCase(Locale.ROOT);
        if (d.startsWith("www.")) d = d.substring(4);
        if (d.length() == 0) return out;
        for (Entry e : all) {
            if (d.equals(e.domain) || d.endsWith("." + e.domain)) out.add(e.pkg);
        }
        return out;
    }

    /** Case-insensitive search by name, package or domain (for the quick-save search box). */
    public List<Entry> search(String q, int max) {
        ArrayList<Entry> out = new ArrayList<Entry>();
        String s = q == null ? "" : q.trim().toLowerCase(Locale.ROOT);
        if (s.length() == 0) return out;
        for (Entry e : all) {
            if (e.name.toLowerCase(Locale.ROOT).contains(s) || e.pkg.toLowerCase(Locale.ROOT).contains(s) || e.domain.contains(s)) {
                out.add(e);
                if (out.size() >= max) break;
            }
        }
        return out;
    }
}
