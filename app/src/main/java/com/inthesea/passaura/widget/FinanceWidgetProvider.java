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
import org.json.JSONObject;
import com.inthesea.passaura.MainActivity;
import com.inthesea.passaura.R;

/** Financial Shield widget: aggregate counts only. Never renders bank names, account IDs, balances or secrets. */
public class FinanceWidgetProvider extends AppWidgetProvider {
    private static final String PREFS = "pa_widget";
    public static void saveStats(Context c, String json) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("finance_stats", json == null ? "" : json).apply();
        refresh(c);
    }
    public static void refresh(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] ids = m.getAppWidgetIds(new ComponentName(c, FinanceWidgetProvider.class));
        if (ids != null && ids.length > 0) new FinanceWidgetProvider().onUpdate(c, m, ids);
    }
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { update(c, m, ids); }
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle options) { update(c, m, new int[]{id}); }
    private void update(Context c, AppWidgetManager m, int[] ids) {
        String raw = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("finance_stats", "");
        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), com.inthesea.passaura.R.layout.widget_finance);
            v.setInt(R.id.finance_root, "setBackgroundResource", WidgetPrefs.background(c, R.drawable.widget_bg));
            WidgetPrefs.applyBrand(c, v, R.id.finance_brand, 0);
            boolean tiny = WidgetPrefs.minWidth(m, id) < 160 || WidgetPrefs.minHeight(m, id) < 88;
            if (tiny) {
                v.setViewVisibility(R.id.finance_brand, View.GONE);
                v.setViewVisibility(R.id.finance_title, View.GONE);
                v.setViewVisibility(R.id.finance_status, View.GONE);
            }
            boolean details = WidgetPrefs.detailsFit(c, m, id) && !tiny;
            v.setViewVisibility(R.id.finance_alerts, details ? View.VISIBLE : View.GONE);
            float scale = WidgetPrefs.scale(c, m, id);
            WidgetPrefs.textSize(v, R.id.finance_count, 30f, scale);
            WidgetPrefs.textSize(v, R.id.finance_status, 12f, scale);
            WidgetPrefs.textSize(v, R.id.finance_alerts, 11f, scale);
            try {
                JSONObject o = raw.length() > 2 ? new JSONObject(raw) : null;
                if (o == null) { v.setTextViewText(com.inthesea.passaura.R.id.finance_count, WidgetPrefs.showNumbers(c) ? "—" : "•••"); v.setTextViewText(com.inthesea.passaura.R.id.finance_status, "افتح PassAura لتحديث الدرع المالي"); v.setTextViewText(com.inthesea.passaura.R.id.finance_alerts, "لا تظهر بيانات مالية على الشاشة"); }
                else if (o.optBoolean("hidden", false)) { v.setTextViewText(com.inthesea.passaura.R.id.finance_count, "•••"); v.setTextViewText(com.inthesea.passaura.R.id.finance_status, "بيانات الدرع المالي مخفية"); v.setTextViewText(com.inthesea.passaura.R.id.finance_alerts, "افتح PassAura بعد إلغاء الإخفاء"); }
                else {
                    int count=o.optInt("count",0), alerts=o.optInt("weak",0)+o.optInt("reused",0)+o.optInt("breached",0);
                    v.setTextViewText(com.inthesea.passaura.R.id.finance_count, WidgetPrefs.showNumbers(c) ? String.valueOf(count) : "•••");
                    v.setTextViewText(com.inthesea.passaura.R.id.finance_status, count==0 ? "لا توجد حسابات مالية مصنفة بعد" : "حساب مالي داخل خزنتك");
                    v.setTextViewText(com.inthesea.passaura.R.id.finance_alerts, alerts==0 ? "لا توجد تنبيهات مرصودة" : "تنبيهات أمنية: " + alerts + "  •  ضعيفة " + o.optInt("weak",0) + " / مكررة " + o.optInt("reused",0) + " / مسربة " + o.optInt("breached",0));
                }
            } catch (Exception e) { v.setTextViewText(com.inthesea.passaura.R.id.finance_count,"—"); v.setTextViewText(com.inthesea.passaura.R.id.finance_status,"افتح PassAura لتحديث الدرع المالي"); v.setTextViewText(com.inthesea.passaura.R.id.finance_alerts,"لا تظهر بيانات مالية على الشاشة"); }
            Intent in = new Intent(c, MainActivity.class); in.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int flags=PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT>=23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            v.setOnClickPendingIntent(com.inthesea.passaura.R.id.finance_root, PendingIntent.getActivity(c,7333,in,flags));
            m.updateAppWidget(id,v);
        }
    }
}
