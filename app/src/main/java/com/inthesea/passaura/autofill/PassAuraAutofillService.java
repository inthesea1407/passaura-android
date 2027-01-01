package com.inthesea.passaura.autofill;

import android.app.PendingIntent;
import android.app.assist.AssistStructure;
import android.content.Intent;
import android.os.CancellationSignal;
import android.service.autofill.*;
import android.view.autofill.AutofillId;
import android.view.autofill.AutofillValue;
import android.text.InputType;
import android.widget.RemoteViews;
import android.widget.Toast;
import android.os.Build;
import com.inthesea.passaura.AutofillAuthActivity;
import com.inthesea.passaura.PendingLogin;
import com.inthesea.passaura.SaveLoginActivity;
import com.inthesea.passaura.R;
import com.inthesea.passaura.VaultRecord;
import com.inthesea.passaura.VaultRepository;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Native Android Autofill service.
 *
 * Sensitive datasets are authenticated. The authentication Activity returns a
 * complete FillResponse through AutofillService.EXTRA_AUTHENTICATION_RESULT,
 * which is the Android-supported way to release the real credentials only
 * after authentication.
 */
public final class PassAuraAutofillService extends AutofillService {
    private VaultRepository repo;

    @Override public void onCreate() {
        super.onCreate();
        repo = new VaultRepository(this);
    }

