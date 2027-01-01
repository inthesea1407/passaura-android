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
import com.inthesea.passaura.AutofillMigration;
import com.inthesea.passaura.SaveLoginActivity;
import com.inthesea.passaura.AutofillAuthActivity;
import com.inthesea.passaura.PendingLogin;
import com.inthesea.passaura.R;
import com.inthesea.passaura.VaultRecord;
import com.inthesea.passaura.VaultRepository;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Native Android Autofill service.
 *
 * 3.13 security change (1 Jan 2027): this service no longer reads the credential list before the user
 * authenticates. 3.12 loaded every saved login and 2FA secret at the moment a form appeared, from a
 * container that a device Keystore key alone could open, and with the "fingerprint before autofill"
 * setting off it filled the password into the page with no prompt at all.
 *
 * Now the mirror is sealed (see {@link AutofillMirrorStore}) and there are exactly two states:
 *
 *  - no session (locked phone, or more than three minutes since the last authentication): one row is
 *    offered, it carries no account name, username or code, and tapping it asks the user to
 *    authenticate. Nothing is decrypted until that succeeds.
 *  - a live session (the owner's rule: one authentication buys three minutes): the mirror is read, the
 *    matching logins are offered, and an exact match fills without asking again. Anything less certain
 *    (a subdomain, a related site, a financial account, a manual pick) still shows its confirmation,
 *    and a 2FA code is always generated when the user taps, not before.
 */
public final class PassAuraAutofillService extends AutofillService {
    private VaultRepository repo;

    @Override public void onCreate() {
        super.onCreate();
        repo = new VaultRepository(this);
        try {
            // A 3.12 install keeps its plaintext mirror inside the vault container: move it out now.
            AutofillMigration.migrate(this);
        } catch (Exception ignored) { }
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
                walk(structure.getWindowNodeAt(i).getRootViewNode(), fields, "", domainHolder);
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

            // Every field that would receive a value has to come from the same page. A form split
            // across a cross-origin frame is never filled, and a browser field with no domain of its
            // own is never filled automatically (review of 1 Jan 2027).
            final java.util.List<String> targetDomains = new java.util.ArrayList<>();
            for (Field f : fields) {
                boolean target = otpOnly ? otpIds.contains(f.id) : (usernameIds.contains(f.id) || passwordIds.contains(f.id));
                if (target) targetDomains.add(f.webDomain);
            }
            final String originVerdict = FieldOrigin.verdict(targetDomains, WebTrust.isBrowser(packageName), webDomain);
            final boolean originOk = FieldOrigin.OK.equals(originVerdict);
            if (!originOk) {
                repo.logAutofillAudit("BLOCKED", "BLOCK", webDomain, packageName, originVerdict);
                Toast.makeText(this, "PassAura: " + FieldOrigin.describe(originVerdict), Toast.LENGTH_LONG).show();
            }

            // The app asking for the fill has to look like an app a user runs, and it has to be the
            // same app that was filled into before (review item, 1 Jan 2027).
            final String appVerdict = checkRequestingApp(packageName);
            if (!RequestingApp.allowed(appVerdict)) {
                repo.logAutofillAudit("BLOCKED", "BLOCK", webDomain, packageName, appVerdict);
                Toast.makeText(this, "PassAura: " + RequestingApp.describe(appVerdict), Toast.LENGTH_LONG).show();
                callback.onSuccess(null);
                return;
            }

            AppCatalogNative.get(this);   // load the app/site catalog once (used by LoginMatcher + TrustGuard)

            final AutofillMirrorStore mirror = AutofillMirror.get(this);
            final long sessionLeft = mirror.sessionRemainingMs();
            final boolean unlocked = AutofillPolicy.sessionValid(sessionLeft);

            // The only time credentials are read is inside a live session. When locked, nothing is read.
            List<VaultRecord> saved = new ArrayList<>();
            if (unlocked) {
                String payload = mirror.sessionPayload();
                if (payload != null) {
                    try {
                        saved = VaultRepository.parse(payload);
                    } catch (Exception e) {
                        saved = new ArrayList<>();
                        repo.logAutofillAudit("MIRROR_ERROR", "BLOCK", webDomain, packageName, e.getClass().getSimpleName());
                    }
                }
            }

            FillResponse.Builder response = new FillResponse.Builder();
            InlineHelper.Request inlineReq = InlineHelper.from(request);
            int datasetIndex = 0;

            if (!originOk) {
                // Nothing is offered for a form whose fields disagree on their source; SaveInfo below
                // still lets Android offer to save a password the user typed.
            } else if (unlocked && !saved.isEmpty()) {
                // A non-browser app naming a domain the user has a saved login for is posing as that
                // site. Nothing is offered for it (WebTrust), and the attempt is recorded and shown.
                warnIfSpoofed(saved, packageName, webDomain);
                if (webDomain != null && !webDomain.isEmpty()) warnIfDeceptive(saved, webDomain, packageName);

                List<VaultRecord> candidates = LoginMatcher.match(toLoginRecords(saved), webDomain, packageName);
                candidates = new ArrayList<VaultRecord>(candidates);
                final String curDomain = webDomain, curPackage = packageName;
                java.util.Collections.sort(candidates, new java.util.Comparator<VaultRecord>() {
                    @Override public int compare(VaultRecord a, VaultRecord b) {
                        int la = TrustGuard.evaluate(a, curDomain, curPackage).level, lb = TrustGuard.evaluate(b, curDomain, curPackage).level;
                        if (la != lb) return la == TrustGuard.AUTO ? -1 : 1;
                        String na = a.name == null ? "" : a.name, nb = b.name == null ? "" : b.name;
                        return na.compareToIgnoreCase(nb);
                    }
                });

                for (VaultRecord record : candidates) {
                    TrustGuard.Decision decision = TrustGuard.evaluate(record, webDomain, packageName);
                    if (!decision.allowed()) {
                        repo.logAutofillAudit("BLOCKED", "BLOCK", webDomain, packageName, decision.code);
                        continue;
                    }
                    if (otpOnly && (record.totp == null || record.totp.isEmpty())) continue;
                    repo.logAutofillAudit("OFFERED",
                            decision.level == TrustGuard.AUTO ? "AUTO" : "CONFIRM",
                            webDomain, packageName, AutofillPolicy.reason(sessionLeft) + " " + decision.code);

                    // Inside the session an exact match fills at once; a 2FA code is always generated on
                    // the tap, and anything less certain keeps its confirmation.
                    if (!otpOnly && AutofillPolicy.mayFillWithoutPrompt(sessionLeft, decision.level)) {
                        if (fillDirect(response, record, usernameIds, passwordIds, inlineReq, datasetIndex, webDomain, packageName)) {
                            datasetIndex++;
                            continue;
                        }
                    }
                    datasetIndex = addAuthDataset(response, record, usernameIds, passwordIds, otpIds, otpOnly,
                            decision, webDomain, packageName, inlineReq, datasetIndex);
                }

                // Manual pick: when the matcher is not sure (unknown app, new site) the user can still
                // choose an account from the vault. Inside the session this is a tap, not a prompt.
                if (!saved.isEmpty() && (!usernameIds.isEmpty() || !passwordIds.isEmpty() || !otpIds.isEmpty())) {
                    datasetIndex = addPickDataset(response, usernameIds, passwordIds, otpIds, otpOnly,
                            webDomain, packageName, inlineReq, datasetIndex);
                }
            } else {
                // Locked, or the three minutes ran out: offer one row and no account data at all.
                String title = mirror.exists() ? "فتح PassAura للملء" : "PassAura: افتح التطبيق مرة واحدة";
                String subtitle = mirror.exists()
                        ? "بعد التحقق من هويتك (بصمة أو قفل الجهاز)"
                        : "لا توجد بيانات ملء محفوظة على هذا الجهاز بعد";
                Intent auth = new Intent(this, AutofillAuthActivity.class)
                        .putExtra(AutofillAuthActivity.EXTRA_PICK_MODE, true)
                        .putExtra(AutofillAuthActivity.EXTRA_OTP_ONLY, otpOnly)
                        .putExtra(AutofillAuthActivity.EXTRA_USERNAME_IDS, new ArrayList<>(usernameIds))
                        .putExtra(AutofillAuthActivity.EXTRA_PASSWORD_IDS, new ArrayList<>(passwordIds))
                        .putExtra(AutofillAuthActivity.EXTRA_OTP_IDS, new ArrayList<>(otpIds))
                        .putExtra(AutofillAuthActivity.EXTRA_CURRENT_DOMAIN, webDomain == null ? "" : webDomain)
                        .putExtra(AutofillAuthActivity.EXTRA_CURRENT_PACKAGE, packageName);
                PendingIntent pi = PendingIntent.getActivity(this, 9200, auth,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                RemoteViews row = buildRow(title, subtitle, packageName, webDomain);
                Object inline = inlineReq == null ? null : InlineHelper.build(this, inlineReq, datasetIndex, title, "PassAura");
                Dataset.Builder ds = new Dataset.Builder();
                for (AutofillId id : usernameIds) InlineHelper.setValue(ds, id, row, inline);
                for (AutofillId id : passwordIds) InlineHelper.setValue(ds, id, row, inline);
                for (AutofillId id : otpIds) InlineHelper.setValue(ds, id, row, inline);
                ds.setAuthentication(pi.getIntentSender());
                response.addDataset(ds.build());
                repo.logAutofillAudit("OFFERED", "AUTH", webDomain, packageName,
                        otpOnly ? "OTP_LOCKED" : "LOCKED");
            }

            // Tell Android this is a credentials save flow too.
            // Password is the required signal for a credential-save prompt.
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

    /** One dataset that leads to the authentication activity for this record. */
    private int addAuthDataset(FillResponse.Builder response, VaultRecord record,
                               List<AutofillId> usernameIds, List<AutofillId> passwordIds, List<AutofillId> otpIds,
                               boolean otpOnly, TrustGuard.Decision decision,
                               String webDomain, String packageName,
                               InlineHelper.Request inlineReq, int datasetIndex) {
        Intent authIntent = new Intent(this, AutofillAuthActivity.class)
                .putExtra(AutofillAuthActivity.EXTRA_USER_ID, record.id)
                .putExtra(AutofillAuthActivity.EXTRA_OTP_ONLY, otpOnly)
                .putExtra(AutofillAuthActivity.EXTRA_USERNAME_IDS, new ArrayList<>(usernameIds))
                .putExtra(AutofillAuthActivity.EXTRA_PASSWORD_IDS, new ArrayList<>(passwordIds))
                .putExtra(AutofillAuthActivity.EXTRA_OTP_IDS, new ArrayList<>(otpIds))
                .putExtra(AutofillAuthActivity.EXTRA_DATASET_LABEL,
                        record.name == null || record.name.isEmpty() ? record.username : record.name)
                .putExtra(AutofillAuthActivity.EXTRA_TRUST_LEVEL, decision.level)
                .putExtra(AutofillAuthActivity.EXTRA_TRUST_CODE, decision.code)
                .putExtra(AutofillAuthActivity.EXTRA_TRUST_REASON, decision.reason)
                .putExtra(AutofillAuthActivity.EXTRA_CURRENT_DOMAIN, webDomain == null ? "" : webDomain)
                .putExtra(AutofillAuthActivity.EXTRA_CURRENT_PACKAGE, packageName);

        PendingIntent pi = PendingIntent.getActivity(this,
                Math.abs((record.id + (otpOnly ? ":otp" : "")).hashCode()),
                authIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        String label = record.name == null || record.name.isEmpty() ? record.username : record.name;
        RemoteViews presentation = buildRow(label, otpOnly ? "رمز التحقق (2FA)" : maskUser(record.username),
                record.packageName, record.domain);
        Object inline = inlineReq == null ? null
                : InlineHelper.build(this, inlineReq, datasetIndex, label, otpOnly ? "2FA" : maskUser(record.username));

        Dataset.Builder ds = new Dataset.Builder();
        // No values before authentication: Android releases the real values only after the activity returns them.
        List<AutofillId> targets = new ArrayList<>();
        if (otpOnly) {
            targets.addAll(otpIds);
        } else {
            targets.addAll(usernameIds);
            targets.addAll(passwordIds);
        }
        if (targets.isEmpty()) targets.addAll(otpIds);
        for (AutofillId id : targets) InlineHelper.setValue(ds, id, presentation, inline);
        ds.setAuthentication(pi.getIntentSender());
        response.addDataset(ds.build());
        return datasetIndex + 1;
    }

    /** One dataset that opens the vault's account list inside the session. */
    private int addPickDataset(FillResponse.Builder response,
                               List<AutofillId> usernameIds, List<AutofillId> passwordIds, List<AutofillId> otpIds,
                               boolean otpOnly, String webDomain, String packageName,
                               InlineHelper.Request inlineReq, int datasetIndex) {
        Intent pickIntent = new Intent(this, AutofillAuthActivity.class)
                .putExtra(AutofillAuthActivity.EXTRA_PICK_MODE, true)
                .putExtra(AutofillAuthActivity.EXTRA_OTP_ONLY, otpOnly)
                .putExtra(AutofillAuthActivity.EXTRA_USERNAME_IDS, new ArrayList<>(usernameIds))
                .putExtra(AutofillAuthActivity.EXTRA_PASSWORD_IDS, new ArrayList<>(passwordIds))
                .putExtra(AutofillAuthActivity.EXTRA_OTP_IDS, new ArrayList<>(otpIds))
                .putExtra(AutofillAuthActivity.EXTRA_CURRENT_DOMAIN, webDomain == null ? "" : webDomain)
                .putExtra(AutofillAuthActivity.EXTRA_CURRENT_PACKAGE, packageName);
        PendingIntent pi = PendingIntent.getActivity(this, 9100, pickIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String title = otpOnly ? "رمز تحقق من PassAura" : "اختر حسابًا من PassAura";
        String sub = otpOnly ? "اختر الحساب يدويًا" : "بحث يدوي في خزنتك";
        RemoteViews row = buildRow(title, sub, "", "");
        Object inline = inlineReq == null ? null : InlineHelper.build(this, inlineReq, datasetIndex, title, "PassAura");
        Dataset.Builder pick = new Dataset.Builder();
        for (AutofillId id : usernameIds) InlineHelper.setValue(pick, id, row, inline);
        for (AutofillId id : passwordIds) InlineHelper.setValue(pick, id, row, inline);
        for (AutofillId id : otpIds) InlineHelper.setValue(pick, id, row, inline);
        pick.setAuthentication(pi.getIntentSender());
        response.addDataset(pick.build());
        return datasetIndex + 1;
    }

    private void warnIfSpoofed(List<VaultRecord> saved, String packageName, String webDomain) {
        try {
            String claimedDomain = LoginMatcher.normalize(webDomain);
            if (claimedDomain.isEmpty() || WebTrust.isBrowser(packageName)) return;
            for (VaultRecord record : saved) {
                String savedSite = LoginMatcher.normalize(record.domain == null || record.domain.isEmpty() ? record.url : record.domain);
                if (claimedDomain.equals(savedSite)) {
                    repo.logAutofillAudit("BLOCKED", "BLOCK", claimedDomain, packageName, "SPOOFED_WEB_DOMAIN");
                    Toast.makeText(this, "PassAura: تطبيق غير متصفح ادّعى أنه موقع محفوظ لديك — تم منع الملء",
                            Toast.LENGTH_LONG).show();
                    return;
                }
            }
        } catch (Exception ignored) { }
    }

    private void warnIfDeceptive(List<VaultRecord> saved, String webDomain, String packageName) {
        try {
            for (VaultRecord record : saved) {
                String savedSite = record.domain == null || record.domain.isEmpty() ? record.url : record.domain;
                if (TrustGuard.looksLikeDeceptiveDomain(webDomain, savedSite)) {
                    Toast.makeText(this, "PassAura: تم منع الملء — النطاق الحالي مختلف عن النطاق المحفوظ",
                            Toast.LENGTH_LONG).show();
                    repo.logAutofillAudit("BLOCKED", "BLOCK", webDomain, packageName, "DOMAIN_MISMATCH");
                    return;
                }
            }
        } catch (Exception ignored) { }
    }

    @Override public void onSaveRequest(SaveRequest request, SaveCallback callback) {
        try {
            AssistStructure structure = request.getFillContexts()
                    .get(request.getFillContexts().size() - 1)
                    .getStructure();

            List<Field> fields = new ArrayList<>();
            String[] domainHolder = new String[1];

            for (int i = 0; i < structure.getWindowNodeCount(); i++) {
                walk(structure.getWindowNodeAt(i).getRootViewNode(), fields, "", domainHolder);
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
                // An existing account is never rewritten from an unconfirmed save. Up to 3.12 the mirror
                // took the submitted password over the stored one, so a page on a saved domain could
                // replace a vault password with no user action. It now goes to the review screen.
                if (same != null) {
                    PendingLogin.write(username, password, packageName, savedDomain);
                    repo.logAutofillAudit("SAVE_REQUEST", "CONFIRM", savedDomain, packageName, "OVERWRITE_EXISTING_LOGIN");
                    startActivity(new Intent(this, SaveLoginActivity.class)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP));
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

            Intent saveIntent = new Intent(this, com.inthesea.passaura.SaveLoginActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                            | Intent.FLAG_ACTIVITY_CLEAR_TOP);

            startActivity(saveIntent);
            callback.onSuccess();
        } catch (Exception e) {
            try { if (repo != null) repo.logAutofillAudit("SAVE_ERROR", "BLOCK", "", "", e.getClass().getSimpleName()); } catch (Exception ignored) { }
            callback.onFailure("PassAura could not save this login");
        }
    }

    /** Fills a record inside a live session, without a new prompt. Only for exact matches. */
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
            if (hasU) for (AutofillId id : userIds) ds.setValue(id, AutofillValue.forText(record.username), row);
            if (hasP) for (AutofillId id : passIds) ds.setValue(id, AutofillValue.forText(record.password), row);
            response.addDataset(ds.build());
            repo.logAutofillAudit("FILLED", "AUTO", domain, pkg, AutofillPolicy.reason(AutofillPolicy.SESSION_WINDOW_MS));
            return true;
        } catch (Throwable t) { return false; }
    }

    /**
     * Checks the app behind a fill request: debuggable, test-only, or signed by a certificate this
     * device has not seen for that package before. Browsers skip the signer pin (they are a fixed
     * allowlist and are often updated by the system, which is not a hijack signal).
     *
     * The signature is not checked against a published list - no such list exists for third-party
     * apps - so this is trust on first use plus a refusal of the shapes a repackaged build takes.
     */
    private String checkRequestingApp(String packageName) {
        if (packageName == null || packageName.isEmpty()) return RequestingApp.SIGNER_MISSING;
        if (WebTrust.isBrowser(packageName)) return RequestingApp.OK;
        try {
            android.content.pm.PackageManager pm = getPackageManager();
            android.content.pm.ApplicationInfo info = pm.getApplicationInfo(packageName, 0);
            boolean debuggable = (info.flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0;
            boolean testOnly = (info.flags & android.content.pm.ApplicationInfo.FLAG_TEST_ONLY) != 0;
            String signer = signerOf(pm, packageName);
            android.content.SharedPreferences prefs = getSharedPreferences("pa_autofill", MODE_PRIVATE);
            String seen = prefs.getString("signer:" + packageName, "");
            String verdict = RequestingApp.decide(debuggable, testOnly, seen, signer);
            if (RequestingApp.OK.equals(verdict) && seen.isEmpty() && !signer.isEmpty()) {
                prefs.edit().putString("signer:" + packageName, signer).apply();
            }
            return verdict;
        } catch (Exception e) {
            return RequestingApp.SIGNER_MISSING;
        }
    }

    /** SHA-256 of the package's signing certificate, lowercase hex, or "" when it cannot be read. */
    private static String signerOf(android.content.pm.PackageManager pm, String packageName) {
        try {
            android.content.pm.PackageInfo info;
            if (android.os.Build.VERSION.SDK_INT >= 28) {
                info = pm.getPackageInfo(packageName, android.content.pm.PackageManager.GET_SIGNING_CERTIFICATES);
                if (info.signingInfo == null) return "";
                android.content.pm.Signature[] signatures = info.signingInfo.hasMultipleSigners()
                        ? info.signingInfo.getApkContentsSigners()
                        : info.signingInfo.getSigningCertificateHistory();
                if (signatures == null || signatures.length == 0) return "";
                return sha256(signatures[0].toByteArray());
            }
            info = pm.getPackageInfo(packageName, android.content.pm.PackageManager.GET_SIGNATURES);
            if (info.signatures == null || info.signatures.length == 0) return "";
            return sha256(info.signatures[0].toByteArray());
        } catch (Exception e) {
            return "";
        }
    }

    private static String sha256(byte[] bytes) {
        try {
            byte[] digest = java.security.MessageDigest.getInstance("SHA-256").digest(bytes);
            StringBuilder out = new StringBuilder(digest.length * 2);
            for (byte b : digest) out.append(String.format(java.util.Locale.ROOT, "%02x", b & 0xff));
            return out.toString();
        } catch (Exception e) {
            return "";
        }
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

    /**
     * Collects the fields, and remembers which page each one belongs to.
     *
     * The first WebDomain in the tree used to decide the whole form. A page with a cross-origin frame
     * can put its password box inside that frame while the outer page carries the domain of a saved
     * login, so the domain is now carried down the tree per node and stored on every field: a node
     * that declares a domain starts a new source, its children inherit it, and a fill needs every
     * field that would receive a value to agree (FieldOrigin).
     */
    private void walk(AssistStructure.ViewNode node,
                      List<Field> out,
                      String inheritedDomain,
                      String[] pageDomain) {
        if (node == null) return;

        String declared = node.getWebDomain();
        String domain = declared == null || declared.isEmpty() ? inheritedDomain : declared;
        if (pageDomain[0] == null && domain != null && !domain.isEmpty()) {
            pageDomain[0] = domain;   // the outermost source: what the browser asserts for the page
        }

        AutofillId id = node.getAutofillId();
        if (id != null) {
            out.add(new Field(
                    id,
                    node.getAutofillHints(),
                    node.getIdEntry(),
                    node.getAutofillValue(),
                    node.getInputType(),
                    node.getHint(),
                    domain == null ? "" : domain));
        }

        for (int i = 0; i < node.getChildCount(); i++) {
            walk(node.getChildAt(i), out, domain, pageDomain);
        }
    }

    private static final class Field {
        final AutofillId id;
        final String[] hints;
        final String idEntry;
        final AutofillValue value;
        final int inputType;
        final String hint;
        /** The page this field belongs to: nearest ViewNode.getWebDomain(), empty inside a native app. */
        final String webDomain;

        Field(AutofillId id, String[] hints, String idEntry, AutofillValue value,
              int inputType, CharSequence hint, String webDomain) {
            this.id = id;
            this.hints = hints == null ? new String[0] : hints;
            this.idEntry = idEntry == null ? "" : idEntry;
            this.value = value;
            this.inputType = inputType;
            this.hint = hint == null ? "" : hint.toString();
            this.webDomain = webDomain == null ? "" : webDomain;
        }
    }
}
