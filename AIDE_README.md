# PassAura — AIDE Clean

This is the AIDE-oriented Android project.

## Open in AIDE
Open the directory that contains:
- settings.gradle
- build.gradle
- app/

Then allow Gradle to sync.

## Build target (v1.2.9 — AIDE on the phone)
- applicationId / package: com.inthesea.passaura
- minSdk 26, targetSdk 28, compileSdk 28
- versionName 3.12, versionCode 234
- No external dependencies (no AndroidX, no Gradle downloads): builds offline in AIDE.
- Java sources use no lambdas, so AIDE's compiler accepts them at any language level.

Android 8.0/API 26 is the minimum because PassAura's native AutofillService
requires Autofill APIs introduced in API 26.

## Open and run in AIDE
1. Extract the ZIP on the phone.
2. In AIDE: Open Project -> select the folder that contains `settings.gradle`.
3. Press Run. AIDE builds the debug APK and offers to install it.
4. If Android says the app conflicts with an installed version, uninstall the old PassAura first (different signing key).

## Shizuku
Shizuku is NOT required by the app and is not included as a dependency.
Use it only for diagnostics after installation.

## First build
1. Extract the ZIP.
2. Open `PassAura_AIDE` in AIDE.
3. Sync Gradle.
4. Build the debug APK.
5. Install it.
6. Enable PassAura in Android Autofill settings.
7. Test login filling, Save Login, Update Password, and encrypted backup.

## Important
The project is a development baseline. Do not put your real password vault into
the first debug build until the complete device QA pass has succeeded.


## PassAura market-driven feature additions
- Security Center now includes an internal 0–100 vault health score, weak/duplicate/TOTP metrics, and actionable alerts.
- Android Autofill integration now reports whether PassAura is enabled and opens the system Autofill settings.
- The Android launcher icon uses the supplied PassAura key artwork.
- Bundled WebView assets are kept in sync with the root web UI.

## v1.0.15 — Complete Android Autofill/Save flow

This release includes the complete native Android Autofill flow around TrustGuard:

- Android Autofill Service declaration and `BIND_AUTOFILL_SERVICE` permission.
- One-tap shortcut from the app to Android's Autofill Service selection/settings.
- In-app status showing whether PassAura is the active Autofill provider.
- Autofill datasets are authenticated before releasing username/password.
- TrustGuard checks the current domain/package before offering credentials.
- Mismatched domains do not receive credentials.
- Android save flow advertises username + password saving through `SaveInfo`.
- Save-login confirmation screen shows the detected domain and username.
- Saving/updating a credential requires biometric/device authentication.
- Successful saves are recorded in the encrypted native Autofill audit.
- Pending save credentials remain only in process memory with a short TTL.

### Important Android behavior

Android does not grant Autofill through a normal runtime permission dialog. The user must explicitly select PassAura as the Autofill service in Android Settings. The button inside PassAura opens the appropriate system page when supported.

No password, PIN, or biometric template is collected by PassAura from the authentication UI.

## v2.22
- iOS-style Liquid Glass UI, floating bottom tab bar (also visible inside Settings), bottom-sheet dialogs.
- Autofill: unlocked vault is mirrored to the Keystore-encrypted native "autofill" list; logins saved by Android
  (Save Login) are imported into the encrypted web vault on the next unlock/resume.
- WebView fixes: JS alert/confirm/prompt dialogs, file chooser (CSV/backup import), system "save as" picker for exports.
- Compile fixes: wrong imports for Settings / AutofillManager; autofill status works on API 26+.
