package com.inthesea.passaura;

import android.view.WindowManager;
import android.app.Activity;
import android.app.AlertDialog;
import android.os.Bundle;
import android.content.DialogInterface;
import android.content.Intent;
import com.inthesea.passaura.auth.PassAuraAuth;
import android.service.autofill.AutofillService;
import android.service.autofill.Dataset;
import android.service.autofill.FillResponse;
import android.view.autofill.AutofillId;
import android.view.autofill.AutofillManager;
import android.view.autofill.AutofillValue;
import android.widget.RemoteViews;
import java.util.ArrayList;

/**
 * Authentication activity used by the Android Autofill framework.
 *
 * Important: returning username/password as arbitrary Activity result extras
 * is NOT enough for Autofill. Android expects a FillResponse in
 * "android.service.autofill.extra.AUTHENTICATION_RESULT". This activity therefore
 * returns a new authenticated FillResponse containing the actual Dataset.
 */
public class AutofillAuthActivity extends Activity {
    public static final String EXTRA_USERNAME = "username";
    public static final String EXTRA_PASSWORD = "password";
    public static final String EXTRA_USER_ID = "user_id";
    public static final String EXTRA_PICK_MODE = "pick_mode";   // true: after unlocking, the user chooses the account from a list
    public static final String EXTRA_USERNAME_IDS = "username_ids";
    public static final String EXTRA_PASSWORD_IDS = "password_ids";
    public static final String EXTRA_DATASET_LABEL = "dataset_label";
    public static final String EXTRA_TRUST_LEVEL = "trust_level";
    public static final String EXTRA_TRUST_CODE = "trust_code";
    public static final String EXTRA_TRUST_REASON = "trust_reason";
    public static final String EXTRA_CURRENT_DOMAIN = "current_domain";
    public static final String EXTRA_CURRENT_PACKAGE = "current_package";
    public static final String EXTRA_OTP_ONLY = "otp_only";   // true: fill the current 2FA code into the code box(es) only
    public static final String EXTRA_OTP_IDS = "otp_ids";

    private static final int REQ_CONFIRM = 7002;
    private String userId;
    private ArrayList<AutofillId> usernameIds = new ArrayList<>();
    private ArrayList<AutofillId> passwordIds = new ArrayList<>();
    private ArrayList<AutofillId> otpIds = new ArrayList<>();

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        // Prevent Android screenshots, screen recording, and task-switcher previews for this sensitive screen.
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        if (com.inthesea.passaura.security.SecurityPolicy.evaluate(this).level == com.inthesea.passaura.security.SecurityPolicy.BLOCK) {
            setResult(RESULT_CANCELED); finish(); return;   // never fill while the app looks attacked / forged
        }
        // Read the request FIRST, also when the activity is recreated while the lock-screen / fingerprint dialog is open.
        // (Before, a recreated instance returned early with userId == null, so after a successful fingerprint nothing was filled.)
        userId = getIntent().getStringExtra(EXTRA_USER_ID);
        ArrayList<AutofillId> u = getIntent().getParcelableArrayListExtra(EXTRA_USERNAME_IDS);
        ArrayList<AutofillId> p = getIntent().getParcelableArrayListExtra(EXTRA_PASSWORD_IDS);
        if (u != null) usernameIds = u;
        if (p != null) passwordIds = p;
        ArrayList<AutofillId> o = getIntent().getParcelableArrayListExtra(EXTRA_OTP_IDS);
        if (o != null) otpIds = o;
        if (state != null) return; // the result is delivered to onActivityResult after recreation

        int trustLevel = getIntent().getIntExtra(EXTRA_TRUST_LEVEL, 0);
        String trustReason = getIntent().getStringExtra(EXTRA_TRUST_REASON);
        if (trustReason == null) trustReason = "";

