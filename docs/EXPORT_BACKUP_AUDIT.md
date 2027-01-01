# Export and backup audit (P2) - 1 Jan 2027

Scope: every way data leaves the app - the encrypted `.pax` export, the encrypted `.pabackup`, the
encrypted CSV, the plain CSV, and the import paths that read them back. Facts below are read from the
code with file and line; nothing here is a design intention.

## What exists today

| Path | Format | KDF | Where it goes | Code |
| --- | --- | --- | --- | --- |
| In-app backup (`.pax`) | `PAURA-EXPORT-1` magic, salt 16, iv 12, AES-256-GCM | PBKDF2-HMAC-SHA256, 210 000 | app-private `files/backups/`, also listed from the legacy external folder | `PassAuraExport.java:14-20`, `PassAuraBridge:807`, `831` |
| Encrypted backup (`.pabackup`) | JSON `{format,version:1,kdf,iterations,cipher,salt,iv,data}` | PBKDF2-HMAC-SHA256, 250 000 | user picks the destination (SAF) | `main.js` exportBackup / importBackup |
| Encrypted CSV | `PassAura-Encrypted-CSV` v1 | PBKDF2-HMAC-SHA256, 250 000 | user picks the destination | `main.js` encryptCSVText |
| Plain CSV | CSV text | none | user picks the destination | `main.js` buildCSVText + `saveFile` |
| Transfer to another phone | `.passcsv` / CSV in the cache | per-file PBKDF2 when encrypted | cache file, deleted after send (plus the startup sweep added today) | `PassAuraBridge:256`, `TransferActivity` |

`allowBackup=false`, `fullBackupContent=false` and `dataExtractionRules` are already in the manifest
(`AndroidManifest.xml:37-41`), so Android's own backup does not take the vault. That part is done.

## Findings

1. **The whitepaper describes a backup that the app does not write.** It says "Encrypted backup (v2):
   Argon2id ... Version 1 is read-only and uses PBKDF2-SHA-256", but the export path in `main.js`
   writes **version 1 with PBKDF2-SHA-256 250 000**, and no v2 writer exists anywhere in `web_src`.
   This is the one place where the published security page is ahead of the code. Either ship a v2
   writer (Argon2id + AAD-bound header) or correct the page. The page is not in this repository.
2. **Four different KDF settings for exported files** (210k, 250k, 600k for secure-send, and 1Password
   import's own PBKDF2), all weaker than the vault's Argon2id. A backup is a full copy of the vault,
   so it deserves the same KDF as the vault, not a weaker one. This is what a v2 format should fix,
   and it is also the honest reason the site must not say "Argon2id" for backups today.
3. **No limit and no record on the in-app `.pax` folder.** `exportPax` writes a new file on every call
   (`PassAuraBridge:807`), keeps them in app-private storage, and nothing prunes them. Each file is an
   encrypted full copy of the vault; a user who exports often accumulates them silently. The audit log
   records `BACKUP_EXPORTED_PAX` on the JS side, but the native side has no count, no size cap and no
   "last export" the settings page can show.
4. **The plain CSV has no friction.** `saveFile` writes whatever the page hands it to the user's chosen
   location. A plain CSV of every password leaving through the system picker is a legitimate feature,
   but it should be behind an explicit warning and a re-authentication, not a single tap. Check what
   the page does today before changing the bridge.
5. **`checkBackup` / `importPaxPreview` accept a file name and a password from JS.** Both resolve the
   name through `resolveBackup` (canonical-parent check, so no traversal) - good - but the password
   arrives as a plain Java `String` from the page, which is the same exposure the vault already has.
   Not a new gap; noted so it is not mistaken for one.
6. **No integrity check on the import side beyond GCM.** A `.pax` from an older build decrypts and is
   imported without recording which build wrote it. The magic string is the only version marker.

## Plan

1. **Decide the v2 question with the owner**: either the site line goes (fastest, honest today) or a
   v2 writer ships (Argon2id in the page's worker, header bound as AAD, version byte, and an importer
   that reads v1 and v2). Everything else in P2 is independent of that choice.
2. Cap and surface the in-app `.pax` folder: keep the newest N (5 is plenty), delete older ones only
   with the user's confirmation, and show count + last export date in settings.
3. Put the plain CSV behind a confirmation that says in one sentence what leaves the device, and
   re-authenticate before writing it.
4. Record every export natively (action, format, destination kind, count) in the existing
   `autofill.audit` chain, so "who exported what, when" survives a JS reset.
5. Add a JVM test for the `.pax` round trip and for a version-marker mismatch (wrong magic, truncated
   header, wrong password) - the export code is pure Java and testable without a device.

Nothing in this document has been changed yet; items 1-5 are the P2 batch.

## The pre-restore safety copy (3.13)

`writeSafetyCopy` used to write the vault JSON as plain text to `backups/pre-restore-<ts>.json` - records
plus the auth record with its salts, outside the Keystore envelope. Review finding **M4**: that file is
a ready target for an offline dictionary attack on the master password, and it was never pruned.

Now: sealed with `security.SafetyCopy` (dedicated Keystore key, AES-256-GCM, `PASAFE1` header), kept to
the newest two, and the copy that was restored is deleted once the restore verified. 3.12's plaintext
copies are still listed and restorable, so an upgrade loses nothing.

Tests: `python3 tools/test_cookie_seal_audit.py` (checks the sealing, the cap and the delete-after-restore
rule). The Keystore round-trip itself needs a device.
