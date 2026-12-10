package com.inthesea.passaura.widget;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import com.inthesea.passaura.R;

import org.json.JSONObject;

/** Shared, validated appearance and privacy preferences for every PassAura home-screen widget. */
public final class WidgetPrefs {
    private static final String PREFS = "pa_widget";
    private WidgetPrefs() { }

    public static String toJson(Context c) {
        android.content.SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        JSONObject o = new JSONObject();
        try {
            String savedTheme = p.getString("theme", "darkred");
            if (!isKnownTheme(savedTheme)) savedTheme = "darkred";
            o.put("theme", savedTheme);
            o.put("textScale", p.getFloat("text_scale", 1.0f));
            o.put("showLogo", p.getBoolean("show_logo", true));
            o.put("showDetails", p.getBoolean("show_details", true));
            o.put("compact", p.getBoolean("compact", false));
            o.put("showNumbers", p.getBoolean("show_numbers", true));
        } catch (Exception ignored) { }
        return o.toString();
    }

    public static boolean saveFromJson(Context c, String raw) {
        if (raw == null || raw.length() > 2000) return false;
        try {
            JSONObject o = new JSONObject(raw);
            String theme = o.optString("theme", "darkred");
            if (!isKnownTheme(theme)) return false;
            double scale = o.optDouble("textScale", 1.0);
            if (Double.isNaN(scale) || Double.isInfinite(scale)) scale = 1.0;
            scale = Math.max(0.80, Math.min(1.25, scale));
            c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                    .putString("theme", theme)
                    .putFloat("text_scale", (float) scale)
                    .putBoolean("show_logo", o.optBoolean("showLogo", true))
                    .putBoolean("show_details", o.optBoolean("showDetails", true))
                    .putBoolean("compact", o.optBoolean("compact", false))
                    .putBoolean("show_numbers", o.optBoolean("showNumbers", true))
                    .apply();
            refreshAll(c);
            return true;
        } catch (Exception e) { return false; }
    }

    public static int background(Context c, int fallback) {
        String theme = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("theme", "darkred");
        if ("default".equals(theme)) return fallback;
        if (!isKnownTheme(theme)) return R.drawable.widget_bg_dark_red;
        if ("darkred".equals(theme)) return R.drawable.widget_bg_dark_red;
        if ("blue".equals(theme)) return R.drawable.widget_bg_blue;
        if ("purple".equals(theme)) return R.drawable.widget_bg_purple;
        if ("teal".equals(theme)) return R.drawable.widget_bg_teal;
        if ("green".equals(theme)) return R.drawable.widget_bg_green;
        if ("gold".equals(theme)) return R.drawable.widget_bg_gold;
        if ("orange".equals(theme)) return R.drawable.widget_bg_orange;
        return fallback;
    }

    private static boolean isKnownTheme(String theme) {
        return "darkred".equals(theme) || "default".equals(theme) || "blue".equals(theme)
                || "purple".equals(theme) || "teal".equals(theme) || "green".equals(theme)
                || "gold".equals(theme) || "orange".equals(theme);
    }

    public static boolean showLogo(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("show_logo", true); }
    public static boolean showDetails(Context c) {
        android.content.SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        return p.getBoolean("show_details", true) && !p.getBoolean("compact", false);
    }
    public static boolean showNumbers(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("show_numbers", true); }

    public static int minWidth(AppWidgetManager m, int id) {
        try { Bundle b = m.getAppWidgetOptions(id); return b.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 150); }
        catch (Exception e) { return 150; }
    }
    public static int minHeight(AppWidgetManager m, int id) {
        try { Bundle b = m.getAppWidgetOptions(id); return b.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 110); }
        catch (Exception e) { return 110; }
    }
    public static boolean detailsFit(Context c, AppWidgetManager m, int id) {
        return showDetails(c) && minWidth(m, id) >= 105 && minHeight(m, id) >= 82;
    }
    public static float scale(Context c, AppWidgetManager m, int id) {
        float user = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getFloat("text_scale", 1.0f);
        int w = minWidth(m, id), h = minHeight(m, id);
        float physical = Math.min(1.18f, Math.max(0.78f, w / 170.0f));
        if (h < 85) physical *= 0.92f;
        return Math.max(0.72f, Math.min(1.38f, physical * user));
    }
    public static void textSize(RemoteViews v, int id, float baseSp, float factor) {
        try { v.setTextViewTextSize(id, TypedValue.COMPLEX_UNIT_SP, Math.max(9f, baseSp * factor)); }
        catch (Exception ignored) { }
    }
    public static void applyBrand(Context c, RemoteViews v, int imageId, int fallbackIconId) {
        try {
            if (showLogo(c)) {
                v.setImageViewResource(imageId, R.drawable.ic_passaura_launcher);
                v.setViewVisibility(imageId, View.VISIBLE);
                if (fallbackIconId != 0) v.setViewVisibility(fallbackIconId, View.GONE);
            } else {
                v.setViewVisibility(imageId, View.GONE);
                if (fallbackIconId != 0) v.setViewVisibility(fallbackIconId, View.VISIBLE);
            }
        } catch (Exception ignored) { }
    }
    public static void refreshAll(Context c) {
        try { SecurityWidgetProvider.refresh(c); } catch (Throwable ignored) { }
        try { VaultWidgetProvider.refresh(c); } catch (Throwable ignored) { }
        try { FinanceWidgetProvider.refresh(c); } catch (Throwable ignored) { }
        try { CookieWidgetProvider.refresh(c); } catch (Throwable ignored) { }
        try { PaWidgets.refreshAll(c); } catch (Throwable ignored) { }
    }
}
