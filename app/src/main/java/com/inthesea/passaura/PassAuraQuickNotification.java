package com.inthesea.passaura;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/** Persistent notification is only a launcher; credentials are never placed in it. */
public final class PassAuraQuickNotification {
    private static final String CHANNEL = "passaura_quick_access";
    private static final int ID = 3120;
    private PassAuraQuickNotification() {}
    public static void show(Context context) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "PassAura · الوصول السريع", NotificationManager.IMPORTANCE_LOW);
        ch.setDescription("اختصار آمن لفتح النسخ السريع بعد المصادقة");
        nm.createNotificationChannel(ch);
        Intent open = new Intent(context, QuickCopyActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(context, 3120, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_passaura_launcher)
                .setContentTitle("PassAura · النسخ السريع")
                .setContentText("اضغط، ثم أكد هويتك لنسخ بيانات الدخول بأمان")
                .setContentIntent(pi).setOngoing(true).setOnlyAlertOnce(true).setAutoCancel(false).build();
        nm.notify(ID, n);
    }
    public static void hide(Context context) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(ID);
    }
}
