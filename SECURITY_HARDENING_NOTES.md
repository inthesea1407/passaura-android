# PassAura security hardening notes (WebView layer)

**Scope:** the Android app as published in **3.12.2** (commit `6be4c35`, versionCode 328).
**Purpose:** an honest reference for security researchers and for our own roadmap. It lists what is actually implemented, with file and line references, and what is still missing. It is not a marketing page, and it does not claim the app is audited. There is no published independent security review.

---

## 1. Architecture in one paragraph

PassAura is an **HTML/JS interface rendered in a single Android WebView**, backed by native Android code. `MainActivity` is the launcher: it creates a full-screen `WebView` (`app/src/main/java/com/inthesea/passaura/MainActivity.java:94-97`) and loads `https://appassets.androidplatform.net/assets/web/index.html` (`MainActivity.java:310`). Every request is intercepted and served from the encrypted asset pack `assets/pa.dat` (`security/ProtectedAssets.java`, `security/AssetVault.java`); anything not in the pack is refused. The vault UI, the master-password entry, the generator and the settings all run inside that WebView. Key derivation (Argon2id) and record encryption run in the web layer (`web_src/src/js/crypto.js`, `web_src/src/js/crypto-worker.js`), and derived keys stay in JS session memory until the vault locks.

---

## 2. What is implemented (verified in code)

### 2.1 WebView configuration — `MainActivity.java`
| Control | Line | Effect |
|---|---|---|
| `FLAG_SECURE` on the window | 91 (re-asserted at 639) | blocks screenshots, screen recording and Recents previews |
| `setFilterTouchesWhenObscured(true)` | 95 | ignores taps while another app draws over us (tapjacking) |
| `setJavaScriptEnabled(true)` | 100 | required for the interface to work |
| `setDomStorageEnabled(true)` | 101 | required for the interface to work |
| `setAllowFileAccess(false)` | 102 | no `file://` reads |
| `setAllowContentAccess(false)` | 103 | no `content://` reads |
| `setAllowFileAccessFromFileURLs(false)` | 104 | no file-origin access |
| `setAllowUniversalAccessFromFileURLs(false)` | 105 | no universal file-origin access |
| `setSaveFormData(false)` / `setSavePassword(false)` | 106-107 | the WebView never stores credentials |
| `setMixedContentMode(MIXED_CONTENT_NEVER_ALLOW)` | 108 | no HTTP inside HTTPS pages |
| `setSafeBrowsingEnabled(true)` (API 26+) | 109 | system Safe Browsing for the WebView |
| `WebView.setWebContentsDebuggingEnabled(false)` | 110 | no remote debugging in release builds |
| `onRenderProcessGone` handler | 120 | recovers instead of crashing if the renderer is killed |
| request interception | 113-115 | serves only files from `pa.dat`; the single allowed remote call is the device-transfer upload (`isAllowedTransferRequest`, 383) |

Also: `AndroidManifest.xml` sets `android:allowBackup="false"` (37), `android:usesCleartextTraffic="false"` (38), `android:fullBackupContent="false"` (41) with data-extraction rules (40); activities that are not entry points are `exported="false"`; and `MainActivity.java:643` disables the Recents screenshot preview on Android 13+.

### 2.2 Native gate before the interface
Unlocking goes through a native activity (`AuthActivity.java`, `auth/PassAuraAuth`) that requires the device lock / biometrics before any master-password entry happens in the interface.

### 2.3 Storage
- The vault file `passaura.vault.enc` is wrapped with an **Android Keystore key** using AES-GCM (`PassAuraStorage.java:178`, `:312`, `:487`; key alias `PassAuraVaultKey.v2`, line 29). The key never touches the filesystem.
- Writes are **atomic**: temp file, `fsync`, then rename (`PassAuraStorage.java:187-210`), with recovery from the temp/backup file (`:223-228`).
- Vault records are persisted through the native backend (`web_src/src/js/db.js:105` `NativeBackend`), not through browser storage. `localStorage` holds interface preferences only (language, theme, flags).
- Cookies stored by the built-in cookie browser are sealed with a separate Keystore key (`CookieVault.java:27-45`).

