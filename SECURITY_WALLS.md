# PassAura - security walls status

| # | Wall | Status in this build |
|---|------|----------------------|
| 1 | Encryption | Already: Argon2id + AES-256-GCM (web), AES-GCM via Android Keystore (native vault). Keystore IV bug fixed. |
| 2 | Key protection | Already: Keystore key stays in Java; JS only gets a narrow bridge. |
| 3 | Anti-copy / licensing | Added: activation codes + device control (`LICENSING.md`, `supabase_license_system.sql`, `admin/license-dashboard.html`). Disabled => export-only. Run the SQL first. |
| 4 | Reverse engineering | Added: R8 + shrinkResources for `release`, `proguard-rules.pro` keeps `@JavascriptInterface`. Test a release build. |
| 5 | WebView | Already strict; added Safe Browsing + debugging off. Only assets and 3 Supabase RPC URLs are reachable. |
| 6 | Screenshots | Already: FLAG_SECURE on main window; also on Transfer when sending passwords. |
| 7 | Backup | allowBackup=false (already) + Android 12 `data_extraction_rules.xml`. |
| 8 | Network | cleartext off (already) + `network_security_config.xml` (system CAs only). |
| 9 | Clipboard / memory | Already: auto-lock, clipboard auto-clear, no Log calls. |
| 10 | Tamper / root | Added `IntegrityGuard`: warns only (debugger, root, hooking tools). Never blocks. |
| 11 | Components | Already: all activities not exported except launcher + Autofill service (needs it). |
| 12 | Transfer | Run `supabase_secure_transfer_hardening.sql` (hashed tokens, size + rate limits). |

## UI file protection (hiding HTML / JS / CSS / images from file browsers such as MT Manager)

Pipeline (`tools/build_web.py`): `web_src/` (readable, edit ONLY here) -> esbuild minify (no source maps) ->
AES-256-GCM per file (path as AAD, own nonce) -> `app/src/main/assets/pa.dat`; the key seed is split in
`security/ResKey.java` (regenerated on every build). `MainActivity` / `QrActivity` serve files from memory through
`ProtectedAssets` and fall back to plain assets only for `models/` and `vendor/` (public files).

After ANY change in `web_src/`:   `python3 tools/build_web.py`   then rebuild the APK.
Needs: `pip install cryptography` and esbuild (`npm i esbuild`). Without esbuild it still encrypts, just not minified.

Optional signature binding: `python3 tools/build_web.py --bind-cert <SHA-256 of your release certificate>`.
A re-signed copy of the APK then cannot decrypt its own UI. Use the same certificate you ship with.
(Get it with: `keytool -list -v -keystore your.jks`).

Honest limits: the key lives inside the app. This stops casual inspection and repackaging with a file browser;
it does not stop someone who debugs the running app. Launcher icons and Android resources cannot be encrypted.
Your real protection stays the vault encryption (Argon2id + AES-GCM).
