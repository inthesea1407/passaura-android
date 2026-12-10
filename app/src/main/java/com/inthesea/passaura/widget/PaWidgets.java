package com.inthesea.passaura.widget;

import android.content.Context;

/** Refreshes every home-screen widget after new stats arrive or the app returns to the foreground. */
public final class PaWidgets {
    private PaWidgets() {}
    public static void refreshAll(Context c) {
        try {
            new WeakWidgetProvider().refresh(c);
            new ReusedWidgetProvider().refresh(c);
            new NoTwoFaWidgetProvider().refresh(c);
            new BreachedWidgetProvider().refresh(c);
            new OldPasswordsWidgetProvider().refresh(c);
            new FavoritesWidgetProvider().refresh(c);
            new AutofillWidgetProvider().refresh(c);
        } catch (Throwable ignored) { }
    }
}
