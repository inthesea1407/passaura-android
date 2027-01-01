package com.inthesea.passaura;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowManager;
import android.widget.Toast;

import com.inthesea.passaura.auth.PassAuraAuth;

import java.util.ArrayList;
import java.util.List;

/**
 * Manual, user-initiated fallback for apps/browsers that do not expose Autofill fields.
 * Credentials are read only after Android device authentication and copied on explicit tap.
 */
public final class QuickCopyActivity extends Activity {
    private static final int REQ_AUTH = 8117;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private List<VaultRecord> records = new ArrayList<>();

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE,
                WindowManager.LayoutParams.FLAG_SECURE);
        if (state != null) return;

        Intent confirm = PassAuraAuth.buildConfirmIntent(this,
                "فتح النسخ السريع في PassAura",
                "أكد هوية الجهاز قبل عرض الحسابات المحفوظة");
        if (confirm == null) {
            Toast.makeText(this, "فعّل قفل الشاشة أو البصمة أولًا لاستخدام النسخ السريع", Toast.LENGTH_LONG).show();
            finish();
            return;
        }
        startActivityForResult(confirm, REQ_AUTH);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_AUTH) return;
        if (resultCode != RESULT_OK) {
            Toast.makeText(this, "لم تكتمل المصادقة؛ لم يتم عرض أي بيانات", Toast.LENGTH_SHORT).show();
            finish();
            return;
        }
        // The mirror is sealed since 3.13: open it now that the user authenticated (and move a 3.12
        // plaintext list out of the vault container first, if this install still has one).
        try {
            AutofillMigration.migrate(this);
            com.inthesea.passaura.autofill.AutofillMirrorStore mirror =
                    com.inthesea.passaura.autofill.AutofillMirror.get(this);
            if (!mirror.sessionOpen() && mirror.openWithUserAuth() == null) {
                Toast.makeText(this, "تعذر فتح بيانات الملء (" + mirror.lastError() + "). افتح PassAura مرة واحدة ثم حاول.",
                        Toast.LENGTH_LONG).show();
                finish();
                return;
            }
        } catch (Exception e) {
            Toast.makeText(this, "تعذر فتح بيانات الملء", Toast.LENGTH_SHORT).show();
            finish();
            return;
        }
        showAccounts();
    }

    private void showAccounts() {
        try {
            records = new VaultRepository(this).all();
            final ArrayList<VaultRecord> usable = new ArrayList<>();
            final ArrayList<String> labels = new ArrayList<>();
            for (VaultRecord r : records) {
                if (r == null || ((r.username == null || r.username.isEmpty())
                        && (r.password == null || r.password.isEmpty()))) continue;
                usable.add(r);
                String title = (r.name == null || r.name.trim().isEmpty()) ? "حساب محفوظ" : r.name.trim();
                String detail = (r.username == null || r.username.trim().isEmpty()) ? "" : "\n" + r.username.trim();
                String site = (r.domain == null || r.domain.trim().isEmpty()) ? r.url : r.domain;
                if (site != null && !site.trim().isEmpty() && !site.trim().equals(title)) detail += "\n" + site.trim();
                labels.add(title + detail);
            }
            if (usable.isEmpty()) {
                Toast.makeText(this, "لا توجد حسابات جاهزة للنسخ. افتح الخزنة لمزامنة الحسابات أولًا.", Toast.LENGTH_LONG).show();
                finish();
                return;
            }
            new AlertDialog.Builder(this)
                    .setTitle("النسخ السريع · اختر الحساب")
                    .setItems(labels.toArray(new String[0]), new DialogInterface.OnClickListener() {
                        @Override public void onClick(DialogInterface dialog, int which) {
                            if (which >= 0 && which < usable.size()) showCopyOptions(usable.get(which));
                        }
                    })
                    .setNegativeButton("إلغاء", new DialogInterface.OnClickListener() {
                        @Override public void onClick(DialogInterface dialog, int which) { finish(); }
                    })
                    .setOnCancelListener(new DialogInterface.OnCancelListener() {
                        @Override public void onCancel(DialogInterface dialog) { finish(); }
                    })
                    .show();
        } catch (Exception e) {
            Toast.makeText(this, "تعذر قراءة الحسابات المشفّرة", Toast.LENGTH_LONG).show();
            finish();
        }
    }

    private void showCopyOptions(final VaultRecord record) {
        ArrayList<String> actions = new ArrayList<>();
        if (record.username != null && !record.username.isEmpty()) actions.add("نسخ اسم المستخدم");
        if (record.password != null && !record.password.isEmpty()) actions.add("نسخ كلمة المرور");
        final String[] choices = actions.toArray(new String[0]);
        new AlertDialog.Builder(this)
                .setTitle(record.name == null || record.name.isEmpty() ? "نسخ بيانات الحساب" : record.name)
                .setItems(choices, new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface dialog, int which) {
                        String value = choices[which].contains("اسم المستخدم") ? record.username : record.password;
                        copySensitive(value);
                    }
                })
                .setNegativeButton("رجوع", new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface dialog, int which) { showAccounts(); }
                })
                .setOnCancelListener(new DialogInterface.OnCancelListener() {
                    @Override public void onCancel(DialogInterface dialog) { finish(); }
                })
                .show();
    }

    private void copySensitive(final String value) {
        if (value == null || value.isEmpty()) {
            Toast.makeText(this, "لا توجد قيمة لنسخها", Toast.LENGTH_SHORT).show();
            finish();
            return;
        }
        try {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            ClipData clip = ClipData.newPlainText("PassAura", value);
            if (android.os.Build.VERSION.SDK_INT >= 24) {
                android.os.PersistableBundle extras = new android.os.PersistableBundle();
                extras.putBoolean("android.content.extra.IS_SENSITIVE", true);
                clip.getDescription().setExtras(extras);
            }
            cm.setPrimaryClip(clip);
            Toast.makeText(this, "تم النسخ. ستتم محاولة مسح الحافظة بعد 30 ثانية.", Toast.LENGTH_LONG).show();
            handler.postDelayed(new Runnable() {
                @Override public void run() { clearClipboardOnlyIfUnchanged(value); }
            }, 30_000L);
        } catch (Exception e) {
            Toast.makeText(this, "تعذر النسخ إلى الحافظة", Toast.LENGTH_SHORT).show();
        }
        finish();
    }

    private void clearClipboardOnlyIfUnchanged(String expected) {
        try {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            ClipData current = cm.getPrimaryClip();
            if (current == null || current.getItemCount() == 0) return;
            CharSequence value = current.getItemAt(0).coerceToText(this);
            if (value == null || !expected.equals(value.toString())) return;
            if (android.os.Build.VERSION.SDK_INT >= 28) cm.clearPrimaryClip();
            else cm.setPrimaryClip(ClipData.newPlainText("", ""));
        } catch (Exception ignored) { }
    }

    @Override protected void onDestroy() {
        records.clear();
        super.onDestroy();
    }
}
