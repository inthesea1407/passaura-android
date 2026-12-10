# PassAura V3 — implementation status

## Implemented
- TOTP: local generation/validation, live codes in the vault, copy-to-clipboard.
- Security Health: local score, weak/old/duplicate password checks, TOTP coverage, domain-binding coverage, and Passkey count.
- Zero-Knowledge Sync core: `.pasync` package encrypted with Argon2id + HKDF-SHA256 + AES-256-GCM. The package contains vault records only; it excludes auth_record, biometric material, panic hashes and device settings.
- Sync import re-encrypts imported records with the current device vault session key. This means the cloud/storage layer only needs to store opaque ciphertext.
- PassAura WebAuthn/Passkey manager: creates a resident Passkey for the PassAura secure origin and records only non-secret credential metadata.
- Android 14+ Credential Manager settings launcher: opens the system credential-provider settings when available.
- Android build baseline updated to compileSdk/targetSdk 34, AGP 7.4.2, Java 8 source compatibility expected by the AIDE setup.
- Web assets are synchronized into `app/src/main/assets/web` so the APK runs the same V3 UI/code.

## Important security boundary
The Android Credential Provider **service itself is not falsely marked complete** in this build. A production Credential Provider requires the AndroidX Credential Manager provider library and its query/create selection activities; those APIs are substantially different from Autofill. The current build provides the secure WebAuthn layer and native settings entry point, while preserving the existing Autofill service.

Before marketing “PassAura is a full Android Credential Provider”, the service must be implemented and tested on Android 14+ with real password and passkey requests.

## Sync architecture
`plaintext vault -> Argon2id(password, random salt) -> HKDF -> AES-256-GCM -> .pasync`

No master password, derived key, or plaintext account is written to the sync file. On import, the file is decrypted locally and every account is immediately re-encrypted with the current vault key.

## Build notes
- compileSdk 34 / targetSdk 34 / minSdk 26
- versionCode 230 / versionName 3.0.0
- AGP 7.4.2
- No new external dependency was added for V3 sync/passkeys, preserving offline AIDE buildability.


## Secure Sync v2 update
- Sync format upgraded to passaura-sync-v2 with snapshotId.
- Account updatedAt metadata is used to avoid blind overwrites.
- Local deletion tombstones are retained for sync convergence.
- Conflicts are detected and are not auto-merged.
- Web source and APK assets are mirrored after changes.

## V3.2 — Google Drive + Android permissions
- Secure Sync Android target is Google Drive through Android Storage Access Framework.
- The user selects a Google Drive folder once; PassAura stores only the persisted content URI grant.
- Sync payload remains encrypted before leaving the app; no Google credentials are handled by PassAura.
- Autofill + Android save-login are exposed through the system Autofill provider settings (not a dangerous runtime permission).
- Added runtime camera permission flow.
- Added special-access overlay permission flow via Android Settings.
- No generic local/other cloud provider is used by the Android sync path.


## Feature expansion — 3.12 maintenance (versionCode remains 234)
- Added an encrypted local recycle bin. Manual deletions and duplicate-cleanup deletions retain the encrypted record for 30 days; restore updates the record timestamp and removes the corresponding local sync tombstone. Expired items are pruned; the bin is capped at 50 entries.
- Added per-account encrypted password history (up to 5 previous passwords). Manual edits and Android Autofill password updates retain the prior value. Viewing history requires fresh device authentication or the master password and is audit-logged.
- Added configurable clipboard clear attempts (15/30/60 seconds). A value is cleared only when it is still the same value originally copied; Android may block clipboard read/clear when the app is backgrounded, so this is best-effort rather than a guarantee.
- Added a copy-username quick action to each vault item. Copy feedback now reports clipboard access failures.
- Added a TXT security report containing aggregate counts and recommendations only; it excludes account names, usernames, passwords, TOTP secrets, and saved URLs.
- Updated the web service-worker cache version to v5.7 to avoid stale cached UI after the web update.
- No Android version code increase: `versionCode 234`, `versionName 3.12`.

### Validation notes
- JavaScript syntax checks pass for all files under `web_src/src/js/`.
- HTML parser check and `updates.json` JSON parse pass.
- Android APK build and physical-device QA are not performed in this environment. Clipboard clearing remains subject to Android WebView/system clipboard restrictions.
