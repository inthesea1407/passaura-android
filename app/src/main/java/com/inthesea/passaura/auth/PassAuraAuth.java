package com.inthesea.passaura.auth;

import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;

/**
 * Device authentication through Android's own lock-screen confirmation UI
 * (PIN / pattern / password / fingerprint, depending on the device).
 * Framework-only: no AndroidX. PassAura never sees the PIN or biometric data.
 */
public final class PassAuraAuth {
    private PassAuraAuth() {}

    public static boolean canAuthenticate(Context context) {
        try {
            KeyguardManager km = (KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE);
            return km != null && km.isDeviceSecure();
        } catch (Exception e) {
            return false;
        }
    }

    /** Returns null when the device has no secure lock screen. */
    public static Intent buildConfirmIntent(Context context, String title, String description) {
        try {
            KeyguardManager km = (KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE);
            if (km == null || !km.isDeviceSecure()) return null;
            return km.createConfirmDeviceCredentialIntent(title, description);
        } catch (Exception e) {
            return null;
        }
    }
}
