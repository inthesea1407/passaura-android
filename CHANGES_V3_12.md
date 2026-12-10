# PassAura 3.12

## Android Autofill and duplicate protection
- Improved password-field detection using Android Autofill hints, password input types, and multilingual field-name fallbacks.
- Excluded recognizable one-time verification / OTP fields.
- Matching login records are updated instead of being inserted twice.
- Native repository upsert uses normalized username plus exact domain (or package when no domain exists).

## Cookie Vault
- Added an isolated HTTPS browser with no JavaScript bridge exposed to visited websites.
- Cookies observed in this internal browser are snapshotted automatically and encrypted with AES-256-GCM using a dedicated Android Keystore key.
- Added manual snapshot, restore, host-cookie deletion attempt, and clear-all for the internal WebView cookie jar.
- Cookie snapshots contain name/value pairs; restoration cannot guarantee original path, domain, expiry, SameSite, or HttpOnly metadata.
- This does not read or delete cookies owned by Chrome or other applications.

## Widgets
- Added separate Security, Vault Summary, and Cookie Vault home-screen widgets.
- Widgets show counts/status only; no usernames, passwords, or cookie values are exposed.

## Version
- `versionName`: `3.12`
- `versionCode`: `234` (kept fixed for this release line).

## Platform limitation
Android Autofill only works in apps/sites that expose compatible Autofill metadata and while PassAura is selected as the system Autofill service. It cannot intercept arbitrary fields in every app or programming language.

## Android package catalog audit
- Removed `com.google.android.gms` from the Google app package list: it identifies Google Play services, not the Google Search app.
- Confirmed InstaPay Egypt package `com.egyptianbanks.instapay` against its Google Play listing linked by Ebank.
- Confirmed Telegram's `org.telegram.messenger.web` is the official direct-download variant; `org.telegram.messenger` is the Play Store variant.
- The large app-logo catalog is website/domain metadata, not Android package IDs. Only the 23-brand mapping in `brands.js` carries package identifiers.


## Financial Shield expansion (3.12 maintenance update)
- Expanded the built-in suggestion/brand catalog with Egyptian banks, CBE-listed mobile wallets, payment providers, and selected international financial services.
- Added a dedicated “البنوك والمحافظ” vault category and category chip.
- Added a separate Android Financial Shield home-screen widget. It displays only aggregate financial-account counts and security alert counts; never names, account numbers, balances, card data, PINs, or passwords.
- Financial app package IDs are deliberately left unset unless independently verified; website/domain catalog entries must not be mistaken for Android package-name verification.
- The widget is refreshed after the vault security widget update and remains hidden when widget privacy is disabled.
- `versionName` remains `3.12`; `versionCode` is intentionally fixed at `234` as requested. Do not increase it until the user explicitly asks.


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

## Feature expansion pass 2 (versionName 3.12, versionCode 234 unchanged)
Added (new file `src/js/extras.js`, Settings cards):
- Encrypted File Vault: images/PDF/docs, AES-256-GCM with the vault session key, folders, encrypted import/export (.paxfile), re-authentication before view/save. Limits: 3 MB per file, 30 MB total.
- Secure Contacts: encrypted name/phones/email/address/notes/emergency details, optional link to a saved account.
- Stealth Mode was removed in V3.12.1 at the user’s request; the separate panic/decoy-vault protection remains.
- Security Activity Log: logs unlock/lock, failed logins, copy/export/import, account/file/contact changes, settings changes; no secrets; manual clear.
- Secure Clipboard options: sensitive-copy alert, 10-minute pause, native "sensitive" clipboard flag (Android 13+), clear only if content unchanged.
- Smart Security Dashboard: score /100, weak/reused/no-2FA lists, tips, score-over-time chart.
- Keyboard suggestions: Autofill inline suggestions for Gboard / Samsung Keyboard (Android 11+) via `androidx.autofill` (new dependency; `android.useAndroidX=true`). Needs a one-time online Gradle sync.
- Native: `saveFileBase64`, `copySensitive`, `clearClipboardIf`, `isInlineAutofillSupported`.
- Web pack rebuilt with `tools/build_web.py --no-minify --keep-plain` (pa.dat + ResKey.java regenerated).

NOT implemented yet: Multiple Vaults (needs separate native vault files + per-vault master keys) and Emergency Access (needs a server-side waiting period/notification flow). Not compiled or device-tested in this environment.

## Feature expansion pass 3 (batch A, JavaScript only; version unchanged 3.12 / 234)
New file `src/js/extras2.js`:
- Developer secret managers (17 types, encrypted): API keys (with random key generator), SSH, SSL/TLS, environment variables, database, Docker, Git, cloud, mobile app secrets, OAuth, signing keys, secure config files, network/device logins, email-server credentials, browser secrets, recovery codes, notes linked to an account; project grouping ("project secrets vault").
- Code secret scanner (local, nothing stored).
- Subscriptions manager, advanced search, account relation map.
- Vault audit: weak / identical / similar / old / no-2FA passwords, exact-duplicate cleanup, domain-match + look-alike check.
- Backup tools (CSV plain/encrypted): integrity check + SHA-256, compare two backups, selective restore.
- Fixed `extras.js` to use the real account field names (`pass`, `email`).

