package com.inthesea.passaura;

import android.app.Activity;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;

import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.AdListener;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;
import com.google.android.gms.ads.OnUserEarnedRewardListener;
import com.google.android.gms.ads.initialization.InitializationStatus;
import com.google.android.gms.ads.initialization.OnInitializationCompleteListener;
import com.google.android.gms.ads.interstitial.InterstitialAd;
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback;
import com.google.android.gms.ads.rewarded.RewardItem;
import com.google.android.gms.ads.rewarded.RewardedAd;
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback;

/**
 * Rewarded + interstitial ads (Google Mobile Ads SDK). Main thread only: PassAuraBridge posts every call to the UI thread.
 * No lambdas on purpose (AIDE). The SDK starts lazily, only when the Free edition asks for it.
 */
public final class AdManager {
    private AdManager() {}

    public interface Result { void done(boolean ok, String reason); }

    private static final Handler UI = new Handler(Looper.getMainLooper());
    private static Context app;
    private static boolean started;
    private static boolean sdkReady;
    private static RewardedAd rewarded;
    private static boolean rewardedLoading;
    private static InterstitialAd interstitial;
    private static boolean interstitialLoading;
    private static boolean rewardedShowing;
    /** Last AdMob load error ("code: message"); sent to the page so the real reason is visible. Codes: 0 internal, 1 bad request, 2 network, 3 no fill. */
    private static String lastRewardedError = "";
    private static String lastInterstitialError = "";

    public static void start(Activity a) {
        if (started) return;
        started = true;
        app = a.getApplicationContext();
        try {
            MobileAds.initialize(app, new OnInitializationCompleteListener() {
                @Override public void onInitializationComplete(InitializationStatus status) {
                    sdkReady = true;
                    loadRewarded();
                    loadInterstitial();
                }
            });
        } catch (Throwable t) {
            started = false;
        }
    }

    private static void loadRewarded() {
        if (!sdkReady || rewarded != null || rewardedLoading || app == null) return;
        rewardedLoading = true;
        try {
            RewardedAd.load(app, AdConfig.rewardedUnit(), new AdRequest.Builder().build(), new RewardedAdLoadCallback() {
                @Override public void onAdLoaded(RewardedAd ad) { rewarded = ad; rewardedLoading = false; lastRewardedError = ""; }
                @Override public void onAdFailedToLoad(LoadAdError error) { rewarded = null; rewardedLoading = false; lastRewardedError = error.getCode() + ": " + error.getMessage(); }
            });
        } catch (Throwable t) { rewardedLoading = false; }
    }

    private static void loadInterstitial() {
        if (!sdkReady || interstitial != null || interstitialLoading || app == null) return;
        interstitialLoading = true;
        try {
            InterstitialAd.load(app, AdConfig.interstitialUnit(), new AdRequest.Builder().build(), new InterstitialAdLoadCallback() {
                @Override public void onAdLoaded(InterstitialAd ad) { interstitial = ad; interstitialLoading = false; lastInterstitialError = ""; }
                @Override public void onAdFailedToLoad(LoadAdError error) { interstitial = null; interstitialLoading = false; lastInterstitialError = error.getCode() + ": " + error.getMessage(); }
            });
        } catch (Throwable t) { interstitialLoading = false; }
    }

    /** Shows a rewarded ad. Waits up to ~10 s for the first load. result.done(true, "") only when the user earned the reward. */
    public static void showRewarded(final Activity a, final Result result) {
        if (rewardedShowing) { result.done(false, "busy"); return; }
        start(a);
        waitAndShowRewarded(a, result, 0);
    }

