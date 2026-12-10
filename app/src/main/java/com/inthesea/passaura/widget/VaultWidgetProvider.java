package com.inthesea.passaura.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

import com.inthesea.passaura.MainActivity;
import com.inthesea.passaura.R;
import org.json.JSONObject;

/** Shows aggregate vault counts only. Never renders usernames or credentials. */
public class VaultWidgetProvider extends AppWidgetProvider {
    public static void saveStats(Context c, String json) {
        c.getSharedPreferences("pa_widget", 0).edit().putString("stats", json == null ? "" : json).apply();
        refresh(c);
    }
    public static void refresh(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] ids = m.getAppWidgetIds(new ComponentName(c, VaultWidgetProvider.class));
        if (ids != null) update(c, m, ids);
    }
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { update(c, m, ids); }
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle options) { update(c, m, new int[]{id}); }
    private static void update(Context c, AppWidgetManager m, int[] ids) {
        String raw = c.getSharedPreferences("pa_widget", 0).getString("stats", "{}");
        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_vault);
            v.setInt(R.id.vault_root, "setBackgroundResource", WidgetPrefs.background(c, R.drawable.widget_bg));
            WidgetPrefs.applyBrand(c, v, R.id.vault_brand, 0);
            boolean tiny = WidgetPrefs.minWidth(m, id) < 120 || WidgetPrefs.minHeight(m, id) < 88;
            if (tiny) {
                v.setViewVisibility(R.id.vault_brand, View.GONE);
                v.setViewVisibility(R.id.vault_title, View.GONE);
            }
            boolean details = WidgetPrefs.detailsFit(c, m, id) && !tiny;
            v.setViewVisibility(R.id.vault_label, details ? View.VISIBLE : View.GONE);
            v.setViewVisibility(R.id.vault_score, details ? View.VISIBLE : View.GONE);
            float scale = WidgetPrefs.scale(c, m, id);
            WidgetPrefs.textSize(v, R.id.vault_count, 28f, scale);
            try {
                JSONObject o = new JSONObject(raw);
                if (!WidgetPrefs.showNumbers(c) || o.optBoolean("hidden", false)) v.setTextViewText(R.id.vault_count, "•••");
                else v.setTextViewText(R.id.vault_count, String.valueOf(o.optInt("total", 0)));
                v.setTextViewText(R.id.vault_score, o.optBoolean("hidden", false) ? "الأرقام مخفية" : "الأمان " + o.optInt("score", 0) + "/100");
            } catch (Exception e) {
                v.setTextViewText(R.id.vault_count, "—");
                v.setTextViewText(R.id.vault_score, "افتح PassAura للتحديث");
            }
            Intent in = new Intent(c, MainActivity.class);
            int f = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            v.setOnClickPendingIntent(R.id.vault_root, PendingIntent.getActivity(c, 7331, in, f));
            m.updateAppWidget(id, v);
        }
    }
}