## Maintenance pass 4 — 10 new widgets + duplicate-account fix (versionName 3.12, versionCode 234 unchanged)
### New home-screen widgets (2x2, shared layout `widget_tile.xml`, base class `PaTileWidget`)
- Stat tiles (counts only, never names/passwords): Weak, Reused, No-2FA, Breached, Old passwords, Favorites.
- Autofill status tile (shows whether PassAura is the active Autofill service; tap opens the system setting).
- Shortcut tiles: Add account, Password generator, QR scanner (the vault still asks for unlock first).
- `PaWidgets.refreshAll()` runs when new stats arrive and every time the app resumes. Stats JSON now also carries `favorites` and `withTotp`.
- New intent action `ACTION_OPEN_TAB` (extra `tab` = generator/security/vault/settings/home) handled in MainActivity; the web layer opens the tab after unlock (`applyPendingGoto`).

### Bug fix: account shown twice, second copy disappears after tapping the star
- Cause: `reloadAccounts()` / `startSession()` emptied `decryptedAccounts` and then pushed into it while awaiting. Two overlapping reloads (resume, save, star, sync) wrote into the same array, so every account appeared twice until the next reload.
- Fix: decrypt into a local array and assign it once (`_loadAllAccounts`), skip repeated record ids, serialize reloads (a call made during a reload schedules exactly one more pass), and make `pullPendingAutofill()` single-flight.

### Website link
- PassAura site buttons now open https://passaura.vercel.app/index.html (host already allow-listed).

### Not verified here
- No Android SDK in this environment: the new Java/XML was syntax-checked by hand and XML-parsed only. Build in AIDE/Gradle and test on a device.

## Maintenance pass 5 — Modern Features Center, ONNX model, Passphrase
### Modern Features Center
- Cause: the connectivity check (`PassAuraOnline.probe`) fetched https://www.google.com/generate_204, which the app's Content-Security-Policy and native request filter block, so every button answered "internet required" even when online. It now probes api.pwnedpasswords.com/range/00000 (allowed, public, no user data) with one retry.
- Breach button now runs the vault-wide breach scan (k-anonymity) instead of only showing a message.
- Sharing button (and the identity "transfer" check) opens the secure transfer center directly, without an internet check.
- Passkeys button reports honestly when the embedded WebView has no WebAuthn support.
- Cloud sync, emergency access, SSO and self-host still need a server that is not part of this project; their buttons explain that.

### ONNX model (link scanner)
- The model uses operators (`com.microsoft::Tokenizer`, `ai.onnx.ml::LinearClassifier/Normalizer/ArrayFeatureExtractor`) that ONNX Runtime Web builds do not ship, and `vendor/ort/` (the runtime) was never included, so the AI part never ran and the scanner silently used rules only.
- The model is now run by plain JavaScript (`url-scanner.js`) from `models/url-scanner/model.json` + `weights.bin` (11 MB instead of 23.5 MB model + runtime). Output matches the original ONNX model to ~1e-7 on 300+ links (checked against onnxruntime).
- The original `model.onnx` moved to `tools/model-source/` (not packaged). Re-export with `python3 tools/export_url_model.py`.

### Passphrase generator
- The button sits inside the add/edit-account form but wrote to the (hidden) generator dialog, so nothing visibly happened. It now fills the password field (or the generator dialog when that is open); the generator dialog also got a Passphrase button.
- The old list had ~43 words (about 33 bits for 5 words, with modulo bias). New `passphrase.js`: 523 common words, unbiased random picks, capitalised words + 2-digit number. 6 words is the default (~54 bits); 8 words available.
- Service-worker cache bumped to v5.8.


## V3.12.1 customization update
- Removed the optional Stealth Mode UI, floating eye control, calculator cover and blur behavior. The separate panic/decoy-vault protection remains available.
- Added a native home-screen widget appearance panel: dark-red/black theme, alternative colors, logo switch, compact/details options, adjustable text size and privacy mode that hides widget counts.
- Updated the Android widget layouts to adapt to launcher resizing and added smaller resize bounds where Android launchers support them.
- Widget surfaces still show only aggregate counts and shortcuts; never display saved passwords.


## V3.12.2 cleanup
- Migrated the old widget theme preference to a neutral dark-red theme.
- Removed the placeholder online feature center and its non-functional action buttons. The real breach scan, encrypted transfer, local sync-file export/import and security tools remain in their dedicated sections.
- Added encrypted secure notes with title/category search, viewing, editing, deletion and secure clipboard copy.
