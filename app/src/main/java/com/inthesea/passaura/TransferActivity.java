package com.inthesea.passaura;

import android.Manifest;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.IntentFilter;
import android.content.pm.PackageInstaller;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.provider.Settings;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.RouteInfo;
import android.net.Uri;
import android.net.wifi.SoftApConfiguration;
import android.net.wifi.WifiConfiguration;
import android.net.wifi.WifiManager;
import android.net.wifi.WifiNetworkSpecifier;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import javax.net.SocketFactory;

/**
 * PassAura Transfer — direct phone-to-phone file/APK transfer, no internet needed.
 *
 * How it connects (designed to need as little from the user as possible):
 *  1. The receiving phone opens a TCP server and shows ONE QR code.
 *  2. The QR carries a one-time encryption key, the port, the phone's local IP addresses and,
 *     when possible, the name/password of a private local hotspot the phone creates by itself.
 *  3. The sending phone picks files, scans the QR and connects:
 *       - first directly over the same Wi-Fi / hotspot (fast, works on every Android version);
 *       - otherwise by joining the receiver's private hotspot with one tap on the system prompt.
 *  All data is AES-256-GCM encrypted with the key from the QR. Clean implementation; no third-party code.
 */
public final class TransferActivity extends Activity {
    private static final int PORT = 38971;
    private static final int REQ_FILES = 7301;
    private static final int REQ_PERMS = 7302;
    private static final int REQ_QR_SCAN = 7303;
    private static final int REQ_UNKNOWN_SOURCES = 7304;
    /** Set by the web layer (after biometric / master-password confirmation) to send a passwords file. */
    public static final String EXTRA_PASSWORD_FILE = "pw_file";
    public static final String EXTRA_PASSWORD_NAME = "pw_name";
    public static final String EXTRA_PASSWORD_ENCRYPTED = "pw_encrypted";
    private static final String ACTION_INSTALL_RESULT = "com.inthesea.passaura.TRANSFER_INSTALL_RESULT";
    private static final int CHUNK_SIZE = 65536;
    private static final int MAGIC = 0x50415552;
    private static final int PROTOCOL_VERSION = 4;
    private static final int TYPE_HELLO = 1;
    private static final int TYPE_FILES = 2;
    private static final long MAX_FILE_SIZE = 8L * 1024 * 1024 * 1024;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private TextView status;

    // ---- receiver state ----
    private volatile boolean stopServer = false;
    private ServerSocket serverSocket;
    private int serverPort = PORT;
    private String sessionKey;
    private boolean receiving = false;
    private String lastPayload;
    private WifiManager.LocalOnlyHotspotReservation hotspot;
    private String hotspotSsid = "";
    private String hotspotPass = "";
    private String hotspotSec = "2";

    // ---- sender state ----
    private final List<SendItem> pending = new ArrayList<SendItem>();
    private volatile boolean busy = false;
    private ConnectivityManager.NetworkCallback netCallback;
    // ---- room (after the two phones are connected) ----
    private boolean inRoom = false;
    private String peerName = "";
    private String peerHost = "";
    private int peerPort = 0;
    private SocketFactory peerFactory;
    private final StringBuilder roomLog = new StringBuilder();
    private TextView roomLogView;

    // ---- passwords transfer (started from the web layer after authentication) ----
    private boolean autoSendPasswords = false;

    // ---- installing received APKs ----
    private final ArrayList<File> installQueue = new ArrayList<File>();
    private final ArrayList<String> installNames = new ArrayList<String>();
    private boolean installBusy = false;
    private File currentInstall;
    private String currentInstallName = "";
    private BroadcastReceiver installReceiver;

    // ---- permissions ----
    private Runnable afterPermissions;
    private boolean permissionsAsked = false;

