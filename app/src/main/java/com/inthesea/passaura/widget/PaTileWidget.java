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

/**
 * Shared base for the small PassAura home-screen widgets (2x2 tiles).
 * kind STAT      -> shows one number from the security stats the unlocked app pushes (counts only, never names or passwords)
 * kind SHORTCUT  -> a launcher tile that opens a PassAura screen (the vault still asks for unlock first)
 * kind AUTOFILL  -> shows whether PassAura is the active Android Autofill service
 */
public abstract class PaTileWidget extends AppWidgetProvider {
    protected static final int STAT = 0, SHORTCUT = 1, AUTOFILL = 2;
    static final String PREFS = "pa_widget";

    protected abstract int kind();
    protected abstract int iconRes();   // white PassAura line icon (vector drawable), never an emoji
    protected abstract String title();
    protected abstract int background();
    protected abstract int requestCode();
    /** STAT: JSON key in the stats object. */
    protected String statKey() { return ""; }
    /** STAT: hint under the number. */
    protected String hintFor(int value) { return ""; }
    /** SHORTCUT: big caption in the middle. */
    protected String caption() { return ""; }
    /** SHORTCUT: small hint. */
    protected String shortcutHint() { return ""; }
    /** Where a tap goes. */
    protected Intent target(Context c) {
        Intent in = new Intent(c, MainActivity.class);
        in.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return in;
    }

    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { update(c, m, ids); }

    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle options) {
        update(c, m, new int[]{id});
    }

    public void refresh(Context c) {
        try {
            AppWidgetManager m = AppWidgetManager.getInstance(c);
            int[] ids = m.getAppWidgetIds(new ComponentName(c, getClass()));
            if (ids != null && ids.length > 0) update(c, m, ids);
        } catch (Exception ignored) { }
    }

    private void update(Context c, AppWidgetManager m, int[] ids) {
        String raw = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("stats", "");
        for (int i = 0; i < ids.length; i++) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_tile);
            v.setInt(R.id.wt_root, "setBackgroundResource", WidgetPrefs.background(c, background()));
            v.setImageViewResource(R.id.wt_icon, iconRes());
            WidgetPrefs.applyBrand(c, v, R.id.wt_brand, R.id.wt_icon);
            float scale = WidgetPrefs.scale(c, m, ids[i]);
            boolean details = WidgetPrefs.detailsFit(c, m, ids[i]);
            boolean tiny = WidgetPrefs.minWidth(m, ids[i]) < 100 || WidgetPrefs.minHeight(m, ids[i]) < 88;
            boolean narrow = WidgetPrefs.minWidth(m, ids[i]) < 125;
            if (tiny) {
                v.setViewVisibility(R.id.wt_brand, View.GONE);
                v.setViewVisibility(R.id.wt_icon, View.GONE);
                v.setViewVisibility(R.id.wt_title, View.GONE);
            } else if (narrow) {
                v.setViewVisibility(R.id.wt_brand, View.GONE);
                v.setViewVisibility(R.id.wt_icon, View.GONE);
            }
            v.setViewVisibility(R.id.wt_hint, details ? View.VISIBLE : View.GONE);
            WidgetPrefs.textSize(v, R.id.wt_title, 13f, scale);
            WidgetPrefs.textSize(v, R.id.wt_value, 26f, scale);
            WidgetPrefs.textSize(v, R.id.wt_hint, 10f, scale);
            v.setTextViewText(R.id.wt_title, title());
            String value = "—", hint = "";
            try {
                if (kind() == STAT) {
                    JSONObject o = raw.length() > 2 ? new JSONObject(raw) : null;
                    if (o == null) { hint = "افتح PassAura لتحديث الأرقام"; }
                    else if (o.optBoolean("hidden", false)) { value = "•••"; hint = "الأرقام مخفية من الإعدادات"; }
                    else if (!WidgetPrefs.showNumbers(c)) { value = "•••"; hint = "الأرقام مخفية للخصوصية"; }
                    else {
                        int n = o.optInt(statKey(), -1);
                        if (n < 0) { hint = hintFor(-1); }
                        else { value = String.valueOf(n); hint = hintFor(n); }
                    }
                } else if (kind() == SHORTCUT) {
                    value = caption();
                    hint = shortcutHint();
                } else {
                    boolean on = com.inthesea.passaura.autofill.AutofillStatus.isEnabled(c);
                    value = on ? "مفعّل" : "غير مفعّل";
                    hint = on ? "PassAura هو خدمة الملء التلقائي" : "اضغط لتفعيله من إعدادات الأندرويد";
                }
            } catch (Exception e) { hint = "افتح PassAura لتحديث الأرقام"; }
            v.setTextViewText(R.id.wt_value, value);
            v.setTextViewText(R.id.wt_hint, hint);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            v.setOnClickPendingIntent(R.id.wt_root, PendingIntent.getActivity(c, requestCode(), target(c), flags));
            m.updateAppWidget(ids[i], v);
        }
    }
}
