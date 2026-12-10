package com.inthesea.passaura;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.content.pm.ActivityInfo;
import android.content.pm.Signature;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.security.MessageDigest;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.io.ByteArrayInputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Offline static analysis of the apps installed on this phone. Nothing is uploaded and no app is opened or run.
 *   1. Declared permissions (what Android parsed from each app's AndroidManifest.xml) + risky component declarations
 *   2. Signing certificate: debug-key detection, first-seen pinning (flags a changed signer), optional known-good table
 *   3. SHA-256 of the base APK compared with a local malware hash list
 *   4. Heuristic score from permission combinations that real banking trojans / stalkerware use
 * Call from a background thread.
 */
public final class AppAnalyzer {
    private AppAnalyzer() { }

    private static final Set<String> STORES = new HashSet<String>(Arrays.asList(
        "com.android.vending", "com.sec.android.app.samsungapps", "com.huawei.appmarket", "com.amazon.venezia",
        "com.xiaomi.mipicks", "com.heytap.market", "com.oppo.market", "com.bbk.appstore", "com.google.android.packageinstaller.none"));

    // brand keyword -> official package prefixes; a different package that uses the brand name is a likely fake
    private static final String[][] BRANDS = {
        {"whatsapp", "com.whatsapp"}, {"facebook", "com.facebook"}, {"instagram", "com.instagram"}, {"telegram", "org.telegram"},
        {"tiktok", "com.zhiliaoapp,com.ss.android"}, {"youtube", "com.google.android.youtube"}, {"paypal", "com.paypal"},
        {"snapchat", "com.snapchat"}, {"netflix", "com.netflix"}, {"vodafone", "com.vodafone,com.emeint"}, {"instapay", "com.egyptianbanks"},
        {"fawry", "com.fawry,com.myfawry"}, {"binance", "com.binance"}, {"metamask", "io.metamask"}
    };

    private static void reason(JSONArray a, String code, int w, String detail) {
        try { JSONObject o = new JSONObject(); o.put("code", code); o.put("w", w); o.put("detail", detail == null ? "" : detail); a.put(o); } catch (Exception ignored) { }
    }

    private static String hex(byte[] b) {
        StringBuilder s = new StringBuilder();
        for (byte x : b) s.append(String.format("%02x", x));
        return s.toString();
    }

    private static Set<String> loadLines(Context c, String assetName, File extra) {
        HashSet<String> out = new HashSet<String>();
        InputStream in = null;
        try {
            in = c.getAssets().open(assetName);
            readLines(in, out);
        } catch (Exception ignored) { } finally { try { if (in != null) in.close(); } catch (Exception ignored) { } }
        try {
            if (extra != null && extra.isFile()) { in = new FileInputStream(extra); readLines(in, out); in.close(); }
        } catch (Exception ignored) { }
        return out;
    }

    private static void readLines(InputStream in, Set<String> out) throws Exception {
        BufferedReader r = new BufferedReader(new InputStreamReader(in, "UTF-8"));
        String line;
        while ((line = r.readLine()) != null) {
            int h = line.indexOf('#'); if (h >= 0) line = line.substring(0, h);
            line = line.trim().toLowerCase(Locale.ROOT);
            if (line.length() >= 32) out.add(line.split("\\s+")[0]);
        }
    }

    private static Map<String, Set<String>> loadKnownCerts(Context c) {
        HashMap<String, Set<String>> m = new HashMap<String, Set<String>>();
        InputStream in = null;
        try {
            in = c.getAssets().open("known-certs.json");
            java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
            byte[] b = new byte[4096]; int n;
            while ((n = in.read(b)) != -1) bo.write(b, 0, n);
            JSONObject o = new JSONObject(new String(bo.toByteArray(), "UTF-8"));
            java.util.Iterator<String> it = o.keys();
            while (it.hasNext()) {
                String pkg = it.next(); JSONArray arr = o.optJSONArray(pkg); if (arr == null) continue;
                HashSet<String> s = new HashSet<String>();
                for (int i = 0; i < arr.length(); i++) s.add(arr.optString(i).replace(":", "").toLowerCase(Locale.ROOT));
                m.put(pkg, s);
            }
        } catch (Exception ignored) { } finally { try { if (in != null) in.close(); } catch (Exception ignored) { } }
        return m;
    }

    private static String sha256File(File f) {
        InputStream in = null;
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            in = new FileInputStream(f);
            byte[] b = new byte[65536]; int n;
            while ((n = in.read(b)) != -1) md.update(b, 0, n);
            return hex(md.digest());
        } catch (Exception e) { return null; } finally { try { if (in != null) in.close(); } catch (Exception ignored) { } }
    }

    @SuppressWarnings("deprecation")
    private static Signature[] signers(PackageInfo pi) {
        if (Build.VERSION.SDK_INT >= 28 && pi.signingInfo != null) {
            return pi.signingInfo.hasMultipleSigners() ? pi.signingInfo.getApkContentsSigners() : pi.signingInfo.getSigningCertificateHistory();
        }
        return pi.signatures;
    }

    @SuppressWarnings("deprecation")
    public static JSONObject scan(Context ctx, boolean hashApks) {
        Context app = ctx.getApplicationContext();
        PackageManager pm = app.getPackageManager();
        JSONObject out = new JSONObject();
        JSONArray apps = new JSONArray();
        int scanned = 0, system = 0, hashed = 0, high = 0, medium = 0, attention = 0;
        try {
            int flags = PackageManager.GET_PERMISSIONS | PackageManager.GET_SERVICES | PackageManager.GET_RECEIVERS
                    | (Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES);
            List<PackageInfo> all = pm.getInstalledPackages(flags);
            Set<String> bad = hashApks ? loadLines(app, "malware-hashes.txt", new File(app.getFilesDir(), "malware-hashes.txt")) : new HashSet<String>();
            Map<String, Set<String>> known = loadKnownCerts(app);
            SharedPreferences pins = app.getSharedPreferences("pa_app_certs", Context.MODE_PRIVATE);
            SharedPreferences.Editor pinEdit = pins.edit();
            List<JSONObject> rows = new ArrayList<JSONObject>();
            for (PackageInfo pi : all) {
                if (pi.packageName == null || pi.packageName.startsWith("com.inthesea.passaura")) continue;
                ApplicationInfo ai = pi.applicationInfo;
                if (ai == null) continue;
                boolean isSystem = (ai.flags & (ApplicationInfo.FLAG_SYSTEM | ApplicationInfo.FLAG_UPDATED_SYSTEM_APP)) != 0;
                if (isSystem) { system++; continue; }
                scanned++;
                JSONArray rs = new JSONArray();
                int score = 0;
                String label = String.valueOf(pm.getApplicationLabel(ai));
                String lowLabel = label.toLowerCase(Locale.ROOT), pkg = pi.packageName;

                // ---- permissions actually requested / granted
                Set<String> req = new HashSet<String>(), granted = new HashSet<String>();
                if (pi.requestedPermissions != null) {
                    for (int i = 0; i < pi.requestedPermissions.length; i++) {
                        String p = pi.requestedPermissions[i].replace("android.permission.", "");
                        req.add(p);
                        if (pi.requestedPermissionsFlags != null && (pi.requestedPermissionsFlags[i] & PackageInfo.REQUESTED_PERMISSION_GRANTED) != 0) granted.add(p);
                    }
                }
                int dangerous = 0;
                String[][] P = {{"READ_SMS", "sms", "25"}, {"RECEIVE_SMS", "sms", "20"}, {"SEND_SMS", "sms_send", "15"}, {"READ_CALL_LOG", "calllog", "15"},
                        {"READ_CONTACTS", "contacts", "8"}, {"RECORD_AUDIO", "mic", "8"}, {"CAMERA", "camera", "5"}, {"ACCESS_FINE_LOCATION", "loc", "6"},
                        {"ACCESS_BACKGROUND_LOCATION", "bgloc", "10"}, {"READ_PHONE_STATE", "phone", "4"}, {"SYSTEM_ALERT_WINDOW", "overlay", "10"},
                        {"REQUEST_INSTALL_PACKAGES", "installer", "12"}, {"MANAGE_EXTERNAL_STORAGE", "allfiles", "8"}, {"BIND_DEVICE_ADMIN", "devadmin", "20"}};
                boolean smsDone = false;
                for (String[] p : P) {
                    if (!req.contains(p[0])) continue;
                    dangerous++;
                    if (p[1].equals("sms")) { if (smsDone) continue; smsDone = true; }
                    int w = Integer.parseInt(p[2]);
                    boolean g = granted.contains(p[0]);
                    reason(rs, "perm_" + p[1], g ? w : w / 2, g ? "granted" : "requested");
                    score += g ? w : w / 2;
                }
                // ---- risky components (Android already parsed them from the manifest)
                boolean accessibility = false, notifListener = false;
                if (pi.services != null) {
                    for (ServiceInfo s : pi.services) {
                        if ("android.permission.BIND_ACCESSIBILITY_SERVICE".equals(s.permission)) accessibility = true;
                        if ("android.permission.BIND_NOTIFICATION_LISTENER_SERVICE".equals(s.permission)) notifListener = true;
                    }
                }
                if (accessibility) { reason(rs, "accessibility", 25, ""); score += 25; }
                if (notifListener) { reason(rs, "notiflistener", 15, ""); score += 15; }

                // ---- install source
                String installer = null;
                try {
                    installer = Build.VERSION.SDK_INT >= 30 ? pm.getInstallSourceInfo(pkg).getInstallingPackageName() : pm.getInstallerPackageName(pkg);
                } catch (Exception ignored) { }
                boolean sideloaded = installer == null || !STORES.contains(installer);
                if (sideloaded) { reason(rs, "sideloaded", 10, installer == null ? "" : installer); score += 10; }
                if (accessibility && req.contains("SYSTEM_ALERT_WINDOW") && sideloaded) { reason(rs, "trojan_pattern", 20, ""); score += 20; }

                // ---- hidden app: dangerous permissions but no launcher icon
                if (dangerous >= 2 && pm.getLaunchIntentForPackage(pkg) == null) { reason(rs, "no_launcher", 15, ""); score += 15; }
                if (ai.targetSdkVersion < 23 && dangerous >= 1) { reason(rs, "old_target", 8, String.valueOf(ai.targetSdkVersion)); score += 8; }
                if (Build.VERSION.SDK_INT >= 26) {
                    int cat = ai.category;
                    boolean mismatch = (cat == ApplicationInfo.CATEGORY_GAME || cat == ApplicationInfo.CATEGORY_AUDIO || cat == ApplicationInfo.CATEGORY_VIDEO
                            || cat == ApplicationInfo.CATEGORY_IMAGE || cat == ApplicationInfo.CATEGORY_NEWS);
                    if (mismatch && (req.contains("READ_SMS") || req.contains("READ_CALL_LOG") || accessibility)) { reason(rs, "category_mismatch", 12, ""); score += 12; }
                }

                // ---- brand impersonation
                for (String[] b : BRANDS) {
                    if (lowLabel.contains(b[0]) || pkg.toLowerCase(Locale.ROOT).contains(b[0])) {
                        boolean official = false;
                        for (String pre : b[1].split(",")) if (pkg.startsWith(pre)) official = true;
                        if (!official) { reason(rs, "impersonation", 35, b[0]); score += 35; break; }
                    }
                }

                // ---- signature checks
                String certHex = "";
                try {
                    Signature[] sigs = signers(pi);
                    if (sigs != null && sigs.length > 0) {
                        List<String> hashes = new ArrayList<String>();
                        for (Signature sg : sigs) {
                            byte[] raw = sg.toByteArray();
                            hashes.add(hex(MessageDigest.getInstance("SHA-256").digest(raw)));
                        }
                        certHex = hashes.get(0);
                        try {
                            X509Certificate x = (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(sigs[0].toByteArray()));
                            String subj = x.getSubjectDN().getName();
                            if (subj != null && subj.contains("Android Debug")) { reason(rs, "debug_cert", 25, ""); score += 25; }
                            if (x.getNotAfter().getTime() < System.currentTimeMillis() - 86400000L * 3650L) { reason(rs, "cert_expired", 5, ""); score += 5; }
                        } catch (Exception ignored) { }
                        Set<String> ok = known.get(pkg);
                        if (ok != null && !ok.isEmpty()) {
                            boolean match = false; for (String h : hashes) if (ok.contains(h)) match = true;
                            if (!match) { reason(rs, "cert_mismatch", 50, ""); score += 50; } else { reason(rs, "cert_verified", -15, ""); score -= 15; }
                        }
                        String pinned = pins.getString(pkg, null);
                        if (pinned == null) pinEdit.putString(pkg, certHex);
                        else if (!pinned.equals(certHex)) { reason(rs, "cert_changed", 40, ""); score += 40; }
                    } else { reason(rs, "unsigned", 30, ""); score += 30; }
                } catch (Exception ignored) { }

                // ---- known-malware hash list
                String apkHash = null;
                if (hashApks && ai.sourceDir != null) {
                    apkHash = sha256File(new File(ai.sourceDir));
                    if (apkHash != null) { hashed++; if (bad.contains(apkHash)) { reason(rs, "known_malware", 100, apkHash); score = 100; } }
                }

                score = Math.max(0, Math.min(100, score));
                if (score < 20) continue;
                String level = score >= 70 ? "high" : (score >= 40 ? "medium" : "attention");
                if (level.equals("high")) high++; else if (level.equals("medium")) medium++; else attention++;
                JSONObject o = new JSONObject();
                o.put("pkg", pkg); o.put("label", label); o.put("score", score); o.put("level", level);
                o.put("installer", installer == null ? "" : installer); o.put("sideloaded", sideloaded);
                o.put("cert", certHex); o.put("reasons", rs);
                rows.add(o);
            }
            pinEdit.apply();
            Collections.sort(rows, new Comparator<JSONObject>() {
                @Override public int compare(JSONObject a, JSONObject b) { return b.optInt("score") - a.optInt("score"); }
            });
            for (int i = 0; i < rows.size() && i < 60; i++) apps.put(rows.get(i));
            out.put("dbSize", bad.size());
            out.put("knownCerts", known.size());
        } catch (Exception e) {
            try { out.put("error", e.getClass().getSimpleName()); } catch (Exception ignored) { }
        }
        try {
            out.put("scanned", scanned); out.put("system", system); out.put("hashed", hashed);
            out.put("high", high); out.put("medium", medium); out.put("attention", attention); out.put("apps", apps);
        } catch (Exception ignored) { }
        return out;
    }

    /** Forget the first-seen signer of every app (use after you knowingly changed an app's source). */
    public static void resetPins(Context ctx) {
        ctx.getApplicationContext().getSharedPreferences("pa_app_certs", Context.MODE_PRIVATE).edit().clear().apply();
    }
}
