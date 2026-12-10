package com.inthesea.passaura;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Offline blocker for PassAura's internal browser (Premium only - the gate is applied by the caller).
 *
 * Categories, each can be switched on/off (all ON by default):
 *   ads       advertising networks
 *   adult     adult-content networks and sites (also blocks opening them as a page)
 *   gambling  betting / casino sites and their ad networks (also blocks opening them as a page)
 *   trackers  analytics / tracking
 * plus a personal list filled by "Report an inappropriate ad" (files/adblock-user.txt), always on.
 *
 * The built-in lists are short hand-written lists of well-known domains, NOT a full filter list. Extend them without
 * code by adding hosts-style files in app/src/main/assets: adblock-hosts.txt (ads), adblock-adult.txt,
 * adblock-gambling.txt, adblock-trackers.txt (one domain per line, or "0.0.0.0 domain", # = comment).
 * Matching is by domain and parent domain only: it cannot look at what an image shows.
 */
public final class AdBlocker {
    private AdBlocker() { }

    public static final String ADS = "ads", ADULT = "adult", GAMBLING = "gambling", TRACKERS = "trackers", USER = "user";
    public static final String[] CATEGORIES = { ADS, ADULT, GAMBLING, TRACKERS };
    private static final String PREFS = "passaura_browser";

    private static final String[] B_ADS = {
        "doubleclick.net", "googlesyndication.com", "googleadservices.com", "googletagservices.com", "adservice.google.com",
        "2mdn.net", "adsense.google.com", "adnxs.com", "adsrvr.org", "criteo.com", "criteo.net", "taboola.com", "outbrain.com",
        "rubiconproject.com", "pubmatic.com", "openx.net", "casalemedia.com", "amazon-adsystem.com", "adform.net",
        "smartadserver.com", "moatads.com", "advertising.com", "adcolony.com", "unityads.unity3d.com", "applovin.com",
        "ironsrc.com", "mopub.com", "inmobi.com", "chartboost.com", "vungle.com", "popads.net", "propellerads.com",
        "popcash.net", "revcontent.com", "mgid.com", "zedo.com", "yieldmo.com", "teads.tv", "33across.com", "sharethrough.com",
        "indexww.com", "bidswitch.net", "contextweb.com", "lijit.com", "sovrn.com", "ads.twitter.com", "ads.linkedin.com",
        "ads.yahoo.com", "adtech.com", "clickadu.com", "hilltopads.net", "adcash.com", "a-ads.com", "onclickads.net",
        "adskeeper.com", "bannerflow.com", "serving-sys.com", "admeld.com", "adition.com", "admixer.net", "richaudience.com",
        "smaato.net", "startapp.com", "tapjoy.com", "fyber.com", "liftoff.io"
    };
    private static final String[] B_TRACKERS = {
        "google-analytics.com", "googletagmanager.com", "scorecardresearch.com", "quantserve.com", "analytics.tiktok.com",
        "mc.yandex.ru", "an.yandex.ru", "tapad.com", "bluekai.com", "demdex.net", "everesttech.net", "krxd.net", "mathtag.com",
        "rlcdn.com", "adjust.com", "branch.io", "hotjar.com", "mixpanel.com", "segment.io", "fullstory.com"
    };
    private static final String[] B_ADULT = {
        "exoclick.com", "juicyads.com", "trafficjunky.net", "adsterra.com", "traffichaus.com", "ero-advertising.com", "tsyndicate.com",
        "pornhub.com", "phncdn.com", "xvideos.com", "xnxx.com", "xhamster.com", "redtube.com", "youporn.com", "spankbang.com",
        "chaturbate.com", "stripchat.com", "livejasmin.com", "bongacams.com", "camsoda.com", "cam4.com", "onlyfans.com",
        "eporner.com", "tube8.com", "brazzers.com", "realitykings.com", "naughtyamerica.com", "adultfriendfinder.com"
    };
    private static final String[] B_GAMBLING = {
        "bet365.com", "1xbet.com", "melbet.com", "betway.com", "22bet.com", "parimatch.com", "stake.com", "bwin.com", "unibet.com",
        "888casino.com", "pokerstars.com", "betfair.com", "williamhill.com", "mostbet.com", "linebet.com", "betwinner.com", "1win.com",
        "pin-up.casino", "888.com", "bovada.lv", "draftkings.com", "fanduel.com", "betano.com", "sportingbet.com", "dafabet.com",
        "megapari.com", "betsson.com", "ladbrokes.com", "paddypower.com", "leovegas.com"
    };

    private static final java.util.HashMap<String, Set<String>> sets = new java.util.HashMap<String, Set<String>>();

    private static synchronized Set<String> set(Context c, String cat) {
        Set<String> s = sets.get(cat);
        if (s != null) return s;
        s = new HashSet<String>();
        String[] built = cat.equals(ADS) ? B_ADS : cat.equals(ADULT) ? B_ADULT : cat.equals(GAMBLING) ? B_GAMBLING : cat.equals(TRACKERS) ? B_TRACKERS : new String[0];
        s.addAll(Arrays.asList(built));
        String asset = cat.equals(ADS) ? "adblock-hosts.txt" : "adblock-" + cat + ".txt";
        read(c, s, asset, null);
        if (cat.equals(USER)) read(c, s, null, new File(c.getApplicationContext().getFilesDir(), "adblock-user.txt"));
        sets.put(cat, s);
        return s;
    }

    private static void read(Context c, Set<String> out, String asset, File file) {
        InputStream in = null;
        try {
            in = asset != null ? c.getApplicationContext().getAssets().open(asset) : new FileInputStream(file);
            BufferedReader r = new BufferedReader(new InputStreamReader(in, "UTF-8"));
            String line;
            while ((line = r.readLine()) != null) {
                int hash = line.indexOf('#'); if (hash >= 0) line = line.substring(0, hash);
                line = line.trim().toLowerCase(Locale.ROOT);
                if (line.length() == 0) continue;
                String[] parts = line.split("\\s+");
                String d = parts[parts.length - 1];
                if (d.indexOf('.') > 0 && !d.equals("localhost")) out.add(d);
            }
        } catch (Exception ignored) {
            // optional file missing: fine
        } finally {
            try { if (in != null) in.close(); } catch (Exception ignored) { }
        }
    }

    public static boolean isCategoryOn(Context c, String cat) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("cat_" + cat, true);
    }

    public static void setCategory(Context c, String cat, boolean on) {
        c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("cat_" + cat, on).apply();
    }

    private static boolean inSet(Set<String> s, String host) {
        String h = host.toLowerCase(Locale.ROOT);
        while (true) {
            if (s.contains(h)) return true;
            int dot = h.indexOf('.');
            if (dot < 0 || h.indexOf('.', dot + 1) < 0) return false;   // never test a bare TLD
            h = h.substring(dot + 1);
        }
    }

    /** The category that blocks this host, or null. */
    public static String categoryOf(Context c, String host) {
        if (host == null || host.length() == 0) return null;
        if (inSet(set(c, USER), host)) return USER;
        for (String cat : CATEGORIES) if (isCategoryOn(c, cat) && inSet(set(c, cat), host)) return cat;
        return null;
    }

    /** Sub-resource check (images, scripts, frames...). */
    public static String blockedCategory(Context c, Uri u) {
        if (u == null) return null;
        String cat = categoryOf(c, u.getHost());
        if (cat != null) return cat;
        String p = u.getPath();
        if (p != null && isCategoryOn(c, ADS) && (p.contains("/pagead/") || p.contains("/adsbygoogle") || p.contains("/doubleclick/"))) return ADS;
        return null;
    }

    /** Page-navigation check: only adult / gambling / personal entries stop a page from opening. */
    public static String blockedPageCategory(Context c, Uri u) {
        if (u == null) return null;
        String cat = categoryOf(c, u.getHost());
        return (ADULT.equals(cat) || GAMBLING.equals(cat) || USER.equals(cat)) ? cat : null;
    }

    /** Adds a host to the personal block list (used by "Report an inappropriate ad"). */
    public static synchronized boolean addUserHost(Context c, String host) {
        if (host == null) return false;
        String h = host.trim().toLowerCase(Locale.ROOT);
        if (!h.matches("[a-z0-9.-]+\\.[a-z0-9-]{2,}")) return false;
        FileOutputStream o = null;
        try {
            o = new FileOutputStream(new File(c.getApplicationContext().getFilesDir(), "adblock-user.txt"), true);
            o.write((h + "\n").getBytes("UTF-8"));
        } catch (Exception e) { return false; } finally { try { if (o != null) o.close(); } catch (Exception ignored) { } }
        set(c, USER).add(h);
        return true;
    }

    /** Hides leftover ad containers. Runs inside the visited page only (no PassAura bridge exists there). */
    public static final String COSMETIC_JS =
        "(function(){try{if(document.getElementById('pa-adblock-style'))return;var s=document.createElement('style');"
        + "s.id='pa-adblock-style';s.textContent='ins.adsbygoogle,[id^=\"google_ads\"],[id^=\"div-gpt-ad\"],[id^=\"aswift_\"],"
        + "iframe[src*=\"doubleclick.net\"],iframe[src*=\"googlesyndication\"],iframe[src*=\"adnxs.com\"],"
        + ".adsbygoogle,.ad-slot,.ad-banner,.ad-container,.advertisement,.adsbox,.sponsored-ad,.taboola,.OUTBRAIN,"
        + "[data-ad-slot],[data-google-query-id]{display:none!important;visibility:hidden!important;height:0!important}';"
        + "(document.head||document.documentElement).appendChild(s);}catch(e){}})();";
}
