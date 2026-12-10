package com.inthesea.passaura.security;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.os.Process;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.List;

/**
 * Decides what the app does with the IntegrityGuard signals.
 *   BLOCK : the app stops (native message, memory wiped by killing the process) - for signals that mean an active attack or a forged app:
 *           tracer_attached, debugger_attached, hooking_active, signature_mismatch.
 *   WARN  : the page shows a warning - root_suspected, emulator_suspected, hooking_tools, accessibility_service.
 *   STRICT (a setting, off by default): root / emulator / hooking tools also BLOCK.
 * Autofill is refused while the level is BLOCK. No lambdas (AIDE).
 */
public final class SecurityPolicy {
    private SecurityPolicy() { }

    public static final int OK = 0, WARN = 1, BLOCK = 2;
    private static final String PREFS = "passaura_security";
    private static final String KEY_STRICT = "strict";

    public static final class Result {
        public final int level;
        public final List<String> codes;
        public final String reason;
        Result(int level, List<String> codes, String reason) { this.level = level; this.codes = codes; this.reason = reason; }
    }

    private static long cachedAt;
    private static Result cached;

    public static boolean strict(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_STRICT, false); }
    public static void setStrict(Context c, boolean on) { c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY_STRICT, on).apply(); cached = null; }

    public static synchronized Result evaluate(Context c) {
        long now = System.currentTimeMillis();
        if (cached != null && now - cachedAt < 3000) return cached;
        IntegrityGuard.warmUp(c);
        List<String> s = IntegrityGuard.signals(c);
        boolean strict = strict(c);
        int level = s.isEmpty() ? OK : WARN;
        String reason = "";
        String[] hard = { "tracer_attached", "debugger_attached", "hooking_active", "signature_mismatch" };
        String[] soft = { "root_suspected", "emulator_suspected", "hooking_tools" };
        for (int i = 0; i < hard.length; i++) if (s.contains(hard[i])) { level = BLOCK; reason = hard[i]; break; }
        if (level != BLOCK && strict) {
            for (int i = 0; i < soft.length; i++) if (s.contains(soft[i])) { level = BLOCK; reason = soft[i]; break; }
        }
        cached = new Result(level, s, reason);
        cachedAt = now;
        return cached;
    }

    private static String message(String reason) {
        if ("signature_mismatch".equals(reason)) return "هذه النسخة من التطبيق معدّلة أو موقّعة بمفتاح غير مفتاح المطوّر. ثبّت النسخة الأصلية فقط.";
        if ("hooking_active".equals(reason)) return "اكتُشفت أداة حقن/تعديل (Frida أو Xposed أو ما يشبهها) داخل التطبيق.";
        if ("tracer_attached".equals(reason) || "debugger_attached".equals(reason)) return "اكتُشف مصحّح أخطاء (Debugger) متصل بالتطبيق.";
        if ("root_suspected".equals(reason)) return "الوضع الصارم مفعّل والجهاز يبدو مكسور الحماية (Root).";
        if ("emulator_suspected".equals(reason)) return "الوضع الصارم مفعّل والتطبيق يعمل على محاكي.";
        return "الوضع الصارم مفعّل واكتُشفت أدوات تعديل على الجهاز.";
    }

    /** Returns true when the app must stop: shows a native message and closes the app. Call at the start of onCreate / onResume. */
    public static boolean enforce(final Activity a) {
        Result r;
        try { r = evaluate(a); } catch (Throwable t) { return false; }
        if (r.level != BLOCK) return false;
        LinearLayout box = new LinearLayout(a);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(Color.parseColor("#0b1330"));
        int pad = (int) (28 * a.getResources().getDisplayMetrics().density);
        box.setPadding(pad, pad, pad, pad);
        TextView title = new TextView(a);
        title.setText("تم إيقاف PassAura لحمايتك");
        title.setTextColor(Color.WHITE);
        title.setTextSize(22);
        title.setGravity(Gravity.CENTER);
        TextView msg = new TextView(a);
        msg.setText(message(r.reason));
        msg.setTextColor(Color.parseColor("#c9d6f5"));
        msg.setTextSize(15);
        msg.setGravity(Gravity.CENTER);
        msg.setPadding(0, pad / 2, 0, pad);
        Button close = new Button(a);
        close.setText("إغلاق");
        close.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { kill(a); } });
        box.addView(title);
        box.addView(msg);
        box.addView(close);
        try { a.setContentView(box); } catch (Throwable ignored) { }
        new Handler(Looper.getMainLooper()).postDelayed(new Runnable() { @Override public void run() { kill(a); } }, 6000);
        return true;
    }

    /** Closes the task and kills the process so nothing stays in memory. */
    public static void kill(Activity a) {
        try { a.finishAndRemoveTask(); } catch (Throwable ignored) { }
        new Handler(Looper.getMainLooper()).postDelayed(new Runnable() { @Override public void run() { Process.killProcess(Process.myPid()); } }, 250);
    }
}
