package com.inthesea.passaura;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.view.WindowManager;
import android.widget.Toast;

import com.inthesea.passaura.auth.PassAuraAuth;

/**
 * Re-authentication before a plain CSV leaves the app.
 *
 * Review item (1 Jan 2027): a plain CSV of every password went out through the system file picker on a
 * single tap. The encrypted exports (`.pax`, `.pabackup`) are protected by their own password; a plain
 * CSV is the whole vault in the clear, so it asks for the device lock first and says what is about to
 * leave the device.
 *
 * After a successful confirmation the pending export is resumed in MainActivity (singleTask), which is
 * where the system "save as" picker lives.
 */
public final class ExportGuardActivity extends Activity {

    public static final String EXTRA_RESUME_EXPORT = "pa_resume_export";
    private static final int REQ_CONFIRM = 7102;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        if (state != null) return;

        Intent confirm = PassAuraAuth.buildConfirmIntent(this,
                "تصدير كلمات المرور كنص",
                "الملف CSV غير مشفّر: أي حد يفتحه يقرأ كل كلمات المرور. أكد هويتك للمتابعة");
        if (confirm == null) {
            Toast.makeText(this,
                    "التصدير غير المشفّر يحتاج قفل شاشة أو بصمة. استخدم نسخة .pax المشفّرة بدلًا منه.",
                    Toast.LENGTH_LONG).show();
            com.inthesea.passaura.bridge.PassAuraBridge.cancelPendingExport();
            finish();
            return;
        }
        startActivityForResult(confirm, REQ_CONFIRM);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_CONFIRM) return;
        if (resultCode != RESULT_OK) {
            com.inthesea.passaura.bridge.PassAuraBridge.cancelPendingExport();
            Toast.makeText(this, "لم يتم التصدير: لم تكتمل المصادقة", Toast.LENGTH_SHORT).show();
            finish();
            return;
        }
        Intent resume = new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(EXTRA_RESUME_EXPORT, true);
        startActivity(resume);
        finish();
    }
}
