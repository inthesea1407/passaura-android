package com.inthesea.passaura.security;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;

import java.io.ByteArrayOutputStream;
import java.io.FileNotFoundException;
import java.io.InputStream;
import java.security.MessageDigest;

/**
 * Android glue for {@link AssetVault}. Serves UI files from the encrypted pack (assets/pa.dat) and returns null
 * for anything that is not in it (models/, vendor/ or a build made with --keep-plain), so callers fall back to
 * the normal plain asset.
 */
public final class ProtectedAssets {
    private ProtectedAssets() { }

    private static AssetVault vault;
    private static boolean tried;
    private static boolean packPresent;
    private static int served;
    private static String certHex = "";

    public static synchronized byte[] read(Context context, String assetPath) {
        init(context);
        if (vault == null || assetPath == null) return null;
        try {
            byte[] b = vault.read(assetPath);
            if (b != null) served++;
            return b;
        } catch (Exception tamperedOrBroken) {
            return null;
        }
    }

    /** JSON for the UI: {"vault":bool,"packPresent":bool,"served":n,"certSha256":"..."} (cert only when signature-bound). */
    public static synchronized String statusJson(Context context) {
        init(context);
        return "{\"vault\":" + (vault != null) + ",\"packPresent\":" + packPresent + ",\"served\":" + served
                + ",\"certSha256\":\"" + (vault == null && ResKey.BOUND ? certHex : "") + "\"}";
    }

    private static void init(Context context) {
        if (tried) return;
        tried = true;
        InputStream in = null;
        try {
            in = context.getApplicationContext().getAssets().open("pa.dat");
            ByteArrayOutputStream out = new ByteArrayOutputStream(1 << 20);
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            packPresent = true;
            byte[] cert = null;
            if (ResKey.BOUND) {
                cert = signerDigest(context);
                certHex = hex(cert);
            }
            vault = AssetVault.open(out.toByteArray(), cert);
        } catch (FileNotFoundException noPack) {
            packPresent = false;
        } catch (Exception broken) {
            vault = null;
        } finally {
            try { if (in != null) in.close(); } catch (Exception ignored) { }
        }
    }

    @SuppressWarnings("deprecation")
    private static byte[] signerDigest(Context c) throws Exception {
        PackageManager pm = c.getPackageManager();
        byte[] cert;
        if (Build.VERSION.SDK_INT >= 28) {
            PackageInfo pi = pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
            Signature[] s = pi.signingInfo.getApkContentsSigners();
            cert = s[0].toByteArray();
        } else {
            PackageInfo pi = pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNATURES);
            cert = pi.signatures[0].toByteArray();
        }
        return MessageDigest.getInstance("SHA-256").digest(cert);
    }

    private static String hex(byte[] b) {
        StringBuilder sb = new StringBuilder();
        for (byte x : b) sb.append(String.format("%02x", x & 0xff));
        return sb.toString();
    }
}
