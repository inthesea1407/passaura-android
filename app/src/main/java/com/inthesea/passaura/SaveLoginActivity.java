package com.inthesea.passaura;

import android.view.WindowManager;
import android.app.Activity;
import android.content.Intent;
import android.view.View;
import com.inthesea.passaura.auth.PassAuraAuth;
import android.os.Bundle;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import org.json.JSONObject;

public class SaveLoginActivity extends Activity {
    private static final int REQ_CONFIRM = 7003;
    private JSONObject login;
    private VaultRecord existingRecord;
    private EditText usernameInput;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        // Prevent Android screenshots, screen recording, and task-switcher previews for this sensitive screen.
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);

        login = PendingLogin.read();

        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setPadding(48, 48, 48, 48);

        TextView title = new TextView(this);
        title.setTextSize(22);

        VaultRecord existing = null;
        boolean willUpdate = false;

        if (login != null) {
            try {
                existing = new VaultRepository(this).findExisting(
                        login.optString("username"),
                        login.optString("domain"),
                        login.optString("packageName"));
                willUpdate = existing != null;
            } catch (Exception ignored) {}
        }

        title.setText(willUpdate
                ? "Update saved password in PassAura?"
                : "Save login to PassAura?");
        layout.addView(title);

        TextView info = new TextView(this);
        String domainText = login == null ? "" : login.optString("domain");
        String userText = login == null ? "" : login.optString("username");
        info.setText(login == null
                ? "No pending login found."
                : ("الموقع: " + (domainText.isEmpty() ? "غير معروف" : domainText)
                    + "\nاسم المستخدم: " + (userText.isEmpty() ? "غير معروف" : userText)
                    + "\n\n"
                    + (willUpdate
                        ? "هذا الحساب موجود بالفعل. سيتم تحديث كلمة المرور بعد المصادقة."
                        : "تم اكتشاف تسجيل دخول جديد. احفظ كلمة المرور في خزنة PassAura؟")));
        info.setPadding(0, 24, 0, 24);
        layout.addView(info);

        TextView usernameLabel = new TextView(this);
        usernameLabel.setText("اسم المستخدم أو البريد الإلكتروني");
        usernameLabel.setTextSize(14);
        layout.addView(usernameLabel);

        usernameInput = new EditText(this);
        usernameInput.setSingleLine(true);
        usernameInput.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        usernameInput.setHint("يمكنك إدخاله إذا لم يتعرف عليه Android");
        usernameInput.setText(login == null ? "" : login.optString("username", ""));
        layout.addView(usernameInput, new LinearLayout.LayoutParams(-1, -2));

        LinearLayout row = new LinearLayout(this);
        Button cancel = new Button(this);
        Button save = new Button(this);

        cancel.setText("Cancel");
        save.setText(willUpdate ? "Update" : "Save");

        row.addView(cancel, new LinearLayout.LayoutParams(0, -2, 1));
        row.addView(save, new LinearLayout.LayoutParams(0, -2, 1));
        layout.addView(row);

        setContentView(layout);

        final VaultRecord existingFinal = existing;

        existingRecord = existingFinal;

        cancel.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                PendingLogin.clear();
                finish();
            }
        });

        save.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                authenticateAndSave(login, existingRecord);
            }
        });
    }

    private void authenticateAndSave(JSONObject login, VaultRecord existingFinal) {
        if (login == null) {
            PendingLogin.clear();
            finish();
            return;
        }
        try {
            login.put("username", usernameInput == null ? login.optString("username", "")
                    : usernameInput.getText().toString().trim());
        } catch (Exception ignored) { }

        Intent intent = PassAuraAuth.buildConfirmIntent(this,
                "تأكيد حفظ كلمة المرور", "PassAura لن يحفظ الاعتماد قبل المصادقة");
        if (intent == null) {
            Toast.makeText(this,
                    "يجب إعداد قفل الشاشة أو البصمة قبل حفظ كلمة المرور", Toast.LENGTH_LONG).show();
            return;
        }
        startActivityForResult(intent, REQ_CONFIRM);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_CONFIRM) return;
        if (resultCode == RESULT_OK) {
            saveAfterAuthentication(login, existingRecord);
        } else {
            Toast.makeText(this, "لم يتم حفظ كلمة المرور: فشلت المصادقة", Toast.LENGTH_SHORT).show();
        }
    }

    private void saveAfterAuthentication(JSONObject login, VaultRecord existingFinal) {
        try {
            // A 3.12 plaintext list is migrated here, and the sealed mirror is opened while the user is
            // authenticated, so the duplicate check can see logins that are already saved.
            AutofillMigration.migrate(this);
            com.inthesea.passaura.autofill.AutofillMirrorStore mirror =
                    com.inthesea.passaura.autofill.AutofillMirror.get(this);
            if (!mirror.sessionOpen()) mirror.openWithUserAuth();
            VaultRecord record = existingFinal == null ? new VaultRecord() : existingFinal;
            record.username = login.optString("username");
            record.password = login.optString("password");
            record.packageName = login.optString("packageName");
            record.domain = login.optString("domain");
            com.inthesea.passaura.autofill.AppCatalogNative.Entry ce = record.domain.isEmpty()
                    ? com.inthesea.passaura.autofill.AppCatalogNative.get(this).byPackage(record.packageName) : null;
            if (ce != null && !ce.financial && !ce.noMatch) record.domain = ce.domain;   // the app's website (catalog)
            record.url = record.domain;
            if (record.name == null || record.name.isEmpty()) {
                record.name = ce != null ? ce.name : (!record.domain.isEmpty() ? record.domain : record.username);
            }
            new VaultRepository(this).upsert(record);
            new VaultRepository(this).logAutofillAudit(
                    "SAVED", "CONFIRM", record.domain, record.packageName,
                    existingFinal == null ? "NEW_LOGIN" : "UPDATED_LOGIN");
            Toast.makeText(this,
                    existingFinal == null ? "تم حفظ كلمة المرور في PassAura" : "تم تحديث كلمة المرور في PassAura",
                    Toast.LENGTH_SHORT).show();
            PendingLogin.clear();
            finish();
        } catch (Exception e) {
            Toast.makeText(this, "تعذر حفظ تسجيل الدخول", Toast.LENGTH_SHORT).show();
        }
    }

}
