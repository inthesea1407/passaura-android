package com.inthesea.passaura;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.text.InputType;
import android.view.HapticFeedbackConstants;
import android.view.WindowManager;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.Toast;
import com.inthesea.passaura.bridge.PassAuraBridge;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/**
 * Local-only WebView shell.
 *
 * Only assets bundled inside the APK are allowed to load. External navigation
 * is blocked so the JavaScript bridge is never exposed to a remote origin.
 */
public class MainActivity extends Activity {
    public static final int REQ_UNLOCK = 4401;
    private static final int REQ_FILE_CHOOSER = 4402;
    private static final int REQ_SAVE_FILE = 4403;
    private static final int REQ_AUTOFILL = 4404;
    private static final int REQ_DRIVE_TREE = 4405;
    private static final int REQ_DRIVE_FILE = 4406;
    private static final int REQ_CAMERA = 4407;
    private static final int REQ_TOTP_QR = 4410;

    private WebView webView;
    /** The bridge, kept so the WebView's committed URL can be recorded for its caller rule. */
    private PassAuraBridge bridge;
    private ValueCallback<Uri[]> fileCallback;
    /** Export payload kept only in memory until the user picks a destination. */
    private String pendingSaveContent;
    private String pendingSaveName;
    private boolean pendingSaveBinary;
    private String pendingDriveName;
    private String pendingDriveContent;
    private String pendingDriveMime;
    private static final String PREFS = "passaura_native";
    private static final String KEY_DRIVE_TREE = "drive_tree_uri";

    private boolean secBlocked;
    /** Logcat is readable over adb; only debug builds echo the web console there. */
    private boolean debugLogs;
    private boolean startupErrorShown;

    /** ١ يناير (#3.12.12): لينك الدعوة اللى فتح التطبيق (App Links). بيقراه الجسر من الـJS. */
    private String launchUrl = null;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        handleLink(getIntent());
        if (getIntent() != null
                && getIntent().getBooleanExtra(com.inthesea.passaura.ExportGuardActivity.EXTRA_RESUME_EXPORT, false)) {
            com.inthesea.passaura.bridge.PassAuraBridge.resumePendingExport(this);
        }
        debugLogs = (getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        // Icon switching was removed; re-enable the one remaining launcher entry for installs
        // that had a different icon selected (otherwise the app can vanish from the launcher).
        try {
            android.content.ComponentName icon = new android.content.ComponentName(this, getPackageName() + ".LauncherIconDefault");
            if (getPackageManager().getComponentEnabledSetting(icon) != android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_ENABLED) {
                getPackageManager().setComponentEnabledSetting(icon,
                        android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                        android.content.pm.PackageManager.DONT_KILL_APP);
            }
        } catch (Throwable ignored) { }
        // Wall 10 v2: stop immediately on a debugger / hooking framework / forged (re-signed) APK. Nothing below runs when blocked.
        com.inthesea.passaura.security.IntegrityGuard.warmUp(this);
        if (com.inthesea.passaura.security.SecurityPolicy.enforce(this)) { secBlocked = true; return; }
        try { com.inthesea.passaura.notify.NotifyJobService.schedule(this); } catch (Throwable ignored) { }
        // Screen off ends the Autofill session immediately (review item, 1 Jan 2027).
        try { registerReceiver(screenOff, new android.content.IntentFilter(android.content.Intent.ACTION_SCREEN_OFF)); } catch (Throwable ignored) { }
        try {
            if (android.os.Build.VERSION.SDK_INT < 33 || checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
                PassAuraQuickNotification.show(this);
            }
        } catch (Throwable ignored) { }
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);

        // A password export left behind by an interrupted transfer is plaintext in the cache: clear it.
        try { com.inthesea.passaura.StorageFiles.sweepTransferTemp(getCacheDir(), 60_000L); } catch (Throwable ignored) { }

        webView = new WebView(this);
        webView.setFilterTouchesWhenObscured(true);   // tapjacking: ignore taps while another app draws over us
        // Layout: the WebView fills the window. PassAura shows no ads, so nothing sits above it.
        setContentView(webView, new FrameLayout.LayoutParams(-1, -1));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setSaveFormData(false);
        settings.setSavePassword(false);   // deprecated, kept explicit: the WebView must never store credentials
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if (android.os.Build.VERSION.SDK_INT >= 26) settings.setSafeBrowsingEnabled(true);
        WebView.setWebContentsDebuggingEnabled(false);