        if (trustLevel == com.inthesea.passaura.autofill.TrustGuard.CONFIRM) {
            new AlertDialog.Builder(this)
                    .setTitle("تأكيد الملء التلقائي")
                    .setMessage(trustReason + "\n\nPassAura لن يملأ البيانات إلا بعد تأكيدك ثم المصادقة.")
                    .setNegativeButton("إلغاء", new DialogInterface.OnClickListener() {
                        @Override public void onClick(DialogInterface dialog, int which) {
                            new VaultRepository(AutofillAuthActivity.this).logAutofillAudit("CANCELLED", "CONFIRM",
                                    getIntent().getStringExtra(EXTRA_CURRENT_DOMAIN),
                                    getIntent().getStringExtra(EXTRA_CURRENT_PACKAGE),
                                    "USER_CANCELLED");
                            setResult(RESULT_CANCELED);
                            finish();
                        }
                    })
                    .setPositiveButton("متابعة", new DialogInterface.OnClickListener() {
                        @Override public void onClick(DialogInterface dialog, int which) {
                            startAuth();
                        }
                    })
                    .setOnCancelListener(new DialogInterface.OnCancelListener() {
                        @Override public void onCancel(DialogInterface dialog) {
                            setResult(RESULT_CANCELED);
                            finish();
                        }
                    })
                    .show();
        } else {
            startAuth();
        }
    }

    private void startAuth() {
        Intent intent = PassAuraAuth.buildConfirmIntent(this,
                "Unlock PassAura", "Authenticate to autofill this account");
        if (intent == null) {
            setResult(RESULT_CANCELED);
            finish();
            return;
        }
        startActivityForResult(intent, REQ_CONFIRM);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_CONFIRM) return;

        if (resultCode != RESULT_OK) {
            new VaultRepository(this).logAutofillAudit(
                    "AUTH_FAILED", "BLOCK",
                    getIntent().getStringExtra(EXTRA_CURRENT_DOMAIN),
                    getIntent().getStringExtra(EXTRA_CURRENT_PACKAGE),
                    String.valueOf(resultCode));
            setResult(RESULT_CANCELED);
            finish();
            return;
        }

        boolean pick = getIntent().getBooleanExtra(EXTRA_PICK_MODE, false) && (userId == null || userId.isEmpty());
        if (pick) { showPicker(); return; }
        try {
            deliver(new VaultRepository(this).find(userId));
        } catch (Exception e) {
            setResult(RESULT_CANCELED);
            finish();
        }
    }

    /** Manual pick: list the vault accounts (name + masked username) after the device authentication. */
    private void showPicker() {
        try {
            final java.util.List<VaultRecord> all = new java.util.ArrayList<VaultRecord>(new VaultRepository(this).all());
            java.util.Collections.sort(all, new java.util.Comparator<VaultRecord>() {
                @Override public int compare(VaultRecord x, VaultRecord y) {
                    return String.valueOf(x.name).compareToIgnoreCase(String.valueOf(y.name));
                }
            });
            if (getIntent().getBooleanExtra(EXTRA_OTP_ONLY, false)) {
                for (java.util.Iterator<VaultRecord> it = all.iterator(); it.hasNext(); ) {
                    VaultRecord r = it.next();
                    if (r.totp == null || r.totp.isEmpty()) it.remove();
                }
            }
            if (all.isEmpty()) { setResult(RESULT_CANCELED); finish(); return; }
            int n = Math.min(all.size(), 200);
            final String[] labels = new String[n];
            for (int i = 0; i < n; i++) {
                VaultRecord r = all.get(i);
                String u = r.username == null ? "" : r.username;
                int at = u.indexOf('@');
                String masked = u.isEmpty() ? "" : (at > 0 ? u.substring(0, 1) + "•••" + u.substring(at) : (u.length() <= 2 ? u : u.substring(0, 2)) + "•••");
                String nm = (r.name == null || r.name.isEmpty()) ? u : r.name;
                labels[i] = masked.isEmpty() ? nm : nm + "  —  " + masked;
            }
            String where = getIntent().getStringExtra(EXTRA_CURRENT_DOMAIN);
            if (where == null || where.isEmpty()) where = getIntent().getStringExtra(EXTRA_CURRENT_PACKAGE);
            new AlertDialog.Builder(this)
                    .setTitle("اختر الحساب للملء" + (where == null || where.isEmpty() ? "" : " في: " + where))
                    .setItems(labels, new DialogInterface.OnClickListener() {
                        @Override public void onClick(DialogInterface dialog, int which) {
                            VaultRecord chosen = all.get(which);
                            userId = chosen.id;
                            deliver(chosen);
                        }
                    })
                    .setNegativeButton("إلغاء", new DialogInterface.OnClickListener() {
                        @Override public void onClick(DialogInterface dialog, int which) { setResult(RESULT_CANCELED); finish(); }
                    })
                    .setOnCancelListener(new DialogInterface.OnCancelListener() {
                        @Override public void onCancel(DialogInterface dialog) { setResult(RESULT_CANCELED); finish(); }
                    })
                    .show();
        } catch (Exception e) {
            setResult(RESULT_CANCELED);
            finish();
        }
    }

    /** Builds the filled Dataset for the record and returns it to the Autofill framework. */
    private void deliver(VaultRecord record) {
        try {
            if (record == null) { setResult(RESULT_CANCELED); finish(); return; }
            RemoteViews presentation = new RemoteViews(getPackageName(), android.R.layout.simple_list_item_1);
            String label = getIntent().getStringExtra(EXTRA_DATASET_LABEL);
            if (label == null || label.isEmpty() || getIntent().getBooleanExtra(EXTRA_PICK_MODE, false)) label = record.name == null || record.name.isEmpty() ? record.username : record.name;
            presentation.setTextViewText(android.R.id.text1, label);

            Dataset.Builder dataset = new Dataset.Builder();
            if (getIntent().getBooleanExtra(EXTRA_OTP_ONLY, false)) {
                // 2FA code: generated now, never stored in the dataset beforehand and never logged.
                com.inthesea.passaura.autofill.Totp totp = com.inthesea.passaura.autofill.Totp.parse(record.totp);
                String code = totp == null ? null : totp.now();
                if (code == null || otpIds.isEmpty()) { setResult(RESULT_CANCELED); finish(); return; }
                for (AutofillId id : otpIds) dataset.setValue(id, AutofillValue.forText(code), presentation);
                new VaultRepository(this).logAutofillAudit("FILLED", "CONFIRM",
                        getIntent().getStringExtra(EXTRA_CURRENT_DOMAIN), getIntent().getStringExtra(EXTRA_CURRENT_PACKAGE), "OTP_CODE");
                Intent otpReply = new Intent();
                otpReply.putExtra(AutofillManager.EXTRA_AUTHENTICATION_RESULT, dataset.build());
                setResult(RESULT_OK, otpReply);
                finish();
                return;
            }
            // Password-only records are valid when a target app/browser did not expose its username field during save.
            if (record.username != null && !record.username.isEmpty()) {
                for (AutofillId id : usernameIds) dataset.setValue(id, AutofillValue.forText(record.username), presentation);
            }
            if (record.password != null && !record.password.isEmpty()) {
                for (AutofillId id : passwordIds) dataset.setValue(id, AutofillValue.forText(record.password), presentation);
            }
            // Dataset-level authentication: Android expects the filled DATASET back under AutofillManager.EXTRA_AUTHENTICATION_RESULT.
            Dataset filled = dataset.build();

            boolean manual = getIntent().getBooleanExtra(EXTRA_PICK_MODE, false);
            new VaultRepository(this).logAutofillAudit(
                    "FILLED",
                    manual ? "CONFIRM" : (getIntent().getIntExtra(EXTRA_TRUST_LEVEL, 0) == com.inthesea.passaura.autofill.TrustGuard.AUTO ? "AUTO" : "CONFIRM"),
                    getIntent().getStringExtra(EXTRA_CURRENT_DOMAIN),
                    getIntent().getStringExtra(EXTRA_CURRENT_PACKAGE),
                    manual ? "MANUAL_PICK" : getIntent().getStringExtra(EXTRA_TRUST_CODE));

            Intent reply = new Intent();
            reply.putExtra(AutofillManager.EXTRA_AUTHENTICATION_RESULT, filled);
            setResult(RESULT_OK, reply);
        } catch (Exception e) {
            setResult(RESULT_CANCELED);
        }
        finish();
    }
}
