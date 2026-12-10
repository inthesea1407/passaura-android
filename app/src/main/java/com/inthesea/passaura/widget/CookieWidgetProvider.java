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

import com.inthesea.passaura.CookieBrowserActivity;
import com.inthesea.passaura.CookieVault;
import com.inthesea.passaura.R;

/** Launches the encrypted Cookie Vault browser and exposes only a snapshot count. */
public class CookieWidgetProvider extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { update(c, m, ids); }
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle options) { update(c, m, new int[]{id}); }
    private static void update(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_cookies);
            v.setInt(R.id.cookie_root, "setBackgroundResource", WidgetPrefs.background(c, R.drawable.widget_bg));
            WidgetPrefs.applyBrand(c, v, R.id.cookie_brand, 0);
            boolean tiny = WidgetPrefs.minWidth(m, id) < 120 || WidgetPrefs.minHeight(m, id) < 88;
            if (tiny) {
                v.setViewVisibility(R.id.cookie_brand, View.GONE);
                v.setViewVisibility(R.id.cookie_title, View.GONE);
            }
            boolean details = WidgetPrefs.detailsFit(c, m, id) && !tiny;
            v.setViewVisibility(R.id.cookie_label, details ? View.VISIBLE : View.GONE);
            v.setViewVisibility(R.id.cookie_hint, details ? View.VISIBLE : View.GONE);
            WidgetPrefs.textSize(v, R.id.cookie_count, 28f, WidgetPrefs.scale(c, m, id));
            int count = CookieVault.count(c);
            v.setTextViewText(R.id.cookie_count, WidgetPrefs.showNumbers(c) ? String.valueOf(count) : "•••");
            Intent in = new Intent(c, CookieBrowserActivity.class);
            int f = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            v.setOnClickPendingIntent(R.id.cookie_root, PendingIntent.getActivity(c, 7332, in, f));
            m.updateAppWidget(id, v);
        }
    }
    public static void refresh(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] ids = m.getAppWidgetIds(new ComponentName(c, CookieWidgetProvider.class));
        if (ids != null && ids.length > 0) update(c, m, ids);
    }
}
