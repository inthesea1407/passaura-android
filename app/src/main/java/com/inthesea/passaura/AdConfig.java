package com.inthesea.passaura;

/**
 * AdMob identifiers (public identifiers, not secrets). Used by AdManager (Google Mobile Ads SDK).
 *
 * USE_TEST_ADS = false  -> your REAL units. IMPORTANT: never tap your own real ads (AdMob can ban the account for it).
 *                          While you test on your own phone, set it to true: Google's official test ads are shown instead.
 * Only the Free edition ever loads ads; Plus / Premium never start the SDK.
 */
public final class AdConfig {
    private AdConfig() {}

    public static final boolean USE_TEST_ADS = false;

    public static final String APP_ID = "ca-app-pub-2582656269387217~5467122003";
    public static final String REWARDED_UNIT = "ca-app-pub-2582656269387217/6418734882";
    public static final String INTERSTITIAL_UNIT = "ca-app-pub-2582656269387217/8656392121";
    /** Banner pinned at the top of the app (Free edition). Create a "Banner" ad unit in AdMob and paste its id here
     *  (format ca-app-pub-2582656269387217/XXXXXXXXXX). While this is empty and USE_TEST_ADS is false, NO banner is shown. */
    public static final String BANNER_UNIT = "";

    // Google's official demo units (always safe to click)
    private static final String TEST_REWARDED = "ca-app-pub-3940256099942544/5224354917";
    private static final String TEST_INTERSTITIAL = "ca-app-pub-3940256099942544/1033173712";
    private static final String TEST_BANNER = "ca-app-pub-3940256099942544/9214589741";

    public static String rewardedUnit() { return USE_TEST_ADS ? TEST_REWARDED : REWARDED_UNIT; }
    public static String interstitialUnit() { return USE_TEST_ADS ? TEST_INTERSTITIAL : INTERSTITIAL_UNIT; }
    /** null = no banner unit configured (nothing is shown rather than showing a test banner to real users). */
    public static String bannerUnit() { return USE_TEST_ADS ? TEST_BANNER : (BANNER_UNIT.length() > 0 ? BANNER_UNIT : null); }
}
