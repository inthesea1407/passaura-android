package com.inthesea.passaura.bridge;

import android.app.Activity;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.drawable.Icon;
import android.os.Build;
import java.util.Collections;
import android.content.Intent;
import android.content.ComponentName;
import android.content.pm.PackageManager;
import android.app.AlertDialog;
import android.net.Uri;
import android.webkit.JavascriptInterface;
import com.inthesea.passaura.AuthActivity;
import com.inthesea.passaura.MainActivity;
import com.inthesea.passaura.VaultRepository;
import com.inthesea.passaura.autofill.AutofillStatus;
import com.inthesea.passaura.PassAuraExport;
import com.inthesea.passaura.PassAuraStorage;
import com.inthesea.passaura.auth.PassAuraAuth;
import com.inthesea.passaura.auth.BiometricKeyStore;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.util.Arrays;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Restricted JS bridge. Only the bundled local WebView receives this object.
 */
public final class PassAuraBridge {
    private final PassAuraStorage storage;
    private final Activity activity;

    public PassAuraBridge(Activity activity) {
        this.activity = activity;
        storage = PassAuraStorage.get(activity.getApplicationContext());
    }

    private static final String PKG = "com.inthesea.passaura";

    private ComponentName launcherAlias(int index) {
        return new ComponentName(activity, PKG + (index == 0 ? ".LauncherIconDefault" : ".LauncherIcon" + index));
    }

    private int launcherDrawable(int index) {
        String name = index == 0 ? "ic_passaura_launcher" : "launcher_icon_" + index;
        return activity.getResources().getIdentifier(name, "drawable", activity.getPackageName());
    }

    /** Which launcher alias is enabled right now (0 = original logo). */
    private int currentLauncherIcon() {
        PackageManager pm = activity.getPackageManager();
        try {
            for (int i = 1; i <= 21; i++) {
                if (pm.getComponentEnabledSetting(launcherAlias(i)) == PackageManager.COMPONENT_ENABLED_STATE_ENABLED) return i == 21 ? 0 : i;
            }
        } catch (Exception ignored) { }
        return 0;
    }

