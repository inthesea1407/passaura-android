package com.inthesea.passaura.autofill;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Which packages are allowed to assert a web domain to Autofill.
 *
 * Android does not restrict {@code ViewStructure.setWebDomain()}: any installed app can put
 * {@code structure.setWebDomain("<any site>")} on its own login form and the framework hands that
 * string to this service as {@code node.getWebDomain()}. The package name, in contrast, is set by
 * the system from the calling activity and cannot be claimed by another app.
 *
 * So a web domain is only evidence when the requesting package is a browser. For every other
 * package the domain is discarded and the request is handled as a native app: it can only reach a
 * saved login through a package match, which always needs the user's confirmation.
 *
 * The list is packages, not labels: it cannot be spoofed by naming an app "Chrome". Adding a
 * browser here means its web domains are trusted, so add only packages that really render
 * arbitrary web pages and set webDomain from the real page URL.
 */
public final class WebTrust {
    private WebTrust() {}

    private static final Set<String> BROWSERS = new HashSet<String>(Arrays.asList(
            // Chrome / Chromium
            "com.android.chrome",
            "com.chrome.beta",
            "com.chrome.dev",
            "com.chrome.canary",
            // Firefox
            "org.mozilla.firefox",
            "org.mozilla.firefox_beta",
            "org.mozilla.fenix",
            "org.mozilla.focus",
            "org.mozilla.klar",
            "org.mozilla.rocket",
            // Edge
            "com.microsoft.emmx",
            "com.microsoft.emmx.canary",
            // Brave
            "com.brave.browser",
            "com.brave.browser_beta",
            "com.brave.browser_nightly",
            // Opera
            "com.opera.browser",
            "com.opera.browser.beta",
            "com.opera.mini.native",
            "com.opera.gx",
            // Others
            "com.duckduckgo.mobile.android",
            "com.vivaldi.browser",
            "com.vivaldi.browser.snapshot",
            "com.sec.android.app.sbrowser",
            "com.sec.android.app.sbrowser.beta",
            "com.samsung.android.app.sbrowser",
            "com.kiwibrowser.browser",
            "com.ucmobile.intl",
            "com.uc.browser.en",
            "com.yandex.browser",
            "com.mi.globalbrowser",
            "com.android.browser",
            "com.huawei.browser",
            "org.torproject.torbrowser",
            "com.cloudmosa.puffin",
            "com.cloudmosa.puffinfree",
            "com.ecosia.android",
            "com.qwant.liberty",
            "com.mycompany.app.soulbrowser"
    ));

    /** True when this package is a browser we accept web domains from. */
    public static boolean isBrowser(String packageName) {
        if (packageName == null) return false;
        String p = packageName.trim().toLowerCase(Locale.ROOT);
        return !p.isEmpty() && BROWSERS.contains(p);
    }

    /**
     * The web domain to trust for this request: the claimed one when a browser asserted it,
     * empty for every other package (and for an empty claim).
     */
    public static String trustedDomain(String packageName, String webDomain) {
        if (webDomain == null || webDomain.isEmpty()) return "";
        return isBrowser(packageName) ? webDomain : "";
    }
}
