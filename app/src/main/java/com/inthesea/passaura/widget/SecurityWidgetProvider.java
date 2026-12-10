package com.inthesea.passaura.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

import com.inthesea.passaura.MainActivity;
import com.inthesea.passaura.R;

import org.json.JSONObject;

/**
 * Home-screen widget: PassAura security centre numbers.
 * Only COUNTS are shown (score, repeated, breached, without 2FA, weak). The numbers are pushed by the app after the
 * vault is unlocked; the widget never opens the vault itself. The user can hide them from settings.
 */
public class SecurityWidgetProvider extends AppWidgetProvider {
    private static final String PREFS = "pa_widget";

    public static void saveStats(Context c, String json) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("stats", json == null ? "" : json).apply();
        refresh(c);
    }

    public static void refresh(Context c) {
        try {
            AppWidgetManager m = AppWidgetManager.getInstance(c);
            int[] ids = m.getAppWidgetIds(new ComponentName(c, SecurityWidgetProvider.class));
            if (ids != null && ids.length > 0) update(c, m, ids);
        } catch (Exception ignored) { }
    }

    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { update(c, m, ids); }
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle options) { update(c, m, new int[]{id}); }

    private static String num(JSONObject o, String k) {
        int v = o.optInt(k, -1);
        return v < 0 ? "—" : String.valueOf(v);
    }

    private static void update(Context c, AppWidgetManager m, int[] ids) {
        SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String raw = p.getString("stats", "");
        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_security);
            v.setInt(R.id.w_root, "setBackgroundResource", WidgetPrefs.background(c, R.drawable.widget_bg));
            WidgetPrefs.applyBrand(c, v, R.id.w_brand, 0);
            boolean tiny = WidgetPrefs.minWidth(m, id) < 155 || WidgetPrefs.minHeight(m, id) < 88;
            if (tiny) {
                v.setViewVisibility(R.id.w_brand, View.GONE);
                v.setViewVisibility(R.id.w_title, View.GONE);
            }
            boolean details = WidgetPrefs.detailsFit(c, m, id) && !tiny;
            v.setViewVisibility(R.id.w_metrics, details ? View.VISIBLE : View.GONE);
            v.setViewVisibility(R.id.w_hint, details ? View.VISIBLE : View.GONE);
            float scale = WidgetPrefs.scale(c, m, id);
            WidgetPrefs.textSize(v, R.id.w_score, 26f, scale);
            WidgetPrefs.textSize(v, R.id.w_reused, 22f, scale);
            WidgetPrefs.textSize(v, R.id.w_breached, 22f, scale);
            WidgetPrefs.textSize(v, R.id.w_nototp, 22f, scale);
            WidgetPrefs.textSize(v, R.id.w_weak, 22f, scale);
            try {
                JSONObject o = raw.length() > 2 ? new JSONObject(raw) : null;
                if (o == null) {
                    set(c, v, "w_hint", "افتح PassAura لتحديث الأرقام");
                    set(c, v, "w_score", "—");
                    blank(c, v);
                } else if (o.optBoolean("hidden", false)) {
                    set(c, v, "w_hint", "الأرقام مخفية من إعدادات التطبيق");
                    set(c, v, "w_score", "•••");
                    blank(c, v);
                } else {
                    int score = o.optInt("score", 0);
                    set(c, v, "w_score", WidgetPrefs.showNumbers(c) ? String.valueOf(score) : "•••");
                    int color = score >= 85 ? 0xFF7DF0B5 : score >= 60 ? 0xFFFFD37A : 0xFFFF9A93;
                    v.setTextColor(res(c, "w_score"), color);
                    String dot = WidgetPrefs.showNumbers(c) ? null : "••";
                    set(c, v, "w_reused", dot != null ? dot : num(o, "reused"));
                    set(c, v, "w_breached", dot != null ? dot : num(o, "breached"));
                    set(c, v, "w_nototp", dot != null ? dot : num(o, "noTotp"));
                    set(c, v, "w_weak", dot != null ? dot : num(o, "weak"));
                    long at = o.optLong("updatedAt", 0);
                    long mins = at > 0 ? Math.max(0, (System.currentTimeMillis() - at) / 60000) : -1;
                    String ago = mins < 0 ? "" : mins < 60 ? "قبل " + mins + " د" : mins < 1440 ? "قبل " + (mins / 60) + " س" : "قبل " + (mins / 1440) + " يوم";
                    boolean never = o.optInt("breached", -1) < 0;
                    set(c, v, "w_hint", (ago.length() > 0 ? "آخر تحديث " + ago : "") + (never ? "  •  فحص التسريبات من الإعدادات" : ""));
                }
            } catch (Exception e) {
                set(c, v, "w_hint", "افتح PassAura لتحديث الأرقام");
            }
            Intent open = new Intent(c, MainActivity.class);
            open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            v.setOnClickPendingIntent(res(c, "w_root"), PendingIntent.getActivity(c, 7330, open, flags));
            m.updateAppWidget(id, v);
        }
    }

    private static int res(Context c, String name) { return c.getResources().getIdentifier(name, "id", c.getPackageName()); }
    private static void set(Context c, RemoteViews v, String id, String text) { v.setTextViewText(res(c, id), text); }
    private static void blank(Context c, RemoteViews v) {
        set(c, v, "w_reused", "—"); set(c, v, "w_breached", "—"); set(c, v, "w_nototp", "—"); set(c, v, "w_weak", "—");
    }
}