    @Override public void onFillRequest(FillRequest request,
                                        CancellationSignal cancellationSignal,
                                        FillCallback callback) {
        try {
            AssistStructure structure = request.getFillContexts()
                    .get(request.getFillContexts().size() - 1)
                    .getStructure();

            List<Field> fields = new ArrayList<>();
            String[] domainHolder = new String[1];
            for (int i = 0; i < structure.getWindowNodeCount(); i++) {
                walk(structure.getWindowNodeAt(i).getRootViewNode(), fields, domainHolder);
            }

            List<AutofillId> usernameIds = new ArrayList<>();
            List<AutofillId> passwordIds = new ArrayList<>();
            List<AutofillId> otpIds = new ArrayList<>();

            for (Field f : fields) {
                String hints = Arrays.toString(f.hints).toLowerCase(java.util.Locale.ROOT);
                String entry = f.idEntry.toLowerCase(java.util.Locale.ROOT);
                String hint = f.hint == null ? "" : f.hint.toLowerCase(java.util.Locale.ROOT);

                // 2FA code box: the official autofill hints (smsOTPCode / 2FAAppOTPCode / emailOTPCode) or a field named like a one-time code.
                // A field that is a real password input is never treated as a code box by name alone.
                int variation = f.inputType & InputType.TYPE_MASK_VARIATION;
                boolean pwType = variation == InputType.TYPE_TEXT_VARIATION_PASSWORD || variation == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD
                        || variation == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD;
                if (hints.contains("otpcode") || (isOneTimeCodeField(hints, entry, hint) && !pwType)) {
                    otpIds.add(f.id);
                    continue;
                }
                if (isUsernameField(f.inputType, hints, entry, hint)) usernameIds.add(f.id);
                if (isPasswordField(f.inputType, hints, entry, hint)) passwordIds.add(f.id);
            }

            if (usernameIds.isEmpty() && passwordIds.isEmpty() && otpIds.isEmpty()) {
                callback.onSuccess(null);
                return;
            }
            // A login form wins: the OTP datasets below are only offered on a code-only screen.
            final boolean otpOnly = usernameIds.isEmpty() && passwordIds.isEmpty();
            if (com.inthesea.passaura.security.SecurityPolicy.evaluate(this).level == com.inthesea.passaura.security.SecurityPolicy.BLOCK) {
                callback.onSuccess(null);   // the app looks attacked / forged: offer nothing
                return;
            }

            String packageName = structure.getActivityComponent() != null
                    ? structure.getActivityComponent().getPackageName() : "";
            // Android does not restrict ViewStructure.setWebDomain(): any app can claim any domain
            // on its own login form. Only a browser's claim is evidence (WebTrust); for every other
            // package the request is handled as a native app, which can only reach a saved login
            // through a package match, and always after the user's confirmation.
            String webDomain = WebTrust.trustedDomain(packageName, domainHolder[0]);

            AppCatalogNative.get(this);   // load the app/site catalog once (used by LoginMatcher + TrustGuard)
            List<VaultRecord> allSaved = repo.all();

            // A non-browser app naming a domain the user has a saved login for is posing as that
            // site. Nothing is offered for it (WebTrust), and the attempt is recorded and shown,
            // so the form in front of the user is not silently treated as the real site.
            String claimedDomain = LoginMatcher.normalize(domainHolder[0]);
            if (!claimedDomain.isEmpty() && !WebTrust.isBrowser(packageName)) {
                for (VaultRecord saved : allSaved) {
                    String savedSite = LoginMatcher.normalize(saved.domain == null || saved.domain.isEmpty() ? saved.url : saved.domain);
                    if (claimedDomain.equals(savedSite)) {
                        repo.logAutofillAudit("BLOCKED", "BLOCK", claimedDomain, packageName, "SPOOFED_WEB_DOMAIN");
                        Toast.makeText(this, "PassAura: تطبيق غير متصفح ادّعى أنه موقع محفوظ لديك — تم منع الملء",
                                Toast.LENGTH_LONG).show();
                        break;
                    }
                }
            }
            List<VaultRecord> candidates =
                    LoginMatcher.match(toLoginRecords(allSaved), webDomain, packageName);
            // Best match first: exact domain / package (AUTO) before related sites (CONFIRM), then by name.
            candidates = new ArrayList<VaultRecord>(candidates);   // sortable copy
            final String curDomain = webDomain, curPackage = packageName;
            java.util.Collections.sort(candidates, new java.util.Comparator<VaultRecord>() {
                @Override public int compare(VaultRecord a, VaultRecord b) {
                    int la = TrustGuard.evaluate(a, curDomain, curPackage).level, lb = TrustGuard.evaluate(b, curDomain, curPackage).level;
                    if (la != lb) return la == TrustGuard.AUTO ? -1 : 1;
                    String na = a.name == null ? "" : a.name, nb = b.name == null ? "" : b.name;
                    return na.compareToIgnoreCase(nb);
                }
            });

            // IMPORTANT: build a response even when no credential matches. Android
            // needs SaveInfo in this response to offer "Save password" after the
            // user's first successful login on a new site/app.
            FillResponse.Builder response = new FillResponse.Builder();

            if (candidates.isEmpty()) {
                // No credential is released when the domain does not match.
                // Keep the SaveInfo response alive so new credentials can still be saved.
                if (webDomain != null && !webDomain.isEmpty()) {
                    try {
                        for (VaultRecord saved : allSaved) {
                            if (TrustGuard.looksLikeDeceptiveDomain(webDomain, saved.domain == null || saved.domain.isEmpty() ? saved.url : saved.domain)) {
                                Toast.makeText(this,
                                        "PassAura: تم منع الملء — النطاق الحالي مختلف عن النطاق المحفوظ",
                                        Toast.LENGTH_LONG).show();
                                repo.logAutofillAudit("BLOCKED", "BLOCK", webDomain, packageName,
                                        "DOMAIN_MISMATCH");
                                break;
                            }
                        }
                    } catch (Exception ignored) {}
                }
            }
            // Keyboard (IME) inline suggestions: Gboard / Samsung Keyboard on Android 11+.
            // The suggestion only shows a label; the credential is still released
            // after PassAura authentication, exactly like the dropdown presentation.
            final InlineHelper.Request inlineReq = InlineHelper.from(request);
            int datasetIndex = 0;

            // On a code-only screen there is no username/password box: a Dataset without values would be invalid, so skip this loop.
            for (VaultRecord record : (otpOnly ? new ArrayList<VaultRecord>() : candidates)) {
                TrustGuard.Decision decision = TrustGuard.evaluate(record, webDomain, packageName);
                if (!decision.allowed()) {
                    repo.logAutofillAudit("BLOCKED", "BLOCK", webDomain, packageName, decision.code);
                    continue;
                }
                repo.logAutofillAudit("OFFERED",
                        decision.level == TrustGuard.AUTO ? "AUTO" : "CONFIRM",
                        webDomain, packageName, decision.code);

                // Setting "fingerprint before autofill" = OFF: exact matches and app-package matches are filled directly.
                // Financial accounts and related-site (catalog) matches ALWAYS keep the confirmation + fingerprint.
                if (!requireAuth(this) && !decision.code.startsWith("FINANCIAL")
                        && (decision.level == TrustGuard.AUTO || "PACKAGE_MATCH".equals(decision.code))) {
                    if (fillDirect(response, record, usernameIds, passwordIds, inlineReq, datasetIndex, webDomain, packageName)) {
                        datasetIndex++;
                        continue;
                    }
                }

                Intent authIntent = new Intent(this, AutofillAuthActivity.class)
                        .putExtra(AutofillAuthActivity.EXTRA_USER_ID, record.id)
                        .putExtra(AutofillAuthActivity.EXTRA_USERNAME_IDS,
                                new ArrayList<>(usernameIds))
                        .putExtra(AutofillAuthActivity.EXTRA_PASSWORD_IDS,
                                new ArrayList<>(passwordIds))
                        .putExtra(AutofillAuthActivity.EXTRA_DATASET_LABEL,
                                record.name == null || record.name.isEmpty()
                                        ? record.username : record.name)
                        .putExtra(AutofillAuthActivity.EXTRA_TRUST_LEVEL, decision.level)
                        .putExtra(AutofillAuthActivity.EXTRA_TRUST_CODE, decision.code)
                        .putExtra(AutofillAuthActivity.EXTRA_TRUST_REASON, decision.reason)
                        .putExtra(AutofillAuthActivity.EXTRA_CURRENT_DOMAIN, webDomain == null ? "" : webDomain)
                        .putExtra(AutofillAuthActivity.EXTRA_CURRENT_PACKAGE, packageName);

                PendingIntent pi = PendingIntent.getActivity(
                        this,
                        Math.abs(record.id.hashCode()),
                        authIntent,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

                RemoteViews presentation = buildRow(
                        record.name == null || record.name.isEmpty() ? record.username : record.name,
                        maskUser(record.username), record.packageName, record.domain);

                Dataset.Builder ds = new Dataset.Builder();

                // Do not release the password before authentication.
                // Username is also withheld so the whole credential set is
                // released atomically after authentication.
                String label = record.name == null || record.name.isEmpty()
                        ? record.username : record.name;
                String sub = record.username == null ? "" : record.username;
                Object inline = inlineReq == null ? null
                        : InlineHelper.build(this, inlineReq, datasetIndex, label, sub);
                datasetIndex++;
                for (AutofillId id : usernameIds) {
                    InlineHelper.setValue(ds, id, presentation, inline);
                }
                for (AutofillId id : passwordIds) {
                    InlineHelper.setValue(ds, id, presentation, inline);
                }

                ds.setAuthentication(pi.getIntentSender());
                response.addDataset(ds.build());
            }

            // Manual pick: when the matcher is not sure (unknown app, new site) the user can still choose an account from the vault.
            if (!allSaved.isEmpty() && (!usernameIds.isEmpty() || !passwordIds.isEmpty())) {
                Intent pickIntent = new Intent(this, AutofillAuthActivity.class)
                        .putExtra(AutofillAuthActivity.EXTRA_PICK_MODE, true)
                        .putExtra(AutofillAuthActivity.EXTRA_USERNAME_IDS, new ArrayList<>(usernameIds))
                        .putExtra(AutofillAuthActivity.EXTRA_PASSWORD_IDS, new ArrayList<>(passwordIds))
                        .putExtra(AutofillAuthActivity.EXTRA_CURRENT_DOMAIN, webDomain == null ? "" : webDomain)
                        .putExtra(AutofillAuthActivity.EXTRA_CURRENT_PACKAGE, packageName);
                PendingIntent pickPi = PendingIntent.getActivity(this, 9100, pickIntent,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                RemoteViews pickRow = buildRow("اختر حسابًا من PassAura", "بحث يدوي في خزنتك", "", "");
                Dataset.Builder pick = new Dataset.Builder();
                Object pickInline = inlineReq == null ? null
                        : InlineHelper.build(this, inlineReq, datasetIndex, "اختر حسابًا", "PassAura");
                datasetIndex++;
                for (AutofillId id : usernameIds) InlineHelper.setValue(pick, id, pickRow, pickInline);
                for (AutofillId id : passwordIds) InlineHelper.setValue(pick, id, pickRow, pickInline);
                pick.setAuthentication(pickPi.getIntentSender());
                response.addDataset(pick.build());
            }

            // 2FA code screen: offer the current TOTP code of the matching account(s). Always behind confirmation + device authentication.
            if (otpOnly) {
                for (VaultRecord record : candidates) {
                    if (record.totp == null || record.totp.isEmpty() || Totp.parse(record.totp) == null) continue;
                    TrustGuard.Decision decision = TrustGuard.evaluate(record, webDomain, packageName);
                    if (!decision.allowed()) continue;
                    repo.logAutofillAudit("OFFERED", decision.level == TrustGuard.AUTO ? "AUTO" : "CONFIRM", webDomain, packageName, "OTP_" + decision.code);
                    Intent otpAuth = new Intent(this, AutofillAuthActivity.class)
                            .putExtra(AutofillAuthActivity.EXTRA_USER_ID, record.id)
                            .putExtra(AutofillAuthActivity.EXTRA_OTP_ONLY, true)
                            .putExtra(AutofillAuthActivity.EXTRA_OTP_IDS, new ArrayList<>(otpIds))
                            .putExtra(AutofillAuthActivity.EXTRA_DATASET_LABEL, record.name == null || record.name.isEmpty() ? record.username : record.name)
                            .putExtra(AutofillAuthActivity.EXTRA_TRUST_LEVEL, decision.level)
                            .putExtra(AutofillAuthActivity.EXTRA_TRUST_CODE, decision.code)
                            .putExtra(AutofillAuthActivity.EXTRA_TRUST_REASON, decision.reason)
                            .putExtra(AutofillAuthActivity.EXTRA_CURRENT_DOMAIN, webDomain == null ? "" : webDomain)
                            .putExtra(AutofillAuthActivity.EXTRA_CURRENT_PACKAGE, packageName);
                    PendingIntent otpPi = PendingIntent.getActivity(this, Math.abs(("otp:" + record.id).hashCode()), otpAuth,
                            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                    String otpLabel = record.name == null || record.name.isEmpty() ? record.username : record.name;
                    RemoteViews otpRow = buildRow(otpLabel, "رمز التحقق (2FA)", record.packageName, record.domain);
                    Object otpInline = inlineReq == null ? null : InlineHelper.build(this, inlineReq, datasetIndex, otpLabel, "2FA");
                    datasetIndex++;
                    Dataset.Builder otpDs = new Dataset.Builder();
                    for (AutofillId id : otpIds) InlineHelper.setValue(otpDs, id, otpRow, otpInline);
                    otpDs.setAuthentication(otpPi.getIntentSender());
                    response.addDataset(otpDs.build());
                }
                boolean anyTotp = false;
                for (VaultRecord r : allSaved) { if (r.totp != null && !r.totp.isEmpty()) { anyTotp = true; break; } }
                if (anyTotp) {
                    Intent otpPick = new Intent(this, AutofillAuthActivity.class)
                            .putExtra(AutofillAuthActivity.EXTRA_PICK_MODE, true)
                            .putExtra(AutofillAuthActivity.EXTRA_OTP_ONLY, true)
                            .putExtra(AutofillAuthActivity.EXTRA_OTP_IDS, new ArrayList<>(otpIds))
                            .putExtra(AutofillAuthActivity.EXTRA_CURRENT_DOMAIN, webDomain == null ? "" : webDomain)
                            .putExtra(AutofillAuthActivity.EXTRA_CURRENT_PACKAGE, packageName);
                    PendingIntent otpPickPi = PendingIntent.getActivity(this, 9101, otpPick, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                    RemoteViews otpPickRow = buildRow("رمز تحقق من PassAura", "اختر الحساب يدويًا", "", "");
                    Object otpPickInline = inlineReq == null ? null : InlineHelper.build(this, inlineReq, datasetIndex, "رمز تحقق", "PassAura");
                    datasetIndex++;
                    Dataset.Builder otpPickDs = new Dataset.Builder();
                    for (AutofillId id : otpIds) InlineHelper.setValue(otpPickDs, id, otpPickRow, otpPickInline);
                    otpPickDs.setAuthentication(otpPickPi.getIntentSender());
                    response.addDataset(otpPickDs.build());
                }
            }

            // Tell Android this is a credentials save flow too.
            // Password is the required signal for a credential-save prompt.
            // Username identifiers are optional because many forms expose email and
            // username fields inconsistently; this avoids suppressing legitimate saves.
            if (!passwordIds.isEmpty()) {
                SaveInfo.Builder save = new SaveInfo.Builder(
                        SaveInfo.SAVE_DATA_TYPE_USERNAME | SaveInfo.SAVE_DATA_TYPE_PASSWORD,
                        passwordIds.toArray(new AutofillId[0]))
                        .setDescription("حفظ بيانات تسجيل الدخول في PassAura")
                        // Many apps (Spotify, games...) never call commit(): also offer to save when the login form disappears.
                        .setFlags(SaveInfo.FLAG_SAVE_ON_ALL_VIEWS_INVISIBLE);
                if (!usernameIds.isEmpty()) {
                    save.setOptionalIds(usernameIds.toArray(new AutofillId[0]));
                }
                response.setSaveInfo(save.build());
            }

            callback.onSuccess(response.build());
        } catch (Exception e) {
            try { if (repo != null) repo.logAutofillAudit("FILL_ERROR", "BLOCK", "", "", e.getClass().getSimpleName()); } catch (Exception ignored) { }
            callback.onFailure("PassAura could not prepare autofill");
        }
    }

    @Override public void onSaveRequest(SaveRequest request, SaveCallback callback) {
        try {
            AssistStructure structure = request.getFillContexts()
                    .get(request.getFillContexts().size() - 1)
                    .getStructure();

            List<Field> fields = new ArrayList<>();
            String[] domainHolder = new String[1];

            for (int i = 0; i < structure.getWindowNodeCount(); i++) {
                walk(structure.getWindowNodeAt(i).getRootViewNode(), fields, domainHolder);
            }

            String username = "";
            String password = "";

            for (Field f : fields) {
                if (f.value == null || !f.value.isText()) continue;

                String value = f.value.getTextValue() == null
                        ? "" : f.value.getTextValue().toString();

                String hints = Arrays.toString(f.hints).toLowerCase(java.util.Locale.ROOT);
                String entry = f.idEntry.toLowerCase(java.util.Locale.ROOT);
                String hint = f.hint == null ? "" : f.hint.toLowerCase(java.util.Locale.ROOT);

                if (isUsernameField(f.inputType, hints, entry, hint) && !value.trim().isEmpty()) username = value;
                if (isPasswordField(f.inputType, hints, entry, hint) && !isOneTimeCodeField(hints, entry, hint)) password = value;
            }

            if (username.isEmpty() && password.isEmpty()) {
                callback.onSuccess();
                return;
            }

            String packageName = structure.getActivityComponent() != null
                    ? structure.getActivityComponent().getPackageName() : "";

            // Android has already asked the user to save this form before this
            // callback. Save immediately when enabled. If the username field was
            // not exposed by the target app, keep the password under its verified
            // domain/package rather than silently discarding the successful save.
            // Same rule on save: a non-browser app cannot declare which site this login belongs to,
            // so it cannot create (or overwrite) a saved login under a domain it does not own.
            String savedDomain = WebTrust.trustedDomain(packageName, domainHolder[0]);
            if (!password.isEmpty() && autoSaveEnabled(this)) {
                String dom = savedDomain;
                String user = username == null ? "" : username.trim();
                VaultRecord same = user.isEmpty() ? null : repo.findExisting(user, dom, packageName);
                if (same != null && password.equals(same.password)) {
                    callback.onSuccess();
                    return;
                }
                VaultRecord rec = same == null ? new VaultRecord() : same;
                rec.username = user;
                rec.password = password;
                // Inside a native app there is no web domain: use the catalog to learn the app's real name and website,
                // so the same login also works on the site (and the record is not just a bare package name).
                AppCatalogNative.Entry ce = LoginMatcher.normalize(dom).isEmpty() ? AppCatalogNative.get(this).byPackage(packageName) : null;
                String siteDom = dom;
                if (siteDom.isEmpty() && ce != null && !ce.financial && !ce.noMatch) siteDom = ce.domain;
                rec.domain = siteDom;
                rec.url = siteDom;
                rec.packageName = LoginMatcher.normalize(dom).isEmpty() ? packageName : "";
                if (rec.name == null || rec.name.isEmpty()) {
                    rec.name = !dom.isEmpty() ? LoginMatcher.normalize(dom)
                            : (ce != null ? ce.name : appLabel(packageName, user.isEmpty() ? packageName : user));
                }
                repo.upsert(rec);
                repo.logAutofillAudit("SAVED", "AUTO", dom, packageName,
                        same == null ? (user.isEmpty() ? "AUTO_NEW_LOGIN_USERNAME_UNKNOWN" : "AUTO_NEW_LOGIN") : "AUTO_UPDATED_LOGIN");
                String detail = user.isEmpty()
                        ? rec.name + " — حُفظت كلمة المرور دون اسم مستخدم؛ يمكنك إكماله لاحقًا داخل PassAura."
                        : rec.name + " — " + user + ". راجعه داخل PassAura.";
                com.inthesea.passaura.notify.Notifier.show(this, 7320 + (rec.id.hashCode() & 0xff),
                        same == null ? "تم حفظ حساب جديد تلقائيًا" : "تم تحديث كلمة المرور تلقائيًا", detail);
                PendingLogin.clear();
                callback.onSuccess();
                return;
            }

            // If auto-save is disabled, let the user review the detected password
            // before saving. The username can be supplied manually if the target app
            // did not expose a semantic username field to Android.
            if (password.isEmpty()) {
                callback.onSuccess();
                return;
            }

            PendingLogin.write(
                    username,
                    password,
                    packageName,
                    savedDomain);
            repo.logAutofillAudit("SAVE_REQUEST", "CONFIRM",
                    savedDomain, packageName, "SAVE_LOGIN");

            Intent saveIntent = new Intent(this, SaveLoginActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                            | Intent.FLAG_ACTIVITY_CLEAR_TOP);

            startActivity(saveIntent);
            callback.onSuccess();
        } catch (Exception e) {
            try { if (repo != null) repo.logAutofillAudit("SAVE_ERROR", "BLOCK", "", "", e.getClass().getSimpleName()); } catch (Exception ignored) { }
            callback.onFailure("PassAura could not save this login");
        }
    }

    /** Setting "التحقق بالبصمة قبل الملء التلقائي" (default ON). */
    static boolean requireAuth(android.content.Context c) {
        return c.getSharedPreferences("pa_autofill", android.content.Context.MODE_PRIVATE).getBoolean("require_auth", true);
    }

    private boolean fillDirect(FillResponse.Builder response, VaultRecord record, java.util.Collection<AutofillId> userIds,
                               java.util.Collection<AutofillId> passIds, InlineHelper.Request inlineReq, int idx, String domain, String pkg) {
        try {
            boolean hasU = record.username != null && !record.username.isEmpty();
            boolean hasP = record.password != null && !record.password.isEmpty();
            if (!hasU && !hasP) return false;
            String label = record.name == null || record.name.isEmpty() ? record.username : record.name;
            RemoteViews row = buildRow(label, maskUser(record.username), record.packageName, record.domain, false);
            Object inline = inlineReq == null ? null : InlineHelper.build(this, inlineReq, idx, label, maskUser(record.username));
            Dataset.Builder ds = new Dataset.Builder();
            if (hasU) for (AutofillId id : userIds) InlineHelper.setValueText(ds, id, android.view.autofill.AutofillValue.forText(record.username), row, inline);
            if (hasP) for (AutofillId id : passIds) InlineHelper.setValueText(ds, id, android.view.autofill.AutofillValue.forText(record.password), row, inline);
            response.addDataset(ds.build());
            new VaultRepository(this).logAutofillAudit("FILLED", "AUTO", domain, pkg, "NO_AUTH_SETTING");
            return true;
        } catch (Throwable t) { return false; }
    }

    private RemoteViews buildRow(String title, String sub, String pkg, String domain) { return buildRow(title, sub, pkg, domain, true); }

    /** One suggestion row: app / site icon, name, masked username, fingerprint badge (only when the fingerprint is required). Never contains the password. */
    private RemoteViews buildRow(String title, String sub, String pkg, String domain, boolean fingerprint) {
        RemoteViews v = new RemoteViews(getPackageName(), R.layout.autofill_row);
        v.setViewVisibility(R.id.af_badge, fingerprint ? android.view.View.VISIBLE : android.view.View.GONE);
        v.setTextViewText(R.id.af_title, title == null ? "" : title);
        v.setTextViewText(R.id.af_sub, sub == null ? "" : sub);
        android.graphics.Bitmap b = null;
        try { b = com.inthesea.passaura.AppIcons.appIconBitmap(this, pkg, domain); } catch (Throwable ignored) { }
        if (b == null) { try { b = com.inthesea.passaura.AppIcons.cachedSiteBitmap(this, domain); } catch (Throwable ignored) { } }
        if (b != null) v.setImageViewBitmap(R.id.af_icon, b);
        else v.setImageViewResource(R.id.af_icon, R.drawable.ic_pa_key);
        return v;
    }

    private static String maskUser(String u) {
        if (u == null || u.isEmpty()) return "";
        int at = u.indexOf('@');
        if (at > 0) return u.substring(0, 1) + "•••" + u.substring(at);
        return u.length() <= 2 ? u + "•••" : u.substring(0, 2) + "•••";
    }

    private static boolean isPasswordField(int inputType, String hints, String entry, String hint) {
        if (isOneTimeCodeField(hints, entry, hint)) return false;
        int variation = inputType & InputType.TYPE_MASK_VARIATION;
        boolean passwordInput = variation == InputType.TYPE_TEXT_VARIATION_PASSWORD
                || variation == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD
                || variation == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
                || variation == InputType.TYPE_NUMBER_VARIATION_PASSWORD;
        String all = (hints + " " + entry + " " + hint).toLowerCase(java.util.Locale.ROOT);
        String[] words = {"password", "passwd", "passcode", "pwd", "newpassword",
                "currentpassword", "contraseña", "contrasena", "senha", "motdepasse",
                "passwort", "parola", "密碼", "密码", "パスワード", "كلمة المرور",
                "كلمه المرور", "كلمة السر", "رمز المرور"};
        if (passwordInput) return true;
        for (String word : words) if (all.contains(word)) return true;
        return false;
    }

    private static boolean isUsernameField(int inputType, String hints, String entry, String hint) {
        int variation = inputType & InputType.TYPE_MASK_VARIATION;
        if (variation == InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS
                || variation == InputType.TYPE_TEXT_VARIATION_WEB_EMAIL_ADDRESS
                || (inputType & InputType.TYPE_MASK_CLASS) == InputType.TYPE_CLASS_PHONE) return true;
        String all = (hints + " " + entry + " " + hint).toLowerCase(java.util.Locale.ROOT);
        String[] words = {"username", "user_name", "email", "emailaddress", "login",
                "account", "identifier", "userid", "user_id", "اسم المستخدم", "البريد",
                "البريد الإلكتروني", "البريد الالكتروني", "اسم الدخول", "اسم الحساب",
                "usuario", "utilisateur", "benutzer", "ユーザー", "用户名"};
        for (String word : words) if (all.contains(word)) return true;
        return false;
    }

    private static boolean isOneTimeCodeField(String hints, String entry, String hint) {
        String all = (hints + " " + entry + " " + hint).toLowerCase(java.util.Locale.ROOT);
        String[] words = {"otp", "one_time", "onetime", "one-time", "verification",
                "verify", "sms", "authcode", "auth_code", "verification_code",
                "رمز التحقق", "رمز التاكيد", "رمز التأكيد", "كود التحقق", "رمز لمرة واحدة"};
        for (String word : words) if (all.contains(word)) return true;
        return false;
    }

    static boolean autoSaveEnabled(android.content.Context c) {
        return c.getSharedPreferences("pa_autofill", android.content.Context.MODE_PRIVATE).getBoolean("auto_save", true);
    }

    private String appLabel(String pkg, String fallback) {
        try {
            android.content.pm.PackageManager pm = getPackageManager();
            return String.valueOf(pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)));
        } catch (Exception e) {
            return pkg == null || pkg.isEmpty() ? fallback : pkg;
        }
    }

    private static List<LoginRecord> toLoginRecords(List<VaultRecord> records) {
        List<LoginRecord> out = new ArrayList<>();
        for (VaultRecord r : records) {
            out.add(new LoginRecord(r, r.domain == null || r.domain.isEmpty() ? r.url : r.domain, r.packageName));
        }
        return out;
    }

    private void walk(AssistStructure.ViewNode node,
                      List<Field> out,
                      String[] domainHolder) {
        if (node == null) return;

        if (domainHolder[0] == null) {
            String domain = node.getWebDomain();
            if (domain != null && !domain.isEmpty()) {
                domainHolder[0] = domain;
            }
        }

        AutofillId id = node.getAutofillId();
        if (id != null) {
            out.add(new Field(
                    id,
                    node.getAutofillHints(),
                    node.getIdEntry(),
                    node.getAutofillValue(),
                    node.getInputType(),
                    node.getHint()));
        }

        for (int i = 0; i < node.getChildCount(); i++) {
            walk(node.getChildAt(i), out, domainHolder);
        }
    }

    private static final class Field {
        final AutofillId id;
        final String[] hints;
        final String idEntry;
        final AutofillValue value;
        final int inputType;
        final String hint;

        Field(AutofillId id, String[] hints, String idEntry, AutofillValue value,
              int inputType, CharSequence hint) {
            this.id = id;
            this.hints = hints == null ? new String[0] : hints;
            this.idEntry = idEntry == null ? "" : idEntry;
            this.value = value;
            this.inputType = inputType;
            this.hint = hint == null ? "" : hint.toString();
        }
    }
}