### 2.4 Network
- The WebView may make exactly one kind of remote request: the explicit device-transfer upload (`MainActivity.java:383`).
- Site icons, link checks (PAG) and licence activation are separate, documented, limited calls (see `docs/encryption-and-network.md`).

### 2.5 Other controls already in the tree
- Cleartext HTTP blocked app-wide (`AndroidManifest.xml:38`); backup disabled (`:37`, `:41`); Recents screenshot previews disabled on Android 13+ (`MainActivity.java:643`).
- `SCREEN_CAPTURE_PROTECTION.md` documents the screen-capture posture.

---

## 3. What is NOT in place (gaps, stated plainly)

1. **Key derivation and record encryption run in the web layer.** Argon2id and AES-GCM for vault records execute in JS (`web_src/src/js/crypto-worker.js:141-145`), and the derived keys live in JS memory for the session. A flaw in the WebView engine therefore sits inside the risk surface in a way it would not for a fully native design. The Keystore envelope protects the file at rest, not the in-memory session.
2. **No Content-Security-Policy.** `web_src/index.html` has no CSP meta tag and no SRI. The interface is local-only, which limits the impact, but a CSP would harden it against injection inside the page.
3. **No per-call origin check on the JS bridge.** `bridge/PassAuraBridge.java` exposes 87 `@JavascriptInterface` methods and does not verify the calling origin. In practice the WebView only ever loads the local pack, so the exposure is narrow; it is still a missing defence-in-depth layer.
4. **Sensitive screens live in the WebView.** The vault list, entry editor, generator and settings are HTML/JS. Only the unlock gate is native.
5. **DOM storage is enabled** because the interface needs it. Vault records do not go there, but a review of every key written to `localStorage`/`sessionStorage` (e.g. `passaura_form_fields`) has not been done.
6. **`setSafeBrowsingEnabled` requires API 26+.** On older Android versions that specific control is absent (the app requires Android 8.0, API 26, so this is effectively covered, but the code path exists).
7. **Integrity of `pa.dat` depends on signature binding** (`security/ResKey.java`, certificate pinning of the pack). It is not independently reviewed.
8. **No independent audit, no fuzzing of the parsers, no published threat model.** Import parsers (CSV, 1PUX/1PIF/OPVault, and .kdbx from 3.13) are the highest-value target for a future audit.
9. **No reproducible build yet.** The published APK matches the public build for 118 of 119 files; the difference and its cause are documented in `docs/reproducible-builds.md`.
10. **No WebView version floor check.** Performance and engine-level fixes depend on the WebView version installed on the device; the app does not warn when that version is old.

---

## 4. Roadmap (3.13 and later)

1. Move Argon2id and vault encryption to native code; keep derived keys out of JS memory; the web layer receives ciphertext only.
2. Shrink the bridge: a small, explicit surface with an origin check on every call.
3. Add a strict CSP (`script-src 'self'`), remove any inline script, add SRI for local files.
4. Review and reduce DOM storage usage; confirm no sensitive value is ever written to `localStorage`/`sessionStorage`.
5. Move the critical screens (unlock, master-password entry, generator) to native.
6. Warn when the device's WebView is older than a supported floor.
7. Commission an independent security review before making any further security claim.
8. Fuzz the import parsers, including the .kdbx importer.

---

## 5. Honest limitations

No app can guarantee protection against a modified or rooted device, an OS exploit, a malicious accessibility service, a camera pointed at the screen, or a compromised running process. `FLAG_SECURE` is an Android OS policy, not a universal anti-recording API. The APK must be built and tested on real devices. This document describes the source tree at the commit above; it is not a penetration-test report and it does not certify the published binary.

**Reporting:** security issues go through the private advisory on this repository or the form on the site; see `SECURITY.md`.
