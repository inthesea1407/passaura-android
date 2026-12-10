package com.inthesea.passaura;

import android.view.WindowManager;
import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import com.inthesea.passaura.auth.PassAuraAuth;

public class AuthActivity extends Activity {
    public static final String EXTRA_WEB_UNLOCK = "web_unlock";
    private static final int REQ_CONFIRM = 7001;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        // Prevent Android screenshots, screen recording, and task-switcher previews for this sensitive screen.
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        if (state != null) return; // result is delivered after recreation
        Intent intent = PassAuraAuth.buildConfirmIntent(this, "Unlock PassAura", "افتح خزنة PassAura");
        if (intent == null) {
            setResult(RESULT_CANCELED);
            finish();
            return;
        }
        startActivityForResult(intent, REQ_CONFIRM);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        setResult(requestCode == REQ_CONFIRM && resultCode == RESULT_OK ? RESULT_OK : RESULT_CANCELED);
        finish();
    }
}
