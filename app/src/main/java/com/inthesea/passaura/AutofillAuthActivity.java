package com.inthesea.passaura;

import android.view.WindowManager;
import android.app.Activity;
import android.app.AlertDialog;
import android.os.Bundle;
import android.content.DialogInterface;
import android.content.Intent;
import com.inthesea.passaura.auth.PassAuraAuth;
import com.inthesea.passaura.autofill.AutofillMirror;
import com.inthesea.passaura.autofill.AutofillMirrorStore;
import com.inthesea.passaura.autofill.AutofillPolicy;
import com.inthesea.passaura.autofill.LoginMatcher;
import com.inthesea.passaura.autofill.LoginRecord;
import com.inthesea.passaura.autofill.TrustGuard;
import com.inthesea.passaura.autofill.Totp;
import android.service.autofill.Dataset;
import android.view.autofill.AutofillId;
import android.view.autofill.AutofillManager;
import android.view.autofill.AutofillValue;
import android.widget.RemoteViews;
import android.widget.Toast;
import java.util.ArrayList;
import java.util.List;

/**
 * The authentication step of Autofill, and the only place a credential is released.
 *
 * What changed in 3.13 (1 Jan 2027): 3.12 read the whole credential list before this activity ran, and
 * with the fingerprint setting off it filled straight into the page. Now the service holds no record
 * until this activity has authenticated the user and opened the sealed mirror, and the owner's rule
 * applies: one authentication buys a 3-minute session, and the next fill after it asks again.
 *
 * Inside a live session a fill needs no second prompt (the session key exists only in memory and only
 * for those three minutes), but a match that is not exact - a subdomain, a related site, a financial
 * account, a manual pick - still shows its confirmation.
 */
public class AutofillAuthActivity extends Activity {
    public static final String EXTRA_USERNAME = "username";
    public static final String EXTRA_PASSWORD = "password";
    public static final String EXTRA_USER_ID = "user_id";
    public static final String EXTRA_PICK_MODE = "pick_mode";   // true: the user chooses the account from a list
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
    private boolean otpOnly;
    private String webDomain = "";
    private String packageName = "";

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        // Prevent Android screenshots, screen recording, and task-switcher previews for this sensitive screen.
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        if (com.inthesea.passaura.security.SecurityPolicy.evaluate(this).level == com.inthesea.passaura.security.SecurityPolicy.BLOCK) {
            setResult(RESULT_CANCELED); finish(); return;   // never fill while the app looks attacked / forged
        }
        // Read the request FIRST, also when the activity is recreated while the lock-screen / fingerprint dialog is open.
        userId = getIntent().getStringExtra(EXTRA_USER_ID);
        ArrayList<AutofillId> u = getIntent().getParcelableArrayListExtra(EXTRA_USERNAME_IDS);
        ArrayList<AutofillId> p = getIntent().getParcelableArrayListExtra(EXTRA_PASSWORD_IDS);
        if (u != null) usernameIds = u;
        if (p != null) passwordIds = p;
        ArrayList<AutofillId> o = getIntent().getParcelableArrayListExtra(EXTRA_OTP_IDS);
        if (o != null) otpIds = o;
        otpOnly = getIntent().getBooleanExtra(EXTRA_OTP_ONLY, false);
        webDomain = getIntent().getStringExtra(EXTRA_CURRENT_DOMAIN);
        if (webDomain == null) webDomain = "";
        packageName = getIntent().getStringExtra(EXTRA_CURRENT_PACKAGE);
        if (packageName == null) packageName = "";
        if (state != null) return; // the result is delivered to onActivityResult after recreation

