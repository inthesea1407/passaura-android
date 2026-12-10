package com.inthesea.passaura.autofill;

import android.content.Context;
import android.provider.Settings;

/** Works on every API level (AutofillManager.getAutofillServiceComponentName needs API 28). */
public final class AutofillStatus {
    private AutofillStatus() {}

    public static boolean isEnabled(Context c) {
        try {
            String v = Settings.Secure.getString(c.getContentResolver(), "autofill_service");
            return v != null && v.startsWith(c.getPackageName() + "/");
        } catch (Exception e) {
            return false;
        }
    }
}