    private static void waitAndShowRewarded(final Activity a, final Result result, final int tries) {
        if (tries == 0) { lastRewardedError = ""; loadRewarded(); }   // ONE request per tap (no hammering AdMob)
        final RewardedAd ad = rewarded;
        if (ad == null) {
            // the load already failed: report the real AdMob reason now instead of waiting
            if (!rewardedLoading && sdkReady && lastRewardedError.length() > 0) { result.done(false, "not_ready|" + lastRewardedError); return; }
            if (tries >= 24) { result.done(false, "not_ready|" + (sdkReady ? "timeout" : "sdk not initialised")); return; }
            UI.postDelayed(new Runnable() { @Override public void run() { waitAndShowRewarded(a, result, tries + 1); } }, 500);
            return;
        }
        rewarded = null;
        rewardedShowing = true;
        final boolean[] earned = new boolean[1];
        ad.setFullScreenContentCallback(new FullScreenContentCallback() {
            @Override public void onAdDismissedFullScreenContent() {
                rewardedShowing = false;
                loadRewarded();
                result.done(earned[0], earned[0] ? "" : "closed");
            }
            @Override public void onAdFailedToShowFullScreenContent(AdError error) {
                rewardedShowing = false;
                loadRewarded();
                result.done(false, "show_failed");
            }
        });
        try {
            ad.show(a, new OnUserEarnedRewardListener() {
                @Override public void onUserEarnedReward(RewardItem item) { earned[0] = true; }
            });
        } catch (Throwable t) {
            rewardedShowing = false;
            result.done(false, "show_failed");
        }
    }

    // ------------------------------------------------------------------ banner pinned at the top (Free edition)
    private static AdView banner;
    private static FrameLayout bannerHolder;

    /** MainActivity gives us the (initially GONE) container that sits above the WebView. */
    public static void bindBannerHolder(FrameLayout holder) { bannerHolder = holder; }

    /** show=true: create + load the adaptive banner; show=false: remove it. The holder only becomes visible once an ad has loaded,
     *  so a failed/empty load never leaves a blank strip. Main thread only. */
    public static void setBannerVisible(Activity a, boolean show) {
        if (bannerHolder == null) return;
        if (!show) { removeBanner(); return; }
        String unit = AdConfig.bannerUnit();
        if (unit == null || banner != null) return;
        start(a);
        try {
            final AdView v = new AdView(a);
            v.setAdUnitId(unit);
            DisplayMetrics dm = a.getResources().getDisplayMetrics();
            int widthDp = (int) (dm.widthPixels / dm.density);
            v.setAdSize(AdSize.getCurrentOrientationAnchoredAdaptiveBannerAdSize(a, widthDp));
            v.setAdListener(new AdListener() {
                @Override public void onAdLoaded() { if (bannerHolder != null && banner == v) bannerHolder.setVisibility(View.VISIBLE); }
                @Override public void onAdFailedToLoad(LoadAdError error) { if (bannerHolder != null && banner == v) bannerHolder.setVisibility(View.GONE); }
            });
            bannerHolder.removeAllViews();
            bannerHolder.addView(v, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER_HORIZONTAL));
            banner = v;
            v.loadAd(new AdRequest.Builder().build());
        } catch (Throwable t) {
            removeBanner();
        }
    }

    private static void removeBanner() {
        try { if (banner != null) banner.destroy(); } catch (Throwable ignored) { }
        banner = null;
        if (bannerHolder != null) { bannerHolder.removeAllViews(); bannerHolder.setVisibility(View.GONE); }
    }

    public static void bannerPause() { try { if (banner != null) banner.pause(); } catch (Throwable ignored) { } }
    public static void bannerResume() { try { if (banner != null) banner.resume(); } catch (Throwable ignored) { } }
    public static void bannerDestroy() { removeBanner(); bannerHolder = null; }

    /** Shows an interstitial if one is ready (never waits, never blocks the user). */
    public static boolean showInterstitial(Activity a) {
        if (!started) { start(a); return false; }
        final InterstitialAd ad = interstitial;
        if (ad == null || rewardedShowing) { loadInterstitial(); return false; }
        interstitial = null;
        ad.setFullScreenContentCallback(new FullScreenContentCallback() {
            @Override public void onAdDismissedFullScreenContent() { loadInterstitial(); }
            @Override public void onAdFailedToShowFullScreenContent(AdError error) { loadInterstitial(); }
        });
        try { ad.show(a); return true; } catch (Throwable t) { loadInterstitial(); return false; }
    }
}
