# Cookie Vault: why it needs a device confirmation

Review finding **C2** (see `docs/SECURITY_REVIEW_3_12.md` in the report): the snapshots of real site
cookies were encrypted with an Android Keystore key created **without** `setUserAuthenticationRequired`,
so on an unlocked phone every saved session token could be decrypted with no master password and no
prompt. A session cookie is a logged-in account — it needs the same gate as the Autofill mirror (P0).

## What changed in 3.13

| | 3.12 | 3.13 |
|---|---|---|
| Key | `PassAuraCookieVault.v1`, no user auth | `PassAuraCookieVault.v2`, `setUserAuthenticationRequired(true)`, validity = the seal window |
| Read/write | any time the app was running | only inside `security.CookieSeal` (3 minutes, opened by the system device-confirmation screen) |
| Capture | automatic on every page load (`snapshotCookies`) | only when the user presses «حفظ Cookies» |
| Opening the browser | straight to the page | device confirmation first; leaving the screen closes the window |
| Settings list (`cookieVaultList`) | returned hosts + counts | returns `LOCKED` until the user confirms identity, then the page re-renders |
| Delete (`cookieVaultDelete`) | always | refused while the window is closed |

## Migration (3.12 → 3.13, no data loss)

`CookieVault.read()` decrypts with the auth-bound key first. If that fails and the old key still
exists, it decrypts with the old key, re-encrypts under the new one (`write`), and only then deletes
the old alias (`dropLegacyKey`). A wrong key or a damaged file throws before anything is written, so a
failed migration leaves the original file untouched and the user can try again after the next
confirmation. `CookieBrowserActivity` calls `migrateIfNeeded()` right after a successful confirmation,
so the migration happens once, on the first visit after the update.

## Tests

- `sh tools/test_cookie_seal.sh` — the window on a plain JVM (open, expiry at exactly 180 s, `end()`,
  backwards clock, `openAt(0)`), with negative controls. Needs a JDK.
- `python3 tools/test_cookie_seal_audit.py` — the wiring that cannot run off-device (auth-bound key,
  no automatic capture, bridge gating, migration order), 35 checks.

## What still needs a device

The Keystore side: that `setUserAuthenticationRequired(true)` keys behave on a real phone (they do not
work on an emulator without a lock screen), that the 3-minute validity is accepted, that the migration
runs once, and that the widget count reads 0 while locked.
