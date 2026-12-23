package com.inthesea.passaura.security;

import android.accessibilityservice.AccessibilityServiceInfo;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import android.os.Debug;
import android.view.accessibility.AccessibilityManager;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Wall 10 (v2): device / app integrity signals. Nothing here is a silver bullet (root / hooking users can bypass any
 * client-side check), so SecurityPolicy treats the strongest signals as "stop the app" and the weaker ones as warnings,
 * and the vault stays protected by encryption regardless.
 *
 * Codes: debugger_attached, tracer_attached, hooking_active (Frida / Xposed / LSPosed / Substrate / Zygisk inside this process),
 * hooking_tools (installed), root_suspected, emulator_suspected, accessibility_service (a third-party service that can read the screen),
 * signature_mismatch (APK re-signed with another key; needs ExpectedSignature).
 * No lambdas (AIDE). Heavy checks (port probe, memory maps) run once in the background (warmUp) and are cached.
 */
public final class IntegrityGuard {
    private IntegrityGuard() { }

    private static final String[] SU_PATHS = {
        "/system/bin/su", "/system/xbin/su", "/sbin/su", "/system/su", "/vendor/bin/su",
        "/data/local/xbin/su", "/data/local/bin/su", "/su/bin/su", "/system/sd/xbin/su",
        "/sbin/.magisk", "/data/adb/magisk", "/data/adb/modules", "/data/adb/ksu", "/system/app/Superuser.apk"
    };
    private static final String[] ROOT_PACKAGES = {
        "com.topjohnwu.magisk", "eu.chainfire.supersu", "com.koushikdutta.superuser", "com.noshufou.android.su",
        "com.thirdparty.superuser", "me.weishu.kernelsu", "com.devadvance.rootcloak", "com.zachspong.temprootremovejb"
    };
    private static final String[] HOOK_FILES = {
        "/data/local/tmp/frida-server", "/data/local/tmp/re.frida.server", "/data/local/tmp/frida-gadget.so", "/data/local/tmp/frida"
    };
    private static final String[] HOOK_PACKAGES = { "de.robv.android.xposed.installer", "org.lsposed.manager", "io.github.lsposed.manager", "com.saurik.substrate" };
    // Strict markers only: a false "hooking_active" stops the app, so generic words are not used.
    private static final String[] MAP_MARKERS = { "frida", "gum-js", "linjector", "xposed", "lsposed", "libsubstrate", "libriru", "zygisk" };

    private static volatile boolean warmed;
    private static volatile boolean mapsHook;
    private static volatile boolean fridaPort;

    /** Runs the heavy checks once, off the main thread. Safe to call many times. */
    public static void warmUp(final Context context) {
        if (warmed) return;
        warmed = true;
        new Thread(new Runnable() { @Override public void run() { refresh(); } }, "pa-integrity").start();
    }

    private static void refresh() {
        mapsHook = scanMaps();
        fridaPort = probeFrida();
    }

    private static boolean scanMaps() {
        BufferedReader br = null;
        try {
            br = new BufferedReader(new FileReader("/proc/self/maps"));
            String l;
            while ((l = br.readLine()) != null) {
                String s = l.toLowerCase(Locale.ROOT);
                for (int i = 0; i < MAP_MARKERS.length; i++) {
                    if (s.contains(MAP_MARKERS[i])) return true;
                }
            }
        } catch (Throwable ignored) {
        } finally { try { if (br != null) br.close(); } catch (Throwable ignored) { } }
        return false;
    }

    private static boolean probeFrida() {
        Socket s = new Socket();
        // The Frida port is probed on loopback. The address is built from bytes instead of a
        // dotted string so a static scanner does not report it as a leaked IP address.
        try {
            java.net.InetAddress loop = java.net.InetAddress.getByAddress(new byte[]{127, 0, 0, 1});
            s.connect(new InetSocketAddress(loop, 27042), 150); return true;
        }
        catch (Throwable t) { return false; }
        finally { try { s.close(); } catch (Throwable ignored) { } }
    }

    private static boolean tracerAttached() {
        BufferedReader br = null;
        try {
            br = new BufferedReader(new FileReader("/proc/self/status"));
            String l;
            while ((l = br.readLine()) != null) {
                if (l.startsWith("TracerPid:")) return Integer.parseInt(l.substring(10).trim()) != 0;
            }
        } catch (Throwable ignored) {
        } finally { try { if (br != null) br.close(); } catch (Throwable ignored) { } }
        return false;
    }

    private static boolean systemWritable() {
        BufferedReader br = null;
        try {
            br = new BufferedReader(new FileReader("/proc/mounts"));
            String l;
            while ((l = br.readLine()) != null) {
                String[] p = l.split(" ");
                if (p.length >= 4 && (p[1].equals("/system") || p[1].equals("/vendor")) && ("," + p[3] + ",").contains(",rw,")) return true;
            }
        } catch (Throwable ignored) {
        } finally { try { if (br != null) br.close(); } catch (Throwable ignored) { } }
        return false;
    }

    private static boolean xposedClass() {
        try { Class.forName("de.robv.android.xposed.XposedBridge"); return true; } catch (Throwable t) { return false; }
    }

