package com.inthesea.passaura;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.util.HashMap;

/**
 * Shows a QR code (mode "show") or scans one with the camera (mode "scan").
 * The page is bundled (assets/web/qr.html); encoding and decoding are done by the bundled
 * qr.js, so no third-party library or network access is involved.
 */
public class QrActivity extends Activity {
    public static final String EXTRA_MODE = "qr_mode";
    public static final String EXTRA_PAYLOAD = "qr_payload";
    public static final String EXTRA_RESULT = "qr_result";
    public static final String EXTRA_KIND = "qr_kind";   // "totp": scan an otpauth:// code for the built-in authenticator
    private static final int REQ_CAMERA = 7401;
    private static final String HOST = "appassets.androidplatform.net";

    private static volatile QrActivity current;
    private WebView webView;
    private String mode = "";
    private String payload = "";
    private PermissionRequest pendingPermission;
    private String kind = "";

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        current = this;
        // The QR carries a one-time transfer key: block screenshots and recordings.
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        Intent in = getIntent();
        if (in != null) {
            String m = in.getStringExtra(EXTRA_MODE);
            String p = in.getStringExtra(EXTRA_PAYLOAD);
            mode = m == null ? "" : m;
            payload = p == null ? "" : p;
            String k = in.getStringExtra(EXTRA_KIND);
            kind = k == null ? "" : k;
        }

        webView = new WebView(this);
        setContentView(webView, new FrameLayout.LayoutParams(-1, -1));
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setSaveFormData(false);
        settings.setSavePassword(false);   // deprecated, kept explicit: the WebView must never store credentials
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        webView.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loadAsset(request.getUrl());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !("https".equals(request.getUrl().getScheme()) && HOST.equals(request.getUrl().getHost()));
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    @Override public void run() { handlePermission(request); }
                });
            }
        });

        webView.addJavascriptInterface(new QrBridge(), "PassAuraQr");
        webView.loadUrl("https://" + HOST + "/assets/web/qr.html");
    }

    private void handlePermission(PermissionRequest request) {
        boolean wantsVideo = false;
        String[] resources = request.getResources();
        for (int i = 0; i < resources.length; i++) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resources[i])) wantsVideo = true;
        }
        if (!wantsVideo || !"scan".equals(mode)) { request.deny(); return; }
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        } else {
            pendingPermission = request;
            requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
        }
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_CAMERA || pendingPermission == null) return;
        PermissionRequest request = pendingPermission;
        pendingPermission = null;
        if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        } else {
            request.deny();
        }
    }

    private WebResourceResponse loadAsset(Uri uri) {
        String path = uri.getPath();
        if (!HOST.equals(uri.getHost()) || path == null || !path.startsWith("/assets/") || path.contains("..")) {
            return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden",
                    new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
        }
        String assetPath = path.substring("/assets/".length());
        try {
            byte[] vaulted = com.inthesea.passaura.security.ProtectedAssets.read(this, assetPath);
            InputStream in = vaulted != null ? new ByteArrayInputStream(vaulted) : getAssets().open(assetPath);
            String n = assetPath.toLowerCase();
            String mime = "application/octet-stream";
            if (n.endsWith(".html")) mime = "text/html";
            else if (n.endsWith(".js")) mime = "application/javascript";
            else if (n.endsWith(".css")) mime = "text/css";
            else if (n.endsWith(".png")) mime = "image/png";
            boolean text = mime.startsWith("text/") || mime.contains("javascript");
            WebResourceResponse r = new WebResourceResponse(mime, text ? "UTF-8" : null, in);
            r.setResponseHeaders(com.inthesea.passaura.security.WebHeaders.secureLocal());
            return r;
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                    new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
        }
    }

    /** Redraws the code shown on screen (used when the hotspot becomes ready). */
    public static void update(final String newPayload, final String note) {
        final QrActivity a = current;
        if (a == null) return;
        a.runOnUiThread(new Runnable() {
            @Override public void run() {
                if (a.webView == null) return;
                a.payload = newPayload;
                a.webView.evaluateJavascript("window.__qrUpdate&&window.__qrUpdate("
                        + JSONObject.quote(newPayload) + "," + JSONObject.quote(note == null ? "" : note) + ")", null);
            }
        });
    }

    public static boolean hasCurrent() { return current != null; }

    /** Closes the QR screen (called when the other phone connected). */
    public static void finishCurrent() {
        final QrActivity a = current;
        if (a == null) return;
        a.runOnUiThread(new Runnable() { @Override public void run() { a.finish(); } });
    }

    @Override protected void onDestroy() {
        if (current == this) current = null;
        if (webView != null) {
            webView.removeJavascriptInterface("PassAuraQr");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    /** Only the bundled qr.html can reach this object. */
    public final class QrBridge {
        @JavascriptInterface public String getMode() { return mode; }
        @JavascriptInterface public String getKind() { return kind; }
        @JavascriptInterface public String getPayload() { return payload; }

        @JavascriptInterface public void onResult(final String text) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    Intent data = new Intent().putExtra(EXTRA_RESULT, text);
                    setResult(RESULT_OK, data);
                    finish();
                }
            });
        }

        @JavascriptInterface public void close() {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    setResult(RESULT_CANCELED);
                    finish();
                }
            });
        }
    }
}
