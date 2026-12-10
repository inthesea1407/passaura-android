package com.inthesea.passaura.notify;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import com.inthesea.passaura.MainActivity;

import org.json.JSONObject;

/** Shows Android notifications (admin messages, absence reminder) and keeps the small notification settings. */
public final class Notifier {
    private Notifier() { }

    static final String PREFS = "pa_notify";
    private static final String CHANNEL = "passaura_alerts";

    public static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    /** Called whenever the app comes to the foreground: "last time the user opened PassAura". */
    public static void touchLastOpen(Context c) {
        prefs(c).edit().putLong("last_open_ms", System.currentTimeMillis()).apply();
    }

    /** Settings pushed from the web layer: {"absenceDays":14,"system":true,"server":true}. */
    public static void setPrefs(Context c, String json) {
        try {
            JSONObject o = new JSONObject(json);
            SharedPreferences.Editor e = prefs(c).edit();
            if (o.has("absenceDays")) e.putInt("absence_days", Math.max(0, Math.min(365, o.getInt("absenceDays"))));
            if (o.has("system")) e.putBoolean("system_enabled", o.getBoolean("system"));
            if (o.has("server")) e.putBoolean("server_enabled", o.getBoolean("server"));
            e.apply();
        } catch (Exception ignored) { }
    }

    public static boolean permissionGranted(Context c) {
        if (Build.VERSION.SDK_INT >= 33) {
            return c.checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED;
        }
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        return nm == null || nm.areNotificationsEnabled();
    }

    private static void ensureChannel(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "تنبيهات PassAura", NotificationManager.IMPORTANCE_DEFAULT);
        ch.setDescription("رسائل المسؤول وتذكيرات الأمان");
        nm.createNotificationChannel(ch);
    }

    public static void show(Context c, int id, String title, String text) {
        title = com.inthesea.passaura.util.EmojiStrip.clean(title);
        text = com.inthesea.passaura.util.EmojiStrip.clean(text);
        try {
            if (!permissionGranted(c)) return;
            ensureChannel(c);
            Intent open = new Intent(c, MainActivity.class);
            open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(c, id, open, flags);
            Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CHANNEL) : new Notification.Builder(c);
            int icon = c.getResources().getIdentifier("ic_stat_passaura", "drawable", c.getPackageName());
            if (icon == 0) icon = android.R.drawable.ic_dialog_info;
            b.setSmallIcon(icon)
                    .setContentTitle(title)
                    .setContentText(text)
                    .setStyle(new Notification.BigTextStyle().bigText(text))
                    .setContentIntent(pi)
                    .setAutoCancel(true);
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(id, b.build());
        } catch (Exception ignored) { }
    }
}