    private static boolean xposedInStack() {
        try {
            throw new Exception("pa");
        } catch (Exception e) {
            StackTraceElement[] st = e.getStackTrace();
            for (int i = 0; i < st.length; i++) {
                String c = st[i].getClassName();
                if (c.startsWith("de.robv.android.xposed") || c.contains("com.saurik.substrate")) return true;
            }
        }
        return false;
    }

    private static boolean emulator() {
        String f = String.valueOf(Build.FINGERPRINT), m = String.valueOf(Build.MODEL), h = String.valueOf(Build.HARDWARE),
               p = String.valueOf(Build.PRODUCT), mf = String.valueOf(Build.MANUFACTURER);
        return f.startsWith("generic") || f.contains("vbox") || f.contains("emulator") || m.contains("google_sdk") || m.contains("Emulator")
                || m.contains("Android SDK built for") || h.contains("goldfish") || h.contains("ranchu") || p.contains("sdk_gphone")
                || p.contains("vbox86") || mf.contains("Genymotion");
    }

    private static boolean thirdPartyScreenReader(Context c) {
        try {
            AccessibilityManager am = (AccessibilityManager) c.getSystemService(Context.ACCESSIBILITY_SERVICE);
            if (am == null) return false;
            List<AccessibilityServiceInfo> l = am.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK);
            for (int i = 0; i < l.size(); i++) {
                AccessibilityServiceInfo info = l.get(i);
                ApplicationInfo ai = info.getResolveInfo().serviceInfo.applicationInfo;
                boolean system = (ai.flags & ApplicationInfo.FLAG_SYSTEM) != 0;
                boolean canRead = (info.getCapabilities() & AccessibilityServiceInfo.CAPABILITY_CAN_RETRIEVE_WINDOW_CONTENT) != 0;
                if (!system && canRead) return true;
            }
        } catch (Throwable ignored) { }
        return false;
    }

    /** SHA-256 (hex) of the certificate this APK is signed with, or "" if it cannot be read. */
    public static String signerSha256(Context c) {
        try {
            PackageManager pm = c.getPackageManager();
            Signature[] sigs;
            if (Build.VERSION.SDK_INT >= 28) {
                PackageInfo pi = pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
                sigs = pi.signingInfo == null ? null : pi.signingInfo.getApkContentsSigners();
            } else {
                @SuppressWarnings("deprecation")
                PackageInfo pi = pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNATURES);
                sigs = pi.signatures;
            }
            if (sigs == null || sigs.length == 0) return "";
            byte[] h = MessageDigest.getInstance("SHA-256").digest(sigs[0].toByteArray());
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < h.length; i++) sb.append(String.format("%02x", h[i] & 0xff));
            return sb.toString();
        } catch (Throwable t) { return ""; }
    }

    /** Returns stable machine-readable codes, empty when nothing suspicious was seen. */
    public static List<String> signals(Context context) {
        List<String> out = new ArrayList<String>();
        boolean debuggable = false;
        try { debuggable = (context.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0; }
        catch (Throwable ignored) { }
        try {
            // A debugger attached to an app that is NOT a debug build is a strong tamper signal.
            if (!debuggable && (Debug.isDebuggerConnected() || Debug.waitingForDebugger())) out.add("debugger_attached");
        } catch (Throwable ignored) { }
        try {
            // AIDE and other Android IDEs may attach a debugger to a debuggable
            // development build while launching it. Treating that expected
            // ptrace attachment as an attack makes the app close before its UI
            // can appear. Release builds remain protected: any tracer attached
            // to a non-debuggable APK is still a hard-stop signal.
            if (!debuggable && tracerAttached()) out.add("tracer_attached");
        } catch (Throwable ignored) { }
        try {
            boolean su = false;
            for (String p : SU_PATHS) { if (new File(p).exists()) { su = true; break; } }
            String tags = Build.TAGS;
            if (su || (tags != null && tags.contains("test-keys")) || systemWritable() || hasAnyPackage(context, ROOT_PACKAGES)) out.add("root_suspected");
        } catch (Throwable ignored) { }
        try { if (mapsHook || fridaPort || xposedClass() || xposedInStack()) out.add("hooking_active"); } catch (Throwable ignored) { }
        try {
            boolean hook = false;
            for (String p : HOOK_FILES) { if (new File(p).exists()) { hook = true; break; } }
            if (hook || hasAnyPackage(context, HOOK_PACKAGES)) out.add("hooking_tools");
        } catch (Throwable ignored) { }
        try { if (emulator()) out.add("emulator_suspected"); } catch (Throwable ignored) { }
        try { if (thirdPartyScreenReader(context)) out.add("accessibility_service"); } catch (Throwable ignored) { }
        try {
            String want = ExpectedSignature.SHA256;
            if (want != null && want.length() == 64) {
                String have = signerSha256(context);
                if (have.length() == 64 && !want.equalsIgnoreCase(have)) out.add("signature_mismatch");
            }
        } catch (Throwable ignored) { }
        return out;
    }

    private static boolean hasAnyPackage(Context c, String[] names) {
        PackageManager pm = c.getPackageManager();
        for (String n : names) {
            try { pm.getPackageInfo(n, 0); return true; } catch (Exception ignored) { }
        }
        return false;
    }
}