        webView.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(
                    WebView view, WebResourceRequest request) {
                if (isAllowedTransferRequest(request.getUrl())) return null; // let the WebView do this one HTTPS call
                return loadAsset(request.getUrl());
            }

            /** Android may kill the WebView renderer under memory pressure; rebuild the screen instead of crashing. */
            @Override public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                try {
                    if (webView != null) {
                        android.view.ViewParent parent = webView.getParent();
                        if (parent instanceof android.view.ViewGroup) ((android.view.ViewGroup) parent).removeView(webView);
                        webView.destroy();
                        webView = null;
                    }
                } catch (Exception ignored) { }
                runOnUiThread(new Runnable() {
                    @Override public void run() { recreate(); }
                });
                return true;
            }

            /** The committed page decides whether the bridge answers; recorded here, on the UI thread. */
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                if (bridge != null) bridge.setPageUrl(url);
            }

            @Override public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (bridge != null) bridge.setPageUrl(url);
                startupErrorShown = false;
                android.util.Log.i("PassAuraStartup", "Web UI loaded: " + url);
                if ("com.inthesea.passaura.ACTION_SAVE_PASSWORD".equals(getIntent().getAction())) {
                    view.evaluateJavascript("(function(){window.__paSaveShortcutPending=true;if(window.passAuraApp&&window.passAuraApp.sessionKeys){window.__paSaveShortcutPending=false;window.passAuraApp.openAccountModal();}})()", null);
                    getIntent().setAction(null);
                } else if ("com.inthesea.passaura.ACTION_OPEN_TAB".equals(getIntent().getAction())) {
                    view.evaluateJavascript("(function(){window.__paGoto=\"" + tabFromIntent(getIntent()) + "\";if(window.passAuraApp&&window.passAuraApp.sessionKeys&&window.passAuraApp.applyPendingGoto){window.passAuraApp.applyPendingGoto();}})()", null);
                    getIntent().setAction(null);
                }
            }

            @Override public void onReceivedError(WebView view, WebResourceRequest request,
                                                  android.webkit.WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request != null && request.isForMainFrame()) {
                    int code = error == null ? -1 : error.getErrorCode();
                    String description = error == null ? "Unknown WebView error" : String.valueOf(error.getDescription());
                    android.util.Log.e("PassAuraStartup", "Main page load failed: " + code + " / " + description);
                    showStartupError(code, description);
                }
            }

            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request,
                                                      WebResourceResponse response) {
                super.onReceivedHttpError(view, request, response);
                if (request != null && request.isForMainFrame() && response != null
                        && response.getStatusCode() >= 400) {
                    int code = response.getStatusCode();
                    android.util.Log.e("PassAuraStartup", "Main page HTTP error: " + code + " / " + request.getUrl());
                    showStartupError(code, response.getReasonPhrase());
                }
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !("https".equals(request.getUrl().getScheme())
                        && "appassets.androidplatform.net".equals(request.getUrl().getHost()));
            }
        });

        // Without a WebChromeClient the WebView silently drops alert/confirm/prompt
        // and file inputs, which breaks backups, CSV import and delete confirmations.
        webView.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onConsoleMessage(android.webkit.ConsoleMessage message) {
                // A page error can echo what the user typed, so release builds never copy the
                // web console into logcat (readable over adb).
                if (message != null && debugLogs) {
                    String line = message.message() + " (" + message.sourceId() + ":" + message.lineNumber() + ")";
                    if (message.messageLevel() == android.webkit.ConsoleMessage.MessageLevel.ERROR) {
                        android.util.Log.e("PassAuraWeb", line);
                    } else if (message.messageLevel() == android.webkit.ConsoleMessage.MessageLevel.WARNING) {
                        android.util.Log.w("PassAuraWeb", line);
                    }
                }
                return true;
            }

            @Override public boolean onJsAlert(WebView v, String url, String message, final JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage(message)
                        .setPositiveButton(android.R.string.ok, new DialogInterface.OnClickListener() {
                            @Override public void onClick(DialogInterface d, int w) { result.confirm(); }
                        })
                        .setOnCancelListener(new DialogInterface.OnCancelListener() {
                            @Override public void onCancel(DialogInterface d) { result.cancel(); }
                        })
                        .show();
                return true;
            }

            @Override public boolean onJsConfirm(WebView v, String url, String message, final JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage(message)
                        .setPositiveButton(android.R.string.ok, new DialogInterface.OnClickListener() {
                            @Override public void onClick(DialogInterface d, int w) { result.confirm(); }
                        })
                        .setNegativeButton(android.R.string.cancel, new DialogInterface.OnClickListener() {
                            @Override public void onClick(DialogInterface d, int w) { result.cancel(); }
                        })
                        .setOnCancelListener(new DialogInterface.OnCancelListener() {
                            @Override public void onCancel(DialogInterface d) { result.cancel(); }
                        })
                        .show();
                return true;
            }

            @Override public boolean onJsPrompt(WebView v, String url, String message,
                                                String defaultValue, final JsPromptResult result) {
                final EditText input = new EditText(MainActivity.this);
                String m = message == null ? "" : message;
                boolean secret = m.contains("كلمة مرور") || m.contains("كلمة المرور") || m.toLowerCase().contains("password");
                input.setInputType(secret
                        ? (InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD)
                        : InputType.TYPE_CLASS_TEXT);
                if (defaultValue != null) input.setText(defaultValue);
                // Row: [field][eye]. The eye shows / hides the secret being typed (only for password prompts).
                final float dn = getResources().getDisplayMetrics().density;
                LinearLayout row = new LinearLayout(MainActivity.this);
                row.setOrientation(LinearLayout.HORIZONTAL);
                row.setGravity(android.view.Gravity.CENTER_VERTICAL);
                row.setPadding((int) (20 * dn), (int) (8 * dn), (int) (14 * dn), 0);
                row.addView(input, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
                if (secret) {
                    final ImageButton eye = new ImageButton(MainActivity.this);
                    eye.setImageResource(R.drawable.ic_eye);
                    eye.setBackgroundColor(0);
                    eye.setContentDescription("إظهار كلمة المرور");
                    final boolean[] on = new boolean[1];
                    eye.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View b) {
                        on[0] = !on[0];
                        int sel = input.getSelectionEnd();
                        input.setInputType(InputType.TYPE_CLASS_TEXT | (on[0] ? InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD : InputType.TYPE_TEXT_VARIATION_PASSWORD));
                        if (sel >= 0) input.setSelection(sel);
                        eye.setImageResource(on[0] ? R.drawable.ic_eye_off : R.drawable.ic_eye);
                    } });
                    row.addView(eye, new LinearLayout.LayoutParams((int) (44 * dn), (int) (44 * dn)));
                }
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage(m)
                        .setView(row)
                        .setPositiveButton(android.R.string.ok, new DialogInterface.OnClickListener() {
                            @Override public void onClick(DialogInterface d, int w) {
                                result.confirm(input.getText().toString());
                            }
                        })
                        .setNegativeButton(android.R.string.cancel, new DialogInterface.OnClickListener() {
                            @Override public void onClick(DialogInterface d, int w) { result.cancel(); }
                        })
                        .setOnCancelListener(new DialogInterface.OnCancelListener() {
                            @Override public void onCancel(DialogInterface d) { result.cancel(); }
                        })
                        .show();
                return true;
            }

            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback,
                                                       FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    // WebView's own intent filters by MIME type, and Android reports .csv
                    // files under many different types (text/csv, text/comma-separated-values,
                    // application/vnd.ms-excel, ...), so CSV files showed up greyed out.
                    // Allow every file here; the web layer validates the content itself.
                    String[] accept = params.getAcceptTypes();
                    boolean imagesOnly = accept != null && accept.length > 0;
                    if (accept != null) {
                        for (int i = 0; i < accept.length; i++) {
                            if (accept[i] == null || !accept[i].startsWith("image/")) { imagesOnly = false; break; }
                        }
                    }
                    Intent intent;
                    if (imagesOnly) {
                        intent = params.createIntent();
                    } else {
                        intent = new Intent(Intent.ACTION_GET_CONTENT);
                        intent.setType("*/*");
                        if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                        }
                    }
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    startActivityForResult(intent, REQ_FILE_CHOOSER);
                } catch (Exception e) {
                    fileCallback = null;
                    callback.onReceiveValue(null);
                    return false;
                }
                return true;
            }
        });

        bridge = new PassAuraBridge(this);
        bridge.attachWebView(webView);   // the bridge refuses sensitive calls from a foreign page
        webView.addJavascriptInterface(bridge, "PassAuraAndroid");
        android.util.Log.i("PassAuraStartup", "Opening local encrypted UI pack");
        webView.loadUrl("https://appassets.androidplatform.net/assets/web/index.html");
    }

    /** Shows a useful native error instead of leaving a blank WebView when the bundled UI cannot load. */
    private void showStartupError(final int code, final String description) {
        if (startupErrorShown || isFinishing()) return;
        startupErrorShown = true;
        runOnUiThread(new Runnable() {
            @Override public void run() {
                if (isFinishing()) return;
                String detail = description == null ? "غير معروف" : description;
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("تعذر فتح PassAura")
                        .setMessage("لم يتمكن التطبيق من تحميل واجهته المحلية. لم يتم حذف أو تعديل بيانات الخزنة.\n\nرمز الخطأ: "
                                + code + "\nالتفاصيل: " + detail + "\n\nأعد المحاولة. إذا تكرر الخطأ، أرسل سجل PassAuraStartup من Logcat.")
                        .setCancelable(false)
                        .setPositiveButton("إعادة المحاولة", new DialogInterface.OnClickListener() {
                            @Override public void onClick(DialogInterface dialog, int which) {
                                startupErrorShown = false;
                                if (webView != null) webView.reload();
                            }
                        })
                        .setNegativeButton("إغلاق", new DialogInterface.OnClickListener() {
                            @Override public void onClick(DialogInterface dialog, int which) { finish(); }
                        })
                        .show();
            }
        });
    }

    /** يخزّن لينك الـVIEW اللى فتح التطبيق — https://passaura.vercel.app/r/CODE. */
    private void handleLink(Intent i) {
        if (i != null && i.getData() != null) launchUrl = i.getData().toString();
    }

    /** مقروء من PassAuraBridge.getLaunchUrl (referral.js بيسأل عليه قبل location.href). */
    public String getLaunchUrl() { return launchUrl; }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent != null && intent.getBooleanExtra(com.inthesea.passaura.ExportGuardActivity.EXTRA_RESUME_EXPORT, false)) {
            com.inthesea.passaura.bridge.PassAuraBridge.resumePendingExport(this);
        }
        setIntent(intent);
        handleLink(intent);
        if (webView != null && "com.inthesea.passaura.ACTION_SAVE_PASSWORD".equals(intent.getAction())) {
            webView.postDelayed(new Runnable() {
                @Override public void run() {
                    if (webView != null) webView.evaluateJavascript("(function(){window.__paSaveShortcutPending=true;if(window.passAuraApp&&window.passAuraApp.sessionKeys){window.__paSaveShortcutPending=false;window.passAuraApp.openAccountModal();}})()", null);
                    if (getIntent() != null) getIntent().setAction(null);
                }
            }, 250);
        } else if (webView != null && "com.inthesea.passaura.ACTION_OPEN_TAB".equals(intent.getAction())) {
            webView.postDelayed(new Runnable() {
                @Override public void run() {
                    if (webView != null) webView.evaluateJavascript("(function(){window.__paGoto=\"" + tabFromIntent(getIntent()) + "\";if(window.passAuraApp&&window.passAuraApp.sessionKeys&&window.passAuraApp.applyPendingGoto){window.passAuraApp.applyPendingGoto();}})()", null);
                    if (getIntent() != null) getIntent().setAction(null);
                }
            }, 250);
        }
    }

    /** Only a fixed set of screen names can come from a widget; anything else becomes "home". */
    private static String tabFromIntent(Intent in) {
        String t = in == null ? null : in.getStringExtra("tab");
        if ("generator".equals(t) || "security".equals(t) || "vault".equals(t) || "settings".equals(t)) return t;
        return "home";
    }

    // Wall 8: the ONLY network traffic the WebView may make:
    //  - the licensing project (activation, periodic check, admin messages)
    //  - the dedicated transfer project, and only through its licence-checking Edge Function
    private static final String LICENSE_HOST = "oduuhfeqcthfkebyuyyi.supabase.co";
    private static final String[] LICENSE_PATHS = {
            "/rest/v1/rpc/license_activate",
            "/rest/v1/rpc/license_check",
            "/rest/v1/rpc/notif_poll",
            "/rest/v1/rpc/update_check"
    };
    private static final String TRANSFER_HOST = "qdjwtcvnixlhjchddeva.supabase.co";
    private static final String TRANSFER_PATH = "/functions/v1/transfer-api";
    /** Public update manifest for the in-app "check for update" button (read-only, no identifiers). */
    private static final String SITE_HOST = "passaura.vercel.app";
    private static final String SITE_VERSION_PATH = "/version.json";

    private static boolean isAllowedTransferRequest(Uri uri) {
        if (uri == null || !"https".equals(uri.getScheme())) return false;
        if (uri.getPort() != -1 && uri.getPort() != 443) return false;
        String host = uri.getHost();
        String path = uri.getPath();
        if (host == null || path == null) return false;
        if (TRANSFER_HOST.equals(host)) return TRANSFER_PATH.equals(path);
        if (SITE_HOST.equals(host)) return SITE_VERSION_PATH.equals(path);
        if ("api.pwnedpasswords.com".equals(host)) return path.matches("/range/[0-9A-Fa-f]{5}");   // k-anonymity breach check
        if (LICENSE_HOST.equals(host)) {
            for (String p : LICENSE_PATHS) { if (p.equals(path)) return true; }
        }
        return false;
    }

    /** Serves only the bundled assets under https://appassets.androidplatform.net/assets/... (no AndroidX needed). */
    private WebResourceResponse loadAsset(Uri uri) {
        String path = uri.getPath();
        if (!"appassets.androidplatform.net".equals(uri.getHost())
                || path == null || !path.startsWith("/assets/") || path.contains("..")) {
            return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden",
                    new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
        }
        String assetPath = path.substring("/assets/".length());
        try {
            byte[] vaulted = com.inthesea.passaura.security.ProtectedAssets.read(this, assetPath);
            InputStream in = vaulted != null ? new ByteArrayInputStream(vaulted) : getAssets().open(assetPath);
            String mime = mimeFor(assetPath);
            boolean text = mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json")
                    || mime.contains("xml") || mime.contains("svg");
            WebResourceResponse r = new WebResourceResponse(mime, text ? "UTF-8" : null, in);
            r.setResponseHeaders(com.inthesea.passaura.security.WebHeaders.secure());
            return r;
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                    new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
        }
    }

    private static String mimeFor(String p) {
        String n = p.toLowerCase();
        if (n.endsWith(".html")) return "text/html";
        if (n.endsWith(".js")) return "application/javascript";
        if (n.endsWith(".css")) return "text/css";
        if (n.endsWith(".json") || n.endsWith(".webmanifest")) return "application/json";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
        if (n.endsWith(".svg")) return "image/svg+xml";
        if (n.endsWith(".ico")) return "image/x-icon";
        if (n.endsWith(".woff2")) return "font/woff2";
        if (n.endsWith(".woff")) return "font/woff";
        if (n.endsWith(".ttf")) return "font/ttf";
        if (n.endsWith(".otf")) return "font/otf";
        if (n.endsWith(".txt")) return "text/plain";
        if (n.endsWith(".wasm")) return "application/wasm";
        if (n.endsWith(".mjs")) return "application/javascript";
        if (n.endsWith(".onnx")) return "application/octet-stream";
        return "application/octet-stream";
    }

    /** Request Android Autofill provider. This enables both fill and save-login flows. */
    public void requestAutofillAndSavePermission() {
        startAutofillSettings();
    }

    public boolean isCameraGranted() {
        return android.os.Build.VERSION.SDK_INT < 23
                || checkSelfPermission(android.Manifest.permission.CAMERA)
                == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    public void scanTotpQr() {
        Intent i = new Intent(this, QrActivity.class);
        i.putExtra(QrActivity.EXTRA_MODE, "scan");
        i.putExtra(QrActivity.EXTRA_KIND, "totp");
        startActivityForResult(i, REQ_TOTP_QR);
    }

    public void requestCameraPermission() {
        if (android.os.Build.VERSION.SDK_INT >= 23 && !isCameraGranted()) {
            requestPermissions(new String[]{android.Manifest.permission.CAMERA}, REQ_CAMERA);
        }
    }

    public boolean canDrawOverlays() {
        return android.os.Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(this);
    }

    public void requestOverlayPermission() {
        if (android.os.Build.VERSION.SDK_INT >= 23 && !canDrawOverlays()) {
            try {
                Intent intent = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:" + getPackageName()));
                startActivity(intent);
            } catch (Exception e) {
                try { startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION)); }
                catch (Exception ignored) { startActivity(new Intent(Settings.ACTION_SETTINGS)); }
            }
        }
    }

    /**
     * Google Drive-only storage through Android's Storage Access Framework.
     * The user selects a Drive folder once; PassAura persists only the granted
     * content URI. No Google password/token is handled by PassAura.
     */
    public boolean hasDriveFolder() {
        String uri = getSharedPreferences(PREFS, MODE_PRIVATE).getString(KEY_DRIVE_TREE, null);
        return uri != null && !uri.isEmpty();
    }

    public void chooseDriveFolder() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        startActivityForResult(intent, REQ_DRIVE_TREE);
    }

    private boolean isGoogleDriveUri(Uri uri) {
        if (uri == null) return false;
        String authority = uri.getAuthority();
        if (authority == null) return false;
        authority = authority.toLowerCase(java.util.Locale.US);
        return authority.startsWith("com.google.android.apps.docs")
                || authority.contains("docs.storage");
    }

    public void uploadSyncToDrive(final String fileName, final String mime, final String content) {
        pendingDriveName = fileName;
        pendingDriveMime = mime == null || mime.isEmpty() ? "application/octet-stream" : mime;
        pendingDriveContent = content;
        if (!hasDriveFolder()) {
            chooseDriveFolder();
            return;
        }
        writeSyncToDrive();
    }

    private void writeSyncToDrive() {
        final String tree = getSharedPreferences(PREFS, MODE_PRIVATE).getString(KEY_DRIVE_TREE, null);
        if (tree == null || pendingDriveContent == null) {
            notifyJs("onDriveUpload", false, pendingDriveName);
            return;
        }
        try {
            Uri treeUri = Uri.parse(tree);
            android.content.ContentResolver cr = getContentResolver();
            Uri fileUri = android.provider.DocumentsContract.createDocument(
                    cr, treeUri, pendingDriveMime, pendingDriveName);
            if (fileUri == null) throw new java.io.IOException("Drive did not create file");
            try (OutputStream out = cr.openOutputStream(fileUri, "w")) {
                if (out == null) throw new java.io.IOException("Cannot open Drive output");
                out.write(pendingDriveContent.getBytes(StandardCharsets.UTF_8));
                out.flush();
            }
            notifyJs("onDriveUpload", true, pendingDriveName);
        } catch (Exception e) {
            notifyJs("onDriveUpload", false, pendingDriveName);
        } finally {
            pendingDriveContent = null;
            pendingDriveName = null;
            pendingDriveMime = null;
        }
    }

    public void openDriveFolder() {
        if (!hasDriveFolder()) chooseDriveFolder();
    }

    /** Called from the bridge (UI thread): let the user choose where to save an export. */
    public void startSaveBinary(String fileName, String mime, String base64) {
        pendingSaveBinary = true;
        startSaveInternal(fileName, mime, base64);
    }

    public void startSave(String fileName, String mime, String content) {
        pendingSaveBinary = false;
        startSaveInternal(fileName, mime, content);
    }

    private void startSaveInternal(String fileName, String mime, String content) {
        pendingSaveContent = content;
        pendingSaveName = fileName;
        try {
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType(mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
            intent.putExtra(Intent.EXTRA_TITLE, fileName);
            startActivityForResult(intent, REQ_SAVE_FILE);
        } catch (Exception e) {
            pendingSaveContent = null;
            notifyJs("onFileSaved", false, fileName);
        }
    }

    public void startAutofillSettings() {
        try {
            Intent intent = new Intent(Settings.ACTION_REQUEST_SET_AUTOFILL_SERVICE,
                    Uri.parse("package:" + getPackageName()));
            startActivityForResult(intent, REQ_AUTOFILL);
        } catch (Exception e) {
            try { startActivity(new Intent(Settings.ACTION_SETTINGS)); } catch (Exception ignored) {}
        }
    }


    public void openCredentialProviderSettings() {
        if (android.os.Build.VERSION.SDK_INT >= 34) {
            try {
                startActivity(new Intent("android.settings.CREDENTIAL_PROVIDER_SETTINGS"));
                return;
            } catch (Exception ignored) {}
        }
        try { startActivity(new Intent(Settings.ACTION_SETTINGS)); } catch (Exception ignored) {}
    }

    public void haptic() {
        if (webView != null) webView.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
    }

    /** Runs a short script in the page (used by the ad callbacks). Safe to call from any thread. */
    public void runJs(final String js) {
        runOnUiThread(new Runnable() { @Override public void run() {
            if (webView != null) webView.evaluateJavascript(js, null);
        } });
    }

    private void notifyJs(String fn, boolean ok, String name) {
        if (webView == null) return;
        String safe = JSONObject.quote(name == null ? "" : name);
        webView.evaluateJavascript("window.PassAuraNative && window.PassAuraNative."
                + fn + "(" + ok + "," + safe + ");", null);
    }

    /** Background results (redirect trace, app scan) go back to the page through PassAuraNative.<fn>(id, json). */
    public void deliverAsync(final String fn, final String id, final String json) {
        runOnUiThread(new Runnable() { @Override public void run() {
            if (webView == null) return;
            webView.evaluateJavascript("window.PassAuraNative && window.PassAuraNative." + fn + " && window.PassAuraNative." + fn
                    + "(" + JSONObject.quote(id) + "," + JSONObject.quote(json) + ");", null);
        } });
    }

    /**
     * Leaving the app ends the Autofill session and drops the native vault cache.
     *
     * Review item (1 Jan 2027): the Autofill session was only bounded by its three-minute timer, so a
     * phone put down with PassAura in the background kept it alive. Nothing here touches the web
     * session, so the UI is unaffected - the next Autofill fill simply asks for authentication again.
     * onPause is the right hook rather than onStop: it also fires when the app is covered.
     */
    @Override protected void onPause() {
        super.onPause();
        try { com.inthesea.passaura.autofill.AutofillMirror.get(this).endSession(); } catch (Throwable ignored) { }
        try { com.inthesea.passaura.PassAuraStorage.get(this).clearCache(); } catch (Throwable ignored) { }
    }

    /** The screen going off ends the Autofill session too, without waiting for the activity to pause. */
    private final android.content.BroadcastReceiver screenOff = new android.content.BroadcastReceiver() {
        @Override public void onReceive(android.content.Context context, android.content.Intent intent) {
            if (intent == null || !android.content.Intent.ACTION_SCREEN_OFF.equals(intent.getAction())) return;
            try { com.inthesea.passaura.autofill.AutofillMirror.get(context).endSession(); } catch (Throwable ignored) { }
            try { com.inthesea.passaura.PassAuraStorage.get(context).clearCache(); } catch (Throwable ignored) { }
        }
    };

    @Override protected void onResume() {
        super.onResume();
        if (secBlocked || com.inthesea.passaura.security.SecurityPolicy.enforce(this)) { secBlocked = true; return; }
        try { com.inthesea.passaura.notify.Notifier.touchLastOpen(this); } catch (Throwable ignored) { }
        try { com.inthesea.passaura.widget.PaWidgets.refreshAll(this); } catch (Throwable ignored) { }
        // Re-assert protection whenever the app returns to the foreground.
        // FLAG_SECURE blocks normal screenshots/recordings and hides the task preview.
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE,
                WindowManager.LayoutParams.FLAG_SECURE);
        // Android 13+ can independently suppress screenshots in Recents previews.
        if (android.os.Build.VERSION.SDK_INT >= 33) {
            setRecentsScreenshotEnabled(false);
        }
        if (webView != null) {
            webView.evaluateJavascript(
                    "window.PassAuraNative && window.PassAuraNative.onResume && window.PassAuraNative.onResume();",
                    null);
        }
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);

        if (requestCode == REQ_DRIVE_TREE) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                Uri tree = data.getData();
                try {
                    if (!isGoogleDriveUri(tree)) {
                        Toast.makeText(this, "PassAura: اختر مجلدًا داخل Google Drive فقط", Toast.LENGTH_LONG).show();
                        notifyJs("onDriveUpload", false, pendingDriveName);
                        pendingDriveContent = null; pendingDriveName = null; pendingDriveMime = null;
                        return;
                    }
                    final int flags = data.getFlags() & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    getContentResolver().takePersistableUriPermission(tree, flags);
                    getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(KEY_DRIVE_TREE, tree.toString()).apply();
                    writeSyncToDrive();
                } catch (Exception e) {
                    notifyJs("onDriveUpload", false, pendingDriveName);
                }
            } else {
                notifyJs("onDriveUpload", false, pendingDriveName);
                pendingDriveContent = null; pendingDriveName = null; pendingDriveMime = null;
            }

        } else if (requestCode == REQ_DRIVE_FILE) {
            // Reserved for future Drive import flow; Drive export remains the only sync target.

        } else if (requestCode == REQ_UNLOCK && webView != null) {
            // A successful device confirmation also opens the short window in which the sealed cookie
            // snapshots can be read (security.CookieSeal); closing the browser closes it again.
            if (resultCode == RESULT_OK) com.inthesea.passaura.security.CookieSeal.open();
            webView.evaluateJavascript("window.PassAuraNative && "
                    + "window.PassAuraNative.onDeviceUnlock(" + (resultCode == RESULT_OK) + ");", null);

        } else if (requestCode == REQ_TOTP_QR) {
            // Result of the authenticator QR scan: only the scanned text goes back to the page, nothing is stored natively.
            if (resultCode == RESULT_OK && data != null && webView != null) {
                String text = data.getStringExtra(QrActivity.EXTRA_RESULT);
                if (text != null && text.startsWith("otpauth://")) {
                    webView.evaluateJavascript("window.PassAuraAuthenticator && window.PassAuraAuthenticator.onQr("
                            + org.json.JSONObject.quote(text) + ");", null);
                }
            }

        } else if (requestCode == REQ_FILE_CHOOSER) {
            if (fileCallback != null) {
                fileCallback.onReceiveValue(
                        WebChromeClient.FileChooserParams.parseResult(resultCode, data));
                fileCallback = null;
            }

        } else if (requestCode == REQ_SAVE_FILE) {
            boolean ok = false;
            String name = pendingSaveName;
            String content = pendingSaveContent;
            boolean binary = pendingSaveBinary;
            pendingSaveContent = null;
            pendingSaveName = null;
            pendingSaveBinary = false;
            if (resultCode == RESULT_OK && data != null && data.getData() != null && content != null) {
                OutputStream out = null;
                try {
                    out = getContentResolver().openOutputStream(data.getData(), "wt");
                    if (out != null) {
                        out.write(binary ? android.util.Base64.decode(content, android.util.Base64.DEFAULT) : content.getBytes(StandardCharsets.UTF_8));
                        out.flush();
                        ok = true;
                    }
                } catch (Exception ignored) {
                } finally {
                    if (out != null) { try { out.close(); } catch (Exception ignored) {} }
                }
            }
            notifyJs("onFileSaved", ok, name);

        } else if (requestCode == REQ_AUTOFILL) {
            if (webView != null) {
                webView.evaluateJavascript("window.PassAuraNative && window.PassAuraNative.onResume && "
                        + "window.PassAuraNative.onResume();", null);
            }
        }
    }

    @Override protected void onDestroy() {
        try { unregisterReceiver(screenOff); } catch (Throwable ignored) { }
        pendingSaveContent = null;
        if (webView != null) {
            webView.removeJavascriptInterface("PassAuraAndroid");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    @Override public void onBackPressed() {
        if (webView != null && webView.canGoBack()) { webView.goBack(); return; }
        super.onBackPressed();
    }
}
