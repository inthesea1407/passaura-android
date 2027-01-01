package com.inthesea.passaura.autofill;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.view.WindowManager;
import android.widget.Toast;

import com.inthesea.passaura.auth.PassAuraAuth;

/**
 * Seals a freshly pushed Autofill mirror.
 *
 * The unlocked web layer hands its logins over while the user has the vault open, but opening the vault
 * with the master password does not authorise the Keystore key that protects the mirror - only a device
 * unlock does. This activity is that step: it runs the system confirmation, then seals the payload that
 * the bridge stashed. If the user cancels, nothing is written and the previous mirror stays as it was.
 *
 * The payload is kept in memory only (it is never put in an Intent, where another app could read it from
 * the recents list).
 */
public final class AutofillSealActivity extends Activity {

    private static volatile String stash;

    public static void stash(String json) {
        stash = json;
    }

    private static String takeStash() {
        String value = stash;
        stash = null;
        return value;
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        if (state != null) return;

        Intent confirm = PassAuraAuth.buildConfirmIntent(this,
                "حماية الملء التلقائي",
                "أكد هويتك لحفظ بيانات الملء التلقائي مشفّرة");
        if (confirm == null) {
            Toast.makeText(this,
                    "فعّل قفل الشاشة أولًا: PassAura لا يحفظ بيانات الملء التلقائي على جهاز بلا قفل",
                    Toast.LENGTH_LONG).show();
            takeStash();
            finish();
            return;
        }
        startActivityForResult(confirm, 7101);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != 7101) return;
        String payload = takeStash();
        if (resultCode != RESULT_OK || payload == null) {
            if (resultCode != RESULT_OK) {
                Toast.makeText(this, "لم يتم حفظ بيانات الملء التلقائي: لم تكتمل المصادقة", Toast.LENGTH_SHORT).show();
            }
            finish();
            return;
        }
        AutofillMirrorStore store = AutofillMirror.get(this);
        boolean ok = store.save(payload);
        Toast.makeText(this,
                ok ? "تم تحديث بيانات الملء التلقائي" : "تعذر حفظ بيانات الملء التلقائي (" + store.lastError() + ")",
                Toast.LENGTH_SHORT).show();
        finish();
    }
}