    private static final class SendItem {
        String name;
        long size;
        Uri uri;
        File file;
        boolean temp;
    }

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().setStatusBarColor(0xFF081A40);
        getWindow().setNavigationBarColor(0xFF1B4FB0);
        buildUi();
        setStatus("اختر «استقبال» على الهاتف الأول، و«إرسال» على الهاتف الثاني ثم امسح الكود. بدون إنترنت وبدون إعدادات.");
        handlePasswordIntent(getIntent());
    }

    /** The web layer authenticates the user first (biometric / device lock / master password), then starts us with the file. */
    private void handlePasswordIntent(Intent in) {
        if (in == null) return;
        String path = in.getStringExtra(EXTRA_PASSWORD_FILE);
        if (path == null) return;
        try {
            File f = new File(path);
            String cache = getCacheDir().getCanonicalPath() + File.separator;
            if (!f.isFile() || !f.getCanonicalPath().startsWith(cache)) return;
            // Passwords must never end up in screenshots or the recents screen.
            getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
            SendItem it = new SendItem();
            it.name = safeName(in.getStringExtra(EXTRA_PASSWORD_NAME));
            it.file = f;
            it.size = f.length();
            it.temp = true;
            pending.add(it);
            autoSendPasswords = true;
            boolean enc = in.getBooleanExtra(EXTRA_PASSWORD_ENCRYPTED, false);
            setStatus((enc ? "ملف كلمات المرور المشفّر جاهز للإرسال." : "ملف كلمات المرور غير مشفّر.")
                    + "\nعلى الهاتف الآخر افتح PassAura Transfer واختر «استقبال»، ثم امسح الكود هنا.");
            startSend();
        } catch (Exception e) {
            setStatus("تعذر تجهيز ملف كلمات المرور: " + safeMessage(e));
        }
    }

    // ===================================================================== UI

    private void buildUi() {
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setVerticalScrollBarEnabled(false);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(20), dp(22), dp(20), dp(24));
        scroll.addView(root);

        TextView title = new TextView(this);
        title.setText("PassAura Transfer");
        title.setTextSize(26);
        title.setTextColor(0xFFFFFFFF);
        title.setShadowLayer(dp(6), 0, dp(2), 0x66000000);
        title.setGravity(Gravity.CENTER);
        title.setPadding(0, dp(8), 0, dp(4));
        root.addView(title);

        TextView subtitle = new TextView(this);
        subtitle.setText("نقل الملفات والتطبيقات وكلمات المرور مباشرة بين هاتفين");
        subtitle.setTextSize(14);
        subtitle.setTextColor(0xCCFFFFFF);
        subtitle.setGravity(Gravity.CENTER);
        subtitle.setPadding(0, 0, 0, dp(16));
        root.addView(subtitle);

        status = new TextView(this);
        status.setTextSize(15);
        status.setTextColor(0xFFFFFFFF);
        status.setLineSpacing(0, 1.15f);
        status.setPadding(dp(16), dp(16), dp(16), dp(16));
        glass(status, 0, 24);
        root.addView(status, new LinearLayout.LayoutParams(-1, -2));

        addButton(root, "إرسال", 0xFF2F6BFF, new View.OnClickListener() {
            @Override public void onClick(View v) { startSend(); }
        });
        addButton(root, "استقبال", 0xFF18C48A, new View.OnClickListener() {
            @Override public void onClick(View v) { startReceive(); }
        });
        addButton(root, "ℹ️   كيف يعمل؟", 0xFFB8C7E6, new View.OnClickListener() {
            @Override public void onClick(View v) { showHelp(); }
        });
        addButton(root, "إغلاق", 0xFFB8C7E6, new View.OnClickListener() {
            @Override public void onClick(View v) { finish(); }
        });
        setContentView(glassRoot(scroll));
    }

    private Button addButton(LinearLayout root, String text, int color, View.OnClickListener l) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setTextSize(18);
        b.setTextColor(0xFFFFFFFF);
        b.setShadowLayer(dp(3), 0, dp(1), 0x55000000);
        b.setStateListAnimator(null);
        glassButton(b, color);
        b.setOnClickListener(l);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, dp(64));
        p.topMargin = dp(12);
        root.addView(b, p);
        return b;
    }

    // ------------------------------------------------------------ glass look
    // Frosted "liquid glass" built from translucent gradients, a bright rim and soft blurred colour orbs.

    private GradientDrawable glassShape(int base, int topAlpha, int bottomAlpha, int radiusDp) {
        GradientDrawable d = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{(topAlpha << 24) | (base & 0xFFFFFF), (bottomAlpha << 24) | (base & 0xFFFFFF)});
        d.setCornerRadius(dp(radiusDp));
        d.setStroke(dp(1), 0x88FFFFFF);
        return d;
    }

    /** Frosted panel. tint 0 = clear white glass, otherwise a tinted glass. */
    private void glass(View v, int tint, int radiusDp) {
        int base = tint == 0 ? 0xFFFFFF : tint;
        v.setBackground(glassShape(base, tint == 0 ? 0x4D : 0x80, tint == 0 ? 0x1F : 0x4D, radiusDp));
    }

    private void glassButton(View v, int tint) {
        StateListDrawable sl = new StateListDrawable();
        sl.addState(new int[]{android.R.attr.state_pressed}, glassShape(tint, 0xCC, 0x99, 22));
        sl.addState(new int[]{}, glassShape(tint, 0x99, 0x55, 22));
        v.setBackground(sl);
    }

    private View glassRoot(View content) {
        FrameLayout f = new FrameLayout(this);
        f.setBackground(new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{0xFF081A40, 0xFF1B4FB0, 0xFF2A8FC4}));
        addOrb(f, 0xFF7AD7FF, dp(320), Gravity.TOP | Gravity.LEFT, -dp(100), -dp(70));
        addOrb(f, 0xFFB38CFF, dp(280), Gravity.BOTTOM | Gravity.RIGHT, dp(80), dp(70));
        addOrb(f, 0xFF4DE0C0, dp(220), Gravity.CENTER_VERTICAL | Gravity.RIGHT, dp(70), -dp(40));
        f.addView(content, new FrameLayout.LayoutParams(-1, -1));
        return f;
    }

    private void addOrb(FrameLayout f, int color, int size, int gravity, int tx, int ty) {
        View v = new View(this);
        GradientDrawable d = new GradientDrawable();
        d.setShape(GradientDrawable.OVAL);
        d.setGradientType(GradientDrawable.RADIAL_GRADIENT);
        d.setGradientRadius(size / 2f);
        d.setColors(new int[]{(0x99 << 24) | (color & 0xFFFFFF), color & 0xFFFFFF});
        v.setBackground(d);
        v.setLayoutParams(new FrameLayout.LayoutParams(size, size, gravity));
        v.setTranslationX(tx);
        v.setTranslationY(ty);
        if (Build.VERSION.SDK_INT >= 31) blurView(v);
        f.addView(v);
    }

    @android.annotation.TargetApi(31)
    private void blurView(View v) {
        try {
            v.setRenderEffect(android.graphics.RenderEffect.createBlurEffect(
                    dp(36), dp(36), android.graphics.Shader.TileMode.CLAMP));
        } catch (Throwable ignored) { }
    }

    private int dp(int n) { return (int) (n * getResources().getDisplayMetrics().density + 0.5f); }

    private void setStatus(final String text) {
        runOnUiThread(new Runnable() {
            @Override public void run() { if (status != null) status.setText(text); }
        });
    }

    private void toast(final String m) {
        runOnUiThread(new Runnable() {
            @Override public void run() { Toast.makeText(TransferActivity.this, m, Toast.LENGTH_LONG).show(); }
        });
    }

    private void showHelp() {
        new AlertDialog.Builder(this).setTitle("طريقة النقل")
                .setMessage("1) على الهاتف الأول اضغط «استقبال» فيظهر كود QR.\n"
                        + "2) على الهاتف الثاني اضغط «إرسال» ووجّه الكاميرا إلى الكود.\n"
                        + "3) يتصل الهاتفان تلقائيًا ويدخلان «غرفة» واحدة: من أي هاتف اضغط «إرسال» لإرسال ملفات أو تطبيقات للآخر، وما يصلك يُحفظ تلقائيًا في التنزيلات.\n\n"
                        + "• لو الهاتفان على نفس الواي فاي يتصلان مباشرة.\n"
                        + "• لو لا توجد شبكة، ينشئ المستقبِل نقطة اتصال خاصة، وعلى الآخر الموافقة على نافذة الاتصال التي تظهر (Android 10 أو أحدث).\n"
                        + "• عند وصول ملف APK يظهر لك سؤال لتثبيته مباشرة (يلزم السماح لـ PassAura بتثبيت التطبيقات مرة واحدة).\n"
                        + "• لنقل كلمات المرور: من PassAura اضغط «إرسال كلمات المرور» في بطاقة النقل. يُطلب أولًا التحقق بالبصمة/قفل الجهاز أو بكلمة مرور PassAura، وتستطيع اختيار ملف مشفّر أو غير مشفّر.\n"
                        + "• كل البيانات مشفّرة بمفتاح لمرة واحدة داخل الكود. لا تصوّر الكود ولا ترسله لأحد.")
                .setPositiveButton("حسنًا", null).show();
    }

    // ============================================================ permissions

    private boolean hasHotspotPermission() {
        if (Build.VERSION.SDK_INT >= 33) {
            return checkSelfPermission(Manifest.permission.NEARBY_WIFI_DEVICES) == PackageManager.PERMISSION_GRANTED;
        }
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    /** Asks once for the permission the private hotspot needs, then runs the action either way. */
    private void withHotspotPermission(Runnable action) {
        if (hasHotspotPermission() || permissionsAsked) { action.run(); return; }
        permissionsAsked = true;
        afterPermissions = action;
        String perm = Build.VERSION.SDK_INT >= 33 ? Manifest.permission.NEARBY_WIFI_DEVICES : Manifest.permission.ACCESS_FINE_LOCATION;
        requestPermissions(new String[]{perm}, REQ_PERMS);
    }

    @Override public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code != REQ_PERMS) return;
        Runnable r = afterPermissions;
        afterPermissions = null;
        if (r != null) r.run();
    }

    // ================================================================ RECEIVE

    private void startReceive() {
        if (busy) { toast("هناك عملية إرسال جارية."); return; }
        if (receiving && lastPayload != null) { reopenQr(); return; }
        withHotspotPermission(new Runnable() {
            @Override public void run() { beginReceive(); }
        });
    }

    private void beginReceive() {
        receiving = true;
        byte[] rnd = new byte[16];
        new SecureRandom().nextBytes(rnd);
        sessionKey = Base64.encodeToString(rnd, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
        setStatus("جارٍ تجهيز الاستقبال…");
        Thread t = new Thread(new Runnable() {
            @Override public void run() {
                try {
                    openServer();
                } catch (Exception e) {
                    receiving = false;
                    setStatus("تعذر بدء الاستقبال: " + safeMessage(e));
                    return;
                }
                final List<String> ips = localIps();
                runOnUiThread(new Runnable() {
                    @Override public void run() { onServerReady(ips); }
                });
            }
        }, "PassAura-Transfer-Init");
        t.setDaemon(true);
        t.start();
    }

    private void openServer() throws IOException {
        stopServer = false;
        ServerSocket ss;
        try {
            ss = new ServerSocket(PORT);
        } catch (IOException busyPort) {
            ss = new ServerSocket(0);
        }
        serverSocket = ss;
        serverPort = ss.getLocalPort();
        final ServerSocket server = ss;
        Thread acceptor = new Thread(new Runnable() {
            @Override public void run() {
                try {
                    while (!stopServer) {
                        Socket s = server.accept();
                        receiveConnection(s);
                    }
                } catch (Exception e) {
                    if (!stopServer) setStatus("توقف الاستقبال: " + safeMessage(e));
                }
            }
        }, "PassAura-Transfer-Accept");
        acceptor.setDaemon(true);
        acceptor.start();
    }

    private void onServerReady(List<String> ips) {
        boolean haveNetwork = !ips.isEmpty();
        if (haveNetwork) {
            showReceiveQr(ips, false, "جاهز للمسح");
            setStatus("وجّه كاميرا الهاتف المرسِل إلى الكود. جارٍ تجهيز نقطة اتصال خاصة للهواتف غير المتصلة بنفس الشبكة…");
        } else {
            setStatus("لا توجد شبكة واي فاي، جارٍ إنشاء نقطة اتصال خاصة بين الهاتفين…");
        }
        startHotspot(haveNetwork);
    }

    private String buildPayload(List<String> ips, boolean withHotspot) {
        StringBuilder ipList = new StringBuilder();
        for (int i = 0; i < ips.size(); i++) {
            if (i > 0) ipList.append(',');
            ipList.append(ips.get(i));
        }
        boolean hs = withHotspot && hotspotSsid.length() > 0 && hotspotPass.length() > 0
                && hotspotSsid.indexOf('\n') < 0 && hotspotPass.indexOf('\n') < 0;
        return "PAQ2\n" + sessionKey + "\n" + serverPort + "\n" + ipList + "\n"
                + (hs ? hotspotSsid : "") + "\n" + (hs ? hotspotPass : "") + "\n" + (hs ? hotspotSec : "");
    }

    private void showReceiveQr(List<String> ips, boolean withHotspot, String note) {
        String payload = buildPayload(ips, withHotspot);
        lastPayload = payload;
        if (QrActivity.hasCurrent()) {
            QrActivity.update(payload, note);
        } else {
            Intent i = new Intent(this, QrActivity.class);
            i.putExtra(QrActivity.EXTRA_MODE, "show");
            i.putExtra(QrActivity.EXTRA_PAYLOAD, payload);
            startActivity(i);
        }
    }

    private void reopenQr() {
        if (lastPayload == null) return;
        Intent i = new Intent(this, QrActivity.class);
        i.putExtra(QrActivity.EXTRA_MODE, "show");
        i.putExtra(QrActivity.EXTRA_PAYLOAD, lastPayload);
        startActivity(i);
    }

    private void startHotspot(final boolean haveNetwork) {
        if (Build.VERSION.SDK_INT < 26) {
            if (!haveNetwork) setStatus("لا توجد شبكة. وصّل الهاتفين بنفس الواي فاي أو شغّل الهوت سبوت يدويًا على أحدهما.");
            return;
        }
        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            wm.startLocalOnlyHotspot(new WifiManager.LocalOnlyHotspotCallback() {
                @Override public void onStarted(WifiManager.LocalOnlyHotspotReservation reservation) {
                    hotspot = reservation;
                    readHotspot(reservation);
                    List<String> ips = localIps();
                    if (!ips.isEmpty()) showReceiveQr(ips, true, "جاهز يعمل حتى بدون شبكة");
                    setStatus("الكود جاهز. وجّه كاميرا الهاتف الآخر إليه.");
                }
                @Override public void onStopped() { }
                @Override public void onFailed(int reason) {
                    hotspot = null;
                    if (!haveNetwork) {
                        setStatus("تعذر إنشاء نقطة الاتصال الخاصة (" + hotspotReason(reason) + "). "
                                + "وصّل الهاتفين بنفس الواي فاي، أو شغّل الهوت سبوت يدويًا على هذا الهاتف ثم اضغط «استقبال» مرة أخرى.");
                    }
                }
            }, ui);
        } catch (Exception e) {
            if (!haveNetwork) {
                setStatus("تعذر إنشاء نقطة الاتصال: " + safeMessage(e)
                        + ". فعّل الموقع (GPS) وامنح الصلاحية، أو وصّل الهاتفين بنفس الواي فاي.");
            }
        }
    }

    private String hotspotReason(int reason) {
        if (reason == WifiManager.LocalOnlyHotspotCallback.ERROR_INCOMPATIBLE_MODE) return "وضع الهوت سبوت أو الواي فاي غير متوافق، أوقف الهوت سبوت أولًا";
        if (reason == WifiManager.LocalOnlyHotspotCallback.ERROR_TETHERING_DISALLOWED) return "الجهاز لا يسمح بالهوت سبوت";
        if (reason == WifiManager.LocalOnlyHotspotCallback.ERROR_NO_CHANNEL) return "لا توجد قناة متاحة";
        return "خطأ عام، تأكد من تفعيل الموقع";
    }

    @SuppressWarnings("deprecation")
    private void readHotspot(WifiManager.LocalOnlyHotspotReservation r) {
        try {
            if (Build.VERSION.SDK_INT >= 30) {
                SoftApConfiguration c = r.getSoftApConfiguration();
                String ssid = c.getSsid();
                String pass = c.getPassphrase();
                hotspotSsid = ssid == null ? "" : stripQuotes(ssid);
                hotspotPass = pass == null ? "" : pass;
                hotspotSec = c.getSecurityType() == SoftApConfiguration.SECURITY_TYPE_WPA3_SAE ? "3" : "2";
            } else {
                WifiConfiguration c = r.getWifiConfiguration();
                hotspotSsid = c.SSID == null ? "" : stripQuotes(c.SSID);
                hotspotPass = c.preSharedKey == null ? "" : stripQuotes(c.preSharedKey);
                hotspotSec = "2";
            }
        } catch (Exception e) {
            hotspotSsid = "";
            hotspotPass = "";
        }
    }

    private static String stripQuotes(String s) {
        if (s.length() >= 2 && s.charAt(0) == '"' && s.charAt(s.length() - 1) == '"') return s.substring(1, s.length() - 1);
        return s;
    }

    /** IPv4 addresses other phones on the same Wi-Fi / hotspot can reach. */
    private List<String> localIps() {
        ArrayList<String> out = new ArrayList<String>();
        try {
            Enumeration<NetworkInterface> en = NetworkInterface.getNetworkInterfaces();
            while (en != null && en.hasMoreElements()) {
                NetworkInterface ni = en.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                String n = ni.getName() == null ? "" : ni.getName().toLowerCase(Locale.ROOT);
                if (n.startsWith("rmnet") || n.startsWith("ccmni") || n.startsWith("pdp") || n.startsWith("v4-")
                        || n.startsWith("dummy") || n.startsWith("tun") || n.startsWith("ifb") || n.startsWith("sit")
                        || n.startsWith("clat") || n.startsWith("lo")) continue;
                Enumeration<InetAddress> ad = ni.getInetAddresses();
                while (ad.hasMoreElements()) {
                    InetAddress a = ad.nextElement();
                    if (a instanceof Inet4Address && !a.isLoopbackAddress() && !a.isLinkLocalAddress()) {
                        String h = a.getHostAddress();
                        if (h != null && !out.contains(h)) out.add(h);
                    }
                }
            }
        } catch (Exception ignored) { }
        return out;
    }

    // ---- incoming transfer ----

    private void receiveConnection(final Socket socket) {
        Thread t = new Thread(new Runnable() {
            @Override public void run() {
                QrActivity.finishCurrent();
                final String key = sessionKey;
                try (Socket s = socket;
                     DataInputStream in = new DataInputStream(new BufferedInputStream(s.getInputStream(), CHUNK_SIZE))) {
                    if (key == null) throw new IOException("الجلسة منتهية");
                    s.setSoTimeout(60000);
                    if (in.readInt() != MAGIC) throw new IOException("بروتوكول غير معروف");
                    if (in.readInt() != PROTOCOL_VERSION) throw new IOException("إصدار غير مدعوم، حدّث التطبيق على الهاتفين");
                    int type = in.readInt();
                    if (type == TYPE_HELLO) {
                        String name = in.readUTF();
                        int port = in.readInt();
                        DataOutputStream reply = new DataOutputStream(new BufferedOutputStream(s.getOutputStream()));
                        reply.writeUTF(localDeviceName());
                        reply.flush();
                        String host = s.getInetAddress() == null ? "" : s.getInetAddress().getHostAddress();
                        onPeerConnected(name, host, port, null);
                        return;
                    }
                    if (type != TYPE_FILES) throw new IOException("نوع رسالة غير معروف");
                    int count = in.readInt();
                    if (count < 1 || count > 500) throw new IOException("عدد الملفات غير صالح");
                    long total = 0;
                    for (int i = 0; i < count; i++) {
                        String name = safeName(in.readUTF());
                        long size = in.readLong();
                        if (size < 0 || size > MAX_FILE_SIZE) throw new IOException("حجم الملف غير صالح");
                        byte[] salt = new byte[16];
                        byte[] noncePrefix = new byte[8];
                        in.readFully(salt);
                        in.readFully(noncePrefix);
                        SecretKey sk = deriveKey(key, salt);
                        File temp = File.createTempFile("pa_receive_", ".tmp", getCacheDir());
                        try {
                            try (OutputStream target = new BufferedOutputStream(new FileOutputStream(temp))) {
                                long left = size;
                                int index = 0;
                                long lastUi = 0;
                                while (left > 0) {
                                    int expected = (int) Math.min(CHUNK_SIZE, left);
                                    int encLen = in.readInt();
                                    if (encLen != expected + 16) throw new IOException("حجم كتلة مشفرة غير صالح");
                                    byte[] enc = new byte[encLen];
                                    in.readFully(enc);
                                    byte[] plain = crypt(Cipher.DECRYPT_MODE, sk, nonce(noncePrefix, index), aad(name, size, index), enc, enc.length);
                                    if (plain.length != expected) throw new IOException("فشل التحقق من الكتلة");
                                    target.write(plain);
                                    left -= plain.length;
                                    index++;
                                    long now = System.currentTimeMillis();
                                    if (now - lastUi > 300) {
                                        lastUi = now;
                                        setStatus("جارٍ استقبال " + name + " (" + (i + 1) + "/" + count + ") • " + human(size - left) + " / " + human(size));
                                    }
                                }
                                target.flush();
                            }
                            publishReceivedFile(temp, name);
                            if (name.toLowerCase(Locale.ROOT).endsWith(".apk")) {
                                addLog("📥 تم حفظ التطبيق: " + name
                                        + " — افتحه من «التنزيلات ← PassAura Received» لتثبيته.");
                            }
                        } finally {
                            try { temp.delete(); } catch (Exception ignored) { }
                        }
                        total += size;
                        addLog("استُقبل: " + name + " (" + human(size) + ")");
                        String lower = name.toLowerCase(Locale.ROOT);
                        if (lower.endsWith(".passcsv")) {
                            addLog("ملف كلمات مرور مشفّر. افتح PassAura ← استيراد CSV، وستحتاج كلمة مرور التشفير من المرسل.");
                        } else if (lower.startsWith("passaura_credentials_") && lower.endsWith(".csv")) {
                            addLog("ملف كلمات مرور غير مشفّر. استورده من PassAura ← استيراد CSV ثم احذفه فورًا من التنزيلات.");
                        }
                    }
                    setStatus("اكتمل استقبال " + count + " ملف (" + human(total) + "). تجدها في التنزيلات ← PassAura Received.");
                } catch (Exception e) {
                    addLog("فشل الاستقبال: " + safeMessage(e));
                    setStatus("فشل الاستقبال: " + safeMessage(e));
                }
            }
        }, "PassAura-Transfer-File");
        t.setDaemon(true);
        t.start();
    }

    // ================================================================== ROOM

    private void addLog(final String line) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                roomLog.insert(0, line + "\n");
                if (roomLogView != null) roomLogView.setText(roomLog.toString());
            }
        });
    }

    /** Called (on either phone) once the other phone said hello: both phones move to the room screen. */
    private void onPeerConnected(final String name, final String host, final int port, final SocketFactory factory) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                peerName = (name == null || name.trim().length() == 0) ? "الهاتف الآخر" : name.trim();
                peerHost = host == null ? "" : host;
                peerPort = port;
                if (factory != null) peerFactory = factory;
                receiving = false;
                if (!inRoom) {
                    inRoom = true;
                    roomLog.setLength(0);
                    showRoom();
                } else {
                    refreshRoomHeader();
                }
            }
        });
    }

    private TextView roomHeader;

    private void refreshRoomHeader() {
        if (roomHeader != null) roomHeader.setText("متصل بـ " + peerName);
    }

    private void showRoom() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(18), dp(22), dp(18), dp(18));

        roomHeader = new TextView(this);
        roomHeader.setTextSize(20);
        roomHeader.setTextColor(0xFFFFFFFF);
        roomHeader.setShadowLayer(dp(3), 0, dp(1), 0x55000000);
        roomHeader.setGravity(Gravity.CENTER);
        roomHeader.setPadding(dp(14), dp(18), dp(14), dp(18));
        glass(roomHeader, 0xFF18C48A, 26);
        root.addView(roomHeader, new LinearLayout.LayoutParams(-1, -2));
        refreshRoomHeader();

        status = new TextView(this);
        status.setTextSize(14);
        status.setTextColor(0xFFFFFFFF);
        status.setLineSpacing(0, 1.15f);
        status.setPadding(dp(14), dp(14), dp(14), dp(14));
        glass(status, 0, 22);
        status.setText("اضغط «إرسال» لإرسال ملفات أو تطبيقات. وأي ملفات يرسلها الهاتف الآخر تصلك هنا تلقائيًا.");
        LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(-1, -2);
        sp.topMargin = dp(12);
        root.addView(status, sp);

        addButton(root, "إرسال ملفات أو تطبيقات", 0xFF2F6BFF, new View.OnClickListener() {
            @Override public void onClick(View v) { if (busy) toast("انتظر انتهاء العملية الحالية."); else chooseWhatToSend(); }
        });

        TextView logTitle = new TextView(this);
        logTitle.setText("سجل النقل");
        logTitle.setTextSize(14);
        logTitle.setTextColor(0xCCFFFFFF);
        logTitle.setPadding(dp(4), dp(16), 0, dp(6));
        root.addView(logTitle);

        ScrollView logScroll = new ScrollView(this);
        roomLogView = new TextView(this);
        roomLogView.setTextSize(14);
        roomLogView.setTextColor(0xFFFFFFFF);
        roomLogView.setLineSpacing(0, 1.15f);
        roomLogView.setPadding(dp(14), dp(14), dp(14), dp(14));
        glass(roomLogView, 0, 22);
        roomLogView.setText(roomLog.length() == 0 ? "لا توجد عمليات نقل بعد." : roomLog.toString());
        logScroll.addView(roomLogView);
        root.addView(logScroll, new LinearLayout.LayoutParams(-1, 0, 1f));

        addButton(root, "قطع الاتصال", 0xFFFF5A4F, new View.OnClickListener() {
            @Override public void onClick(View v) { confirmLeaveRoom(); }
        });
        setContentView(glassRoot(root));
    }

    private void confirmLeaveRoom() {
        new AlertDialog.Builder(this).setTitle("قطع الاتصال؟")
                .setMessage("سيتم إنهاء الجلسة مع " + peerName + ".")
                .setPositiveButton("قطع", new android.content.DialogInterface.OnClickListener() {
                    @Override public void onClick(android.content.DialogInterface d, int w) { leaveRoom(); }
                })
                .setNegativeButton("البقاء", null).show();
    }

    private void leaveRoom() {
        inRoom = false;
        stopServer = true;
        try { if (serverSocket != null) serverSocket.close(); } catch (Exception ignored) { }
        serverSocket = null;
        try { if (hotspot != null) hotspot.close(); } catch (Exception ignored) { }
        hotspot = null;
        releaseNetwork();
        peerFactory = null;
        peerHost = "";
        peerPort = 0;
        receiving = false;
        lastPayload = null;
        sessionKey = null;
        roomLogView = null;
        roomHeader = null;
        buildUi();
        setStatus("تم قطع الاتصال. اختر «استقبال» أو «إرسال» لبدء جلسة جديدة.");
    }

    @Override public void onBackPressed() {
        if (inRoom) { confirmLeaveRoom(); return; }
        super.onBackPressed();
    }

    private void publishReceivedFile(File temp, String name) throws Exception {
        OutputStream out = openReceivedOutput(name);
        if (out == null) throw new IOException("تعذر حفظ الملف");
        try (InputStream in = new FileInputStream(temp); OutputStream target = new BufferedOutputStream(out)) {
            byte[] b = new byte[32768];
            int n;
            while ((n = in.read(b)) != -1) target.write(b, 0, n);
            target.flush();
        }
    }

    private OutputStream openReceivedOutput(String name) throws Exception {
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues v = new ContentValues();
            v.put(MediaStore.Downloads.DISPLAY_NAME, name);
            v.put(MediaStore.Downloads.MIME_TYPE, mimeFor(name));
            v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/PassAura Received");
            Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (uri == null) return null;
            OutputStream out = getContentResolver().openOutputStream(uri, "w");
            if (out == null) getContentResolver().delete(uri, null, null);
            return out;
        }
        File dir = new File(getExternalFilesDir(null), "PassAura Received");
        if (!dir.exists() && !dir.mkdirs()) return null;
        return new FileOutputStream(new File(dir, name));
    }

    // ============================================================ INSTALL APKs

    /**
     * Installing an APK from inside the app needs REQUEST_INSTALL_PACKAGES, which PassAura no longer
     * declares: the received file stays in Downloads and the user installs it from there.
     */
    private void offerInstall(final File apk, final String name) {
        if (apk != null) { try { apk.delete(); } catch (Exception ignored) { } }
        runOnUiThread(new Runnable() {
            @Override public void run() {
                addLog("📥 تم حفظ التطبيق: " + name + " — افتحه من «التنزيلات ← PassAura Received» لتثبيته.");
            }
        });
    }

    private void showNextInstall() {
        if (installBusy || installQueue.isEmpty() || isFinishing()) return;
        installBusy = true;
        currentInstall = installQueue.remove(0);
        currentInstallName = installNames.remove(0);
        new AlertDialog.Builder(this).setTitle("تثبيت التطبيق؟")
                .setMessage("وصلك التطبيق «" + currentInstallName + "».\nهل تريد تثبيته الآن؟ ثبّت فقط التطبيقات التي تثق بمصدرها.")
                .setCancelable(false)
                .setPositiveButton("تثبيت", new android.content.DialogInterface.OnClickListener() {
                    @Override public void onClick(android.content.DialogInterface d, int w) { startInstall(); }
                })
                .setNegativeButton("لاحقًا", new android.content.DialogInterface.OnClickListener() {
                    @Override public void onClick(android.content.DialogInterface d, int w) {
                        addLog("ℹ️ لم يُثبَّت: " + currentInstallName + " (محفوظ في التنزيلات ← PassAura Received)");
                        finishInstall();
                    }
                }).show();
    }

    private void startInstall() {
        if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
            toast("اسمح لـ PassAura بتثبيت التطبيقات ثم ارجع.");
            try {
                startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getPackageName())), REQ_UNKNOWN_SOURCES);
            } catch (Exception e) {
                addLog("تعذر فتح إعدادات التثبيت: " + safeMessage(e));
                finishInstall();
            }
            return;
        }
        runInstall();
    }

    private void ensureInstallReceiver() {
        if (installReceiver != null) return;
        installReceiver = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent intent) {
                int st = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
                String msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
                if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                    Intent confirm = (Intent) intent.getParcelableExtra(Intent.EXTRA_INTENT);
                    if (confirm != null) {
                        try { startActivity(confirm); return; } catch (Exception ignored) { }
                    }
                    addLog("تعذر فتح شاشة التثبيت.");
                    finishInstall();
                    return;
                }
                if (st == PackageInstaller.STATUS_SUCCESS) {
                    addLog("تم تثبيت: " + currentInstallName);
                } else if (st == PackageInstaller.STATUS_FAILURE_ABORTED) {
                    addLog("ℹ️ أُلغي تثبيت: " + currentInstallName);
                } else {
                    addLog("فشل تثبيت " + currentInstallName + (msg == null ? "" : " — " + msg)
                            + "\n(التطبيقات المقسّمة إلى عدة ملفات APK قد لا تعمل منفردة)");
                }
                finishInstall();
            }
        };
        IntentFilter f = new IntentFilter(ACTION_INSTALL_RESULT);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(installReceiver, f, Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(installReceiver, f);
    }

    private void runInstall() {
        final File apk = currentInstall;
        if (apk == null || !apk.isFile()) { finishInstall(); return; }
        ensureInstallReceiver();
        setStatus("جارٍ تجهيز تثبيت " + currentInstallName + "…");
        Thread t = new Thread(new Runnable() {
            @Override public void run() {
                try {
                    PackageInstaller pi = getPackageManager().getPackageInstaller();
                    PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(
                            PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                    int id = pi.createSession(sp);
                    PackageInstaller.Session session = pi.openSession(id);
                    try {
                        try (InputStream in = new FileInputStream(apk);
                             OutputStream out = session.openWrite("base.apk", 0, apk.length())) {
                            byte[] b = new byte[65536];
                            int n;
                            while ((n = in.read(b)) != -1) out.write(b, 0, n);
                            session.fsync(out);
                        }
                        Intent i = new Intent(ACTION_INSTALL_RESULT).setPackage(getPackageName());
                        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
                        if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
                        PendingIntent pend = PendingIntent.getBroadcast(TransferActivity.this, id, i, flags);
                        session.commit(pend.getIntentSender());
                    } finally {
                        session.close();
                    }
                } catch (Exception e) {
                    addLog("تعذر بدء التثبيت: " + safeMessage(e));
                    runOnUiThread(new Runnable() {
                        @Override public void run() { finishInstall(); }
                    });
                }
            }
        }, "PassAura-Transfer-Install");
        t.setDaemon(true);
        t.start();
    }

    private void finishInstall() {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                if (currentInstall != null) { try { currentInstall.delete(); } catch (Exception ignored) { } }
                currentInstall = null;
                installBusy = false;
                showNextInstall();
            }
        });
    }

    // ================================================================== SEND

    private void startSend() {
        if (busy) { toast("هناك عملية جارية."); return; }
        startScan();
    }

    /** Inside the room: choose what to send to the connected phone. */
    private void chooseWhatToSend() {
        final String[] options = {"ملفات (صور، فيديو، مستندات…)", "تطبيقات (APK)"};
        new AlertDialog.Builder(this).setTitle("ماذا تريد أن ترسل؟")
                .setItems(options, new android.content.DialogInterface.OnClickListener() {
                    @Override public void onClick(android.content.DialogInterface d, int which) {
                        if (which == 0) chooseFiles(); else showInstalledApps();
                    }
                }).setNegativeButton("إلغاء", null).show();
    }

    private void chooseFiles() {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.setType("*/*");
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        startActivityForResult(i, REQ_FILES);
    }

    private void showInstalledApps() {
        final List<ApplicationInfo> apps = new ArrayList<ApplicationInfo>();
        final List<String> labels = new ArrayList<String>();
        PackageManager pm = getPackageManager();
        for (ApplicationInfo ai : pm.getInstalledApplications(0)) {
            if (ai.sourceDir != null && new File(ai.sourceDir).isFile() && !getPackageName().equals(ai.packageName)
                    && (ai.flags & ApplicationInfo.FLAG_SYSTEM) == 0) {
                apps.add(ai);
                boolean split = ai.splitSourceDirs != null && ai.splitSourceDirs.length > 0;
                labels.add(String.valueOf(pm.getApplicationLabel(ai)) + (split ? "  مقسّم" : ""));
            }
        }
        if (apps.isEmpty()) { toast("لا توجد تطبيقات مثبّتة يمكن إرسالها."); return; }
        final boolean[] checked = new boolean[apps.size()];
        new AlertDialog.Builder(this).setTitle("اختر التطبيقات (مقسّم = قد لا يعمل منفردًا)")
                .setMultiChoiceItems(labels.toArray(new String[labels.size()]), checked,
                        new android.content.DialogInterface.OnMultiChoiceClickListener() {
                            @Override public void onClick(android.content.DialogInterface d, int which, boolean on) { checked[which] = on; }
                        })
                .setPositiveButton("متابعة", new android.content.DialogInterface.OnClickListener() {
                    @Override public void onClick(android.content.DialogInterface d, int w) {
                        clearPending();
                        for (int x = 0; x < apps.size(); x++) {
                            if (!checked[x]) continue;
                            ApplicationInfo ai = apps.get(x);
                            SendItem it = new SendItem();
                            it.name = safeName(labels.get(x).replace("  مقسّم", "")) + ".apk";
                            it.file = new File(ai.sourceDir);
                            it.size = it.file.length();
                            pending.add(it);
                        }
                        if (pending.isEmpty()) toast("لم تختر أي تطبيق."); else sendPendingToPeer();
                    }
                }).setNegativeButton("إلغاء", null).show();
    }

    private void clearPending() {
        for (SendItem it : pending) {
            if (it.temp && it.file != null) { try { it.file.delete(); } catch (Exception ignored) { } }
        }
        pending.clear();
    }

    @Override protected void onActivityResult(int req, int result, Intent data) {
        super.onActivityResult(req, result, data);
        if (req == REQ_QR_SCAN) { handleQrResult(result, data); return; }
        if (req == REQ_UNKNOWN_SOURCES) {
            // PassAura no longer declares REQUEST_INSTALL_PACKAGES, so it never installs anything itself.
            addLog("ℹ️ التثبيت بقى من متصفح الهاتف أو من «التنزيلات».");
            finishInstall();
            return;
        }
        if (req != REQ_FILES || result != RESULT_OK || data == null) return;
        final ArrayList<Uri> uris = new ArrayList<Uri>();
        if (data.getClipData() != null) {
            for (int i = 0; i < data.getClipData().getItemCount(); i++) uris.add(data.getClipData().getItemAt(i).getUri());
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }
        if (uris.isEmpty()) return;
        setStatus("جارٍ تجهيز الملفات…");
        Thread t = new Thread(new Runnable() {
            @Override public void run() {
                clearPending();
                try {
                    for (Uri u : uris) {
                        SendItem it = new SendItem();
                        it.name = queryName(u);
                        it.uri = u;
                        it.size = querySize(u);
                        if (it.size < 0) {
                            // size unknown: copy once so the exact length is known
                            File f = new File(getCacheDir(), "pa_send_" + System.nanoTime() + "_" + safeName(it.name));
                            try (InputStream in = getContentResolver().openInputStream(u); OutputStream out = new FileOutputStream(f)) {
                                if (in == null) continue;
                                byte[] b = new byte[32768];
                                int n;
                                while ((n = in.read(b)) != -1) out.write(b, 0, n);
                            }
                            it.uri = null;
                            it.file = f;
                            it.temp = true;
                            it.size = f.length();
                        }
                        pending.add(it);
                    }
                } catch (Exception e) {
                    setStatus("تعذر تجهيز الملفات: " + safeMessage(e));
                    return;
                }
                if (pending.isEmpty()) { setStatus("لم يمكن قراءة الملفات المحددة."); return; }
                sendPendingToPeer();
            }
        }, "PassAura-Transfer-Prepare");
        t.setDaemon(true);
        t.start();
    }

    private String queryName(Uri uri) {
        String n = null;
        Cursor c = null;
        try {
            c = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (c != null && c.moveToFirst()) n = c.getString(0);
        } catch (Exception ignored) {
        } finally {
            if (c != null) c.close();
        }
        return safeName(n == null ? "file.bin" : n);
    }

    private long querySize(Uri uri) {
        long size = -1;
        Cursor c = null;
        try {
            c = getContentResolver().query(uri, new String[]{OpenableColumns.SIZE}, null, null, null);
            if (c != null && c.moveToFirst() && !c.isNull(0)) size = c.getLong(0);
        } catch (Exception ignored) {
        } finally {
            if (c != null) c.close();
        }
        if (size < 0) {
            try (AssetFileDescriptor afd = getContentResolver().openAssetFileDescriptor(uri, "r")) {
                if (afd != null) size = afd.getLength();
            } catch (Exception ignored) { }
        }
        return size;
    }

    private void startScan() {
        setStatus("وجّه الكاميرا إلى كود QR المعروض على الهاتف الآخر.");
        Intent i = new Intent(this, QrActivity.class);
        i.putExtra(QrActivity.EXTRA_MODE, "scan");
        startActivityForResult(i, REQ_QR_SCAN);
    }

    private void handleQrResult(int result, Intent data) {
        if (result != RESULT_OK || data == null) { setStatus("تم إلغاء مسح الكود."); return; }
        String text = data.getStringExtra(QrActivity.EXTRA_RESULT);
        String[] p = text == null ? new String[0] : text.split("\n", -1);
        if (p.length < 7 || !"PAQ2".equals(p[0])) { setStatus("الكود غير صالح. اطلب من الهاتف المستقبِل عرض كود جديد."); return; }
        final String key = p[1];
        int port;
        try { port = Integer.parseInt(p[2].trim()); } catch (Exception e) { port = -1; }
        if (key.length() < 16 || port < 1024 || port > 65535) { setStatus("بيانات الكود غير صالحة."); return; }
        final List<String> ips = new ArrayList<String>();
        for (String ip : p[3].split(",")) {
            String t = ip.trim();
            if (isPrivateIpv4(t) && !ips.contains(t)) ips.add(t);
        }
        final String ssid = p[4];
        final String pass = p[5];
        final boolean wpa3 = "3".equals(p[6]);
        if (ips.isEmpty() && ssid.length() == 0) { setStatus("الكود لا يحتوي عنوان اتصال صالح."); return; }
        beginConnect(key, port, ips, ssid, pass, wpa3);
    }

    private static boolean isPrivateIpv4(String s) {
        if (!s.matches("^\\d{1,3}(\\.\\d{1,3}){3}$")) return false;
        String[] a = s.split("\\.");
        int o1, o2;
        try { o1 = Integer.parseInt(a[0]); o2 = Integer.parseInt(a[1]); } catch (Exception e) { return false; }
        for (String part : a) { if (Integer.parseInt(part) > 255) return false; }
        return o1 == 10 || (o1 == 192 && o2 == 168) || (o1 == 172 && o2 >= 16 && o2 <= 31);
    }

    private void beginConnect(final String key, final int port, final List<String> ips,
                              final String ssid, final String pass, final boolean wpa3) {
        busy = true;
        sessionKey = key;
        peerFactory = null;
        setStatus("جارٍ الاتصال بالهاتف الآخر…");
        Thread t = new Thread(new Runnable() {
            @Override public void run() {
                Socket sock = null;
                boolean connected = false;
                try {
                    // Our own server lets the other phone send files back to us once we are in the room.
                    try { stopServer = false; if (serverSocket == null) openServer(); } catch (Exception ignored) { serverPort = 0; }
                    if (!ips.isEmpty()) sock = connectAny(ips, port, null, 2500);
                    if (sock == null && ssid.length() > 0 && Build.VERSION.SDK_INT >= 29) {
                        sock = joinHotspotAndConnect(ssid, pass, wpa3, ips, port);
                    }
                    if (sock == null) {
                        setStatus(failureHelp(ssid.length() > 0));
                        return;
                    }
                    String host = sock.getInetAddress() == null ? "" : sock.getInetAddress().getHostAddress();
                    String name = sayHello(sock);
                    connected = true;
                    onPeerConnected(name, host, port, peerFactory);
                    if (autoSendPasswords) {
                        autoSendPasswords = false;
                        ui.postDelayed(new Runnable() {
                            @Override public void run() { if (!pending.isEmpty() && !busy) sendPendingToPeer(); }
                        }, 1000);
                    }
                } catch (Exception e) {
                    setStatus("فشل الاتصال: " + safeMessage(e) + ". تأكد أن الهاتف الآخر ما زال على شاشة الكود.");
                } finally {
                    busy = false;
                    if (!connected) releaseNetwork();
                }
            }
        }, "PassAura-Transfer-Connect");
        t.setDaemon(true);
        t.start();
    }

    /** Introduces this phone to the other one and returns the other phone's name. */
    private String sayHello(Socket socket) throws Exception {
        try (Socket s = socket;
             DataOutputStream out = new DataOutputStream(new BufferedOutputStream(s.getOutputStream()));
             DataInputStream in = new DataInputStream(new BufferedInputStream(s.getInputStream()))) {
            s.setSoTimeout(10000);
            out.writeInt(MAGIC);
            out.writeInt(PROTOCOL_VERSION);
            out.writeInt(TYPE_HELLO);
            out.writeUTF(localDeviceName());
            out.writeInt(serverSocket == null ? 0 : serverPort);
            out.flush();
            return in.readUTF();
        }
    }

    private String localDeviceName() {
        String m = Build.MODEL == null ? "Android" : Build.MODEL;
        String maker = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER;
        if (maker.length() > 0 && !m.toLowerCase(Locale.ROOT).startsWith(maker.toLowerCase(Locale.ROOT))) {
            m = Character.toUpperCase(maker.charAt(0)) + maker.substring(1) + " " + m;
        }
        return m.length() > 60 ? m.substring(0, 60) : m;
    }

    private String failureHelp(boolean hadHotspot) {
        if (hadHotspot && Build.VERSION.SDK_INT < 29) {
            return "تعذر الاتصال. على Android 9 أو أقدم: وصّل الهاتفين بنفس شبكة الواي فاي، أو وصّل هذا الهاتف يدويًا بنقطة اتصال الهاتف الآخر ثم امسح الكود مرة أخرى.";
        }
        return "تعذر الاتصال بالهاتف المستقبِل. قرّب الهاتفين، وتأكد أنه ما زال على شاشة الكود، ووافق على نافذة الاتصال بالشبكة إن ظهرت، ثم امسح الكود مرة أخرى.";
    }

    /** Tries all addresses in parallel; returns the first connected socket (or null). */
    private Socket connectAny(final List<String> hosts, final int port, final SocketFactory factory, final int timeoutMs) {
        if (hosts.isEmpty()) return null;
        final AtomicReference<Socket> winner = new AtomicReference<Socket>();
        final CountDownLatch done = new CountDownLatch(hosts.size());
        for (final String h : hosts) {
            Thread th = new Thread(new Runnable() {
                @Override public void run() {
                    Socket s = null;
                    try {
                        s = factory != null ? factory.createSocket() : new Socket();
                        s.connect(new InetSocketAddress(h, port), timeoutMs);
                        if (winner.compareAndSet(null, s)) {
                            s = null; // the winner keeps its socket open
                        }
                    } catch (Exception ignored) {
                    } finally {
                        if (s != null) { try { s.close(); } catch (Exception ignored) { } }
                        done.countDown();
                    }
                }
            }, "PassAura-Transfer-Connect");
            th.setDaemon(true);
            th.start();
        }
        long end = System.currentTimeMillis() + timeoutMs + 1500L;
        while (System.currentTimeMillis() < end && winner.get() == null && done.getCount() > 0) {
            try { Thread.sleep(40); } catch (InterruptedException e) { break; }
        }
        return winner.get();
    }

    @SuppressWarnings("deprecation")
    @android.annotation.TargetApi(29) // only called behind Build.VERSION.SDK_INT >= 29
    private Socket joinHotspotAndConnect(String ssid, String pass, boolean wpa3, List<String> ips, int port) {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return null;
        WifiNetworkSpecifier.Builder sb = new WifiNetworkSpecifier.Builder().setSsid(ssid);
        if (wpa3) sb.setWpa3Passphrase(pass); else sb.setWpa2Passphrase(pass);
        NetworkRequest req = new NetworkRequest.Builder()
                .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .setNetworkSpecifier(sb.build())
                .build();
        final CountDownLatch got = new CountDownLatch(1);
        final AtomicReference<Network> net = new AtomicReference<Network>();
        ConnectivityManager.NetworkCallback cb = new ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(Network n) { net.set(n); got.countDown(); }
            @Override public void onUnavailable() { got.countDown(); }
        };
        netCallback = cb;
        setStatus("وافق على نافذة الاتصال بشبكة الهاتف المستقبِل التي ستظهر الآن…");
        try {
            cm.requestNetwork(req, cb, ui, 45000);
            got.await(50, TimeUnit.SECONDS);
        } catch (Exception e) {
            return null;
        }
        Network n = net.get();
        if (n == null) return null;
        peerFactory = n.getSocketFactory();
        setStatus("تم الانضمام إلى الشبكة، جارٍ الاتصال…");
        Socket s = null;
        for (int attempt = 0; attempt < 5 && s == null; attempt++) {
            List<String> cands = new ArrayList<String>();
            LinkProperties lp = cm.getLinkProperties(n);
            if (lp != null) {
                for (RouteInfo r : lp.getRoutes()) {
                    InetAddress gw = r.getGateway();
                    if (r.isDefaultRoute() && gw instanceof Inet4Address) {
                        String h = gw.getHostAddress();
                        if (h != null && !cands.contains(h)) cands.add(h);
                    }
                }
            }
            for (String ip : ips) { if (!cands.contains(ip)) cands.add(ip); }
            if (!cands.isEmpty()) s = connectAny(cands, port, n.getSocketFactory(), 2500);
            if (s == null) { try { Thread.sleep(900); } catch (InterruptedException e) { break; } }
        }
        return s;
    }

    private void releaseNetwork() {
        ConnectivityManager.NetworkCallback cb = netCallback;
        netCallback = null;
        if (cb == null) return;
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm != null) cm.unregisterNetworkCallback(cb);
        } catch (Exception ignored) { }
    }

    private InputStream openItem(SendItem it) throws IOException {
        if (it.file != null) return new FileInputStream(it.file);
        InputStream in = getContentResolver().openInputStream(it.uri);
        if (in == null) throw new IOException("ملف غير متاح: " + it.name);
        return in;
    }

    /** Sends the prepared files to the phone we are connected with (works from either side of the room). */
    private void sendPendingToPeer() {
        final List<SendItem> items = new ArrayList<SendItem>(pending);
        pending.clear();
        if (items.isEmpty()) return;
        if (busy) { toast("انتظر انتهاء العملية الحالية."); return; }
        busy = true;
        setStatus("جارٍ الاتصال بـ " + peerName + "…");
        Thread t = new Thread(new Runnable() {
            @Override public void run() {
                try {
                    List<String> hosts = new ArrayList<String>();
                    hosts.add(peerHost);
                    Socket s = peerPort > 0 && peerHost.length() > 0 ? connectAny(hosts, peerPort, peerFactory, 3500) : null;
                    if (s == null) {
                        addLog("تعذر الوصول إلى " + peerName + ". تأكد أنه ما زال في الغرفة.");
                        setStatus("تعذر الوصول إلى الهاتف الآخر.");
                        deleteTemps(items);
                        return;
                    }
                    sendItems(s, items);
                } catch (Exception e) {
                    addLog("فشل الإرسال: " + safeMessage(e));
                    setStatus("فشل الإرسال: " + safeMessage(e));
                } finally {
                    busy = false;
                }
            }
        }, "PassAura-Transfer-Sender");
        t.setDaemon(true);
        t.start();
    }

    private void deleteTemps(List<SendItem> items) {
        for (SendItem it : items) {
            if (it.temp && it.file != null) { try { it.file.delete(); } catch (Exception ignored) { } }
        }
    }

    private void sendItems(Socket socket, List<SendItem> items) throws Exception {
        final String key = sessionKey;
        if (key == null) throw new IOException("الجلسة منتهية");
        long totalAll = 0;
        for (SendItem it : items) totalAll += it.size;
        try (Socket s = socket;
             DataOutputStream out = new DataOutputStream(new BufferedOutputStream(s.getOutputStream(), CHUNK_SIZE))) {
            s.setTcpNoDelay(true);
            out.writeInt(MAGIC);
            out.writeInt(PROTOCOL_VERSION);
            out.writeInt(TYPE_FILES);
            out.writeInt(items.size());
            SecureRandom random = new SecureRandom();
            long sentAll = 0;
            long lastUi = 0;
            for (int n = 0; n < items.size(); n++) {
                SendItem it = items.get(n);
                String name = safeName(it.name);
                long size = it.size;
                byte[] salt = new byte[16];
                byte[] noncePrefix = new byte[8];
                random.nextBytes(salt);
                random.nextBytes(noncePrefix);
                SecretKey sk = deriveKey(key, salt);
                out.writeUTF(name);
                out.writeLong(size);
                out.write(salt);
                out.write(noncePrefix);
                try (InputStream in = new BufferedInputStream(openItem(it))) {
                    byte[] buf = new byte[CHUNK_SIZE];
                    long left = size;
                    int index = 0;
                    while (left > 0) {
                        int wanted = (int) Math.min(buf.length, left);
                        int got = readChunk(in, buf, wanted);
                        if (got != wanted) throw new IOException("تعذر قراءة الملف كاملًا: " + name);
                        byte[] enc = crypt(Cipher.ENCRYPT_MODE, sk, nonce(noncePrefix, index), aad(name, size, index), buf, got);
                        out.writeInt(enc.length);
                        out.write(enc);
                        left -= got;
                        sentAll += got;
                        index++;
                        long now = System.currentTimeMillis();
                        if (now - lastUi > 300) {
                            lastUi = now;
                            int pct = totalAll > 0 ? (int) (sentAll * 100 / totalAll) : 100;
                            setStatus("جارٍ إرسال " + name + " (" + (n + 1) + "/" + items.size() + ") • " + pct + "% • " + human(sentAll) + " / " + human(totalAll));
                        }
                    }
                }
                addLog("أُرسل: " + name + " (" + human(size) + ")");
            }
            out.flush();
        } finally {
            deleteTemps(items);
        }
        setStatus("اكتمل إرسال " + items.size() + " عنصر");
    }

    // ================================================================= crypto

    /** The key is 128 random bits taken from the QR code, so a plain hash with a per-file salt is sufficient. */
    private SecretKey deriveKey(String secret, byte[] salt) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        md.update("PassAuraTransferV3".getBytes(StandardCharsets.UTF_8));
        md.update(secret.getBytes(StandardCharsets.UTF_8));
        md.update(salt);
        return new SecretKeySpec(md.digest(), "AES");
    }

    private byte[] nonce(byte[] prefix, int index) {
        ByteBuffer b = ByteBuffer.allocate(12);
        b.put(prefix);
        b.putInt(index);
        return b.array();
    }

    private byte[] aad(String name, long size, int index) {
        return ("PassAuraTransferV3|" + name + "|" + size + "|" + index).getBytes(StandardCharsets.UTF_8);
    }

    private byte[] crypt(int mode, SecretKey key, byte[] nonce, byte[] aad, byte[] input, int len) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(mode, key, new GCMParameterSpec(128, nonce));
        c.updateAAD(aad);
        return c.doFinal(input, 0, len);
    }

    private int readChunk(InputStream in, byte[] buf, int wanted) throws IOException {
        int got = 0;
        while (got < wanted) {
            int n = in.read(buf, got, wanted - got);
            if (n < 0) break;
            got += n;
        }
        return got;
    }

    // ================================================================ helpers

    private String safeName(String name) {
        if (name == null || name.trim().length() == 0) return "received_file.bin";
        String n = name.replace('\\', '_').replace('/', '_').replace(':', '_').replace('\n', '_').replace('\r', '_').trim();
        if (n.equals(".") || n.equals("..")) n = "received_file.bin";
        if (n.length() > 120) n = n.substring(n.length() - 120);
        return n;
    }

    private String mimeFor(String name) {
        String n = name.toLowerCase(Locale.ROOT);
        if (n.endsWith(".apk")) return "application/vnd.android.package-archive";
        if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".mp4")) return "video/mp4";
        if (n.endsWith(".pdf")) return "application/pdf";
        return "application/octet-stream";
    }

    private String human(long n) {
        if (n < 1024) return n + " B";
        if (n < 1048576) return String.format(Locale.US, "%.1f KB", n / 1024.0);
        if (n < 1073741824) return String.format(Locale.US, "%.1f MB", n / 1048576.0);
        return String.format(Locale.US, "%.2f GB", n / 1073741824.0);
    }

    private String safeMessage(Exception e) {
        String m = e.getMessage();
        return m == null ? e.getClass().getSimpleName() : m;
    }

    @Override public void onDestroy() {
        stopServer = true;
        try { if (serverSocket != null) serverSocket.close(); } catch (Exception ignored) { }
        try { if (hotspot != null) hotspot.close(); } catch (Exception ignored) { }
        releaseNetwork();
        clearPending();
        QrActivity.finishCurrent();
        sessionKey = null;
        try { if (installReceiver != null) unregisterReceiver(installReceiver); } catch (Exception ignored) { }
        installReceiver = null;
        if (currentInstall != null) { try { currentInstall.delete(); } catch (Exception ignored) { } }
        for (File f : installQueue) { try { f.delete(); } catch (Exception ignored) { } }
        installQueue.clear();
        super.onDestroy();
    }
}