        if (AutofillPolicy.sessionValid(AutofillMirror.get(this).sessionRemainingMs())) {
            // A fill inside the three minutes: the user already authenticated for this session.
            proceed();
        } else {
            startAuth();
        }
    }

    private void startAuth() {
        Intent intent = PassAuraAuth.buildConfirmIntent(this,
                "فتح PassAura للملء",
                "أكد هويتك لملء بيانات الدخول (صالحة ٣ دقائق)");
        if (intent == null) {
            Toast.makeText(this,
                    "الملء التلقائي يحتاج قفل شاشة أو بصمة على هذا الجهاز. فعّل قفل الشاشة ثم حاول مرة أخرى.",
                    Toast.LENGTH_LONG).show();
            audit("AUTH_UNAVAILABLE", "BLOCK", "NO_SECURE_LOCK");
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
            audit("AUTH_FAILED", "BLOCK", String.valueOf(resultCode));
            setResult(RESULT_CANCELED);
            finish();
            return;
        }
        proceed();
    }

    /**
     * After a successful authentication: migrate a 3.12 mirror if one is still in the vault container,
     * open the sealed mirror (this starts the three-minute session), then decide what to fill.
     */
    private void proceed() {
        try {
            AutofillMigration.migrate(this);   // safe to call every time; does work only when needed

            AutofillMirrorStore store = AutofillMirror.get(this);
            if (!store.sessionOpen() && store.openWithUserAuth() == null) {
                Toast.makeText(this, "تعذر فتح بيانات الملء (" + store.lastError() + "). افتح PassAura مرة واحدة ثم حاول.",
                        Toast.LENGTH_LONG).show();
                audit("MIRROR_LOCKED", "BLOCK", store.lastError());
                setResult(RESULT_CANCELED);
                finish();
                return;
            }
            decide();
        } catch (Exception e) {
            setResult(RESULT_CANCELED);
            finish();
        }
    }

    private void decide() {
        try {
            List<VaultRecord> all = new VaultRepository(this).all();
            if (all.isEmpty()) {
                Toast.makeText(this, "لا توجد بيانات ملء محفوظة. افتح PassAura لمزامنة الحسابات أولًا.", Toast.LENGTH_LONG).show();
                setResult(RESULT_CANCELED);
                finish();
                return;
            }

            // A record named by the row the user tapped.
            if (userId != null && !userId.isEmpty()) {
                VaultRecord record = null;
                for (VaultRecord candidate : all) if (userId.equals(candidate.id)) { record = candidate; break; }
                if (record == null) {
                    setResult(RESULT_CANCELED);
                    finish();
                    return;
                }
                TrustGuard.Decision decision = TrustGuard.evaluate(record, webDomain, packageName);
                if (!decision.allowed()) {
                    audit("BLOCKED", "BLOCK", decision.code);
                    Toast.makeText(this, decision.reason, Toast.LENGTH_LONG).show();
                    setResult(RESULT_CANCELED);
                    finish();
                    return;
                }
                if (decision.needsConfirmation()) {
                    confirmThen(record, decision);
                } else {
                    deliver(record);
                }
                return;
            }

            // Otherwise: the exact match fills, several matches (or none) show the account list.
            List<VaultRecord> candidates = allowedMatches(all);
            if (candidates.isEmpty()) {
                Toast.makeText(this, "لا يوجد حساب مطابق لهذا الموقع أو التطبيق في خزنتك.", Toast.LENGTH_LONG).show();
                audit("NO_MATCH", "BLOCK", "NO_MATCH");
                setResult(RESULT_CANCELED);
                finish();
                return;
            }
            if (candidates.size() == 1) {
                VaultRecord only = candidates.get(0);
                TrustGuard.Decision decision = TrustGuard.evaluate(only, webDomain, packageName);
                if (decision.needsConfirmation()) confirmThen(only, decision);
                else deliver(only);
                return;
            }
            showPicker(candidates);
        } catch (Exception e) {
            setResult(RESULT_CANCELED);
            finish();
        }
    }

    /** Records that pass TrustGuard for this page, best first. */
    private List<VaultRecord> allowedMatches(List<VaultRecord> all) {
        List<VaultRecord> matched = LoginMatcher.match(LoginMatcher.from(all), webDomain, packageName);
        List<VaultRecord> allowed = new ArrayList<>();
        for (VaultRecord record : matched) {
            if (otpOnly && (record.totp == null || record.totp.isEmpty() || Totp.parse(record.totp) == null)) continue;
            if (!TrustGuard.evaluate(record, webDomain, packageName).allowed()) continue;
            allowed.add(record);
        }
        java.util.Collections.sort(allowed, new java.util.Comparator<VaultRecord>() {
            @Override public int compare(VaultRecord a, VaultRecord b) {
                int la = TrustGuard.evaluate(a, webDomain, packageName).level, lb = TrustGuard.evaluate(b, webDomain, packageName).level;
                if (la != lb) return la == TrustGuard.AUTO ? -1 : 1;
                return String.valueOf(a.name).compareToIgnoreCase(String.valueOf(b.name));
            }
        });
        return allowed;
    }

    private void confirmThen(final VaultRecord record, TrustGuard.Decision decision) {
        String reason = decision.reason == null ? "" : decision.reason;
        new AlertDialog.Builder(this)
                .setTitle("تأكيد الملء التلقائي")
                .setMessage(reason + "\n\nPassAura لن يملأ البيانات إلا بعد تأكيدك.")
                .setNegativeButton("إلغاء", new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface dialog, int which) {
                        audit("CANCELLED", "CONFIRM", "USER_CANCELLED");
                        setResult(RESULT_CANCELED);
                        finish();
                    }
                })
                .setPositiveButton("متابعة", new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface dialog, int which) { deliver(record); }
                })
                .setOnCancelListener(new DialogInterface.OnCancelListener() {
                    @Override public void onCancel(DialogInterface dialog) { setResult(RESULT_CANCELED); finish(); }
                })
                .show();
    }

    /** Manual pick: list the accounts that are allowed for this page (name + masked username). */
    private void showPicker(final List<VaultRecord> records) {
        try {
            int n = Math.min(records.size(), 200);
            final String[] labels = new String[n];
            for (int i = 0; i < n; i++) {
                VaultRecord r = records.get(i);
                String u = r.username == null ? "" : r.username;
                int at = u.indexOf('@');
                String masked = u.isEmpty() ? "" : (at > 0 ? u.substring(0, 1) + "•••" + u.substring(at) : (u.length() <= 2 ? u : u.substring(0, 2)) + "•••");
                String nm = (r.name == null || r.name.isEmpty()) ? u : r.name;
                labels[i] = masked.isEmpty() ? nm : nm + "  —  " + masked;
            }
            String where = webDomain.isEmpty() ? packageName : webDomain;
            new AlertDialog.Builder(this)
                    .setTitle("اختر الحساب للملء" + (where.isEmpty() ? "" : " في: " + where))
                    .setItems(labels, new DialogInterface.OnClickListener() {
                        @Override public void onClick(DialogInterface dialog, int which) {
                            VaultRecord chosen = records.get(which);
                            TrustGuard.Decision decision = TrustGuard.evaluate(chosen, webDomain, packageName);
                            if (!decision.allowed()) {
                                audit("BLOCKED", "BLOCK", decision.code);
                                setResult(RESULT_CANCELED);
                                finish();
                                return;
                            }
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
            if (label == null || label.isEmpty() || getIntent().getBooleanExtra(EXTRA_PICK_MODE, false)) {
                label = record.name == null || record.name.isEmpty() ? record.username : record.name;
            }
            presentation.setTextViewText(android.R.id.text1, label);

            Dataset.Builder dataset = new Dataset.Builder();
            if (otpOnly) {
                // 2FA code: generated now, never stored in the dataset beforehand and never logged.
                Totp totp = Totp.parse(record.totp);
                String code = totp == null ? null : totp.now();
                if (code == null || otpIds.isEmpty()) { setResult(RESULT_CANCELED); finish(); return; }
                for (AutofillId id : otpIds) dataset.setValue(id, AutofillValue.forText(code), presentation);
                audit("FILLED", "CONFIRM", "OTP_CODE");
                reply(dataset.build());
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
            audit("FILLED",
                    manual ? "CONFIRM" : (getIntent().getIntExtra(EXTRA_TRUST_LEVEL, 0) == TrustGuard.AUTO ? "AUTO" : "CONFIRM"),
                    manual ? "MANUAL_PICK" : getIntent().getStringExtra(EXTRA_TRUST_CODE));
            reply(filled);
        } catch (Exception e) {
            setResult(RESULT_CANCELED);
            finish();
        }
    }

    private void reply(Dataset filled) {
        Intent reply = new Intent();
        reply.putExtra(AutofillManager.EXTRA_AUTHENTICATION_RESULT, filled);
        setResult(RESULT_OK, reply);
        finish();
    }

    private void audit(String action, String trust, String reason) {
        try {
            new VaultRepository(this).logAutofillAudit(action, trust, webDomain, packageName, reason);
        } catch (Exception ignored) { }
    }
}