    /** Show the built-in launcher icon picker with a thumbnail for every icon. */
    @JavascriptInterface public void showLauncherIconPicker() {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    final int current = currentLauncherIcon();
                    final String[] labels = new String[21];
                    labels[0] = "اللوجو الأصلي";
                    for (int i = 1; i <= 20; i++) labels[i] = "الأيقونة " + i;
                    final int pad = (int) (12 * activity.getResources().getDisplayMetrics().density);
                    final int thumb = (int) (48 * activity.getResources().getDisplayMetrics().density);

                    android.widget.ArrayAdapter<String> adapter = new android.widget.ArrayAdapter<String>(activity, 0, labels) {
                        @Override public android.view.View getView(int position, android.view.View convertView, android.view.ViewGroup parent) {
                            android.widget.LinearLayout row = new android.widget.LinearLayout(activity);
                            row.setOrientation(android.widget.LinearLayout.HORIZONTAL);
                            row.setGravity(android.view.Gravity.CENTER_VERTICAL);
                            row.setPadding(pad, pad / 2, pad, pad / 2);
                            android.widget.ImageView img = new android.widget.ImageView(activity);
                            int res = launcherDrawable(position);
                            if (res != 0) img.setImageResource(res);
                            img.setScaleType(android.widget.ImageView.ScaleType.FIT_CENTER);
                            row.addView(img, new android.widget.LinearLayout.LayoutParams(thumb, thumb));
                            android.widget.TextView tv = new android.widget.TextView(activity);
                            tv.setText(labels[position] + (position == current ? "  " : ""));
                            tv.setTextSize(16f);
                            tv.setPadding(pad, 0, pad, 0);
                            row.addView(tv, new android.widget.LinearLayout.LayoutParams(-2, -2));
                            return row;
                        }
                    };

                    new AlertDialog.Builder(activity)
                        .setTitle("تغيير أيقونة PassAura")
                        .setAdapter(adapter, new android.content.DialogInterface.OnClickListener() {
                            @Override public void onClick(android.content.DialogInterface dialog, int which) {
                                boolean ok = setLauncherIcon(which);
                                android.widget.Toast.makeText(activity,
                                    ok ? "تم تغيير الأيقونة. قد يحتاج المشغّل لحظات لتحديثها." : "تعذر تغيير الأيقونة",
                                    android.widget.Toast.LENGTH_LONG).show();
                            }
                        })
                        .setNegativeButton("إلغاء", null)
                        .show();
                } catch (Exception e) {
                    android.widget.Toast.makeText(activity, "تعذر فتح قائمة الأيقونات", android.widget.Toast.LENGTH_LONG).show();
                }
            }
        });
    }

    /**
     * index 0 restores the original logo; 1..20 select the supported alternate icons.
     * The new alias is enabled FIRST and the others are disabled afterwards, so the app
     * never ends up with zero launcher entries (which made the icon vanish on some launchers).
     */
    private boolean setLauncherIcon(int index) {
        if (index < 0 || index > 20) return false;
        PackageManager pm = activity.getPackageManager();
        try {
            pm.setComponentEnabledSetting(launcherAlias(index),
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
            for (int i = 0; i <= 21; i++) {
                if (i == index) continue;
                pm.setComponentEnabledSetting(launcherAlias(i),
                    PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
            }
            return true;
        } catch (Exception e) { return false; }
    }

    /** Opens the native offline transfer center. The page is bundled locally; no remote URL is involved. */
    @JavascriptInterface public void openTransferCenter() {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                activity.startActivity(new Intent(activity, com.inthesea.passaura.TransferActivity.class));
            }
        });
    }

    /** {"versionName":"3.12","versionCode":234} of the installed app (used to compare with signed update announcements). */
    @JavascriptInterface public String getAppVersion() {
        try {
            android.content.pm.PackageInfo pi = activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0);
            long code = android.os.Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
            return "{\"versionName\":\"" + (pi.versionName == null ? "" : pi.versionName.replace("\"", "")) + "\",\"versionCode\":" + code + "}";
        } catch (Throwable t) { return "{}"; }
    }

    // ---- home-screen widget (numbers only) ----
    @JavascriptInterface public void widgetSetStats(String json) {
        try { if (json != null && json.length() < 2000) {
            com.inthesea.passaura.widget.SecurityWidgetProvider.saveStats(activity, json);
            com.inthesea.passaura.widget.VaultWidgetProvider.saveStats(activity, json);
            com.inthesea.passaura.widget.PaWidgets.refreshAll(activity);
        }} catch (Throwable ignored) { }
    }

    @JavascriptInterface public void widgetSetFinanceStats(String json) {
        try { if (json != null && json.length() < 2000) com.inthesea.passaura.widget.FinanceWidgetProvider.saveStats(activity, json); } catch (Throwable ignored) { }
    }

    /** Reads the safe, non-secret appearance preferences shared by all home-screen widgets. */
    @JavascriptInterface public String widgetGetPrefs() {
        try { return com.inthesea.passaura.widget.WidgetPrefs.toJson(activity); }
        catch (Throwable ignored) { return "{}"; }
    }

    /** Validates and saves the widget theme, size, logo, details and privacy settings. */
    @JavascriptInterface public boolean widgetSetPrefs(String json) {
        try { return com.inthesea.passaura.widget.WidgetPrefs.saveFromJson(activity, json); }
        catch (Throwable ignored) { return false; }
    }

    // ---- Cookie Vault: snapshots are encrypted with a separate Android Keystore AES-GCM key ----
    @JavascriptInterface public void openCookieBrowser() {
        activity.runOnUiThread(new Runnable() { @Override public void run() {
            activity.startActivity(new Intent(activity, com.inthesea.passaura.CookieBrowserActivity.class));
        }});
    }
    /** adBlockAllowed is decided by the page from the licence edition (Premium only). */
    @JavascriptInterface public void openCookieBrowserEx(final boolean adBlockAllowed) {
        activity.runOnUiThread(new Runnable() { @Override public void run() {
            Intent i = new Intent(activity, com.inthesea.passaura.CookieBrowserActivity.class);
            i.putExtra("adblock_ok", adBlockAllowed);
            activity.startActivity(i);
        }});
    }
    @JavascriptInterface public String cookieVaultList() {
        try { return com.inthesea.passaura.CookieVault.list(activity); }
        catch (Exception e) { return "[]"; }
    }
    @JavascriptInterface public boolean cookieVaultDelete(String id) {
        try { boolean ok = com.inthesea.passaura.CookieVault.delete(activity, id);
            com.inthesea.passaura.widget.CookieWidgetProvider.refresh(activity); return ok;
        } catch (Exception e) { return false; }
    }

    // ---- autofill: save new logins automatically (see PassAuraAutofillService) ----
    /** "التحقق بالبصمة قبل الملء التلقائي": true (default) = every fill needs the device authentication. */
    @JavascriptInterface public boolean autofillGetRequireAuth() {
        try { return activity.getSharedPreferences("pa_autofill", android.content.Context.MODE_PRIVATE).getBoolean("require_auth", true); } catch (Throwable t) { return true; }
    }
    @JavascriptInterface public void autofillSetRequireAuth(boolean on) {
        try { activity.getSharedPreferences("pa_autofill", android.content.Context.MODE_PRIVATE).edit().putBoolean("require_auth", on).apply(); } catch (Throwable ignored) { }
    }
    @JavascriptInterface public boolean autofillGetAutoSave() {
        try { return activity.getSharedPreferences("pa_autofill", android.content.Context.MODE_PRIVATE).getBoolean("auto_save", true); } catch (Throwable t) { return true; }
    }
    @JavascriptInterface public void autofillSetAutoSave(boolean on) {
        try { activity.getSharedPreferences("pa_autofill", android.content.Context.MODE_PRIVATE).edit().putBoolean("auto_save", on).apply(); } catch (Throwable ignored) { }
    }

    /** Safe manual fallback when the current app/browser does not expose Autofill fields. */
    @JavascriptInterface public void openQuickCopy() {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    Intent intent = new Intent(activity, com.inthesea.passaura.QuickCopyActivity.class);
                    activity.startActivity(intent);
                } catch (Exception ignored) { }
            }
        });
    }

    // ---- decoy vault shadow (Keystore-encrypted, see DecoyStore) ----
    @JavascriptInterface public String decoyShadowGet() {
        try { return com.inthesea.passaura.security.DecoyStore.get(activity).get(); } catch (Throwable t) { return ""; }
    }
    @JavascriptInterface public boolean decoyShadowSet(String json) {
        try { return com.inthesea.passaura.security.DecoyStore.get(activity).set(json); } catch (Throwable t) { return false; }
    }

    // ---- notifications outside the app (settings come from the web layer) ----
    @JavascriptInterface public void notifySetPrefs(String json) {
        try { com.inthesea.passaura.notify.Notifier.setPrefs(activity, json); } catch (Throwable ignored) { }
    }
    @JavascriptInterface public String notifyPermissionState() {
        try { return com.inthesea.passaura.notify.Notifier.permissionGranted(activity) ? "granted" : "denied"; } catch (Throwable t) { return "unsupported"; }
    }
    @JavascriptInterface public void notifyRequestPermission() {
        try {
            if (android.os.Build.VERSION.SDK_INT >= 33) {
                activity.runOnUiThread(new Runnable() {
                    @Override public void run() { activity.requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 7310); }
                });
            }
        } catch (Throwable ignored) { }
    }

    // ---- account icons (installed-app icon = local; site icon = fetched from the site itself, cached) ----
    @JavascriptInterface public String appIcon(String pkg, String domain) {
        try { return com.inthesea.passaura.AppIcons.appIcon(activity, pkg, domain); } catch (Throwable t) { return ""; }
    }
    @JavascriptInterface public String siteIconCached(String domain) {
        try { return com.inthesea.passaura.AppIcons.cachedSite(activity, domain); } catch (Throwable t) { return ""; }
    }
    /** Async: the result arrives as window.__paIcon(domain, dataUrl) (empty dataUrl = no icon). */
    @JavascriptInterface public void siteIcon(String domain) {
        try {
            com.inthesea.passaura.AppIcons.fetchSite(activity, domain, new com.inthesea.passaura.AppIcons.Callback() {
                @Override public void done(String d, String dataUrl) {
                    adJs("window.__paIcon&&window.__paIcon(" + JSONObject.quote(d == null ? "" : d) + "," + JSONObject.quote(dataUrl == null ? "" : dataUrl) + ");");
                }
            });
        } catch (Throwable ignored) { }
    }

    // ---- ads (Free edition only; the web layer decides when to call these) ----
    private void adJs(String js) {
        try { if (activity instanceof MainActivity) ((MainActivity) activity).runJs(js); } catch (Throwable ignored) { }
    }
    @JavascriptInterface public void adsInit() {
        activity.runOnUiThread(new Runnable() { @Override public void run() {
            try { com.inthesea.passaura.AdManager.start(activity); } catch (Throwable ignored) { }
        } });
    }
    /** Result goes back to window.__passauraAdResult(ok, reason). */
    @JavascriptInterface public void showRewardedAd() {
        activity.runOnUiThread(new Runnable() { @Override public void run() {
            try {
                com.inthesea.passaura.AdManager.showRewarded(activity, new com.inthesea.passaura.AdManager.Result() {
                    @Override public void done(boolean ok, String reason) {
                        adJs("window.__passauraAdResult&&window.__passauraAdResult(" + ok + "," + JSONObject.quote(reason == null ? "" : reason) + ");");
                    }
                });
            } catch (Throwable t) {
                adJs("window.__passauraAdResult&&window.__passauraAdResult(false,\"sdk_missing\");");
            }
        } });
    }
    /** Free edition only (the web layer decides): pin / remove the banner at the top of the app. */
    @JavascriptInterface public void setBannerVisible(final boolean show) {
        activity.runOnUiThread(new Runnable() { @Override public void run() {
            try { com.inthesea.passaura.AdManager.setBannerVisible(activity, show); } catch (Throwable ignored) { }
        } });
    }
    @JavascriptInterface public void showInterstitialAd() {
        activity.runOnUiThread(new Runnable() { @Override public void run() {
            try { com.inthesea.passaura.AdManager.showInterstitial(activity); } catch (Throwable ignored) { }
        } });
    }

    // ---- licensing (state is kept encrypted by Android Keystore; logic lives in license.js) ----
    @JavascriptInterface public String licenseDeviceId() {
        try { return com.inthesea.passaura.security.LicenseStore.get(activity).deviceId(); } catch (Throwable t) { return ""; }
    }
    @JavascriptInterface public String licenseDeviceName() {
        try { return (android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL).trim(); } catch (Throwable t) { return "Android"; }
    }
    @JavascriptInterface public String licenseGetState() {
        try { return com.inthesea.passaura.security.LicenseStore.get(activity).getState(); } catch (Throwable t) { return ""; }
    }
    @JavascriptInterface public boolean licenseSetState(String json) {
        try { return com.inthesea.passaura.security.LicenseStore.get(activity).setState(json); } catch (Throwable t) { return false; }
    }

    /** Security settings: strict mode also stops the app on root / emulator / hooking tools. Off by default. */
    @JavascriptInterface public boolean getSecurityStrict() {
        try { return com.inthesea.passaura.security.SecurityPolicy.strict(activity); } catch (Throwable t) { return false; }
    }
    @JavascriptInterface public boolean setSecurityStrict(boolean on) {
        try { com.inthesea.passaura.security.SecurityPolicy.setStrict(activity, on); return true; } catch (Throwable t) { return false; }
    }
    /** JSON {"level":0|1|2,"codes":[...],"signer":"sha256","pinned":true|false} */
    @JavascriptInterface public String getSecurityReport() {
        try {
            com.inthesea.passaura.security.SecurityPolicy.Result r = com.inthesea.passaura.security.SecurityPolicy.evaluate(activity);
            StringBuilder sb = new StringBuilder("{\"level\":").append(r.level).append(",\"codes\":[");
            for (int i = 0; i < r.codes.size(); i++) { if (i > 0) sb.append(','); sb.append('"').append(r.codes.get(i)).append('"'); }
            sb.append("],\"signer\":\"").append(com.inthesea.passaura.security.IntegrityGuard.signerSha256(activity)).append("\",\"pinned\":")
              .append(com.inthesea.passaura.security.ExpectedSignature.SHA256.length() == 64).append('}');
            return sb.toString();
        } catch (Throwable t) { return "{\"level\":0,\"codes\":[],\"signer\":\"\",\"pinned\":false}"; }
    }

    /** Wall 10: JSON array of integrity warning codes (may be empty). Used only to warn the user. */
    @JavascriptInterface public String getIntegritySignals() {
        try {
            java.util.List<String> s = com.inthesea.passaura.security.IntegrityGuard.signals(activity);
            StringBuilder sb = new StringBuilder("[");
            for (int i = 0; i < s.size(); i++) { if (i > 0) sb.append(','); sb.append('"').append(s.get(i)).append('"'); }
            return sb.append(']').toString();
        } catch (Throwable t) { return "[]"; }
    }

    /**
     * Sends a passwords file (CSV or encrypted .passcsv) to another phone through PassAura Transfer.
     * The web layer MUST confirm the user first (biometric / device lock / master password).
     * The payload is written to the app's private cache and deleted after sending.
     */
    @JavascriptInterface public boolean transferSendPasswords(String filename, String payload, boolean encrypted) {
        try {
            if (filename == null || payload == null || payload.length() == 0 || payload.length() > 20 * 1024 * 1024) return false;
            String lower = filename.toLowerCase(java.util.Locale.ROOT);
            if (!lower.endsWith(".csv") && !lower.endsWith(".passcsv")) return false;
            final java.io.File f = new java.io.File(activity.getCacheDir(), "pa_send_pw_" + System.nanoTime() + ".tmp");
            java.io.FileOutputStream o = new java.io.FileOutputStream(f);
            try { o.write(payload.getBytes(java.nio.charset.StandardCharsets.UTF_8)); } finally { o.close(); }
            final String name = filename;
            final boolean enc = encrypted;
            activity.runOnUiThread(new Runnable() {
                @Override public void run() {
                    Intent i = new Intent(activity, com.inthesea.passaura.TransferActivity.class);
                    i.putExtra(com.inthesea.passaura.TransferActivity.EXTRA_PASSWORD_FILE, f.getAbsolutePath());
                    i.putExtra(com.inthesea.passaura.TransferActivity.EXTRA_PASSWORD_NAME, name);
                    i.putExtra(com.inthesea.passaura.TransferActivity.EXTRA_PASSWORD_ENCRYPTED, enc);
                    activity.startActivity(i);
                }
            });
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** Update download links: any public HTTPS host (the web layer asks the user to confirm unknown hosts first). */
    @JavascriptInterface public boolean openUpdateUrl(String rawUrl) {
        try {
            Uri uri = Uri.parse(rawUrl);
            if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
            String host = uri.getHost();
            if (host == null || uri.getUserInfo() != null || uri.getPort() != -1) return false;
            host = host.toLowerCase(java.util.Locale.ROOT);
            if (!host.contains(".") || host.equals("localhost") || host.endsWith(".local") || host.matches("[0-9.]+") || host.contains(":")) return false;
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            activity.startActivity(intent);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** Opens only allowlisted HTTPS destinations outside the local WebView. */
    private static final java.util.concurrent.ExecutorService BG = java.util.concurrent.Executors.newSingleThreadExecutor();

    /** Follow a link's redirects without rendering it (no JS executed). The answer arrives in PassAuraNative.onTraceDone(id, json). */
    @JavascriptInterface public boolean traceRedirects(final String requestId, final String rawUrl) {
        if (requestId == null || rawUrl == null || rawUrl.length() > 2048 || !(activity instanceof MainActivity)) return false;
        BG.execute(new Runnable() { @Override public void run() {
            String json;
            try { json = com.inthesea.passaura.RedirectTracer.trace(rawUrl).toString(); } catch (Throwable t) { json = "{\"error\":\"network\",\"hops\":[]}"; }
            ((MainActivity) activity).deliverAsync("onTraceDone", requestId, json);
        } });
        return true;
    }

    /** Scan installed apps (offline). The answer arrives in PassAuraNative.onAppScanDone(id, json). */
    @JavascriptInterface public boolean scanInstalledApps(final String requestId, final boolean hashApks) {
        if (requestId == null || !(activity instanceof MainActivity)) return false;
        BG.execute(new Runnable() { @Override public void run() {
            String json;
            try { json = com.inthesea.passaura.AppAnalyzer.scan(activity, hashApks).toString(); } catch (Throwable t) { json = "{\"error\":\"scan\",\"apps\":[]}"; }
            ((MainActivity) activity).deliverAsync("onAppScanDone", requestId, json);
        } });
        return true;
    }

    @JavascriptInterface public void resetAppSignerPins() { com.inthesea.passaura.AppAnalyzer.resetPins(activity); }

    @JavascriptInterface public boolean openExternalUrl(String rawUrl) {
        try {
            Uri uri = Uri.parse(rawUrl);
            if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
            String host = uri.getHost();
            if (host == null || uri.getUserInfo() != null || uri.getPort() != -1) return false;
            host = host.toLowerCase(java.util.Locale.ROOT);
            boolean allowed = host.equals("wa.me") || host.equals("api.whatsapp.com")
                    || host.equals("passaura.vercel.app") || host.equals("inthesea.vercel.app")
                    || host.equals("youtube.com") || host.equals("www.youtube.com") || host.equals("m.youtube.com") || host.equals("youtu.be")
                    || host.equals("facebook.com") || host.equals("www.facebook.com") || host.equals("m.facebook.com")
                    || host.equals("bitwarden.com") || host.endsWith(".bitwarden.com")
                    || host.equals("1password.com") || host.endsWith(".1password.com")
                    || host.equals("nordpass.com") || host.endsWith(".nordpass.com")
                    || host.equals("dashlane.com") || host.endsWith(".dashlane.com")
                    || host.equals("proton.me") || host.endsWith(".proton.me");
            if (!allowed) return false;
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            activity.startActivity(intent);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    /** Returns the bundled release history for display in the local HTML UI. */
    @JavascriptInterface public String getUpdateLogJson() {
        java.io.InputStream input = null;
        java.io.ByteArrayOutputStream output = null;
        try {
            byte[] vaulted = com.inthesea.passaura.security.ProtectedAssets.read(activity, "web/updates.json");
            input = vaulted != null ? new java.io.ByteArrayInputStream(vaulted) : activity.getAssets().open("web/updates.json");
            output = new java.io.ByteArrayOutputStream();
            byte[] buffer = new byte[2048];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            return new String(output.toByteArray(), "UTF-8");
        } catch (Exception ignored) {
            return "{\"product\":\"PassAura\",\"releases\":[]}";
        } finally {
            try { if (input != null) input.close(); } catch (Exception ignored) { }
            try { if (output != null) output.close(); } catch (Exception ignored) { }
        }
    }

    /** JSON describing whether UI files are served from the encrypted resource pack. */
    @JavascriptInterface public String getResourceProtection() {
        return com.inthesea.passaura.security.ProtectedAssets.statusJson(activity);
    }

    @JavascriptInterface public String getStorageInfo() {
        return storage.getStorageInfoJson();
    }

    /** The web layer only ever receives its own (master-key encrypted) vault, never the autofill mirror. */
    @JavascriptInterface public String getVault() {
        return storage.readVaultForWebStrict();
    }

    /** Short reason of the last failed vault read/write (for diagnostics shown to the user). */
    @JavascriptInterface public String getStorageError() {
        return storage.lastError();
    }

    @JavascriptInterface public boolean saveVault(String payload) {
        return storage.writeVault(payload);
    }

    @JavascriptInterface public boolean deleteVault() {
        return storage.deleteVault();
    }

    @JavascriptInterface public String getNativeAutofillAudit() {
        return storage.readAutofillAuditJson();
    }

    @JavascriptInterface public String getCacheStatus() {
        return storage.getCacheStatusJson();
    }

    @JavascriptInterface public void clearCache() {
        storage.clearCache();
    }

    @JavascriptInterface public boolean canUseDeviceUnlock() {
        return PassAuraAuth.canAuthenticate(activity);
    }

    /** Wraps the session keys with the auth-bound Keystore key. Call right after a successful requestDeviceUnlock(). "ERR:<reason>" on failure. */
    @JavascriptInterface public String bioWrap(String secret) {
        String out = BiometricKeyStore.wrap(secret);
        return out == null ? "ERR:" + BiometricKeyStore.lastError() : out;
    }

    /** Reverse of bioWrap(); also needs a successful requestDeviceUnlock() just before. "" on failure. */
    @JavascriptInterface public String bioUnwrap(String blob) {
        String out = BiometricKeyStore.unwrap(blob);
        return out == null ? "ERR:" + BiometricKeyStore.lastError() : out;
    }

    @JavascriptInterface public void bioClear() {
        BiometricKeyStore.clear();
    }

    @JavascriptInterface public boolean isInlineAutofillSupported() {
        return android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R;
    }

    @JavascriptInterface public boolean isAutofillServiceEnabled() {
        return AutofillStatus.isEnabled(activity);
    }

    @JavascriptInterface public boolean isSavePasswordShortcutEnabled() {
        if (Build.VERSION.SDK_INT < 26) return false;
        ShortcutManager sm = activity.getSystemService(ShortcutManager.class);
        if (sm == null) return false;
        for (ShortcutInfo info : sm.getPinnedShortcuts()) {
            if ("save_password".equals(info.getId()) && info.isEnabled()) return true;
        }
        return false;
    }

    @JavascriptInterface public boolean setSavePasswordShortcutEnabled(final boolean enabled) {
        if (Build.VERSION.SDK_INT < 26) return false;
        try {
            ShortcutManager sm = activity.getSystemService(ShortcutManager.class);
            if (sm == null) return false;
            if (!enabled) {
                sm.disableShortcuts(Collections.singletonList("save_password"), "تم إيقاف اختصار حفظ كلمة المرور من PassAura");
                return true;
            }
            for (ShortcutInfo info : sm.getPinnedShortcuts()) {
                if ("save_password".equals(info.getId())) {
                    sm.enableShortcuts(Collections.singletonList("save_password"));
                    return true;
                }
            }
            Intent launch = new Intent(activity, MainActivity.class);
            launch.setAction("com.inthesea.passaura.ACTION_SAVE_PASSWORD");
            launch.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            ShortcutInfo shortcut = new ShortcutInfo.Builder(activity, "save_password")
                    .setShortLabel("حفظ كلمة مرور")
                    .setLongLabel("حفظ كلمة مرور في PassAura")
                    .setIcon(Icon.createWithResource(activity, activity.getApplicationInfo().icon))
                    .setIntent(launch)
                    .build();
            if (!sm.isRequestPinShortcutSupported()) return false;
            return sm.requestPinShortcut(shortcut, null);
        } catch (Exception e) { return false; }
    }

    @JavascriptInterface public void requestAutofillAndSavePermission() {
        activity.runOnUiThread(new Runnable() { @Override public void run() { ((MainActivity) activity).requestAutofillAndSavePermission(); } });
    }

    @JavascriptInterface public void scanTotpQr() {
        activity.runOnUiThread(new Runnable() { @Override public void run() { ((MainActivity) activity).scanTotpQr(); } });
    }

    @JavascriptInterface public boolean isCameraGranted() {
        return ((MainActivity) activity).isCameraGranted();
    }

    @JavascriptInterface public void requestCameraPermission() {
        activity.runOnUiThread(new Runnable() { @Override public void run() { ((MainActivity) activity).requestCameraPermission(); } });
    }

    @JavascriptInterface public boolean canDrawOverlays() {
        return ((MainActivity) activity).canDrawOverlays();
    }

    @JavascriptInterface public void requestOverlayPermission() {
        activity.runOnUiThread(new Runnable() { @Override public void run() { ((MainActivity) activity).requestOverlayPermission(); } });
    }

    @JavascriptInterface public boolean hasDriveFolder() {
        return ((MainActivity) activity).hasDriveFolder();
    }

    @JavascriptInterface public void chooseDriveFolder() {
        activity.runOnUiThread(new Runnable() { @Override public void run() { ((MainActivity) activity).chooseDriveFolder(); } });
    }

    @JavascriptInterface public void uploadSyncToDrive(final String fileName, final String mime, final String content) {
        activity.runOnUiThread(new Runnable() { @Override public void run() { ((MainActivity) activity).uploadSyncToDrive(fileName, mime, content); } });
    }

    @JavascriptInterface public void requestAutofillService() {
        activity.runOnUiThread(new Runnable() { @Override public void run() { ((MainActivity) activity).startAutofillSettings(); } });
    }

    @JavascriptInterface public void openAutofillSettings() {
        requestAutofillService();
    }

    /** Mirror of the unlocked web vault for the Autofill service: [{id,name,username,password,url,domain,packageName}] */
    @JavascriptInterface public int setAutofillCredentials(String json) {
        try {
            return new VaultRepository(activity).replaceFromWeb(new JSONArray(json));
        } catch (Exception e) {
            return -1;
        }
    }

    /** Logins saved by Android Autofill that still need to be imported into the encrypted web vault. */
    @JavascriptInterface public String getPendingAutofill() {
        try {
            return new VaultRepository(activity).pending().toString();
        } catch (Exception e) {
            return "[]";
        }
    }

    @JavascriptInterface public boolean markAutofillSynced(String idsJson) {
        try {
            new VaultRepository(activity).markSynced(new JSONArray(idsJson));
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** Opens the system "save as" picker and writes the text there (CSV / backups). */
    @JavascriptInterface public void saveFile(final String fileName, final String mime, final String content) {
        activity.runOnUiThread(new Runnable() { @Override public void run() { ((MainActivity) activity).startSave(fileName, mime, content); } });
    }

    /** Copies text flagged as sensitive so Android 13+ hides it from the clipboard preview / suggestions. */
    @JavascriptInterface public boolean copySensitive(String text) {
        try {
            android.content.ClipboardManager cm = (android.content.ClipboardManager) activity.getSystemService(android.content.Context.CLIPBOARD_SERVICE);
            android.content.ClipData cd = android.content.ClipData.newPlainText("PassAura", text == null ? "" : text);
            android.os.PersistableBundle pb = new android.os.PersistableBundle();
            pb.putBoolean("android.content.extra.IS_SENSITIVE", true);
            cd.getDescription().setExtras(pb);
            cm.setPrimaryClip(cd);
            return true;
        } catch (Exception e) { return false; }
    }

    /** Clears the clipboard only if it still holds exactly the given text (never wipes newer content). */
    @JavascriptInterface public boolean clearClipboardIf(String text) {
        try {
            android.content.ClipboardManager cm = (android.content.ClipboardManager) activity.getSystemService(android.content.Context.CLIPBOARD_SERVICE);
            android.content.ClipData cur = cm.getPrimaryClip();
            if (cur == null || cur.getItemCount() == 0) return false;
            CharSequence v = cur.getItemAt(0).coerceToText(activity);
            if (v == null || !v.toString().equals(text)) return false;
            if (android.os.Build.VERSION.SDK_INT >= 28) cm.clearPrimaryClip();
            else cm.setPrimaryClip(android.content.ClipData.newPlainText("", ""));
            return true;
        } catch (Exception e) { return false; }
    }

    @JavascriptInterface public void saveFileBase64(final String fileName, final String mime, final String base64) {
        activity.runOnUiThread(new Runnable() { @Override public void run() { ((MainActivity) activity).startSaveBinary(fileName, mime, base64); } });
    }

    @JavascriptInterface public void openCredentialProviderSettings() {
        activity.runOnUiThread(new Runnable() { @Override public void run() { ((MainActivity) activity).openCredentialProviderSettings(); } });
    }

    @JavascriptInterface public void haptic() {
        activity.runOnUiThread(new Runnable() { @Override public void run() { ((MainActivity) activity).haptic(); } });
    }

    /**
     * Opens the Android system authentication UI. Result is delivered back to
     * the bundled page through MainActivity's onActivityResult callback.
     */
    @JavascriptInterface public void requestDeviceUnlock() {
        // WebView bridge calls arrive on a background thread; start the activity on the UI thread.
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                Intent intent = new Intent(activity, AuthActivity.class)
                        .putExtra(AuthActivity.EXTRA_WEB_UNLOCK, true);
                activity.startActivityForResult(intent, MainActivity.REQ_UNLOCK);
            }
        });
    }

    /** Package names of password managers/browsers the CSV guide can open. JS passes a key, never a raw package name. */
    private static String otherAppPackage(String key) {
        if (key == null) return null;
        switch (key) {
            case "bitwarden": return "com.x8bit.bitwarden";
            case "1password": return "com.onepassword.android";
            case "dashlane": return "com.dashlane";
            case "lastpass": return "com.lastpass.lpandroid";
            case "proton": return "proton.android.pass";
            case "nordpass": return "com.nordpass.android.app.password.manager";
            case "keepass": return "com.kunzisoft.keepass.free";
            case "chrome": return "com.android.chrome";
            case "firefox": return "org.mozilla.firefox";
            case "edge": return "com.microsoft.emmx";
            default: return null;
        }
    }

    /** Opens the source app (or its store page when it is not installed). Returns "opened", "store", "failed" or "unknown". */
    @JavascriptInterface public String openOtherApp(String key) {
        final String pkg = otherAppPackage(key);
        if (pkg == null) return "unknown";
        try {
            final Intent launch = activity.getPackageManager().getLaunchIntentForPackage(pkg);
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.runOnUiThread(new Runnable() {
                    @Override public void run() {
                        try { activity.startActivity(launch); } catch (Exception ignored) { }
                    }
                });
                return "opened";
            }
            activity.runOnUiThread(new Runnable() {
                @Override public void run() {
                    Intent store = new Intent(Intent.ACTION_VIEW, android.net.Uri.parse("market://details?id=" + pkg));
                    store.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    try {
                        activity.startActivity(store);
                    } catch (Exception e) {
                        try {
                            Intent web = new Intent(Intent.ACTION_VIEW,
                                    android.net.Uri.parse("https://play.google.com/store/apps/details?id=" + pkg));
                            web.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            activity.startActivity(web);
                        } catch (Exception ignored) { }
                    }
                }
            });
            return "store";
        } catch (Exception e) {
            return "failed";
        }
    }

    @JavascriptInterface public String exportPax(String password) {
        try {
            File dir = new File(
                    activity.getExternalFilesDir(null), "PassAura");
            if (!dir.exists() && !dir.mkdirs()) return "";

            File file = new File(
                    dir,
                    "PassAura-" + System.currentTimeMillis() + ".pax");

            byte[] encrypted =
                    PassAuraExport.encrypt(storage.readVaultForWeb(), password);

            try (java.io.FileOutputStream out =
                         new java.io.FileOutputStream(file)) {
                out.write(encrypted);
                out.getFD().sync();
            }

            return file.getName();
        } catch (Exception e) {
            return "";
        }
    }

    @JavascriptInterface public String listBackups() {
        JSONArray array = new JSONArray();
        try {
            File dir = new File(
                    activity.getExternalFilesDir(null), "PassAura");

            File[] files = dir.listFiles(new java.io.FilenameFilter() {
                @Override public boolean accept(File d, String name) {
                    return name != null && name.endsWith(".pax");
                }
            });

            if (files != null) {
                Arrays.sort(files, new java.util.Comparator<File>() {
                    @Override public int compare(File a, File b) {
                        long x = b.lastModified(), y = a.lastModified();
                        return x < y ? -1 : (x == y ? 0 : 1);
                    }
                });

                for (File file : files) {
                    JSONObject o = new JSONObject();
                    o.put("name", file.getName());
                    o.put("modified", file.lastModified());
                    o.put("size", file.length());
                    array.put(o);
                }
            }
        } catch (Exception ignored) {}

        return array.toString();
    }

    @JavascriptInterface public String importPaxPreview(
            String fileName, String password) {
        try {
            File dir = new File(
                    activity.getExternalFilesDir(null), "PassAura");
            File file = new File(dir, fileName);

            // Prevent path traversal from a WebView-controlled file name.
            if (!file.getCanonicalFile().getParentFile()
                    .equals(dir.getCanonicalFile())) {
                return "";
            }

            if (!file.exists()) return "";

            byte[] all;
            try (FileInputStream in = new FileInputStream(file);
                 ByteArrayOutputStream buffer =
                         new ByteArrayOutputStream()) {

                byte[] bytes = new byte[8192];
                int n;
                while ((n = in.read(bytes)) != -1) {
                    buffer.write(bytes, 0, n);
                }
                all = buffer.toByteArray();
            }

            String json = PassAuraExport.decrypt(all, password);

            // Validate before returning data to JavaScript.
            new JSONObject(json);
            return json;
        } catch (Exception e) {
            return "";
        }
    }
}
