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
import com.inthesea.passaura.AutofillMigration;
import com.inthesea.passaura.AutofillPendingStore;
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

    /** The WebView that hosts the UI; attached by MainActivity right after it is created. */
    private android.webkit.WebView webView;

    /**
     * آخر عنوان اتفتح فى الويب — بيكتبه الـUI thread من onPageStarted/onPageFinished.
     *
     * ليه: دوال @JavascriptInterface بتشتغل على ثريد JavaBridge، وwebView.getUrl() من الثريد ده
     * بترمى Throwable. الـcatch كان بيرجّع false، فـsaveVault كان بيرفض **بصمت** والويب يقول
     * storage-write-failed. (١ يناير — الفحص السحابى لـ3.12.14.)
     */
    private volatile String pageUrl;

    public void attachWebView(android.webkit.WebView view) {
        webView = view;
    }

    /** لازم تتنادى من الـUI thread بس. */
    public void setPageUrl(String url) {
        pageUrl = url;
    }

    private void auditStorageBlock(String reason) {
        try {
            storage.appendAutofillAudit("STORAGE", "BLOCK", "", "", reason);
        } catch (Throwable ignored) { }
    }

    /**
     * Third line of defence for the bridge (P1, 1 Jan 2027).
     *
     * The first two lines are the WebView's own: it only ever loads the packed UI from one fixed local
     * origin, and it serves no remote document. This one asks the same question from inside, so a page
     * that somehow ended up in the WebView cannot use the sensitive methods just because it is there.
     * A null URL means the WebView has not committed its first page yet (the bridge is attached before
     * loadUrl), which is the app itself.
     */
    private boolean callerAllowed() {
        try {
            if (webView == null) return true;
            String url = pageUrl;                 // ممنوع webView.getUrl() على ثريد الجسر
            if (url == null) return true;         // لسه مافيش صفحة = التطبيق نفسه
            return com.inthesea.passaura.security.BridgeOrigin.isAppOrigin(url);
        } catch (Throwable t) {
            return false;
        }
    }
    private final PassAuraStorage storage;
    private final Activity activity;

    public PassAuraBridge(Activity activity) {
        this.activity = activity;
        storage = PassAuraStorage.get(activity.getApplicationContext());
    }

    /**
     * Icon switching was removed: PassAura ships one fixed launcher icon. The method stays so a
     * page bundled in an older build cannot fail, but it no longer offers a choice.
     */
    @JavascriptInterface public void showLauncherIconPicker() {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    new AlertDialog.Builder(activity)
                            .setTitle("أيقونة PassAura")
                            .setMessage("أيقونة التطبيق بقت واحدة ثابتة. تغيير الأيقونة اتشال.")
                            .setPositiveButton("تمام", null)
                            .show();
                } catch (Exception ignored) { }
            }
        });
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
    /** Metadata only (host, count, timestamp): never a cookie value. "LOCKED" until the user confirms identity. */
    @JavascriptInterface public String cookieVaultList() {
        if (com.inthesea.passaura.security.CookieSeal.isOpen() == false) return "LOCKED";
        try { return com.inthesea.passaura.CookieVault.list(activity); }
        catch (Exception e) { return "[]"; }
    }
    /** Starts the device-confirmation screen. The page re-renders when onDeviceUnlock(true) arrives. */
    @JavascriptInterface public boolean cookieVaultUnlock() {
        try {
            activity.runOnUiThread(new Runnable() { @Override public void run() {
                activity.startActivityForResult(new Intent(activity, com.inthesea.passaura.AuthActivity.class)
                        .putExtra(com.inthesea.passaura.AuthActivity.EXTRA_WEB_UNLOCK, true), MainActivity.REQ_UNLOCK);
            } });
            return true;
        } catch (Throwable t) { return false; }
    }
    @JavascriptInterface public boolean cookieVaultDelete(String id) {
        if (com.inthesea.passaura.security.CookieSeal.isOpen() == false) return false;
        try { boolean ok = com.inthesea.passaura.CookieVault.delete(activity, id);
            com.inthesea.passaura.widget.CookieWidgetProvider.refresh(activity); return ok;
        } catch (Exception e) { return false; }
    }

    // ---- autofill: save new logins automatically (see PassAuraAutofillService) ----
    /** "التحقق بالبصمة قبل الملء التلقائي": true (default) = every fill needs the device authentication. */
    @JavascriptInterface public boolean autofillGetRequireAuth() {
        return true;   // 3.13: the native service always authenticates; the old setting cannot switch that off
    }
    @JavascriptInterface public void autofillSetRequireAuth(boolean on) {
        // Recorded only: the value is no longer consulted (the native service always authenticates).
        try { activity.getSharedPreferences("pa_autofill", android.content.Context.MODE_PRIVATE).edit().putBoolean("require_auth", true).apply(); } catch (Throwable ignored) { }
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
                    uiJs("window.__paIcon&&window.__paIcon(" + JSONObject.quote(d == null ? "" : d) + "," + JSONObject.quote(dataUrl == null ? "" : dataUrl) + ");");
                }
            });
        } catch (Throwable ignored) { }
    }

    /** Runs a small JS callback in the page (used by native features that finish in the background). */
    private void uiJs(String js) {
        try { if (activity instanceof MainActivity) ((MainActivity) activity).runJs(js); } catch (Throwable ignored) { }
    }

    // ---- licensing (state is kept encrypted by Android Keystore; logic lives in license.js) ----
    @JavascriptInterface public String licenseDeviceId() {
        try { return com.inthesea.passaura.security.LicenseStore.get(activity).deviceId(); } catch (Throwable t) { return ""; }
    }
    /** 3.12.12: لينك الدعوة اللى فتح التطبيق (App Links)، فاضى لو التطبيق اتفتح عادى. */
    @JavascriptInterface public String getLaunchUrl() {
        try { return activity instanceof MainActivity ? ((MainActivity) activity).getLaunchUrl() : ""; }
        catch (Throwable t) { return ""; }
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
        if (!callerAllowed()) return false;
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
            if (!com.inthesea.passaura.security.BridgeOrigin.isAllowedUpdateUrl(rawUrl)) return false;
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
        // "" معناها «مفيش خزنة» وبتودّى المستخدم لشاشة إنشاء خزنة جديدة. الرفض لازم يبان
        // كخطأ قراءة، مش كخزنة فاضية.
        if (!callerAllowed()) return PassAuraStorage.READ_ERROR_MARKER;
        return storage.readVaultForWebStrict();
    }

    /** Short reason of the last failed vault read/write (for diagnostics shown to the user). */
    @JavascriptInterface public String getStorageError() {
        return storage.lastError();
    }

    @JavascriptInterface public boolean saveVault(String payload) {
        if (!callerAllowed()) {
            auditStorageBlock("saveVault:callerBlocked");
            return false;
        }
        try {
            return storage.writeVault(payload);
        } catch (Throwable t) {
            storage.setLastError("saveVault:" + t.getClass().getSimpleName());
            auditStorageBlock("saveVault:" + t.getClass().getSimpleName());
            return false;
        }
    }

    /** Only for writes that may legitimately leave the vault empty: erase-all and deleting the last
     *  account. Everything else goes through saveVault(), which refuses to empty a non-empty vault. */
    @JavascriptInterface public boolean saveVaultAllowEmpty(String payload) {
        if (!callerAllowed()) {
            auditStorageBlock("saveVaultAllowEmpty:callerBlocked");
            return false;
        }
        try {
            return storage.writeVault(payload, true);
        } catch (Throwable t) {
            storage.setLastError("saveVault:" + t.getClass().getSimpleName());
            auditStorageBlock("saveVault:" + t.getClass().getSimpleName());
            return false;
        }
    }

    @JavascriptInterface public boolean deleteVault() {
        if (!callerAllowed()) return false;
        return storage.deleteVault();
    }

    /** "Delete all data": erases every file the app wrote (the vault, its .tmp/.bak/.unreadable copies,
     *  the Autofill list and its audit log, the cookie vault, the decoy shadow, the in-app backups) and
     *  the web layer's own storage. Returns false when anything is still on disk. */
    @JavascriptInterface public boolean eraseAllData() {
        boolean ok = storage.deleteVault();
        // The WebView keeps its own storage, its HTTP cache and its cookies outside the files above:
        // the cookie browser renders real sites, so cached pages and session cookies survive a file wipe.
        // All three have to be cleared on the UI thread.
        try {
            activity.runOnUiThread(new Runnable() { @Override public void run() {
                try { android.webkit.WebStorage.getInstance().deleteAllData(); } catch (Throwable ignored) { }
                try { android.webkit.CookieManager.getInstance().removeAllCookies(null); } catch (Throwable ignored) { }
                try { android.webkit.CookieManager.getInstance().flush(); } catch (Throwable ignored) { }
                try {
                    android.webkit.WebView probe = new android.webkit.WebView(activity);
                    probe.clearCache(true);
                    probe.clearHistory();
                    probe.destroy();
                } catch (Throwable ignored) { }
                try { android.webkit.WebViewDatabase.getInstance(activity).clearHttpAuthUsernamePassword(); } catch (Throwable ignored) { }
            }});
        } catch (Throwable ignored) { }
        return ok;
    }

    @JavascriptInterface public String getNativeAutofillAudit() {
        return storage.readAutofillAuditJson();
    }

    @JavascriptInterface public String getCacheStatus() {
        return storage.getCacheStatusJson();
    }

    /** Called when the vault locks: drop the native vault cache and end the Autofill session, so the
     *  next fill asks for authentication again instead of waiting out the three minutes. */
    @JavascriptInterface public void clearCache() {
        storage.clearCache();
        try { com.inthesea.passaura.autofill.AutofillMirror.get(activity).endSession(); } catch (Throwable ignored) { }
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
        if (!callerAllowed()) return -1;
        try {
            AutofillMigration.migrate(activity);
            JSONArray array = new JSONArray(json);
            int stored = new VaultRepository(activity).replaceFromWeb(array);
            if (stored < 0) {
                // The mirror needs a recent device authentication to be sealed. Ask for it now instead
                // of writing every password under a key that needs nobody (which is what 3.12 did).
                com.inthesea.passaura.autofill.AutofillSealActivity.stash(array.toString());
                activity.runOnUiThread(new Runnable() {
                    @Override public void run() {
                        try {
                            activity.startActivity(new Intent(activity,
                                    com.inthesea.passaura.autofill.AutofillSealActivity.class));
                        } catch (Throwable ignored) { }
                    }
                });
                return array.length();
            }
            return stored;
        } catch (Exception e) {
            return -1;
        }
    }

    /**
     * Optional second wrap for the mirror, keyed by a key the web layer derives from the master password
     * (32 bytes, base64). With it the mirror opens with either that key or the device authentication, so
     * binding Autofill to the master password is a one-line change on the web side. Nothing calls it yet.
     */
    @JavascriptInterface public boolean setAutofillMirrorKey(String base64Key) {
        try {
            if (!callerAllowed()) return false;
            // Only while the user has an open Autofill session, so a stray script cannot attach a wrap
            // it knows to a mirror it cannot otherwise open.
            if (!com.inthesea.passaura.autofill.AutofillMirror.get(activity).sessionOpen()) return false;
            if (base64Key == null) return false;
            byte[] key = android.util.Base64.decode(base64Key, android.util.Base64.NO_WRAP);
            if (key.length != com.inthesea.passaura.autofill.AutofillSeal.KEY_BYTES) return false;
            return com.inthesea.passaura.autofill.AutofillMirror.get(activity).addKeyWrap(key);
        } catch (Exception e) {
            return false;
        }
    }

    /** Settings diagnostics: is a mirror stored, is a session open, could this device have one, how many saves wait. */
    @JavascriptInterface public String getAutofillMirrorStatus() {
        try {
            com.inthesea.passaura.autofill.AutofillMirrorStore store =
                    com.inthesea.passaura.autofill.AutofillMirror.get(activity);
            return "{\"exists\":" + store.exists()
                    + ",\"sessionMs\":" + store.sessionRemainingMs()
                    + ",\"deviceKeyAvailable\":" + store.keyAvailable()
                    + ",\"pending\":" + new AutofillPendingStore(activity).size()
                    + ",\"lastError\":\"" + store.lastError() + "\"}";
        } catch (Throwable t) {
            return "{\"exists\":false,\"sessionMs\":0,\"deviceKeyAvailable\":false,\"pending\":0,\"lastError\":\"unavailable\"}";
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
    /** An export waiting for the user's confirmation (plain CSV only). Kept in memory, never on disk. */
    private static String pendingExportName;
    private static String pendingExportMime;
    private static String pendingExportContent;

    /** True for the one export shape that leaves every password readable: a plain CSV. */
    private static boolean isPlainCsv(String fileName, String mime) {
        String name = fileName == null ? "" : fileName.toLowerCase(java.util.Locale.ROOT);
        String type = mime == null ? "" : mime.toLowerCase(java.util.Locale.ROOT);
        return name.endsWith(".csv") || type.contains("csv");
    }

    /** Called by ExportGuardActivity once the user authenticated. */
    public static void resumePendingExport(MainActivity host) {
        String name = pendingExportName, mime = pendingExportMime, content = pendingExportContent;
        pendingExportName = null;
        pendingExportMime = null;
        pendingExportContent = null;
        if (host == null || content == null) return;
        try { host.startSave(name, mime, content); } catch (Exception ignored) { }
    }

    public static void cancelPendingExport() {
        pendingExportName = null;
        pendingExportMime = null;
        pendingExportContent = null;
    }

    @JavascriptInterface public void saveFile(final String fileName, final String mime, final String content) {
        if (!callerAllowed()) return;
        if (isPlainCsv(fileName, mime)) {
            // A plain CSV is every password in the clear: confirm the user's presence first.
            pendingExportName = fileName;
            pendingExportMime = mime;
            pendingExportContent = content;
            try {
                new VaultRepository(activity).logAutofillAudit("EXPORT_REQUESTED", "CONFIRM", "csv", "picker",
                        "file=" + (fileName == null ? "" : fileName) + " bytes=" + (content == null ? 0 : content.length()));
            } catch (Exception ignored) { }
            activity.runOnUiThread(new Runnable() {
                @Override public void run() {
                    try {
                        activity.startActivity(new Intent(activity, com.inthesea.passaura.ExportGuardActivity.class));
                    } catch (Throwable ignored) { }
                }
            });
            return;
        }
        // What left the app, in which shape, and how much of it: a file picked by the user can be a
        // plain CSV of every password, so the audit log has to say that it happened.
        try {
            new VaultRepository(activity).logAutofillAudit("EXPORTED", "CONFIRM",
                    mime == null ? "" : mime, "picker",
                    "file=" + (fileName == null ? "" : fileName) + " bytes=" + (content == null ? 0 : content.length()));
        } catch (Exception ignored) { }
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
        if (!callerAllowed()) return;
        try {
            new VaultRepository(activity).logAutofillAudit("EXPORTED", "CONFIRM",
                    mime == null ? "" : mime, "picker",
                    "file=" + (fileName == null ? "" : fileName) + " base64=" + (base64 == null ? 0 : base64.length()));
        } catch (Exception ignored) { }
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

    /** Encrypted backups stay in app-private storage: shared external storage is readable by other apps on Android 10 and below. */
    private File backupDir() {
        File dir = new File(activity.getFilesDir(), "backups");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    /** Builds up to 3.12.238 wrote .pax files to getExternalFilesDir("PassAura"); they stay listed and importable. */
    private File legacyBackupDir() {
        try {
            return activity.getExternalFilesDir("PassAura");
        } catch (Exception e) {
            return null;
        }
    }

    /** Resolves a backup name inside the private or the legacy directory, refusing anything that escapes it. */
    private File resolveBackup(String fileName) {
        if (fileName == null || fileName.isEmpty()) return null;
        File[] dirs = {backupDir(), legacyBackupDir()};
        for (int i = 0; i < dirs.length; i++) {
            File dir = dirs[i];
            if (dir == null) continue;
            try {
                File candidate = new File(dir, fileName);
                if (!candidate.getCanonicalFile().getParentFile().equals(dir.getCanonicalFile())) return null;
                if (candidate.exists()) return candidate;
            } catch (Exception ignored) { }
        }
        return null;
    }

    @JavascriptInterface public String exportPax(String password) {
        if (!callerAllowed()) return "";
        try {
            // A backup that decrypts to nothing is worse than no backup: the user believes they hold a
            // copy of the vault. Refuse when the read failed, when the payload is empty, or when the
            // password is too short to be worth deriving a key from.
            if (password == null || password.length() < 8) return "";
            String vaultJson = storage.readVaultForWebStrict();
            if (vaultJson == null || vaultJson.isEmpty()
                    || PassAuraStorage.READ_ERROR_MARKER.equals(vaultJson)) {
                new VaultRepository(activity).logAutofillAudit("EXPORT_REFUSED", "BLOCK", "pax", "backups",
                        "vault-unreadable-or-empty");
                return "";
            }
            File dir = backupDir();

            File file = new File(
                    dir,
                    "PassAura-" + System.currentTimeMillis() + ".pax");

            byte[] encrypted =
                    PassAuraExport.encrypt(vaultJson, password);

            try (java.io.FileOutputStream out =
                         new java.io.FileOutputStream(file)) {
                out.write(encrypted);
                out.getFD().sync();
            }

            // Every export is a full encrypted copy of the vault. Keep the newest MAX_PAX_BACKUPS and
            // remove the older ones, logging what went, so the folder cannot grow without bound.
            int removed = pruneBackups(dir, MAX_PAX_BACKUPS);
            new VaultRepository(activity).logAutofillAudit("EXPORTED", "CONFIRM", "pax", "backups",
                    "file=" + file.getName() + " kept=" + MAX_PAX_BACKUPS + " removed=" + removed);
            return file.getName();
        } catch (Exception e) {
            return "";
        }
    }

    /** How many in-app .pax copies to keep. */
    private static final int MAX_PAX_BACKUPS = 10;

    /** Deletes the oldest .pax files beyond {@code keep}. Returns how many went. */
    private int pruneBackups(File dir, int keep) {
        int removed = 0;
        try {
            File[] files = dir.listFiles();
            if (files == null) return 0;
            java.util.List<File> pax = new java.util.ArrayList<File>();
            for (File f : files) {
                if (f != null && f.isFile() && f.getName().toLowerCase(java.util.Locale.ROOT).endsWith(".pax")) pax.add(f);
            }
            if (pax.size() <= keep) return 0;
            java.util.Collections.sort(pax, new java.util.Comparator<File>() {
                @Override public int compare(File a, File b) { return Long.compare(a.lastModified(), b.lastModified()); }
            });
            for (int i = 0; i < pax.size() - keep; i++) {
                if (pax.get(i).delete()) removed++;
            }
        } catch (Exception ignored) { }
        return removed;
    }

    @JavascriptInterface public String listBackups() {
        JSONArray array = new JSONArray();
        try {
            java.util.List<File> found = new java.util.ArrayList<File>();
            java.util.Set<String> seen = new java.util.HashSet<String>();
            File[] dirs = {backupDir(), legacyBackupDir()};
            for (int i = 0; i < dirs.length; i++) {
                File dir = dirs[i];
                if (dir == null) continue;
                File[] files = dir.listFiles(new java.io.FilenameFilter() {
                    @Override public boolean accept(File d, String name) {
                        return name != null && name.endsWith(".pax");
                    }
                });
                if (files == null) continue;
                for (int j = 0; j < files.length; j++) {
                    if (seen.add(files[j].getName())) found.add(files[j]);
                }
            }

            java.util.Collections.sort(found, new java.util.Comparator<File>() {
                @Override public int compare(File a, File b) {
                    long x = b.lastModified(), y = a.lastModified();
                    return x < y ? -1 : (x == y ? 0 : 1);
                }
            });

            for (int i = 0; i < found.size(); i++) {
                File file = found.get(i);
                JSONObject o = new JSONObject();
                o.put("name", file.getName());
                o.put("modified", file.lastModified());
                o.put("size", file.length());
                array.put(o);
            }
        } catch (Exception ignored) {}

        return array.toString();
    }

    /** Checks a backup password WITHOUT writing anything, so the screen can tell the user the
     *  password is wrong at the password step instead of after they typed the confirmation.
     *  Returns: ok | bad-file | wrong-password | not-a-vault. */
    @JavascriptInterface public String checkBackup(String fileName, String password) {
        try {
            File file = resolveBackup(fileName);
            if (file == null || !file.exists()) return "bad-file";
            String json;
            try {
                json = PassAuraExport.decrypt(readAll(file), password);
            } catch (Exception e) {
                return "wrong-password";
            }
            return isVaultJson(json) ? "ok" : "not-a-vault";
        } catch (Exception e) {
            return "bad-file";
        }
    }

    /** Restores a .pax backup over the current vault. Order matters: decrypt and validate first,
     *  take a safety copy of the current vault, and only then write. Any failure returns before a
     *  single byte is written, so a wrong password or a damaged file can never cost the user data.
     *  Returns: ok:<accounts> | bad-file | wrong-password | not-a-vault | safety-failed | write-failed | verify-failed. */
    @JavascriptInterface public String restoreFromPax(String fileName, String password) {
        try {
            File file = resolveBackup(fileName);
            if (file == null || !file.exists()) return "bad-file";

            String json;
            try {
                json = PassAuraExport.decrypt(readAll(file), password);
            } catch (Exception e) {
                return "wrong-password";
            }
            if (!isVaultJson(json)) return "not-a-vault";

            String current = storage.readVault();
            boolean hadCurrent = current != null && current.trim().length() > 2;
            if (hadCurrent && !writeSafetyCopy(current)) return "safety-failed";
            // The user confirmed the restore, so an empty backup file means an empty vault: the
            // "never replace accounts with nothing" guard is lifted here, the safety copy covers it.
            if (!storage.writeVault(json, true)) return "write-failed";
            // Read it back from disk, not from the RAM cache: a write that reported success but did not
            // land would otherwise look fine. A count that does not match puts the old vault back.
            int expected = vaultAccountCount(json);
            int actual = readBackAccountCount();
            if (actual != expected) {
                if (hadCurrent) storage.writeVault(current, true);
                storage.clearCache();
                return "verify-failed";
            }
            return "ok:" + actual;
        } catch (Exception e) {
            return "write-failed";
        }
    }

    /** Names of the pre-restore safety copies (sealed and 3.12 plaintext), newest first. */
    @JavascriptInterface public String listSafetyCopies() {
        JSONArray out = new JSONArray();
        try {
            File[] files = backupDir().listFiles(new java.io.FilenameFilter() {
                @Override public boolean accept(File d, String name) {
                    return isSafetyCopyName(name);
                }
            });
            if (files == null) return out.toString();
            java.util.List<File> sorted = new java.util.ArrayList<File>(java.util.Arrays.asList(files));
            java.util.Collections.sort(sorted, new java.util.Comparator<File>() {
                @Override public int compare(File a, File b) { return b.getName().compareTo(a.getName()); }
            });
            for (int i = 0; i < sorted.size() && i < 5; i++) out.put(sorted.get(i).getName());
        } catch (Exception ignored) { }
        return out.toString();
    }

    /** Puts one of the safety copies back - a full replace, verified and rolled back on a mismatch. */
    @JavascriptInterface public String restoreSafetyCopy(String fileName) {
        try {
            if (fileName == null || !isSafetyCopyName(fileName)) return "bad-file";
            File dir = backupDir();
            File file = new File(dir, fileName);
            if (!file.getCanonicalFile().getParentFile().equals(dir.getCanonicalFile()) || !file.exists()) return "bad-file";
            byte[] raw = readAll(file);
            String json = fileName.endsWith(".json.enc")
                    ? new String(com.inthesea.passaura.security.SafetyCopy.open(raw), java.nio.charset.StandardCharsets.UTF_8)
                    : new String(raw, java.nio.charset.StandardCharsets.UTF_8);
            if (!isVaultJson(json)) return "not-a-vault";
            String current = storage.readVault();
            boolean hadCurrent = current != null && current.trim().length() > 2;
            if (hadCurrent && !writeSafetyCopy(current)) return "safety-failed";
            if (!storage.writeVault(json, true)) return "write-failed";
            int expected = vaultAccountCount(json);
            int actual = readBackAccountCount();
            if (actual != expected) {
                if (hadCurrent) storage.writeVault(current, true);
                storage.clearCache();
                return "verify-failed";
            }
            // The copy it just restored is spent: keeping it would leave a second full vault behind.
            try { file.delete(); } catch (Exception ignored) { }
            return "ok:" + actual;
        } catch (Exception e) {
            return "write-failed";
        }
    }

    private static byte[] readAll(File file) throws Exception {
        try (FileInputStream in = new FileInputStream(file);
             ByteArrayOutputStream buffer = new ByteArrayOutputStream()) {
            byte[] bytes = new byte[8192];
            int n;
            while ((n = in.read(bytes)) != -1) buffer.write(bytes, 0, n);
            return buffer.toByteArray();
        }
    }

    /** A restore target has to look like a vault: records plus the auth record that holds the key salts. */
    private static boolean isVaultJson(String json) {
        try {
            JSONObject root = new JSONObject(json);
            if (root.optJSONArray("vault") == null) return false;
            JSONArray settings = root.optJSONArray("settings");
            if (settings == null) return false;
            for (int i = 0; i < settings.length(); i++) {
                JSONObject rec = settings.optJSONObject(i);
                if (rec != null && "auth_record".equals(rec.optString("key"))) return true;
            }
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    /** Accounts in a vault JSON, or -1 when it cannot be parsed. */
    private static int vaultAccountCount(String json) {
        try {
            JSONArray vault = new JSONObject(json).optJSONArray("vault");
            return vault == null ? 0 : vault.length();
        } catch (Exception e) {
            return -1;
        }
    }

    /** Reads the vault back from disk (bypassing the RAM cache) and counts its accounts. -1 = unreadable. */
    private int readBackAccountCount() {
        try {
            storage.clearCache();
            return vaultAccountCount(storage.readVault());
        } catch (Exception e) {
            return -1;
        }
    }

    private static final int MAX_SAFETY_COPIES = 2;

    /** Sealed with a Keystore key: a plaintext copy of the vault outside the vault envelope is an
     *  offline dictionary target for the master password (review M4). */
    private boolean writeSafetyCopy(String vaultJson) {
        try {
            File dir = backupDir();
            File target = new File(dir, "pre-restore-" + System.currentTimeMillis() + ".json.enc");
            byte[] sealed = com.inthesea.passaura.security.SafetyCopy.seal(
                    vaultJson.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            try (java.io.FileOutputStream out = new java.io.FileOutputStream(target)) {
                out.write(sealed);
                out.getFD().sync();
            }
            pruneSafetyCopies(dir);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private static boolean isSafetyCopyName(String name) {
        return name != null && name.startsWith("pre-restore-")
                && (name.endsWith(".json.enc") || name.endsWith(".json"));
    }

    /** Keeps the newest MAX_SAFETY_COPIES (sealed and 3.12 plaintext together), deletes the rest. */
    private static void pruneSafetyCopies(File dir) {
        try {
            File[] files = dir.listFiles(new java.io.FilenameFilter() {
                @Override public boolean accept(File d, String name) { return isSafetyCopyName(name); }
            });
            if (files == null) return;
            java.util.List<File> sorted = new java.util.ArrayList<File>(java.util.Arrays.asList(files));
            java.util.Collections.sort(sorted, new java.util.Comparator<File>() {
                @Override public int compare(File a, File b) { return b.getName().compareTo(a.getName()); }
            });
            for (int i = MAX_SAFETY_COPIES; i < sorted.size(); i++) {
                try { sorted.get(i).delete(); } catch (Exception ignored) { }
            }
        } catch (Exception ignored) { }
    }

    @JavascriptInterface public String importPaxPreview(
            String fileName, String password) {
        try {
            // Resolved inside the app's own backup folders; a WebView-controlled name
            // can never point outside them (path traversal is refused).
            File file = resolveBackup(fileName);
            if (file == null || !file.exists()) return "";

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
