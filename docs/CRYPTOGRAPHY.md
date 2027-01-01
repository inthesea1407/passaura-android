# Cryptography in PassAura 3.12

## بالعربي — الخلاصة بصراحة

التشفير نفسه سليم: Argon2id بكلمة السر، وبعده AES-256-GCM لكل حساب، ومفتاح
الخزنة محفوظ في Android Keystore ومش بيتكتب على القرص أبدًا. مفيش خادم، ومفيش
مفتاح بيسيب الجهاز.

**نسخة الـAutofill اتصلحت في 3.13 (١ يناير ٢٠٢٧):** لحد 3.12 كانت قائمة بيانات الدخول
اللي التعبئة التلقائية بتستخدمها محفوظة نصًا صريحًا جوه نفس ملف الخزنة، والملف ملفوف
بمفتاح Keystore **مش مربوط بتحقق المستخدم** — يعني جهاز مفتوح + وصول لبيانات التطبيق
(root أو نسخة مسحوبة) = كل كلمات المرور وأسرار الـ2FA من غير كلمة السر الرئيسية، وكان
الـAutofill يقرا القائمة دي قبل ما يطلب من المستخدم أي حاجة.

من 3.13 القائمة (المرآة) اتنقلت لملف منفصل `passaura.autofill.mirror.enc`، ومفتاحها
(DEK) ملفوف بمفتاح Keystore متولّد بـ`setUserAuthenticationRequired(true)` بنافذة ٣٠
ثانية: الـKeystore نفسه بيرفض أي عملية لحد ما المستخدم يعدّي قفل الجهاز (بصمة/PIN/نمط).
مفيش أي قراءة للبيانات قبل المصادقة، والجلسة بعد المصادقة ٣ دقايق بس (قرار المالك)، وبعدها
أول ملء بيطلب بصمة تاني. على جهاز من غير قفل شاشة مفيش مفتاح أصلاً، فالتطبيق مش بيحفظ
مرآة خالص (fail-closed) بدل ما يحفظها تحت مفتاح لا يطلب من حد حاجة.

اللي بيفضل تحت مفتاح Keystore عادي (بدون تحقق) هو **ملف صغير** فيه بس تسجيلات الدخول
اللي اتقبضت من الـAutofill ولسه ما دخلتش الخزنة (`passaura.autofill.pending.enc`، حد
أقصى ١٠٠ سجل)، لأن حفظ كلمة مرور بييجي والتطبيق في الخلفية ومينفعش يستنى بصمة. بيتفضّى
أول ما الخزنة تتفتح وتستوردهم.

فيه كمان فجوة عملية: باراميترات Argon2id بتتحسب وقت كل فتح من إمكانيات الجهاز،
ومش متخزنة مع سجل التحقق. لو جهاز تاني (أو نفس الجهاز بعد تحديث) بلّغ بقيم
مختلفة، الاشتقاق يختلف والخزنة ترفض تفتح.

كل ده مكتوب تحت بالتفصيل، وكل رقم فيه مأخوذ من الكود نفسه مع اسم الملف والسطور.

## Scope

This document describes what the code in this repository actually does, with the
parameters read out of the source. Every number below is taken from the file named
next to it; nothing here is a design intention that the code does not implement.
Where the code is weaker than a reader might expect, it is listed under
[Known gaps](#known-gaps) instead of being left out.

Version: 3.12.2 (versionCode 328). Source: commit of this tree.

## 1. Where the cryptography runs

PassAura has two layers, and they are separate:

| Layer | What it protects | Where it lives |
| --- | --- | --- |
| WebView layer (JavaScript, Web Crypto + Argon2) | the account records: one AES-256-GCM blob per record | `web_src/src/js/crypto.js`, `web_src/src/js/crypto-worker.js` |
| Native layer (Java) | the whole vault file on disk, plus the cookie vault, licence state and decoy list | `app/src/main/java/com/inthesea/passaura/PassAuraStorage.java` and `security/` |

The master password is handled only in the first layer. The second layer is an
envelope under an Android Keystore key, and it is the only thing standing between
the app's private files and the encrypted records.

### Is the Keystore key backed by secure hardware?

That answer differs per device, so the app reads it at runtime instead of claiming it:
`PassAuraStorage.getStorageInfoJson()` returns `keyInsideSecureHardware` and `keySecurityLevel`
(`strongbox` / `tee` / `software` / `unknown`) from the key's `KeyInfo`. When the Keystore cannot say,
the answer is `unknown`, which counts as "not confirmed" - never as "yes".

## 2. Key derivation from the master password

Argon2id, run in a Web Worker (`web_src/src/js/crypto-worker.js:130-157`), with a
main-thread fallback that mirrors it exactly (`crypto.js:102-105`).

| Parameter | Value | Source |
| --- | --- | --- |
| Algorithm | Argon2id (`argon2.ArgonType.Argon2id`) | `crypto-worker.js:145` |
| Memory cost | 65 536 KiB (64 MiB), or 262 144 KiB (256 MiB) on a device that reports 8+ GB RAM and 8+ cores | `crypto.js:118-121`, `crypto-worker.js:142` |
| Iterations (time cost) | 3 | `crypto-worker.js:141` |
| Parallelism | 2, or 4 on the same high-end profile | `crypto-worker.js:143` |
| Output length | 32 bytes | `crypto-worker.js:144` |
| Salt | 16 random bytes (`authSalt`), one per vault, stored in the auth record | `crypto.js:124`, `main.js:556` |
| Library | `web_src/src/libs/argon2-bundled.min.js`, shipped in the APK, no CDN | `crypto-worker.js:10` |

The 32-byte Argon2id output is the master key. It is never used directly. Two
subkeys come out of HKDF-SHA-256 (`crypto-worker.js:159-214`), with a separate
32-byte `hkdfSalt` generated once per vault (`crypto.js:123`):

- `info = "encryption-key"` → 256-bit AES-GCM key
- `info = "mac-key"` → HMAC-SHA-256 key

The keys live in memory for the session only. The auth record that is written to
disk holds `algoVersion`, `hkdfSalt`, `authSalt`, the proof ciphertext and its IV
— and nothing else (`main.js:555-557`). The raw keys returned by `setupVault` as
`encryptionKeyBackup` / `macKeyBackup` are used to start the session and are
never persisted; every unlock re-derives them from the typed password.

Password check: setup encrypts the constant `AUTH_PROOF_V1` with the derived
encryption key and stores the ciphertext and its IV (`crypto.js:131-136`). Unlock
re-derives the keys from the typed password and tries to decrypt that proof
(`crypto.js:138-151`). A wrong password fails the GCM tag check. The comparison
never happens in the clear, and there is no password hash stored anywhere.

## 3. Record encryption: AES-256-GCM

Every account is one record, encrypted on its own with the session encryption key
(`crypto-worker.js:87-110`, called from `main.js:911`, `main.js:923` and elsewhere):

- Cipher: AES-256-GCM (Web Crypto `AES-GCM`).
- IV: **12 bytes from `crypto.getRandomValues`**, fresh for every encryption
  (`crypto-worker.js:92`, `crypto.js:94`). There is no counter and no reuse
  registry; see [Known gaps](#known-gaps), item 4.
- Tag: 128 bits, appended by Web Crypto.
- Additional authenticated data: none at the record level.
- Stored per record: `{id, algoVersion, iv, data, createdAt}`; the IV is kept
  next to the ciphertext (`main.js:923`).

`algoVersion` is written as `argon2id-aes256gcm-v1` (`crypto.js:12`) so a future
format can be told apart from this one.

## 4. The Android Keystore envelope

The native side writes the whole vault JSON — the records above plus settings,
the audit log and the Autofill mirror — into one file, encrypted under a key that
never leaves the Keystore.

`PassAuraStorage.java:64-83`:

| Property | Value |
| --- | --- |
| Keystore | `AndroidKeyStore` |
| Alias | `PassAuraVaultKey.v2` (legacy read path: `PassAuraVaultKey.v1`) |
| Algorithm | AES, 256-bit |
| Mode / padding | GCM / NoPadding |
| IV | generated by the Keystore on each encrypt (`cipher.getIV()`, must be 12 bytes) |
| User authentication required | **not set** |
| Invalidated by biometric enrolment | **not set** |
| StrongBox / `setUnlockedDeviceRequired` | **not set** |

Other stores use their own alias with the same shape: `PassAuraCookieVault.v1`
(`CookieVault.java:21-33`), `PassAuraDecoyKey.v1` (`security/DecoyStore.java:24-50`),
`PassAuraLicenseKey.v1` (`security/LicenseStore.java:28-54`).

The one key that *is* bound to the user is the biometric wrapper,
`PassAuraBiometricWrap.v1` (`auth/BiometricKeyStore.java:50-61`):
`setUserAuthenticationRequired(true)` with
`setUserAuthenticationValidityDurationSeconds(30)`, 256-bit AES/GCM. It wraps
whatever secret the JavaScript passes to `bioWrap` (`bridge/PassAuraBridge.java:413-419`)
and can only be unwrapped within 30 seconds of a successful device-credential
confirmation (`auth/PassAuraAuth.java`). `setInvalidatedByBiometricEnrollment` is
not called, so adding a fingerprint does not destroy the key.

Writes are atomic: magic + IV + ciphertext go to a `.tmp` file, `fsync`, then an
atomic rename, with the previous file kept as `.bak` (`PassAuraStorage.java:166-215`).

## 5. The vault file format (`passaura.vault.enc`)

```
offset 0        5 bytes   "PAURA2"   (ASCII magic; legacy format "PAURA1")
offset 5       12 bytes   IV, generated by the Keystore
offset 17       n bytes   AES-256-GCM ciphertext of the UTF-8 JSON, tag appended
```

Read back in `PassAuraStorage.java:282-321`. Inside the JSON the top level is
`{"vault":[...],"settings":[...],"security":[...],"audit":[...],"autofill":[...]}`.
The `autofill` array is the native Autofill mirror: it holds the credentials
Autofill needs while the vault is locked, is stripped before anything is handed
to the WebView (`PassAuraStorage.java:135-156`), and is excluded from backups and
exports. It is protected by the Keystore envelope only — see
[Known gaps](#known-gaps), item 1.

The audit log (`passaura.autofill.audit.enc`) uses the same envelope with magic
`PAURA_AUD1` and adds a hash chain: each entry stores
`hash = SHA-256(prevHash + payload)`, capped at 500 entries
(`PassAuraStorage.java:444-469`).

## 6. The packed interface (`assets/pa.dat`)

The UI is not stored as plain files. `tools/build_web.py` packs `web_src/` into
one encrypted container (`tools/build_web.py:93-117`), and
`security/AssetVault.java:42-91` reads it at runtime.

```
"PAD1" | flags(1 byte) | indexNonce(12) | indexLen(int32 BE) | indexCipher | blobs...
```

- Key: `SHA-256(seed || certDigest)`, where `seed` is 32 random bytes generated at
  pack time and stored in the generated `security/ResKey.java` as two int arrays
  XORed together, and `certDigest` is the SHA-256 of the signing certificate —
  included only when the pack was built with `--bind-cert`.
- Each file: AES-256-GCM, its own 12-byte random nonce, and the file's path as
  additional authenticated data, so an entry cannot be edited or swapped for
  another one without the tag failing (`build_web.py:105-109`, `AssetVault.java:84-91`).
- The index is encrypted the same way with the fixed AAD `PAD1-idx`.
- `flags & 1` records whether the pack is signature-bound. In the 3.12 build it is
  **not** (`security/ResKey.java`, `BOUND = false`).

`web_src/` becomes `pa.dat` when `python3 tools/build_web.py` is run by hand
before `assembleRelease`. The script generates a fresh random seed on every run,
so it also rewrites `ResKey.java`; the two must be committed together.

## 7. Backup, export, transfer and sync

These do not use the vault keys. Each carries its own KDF and its own salt, and
the key is derived from a password the user types at that moment.

| Format | KDF | Salt | IV | Cipher | Source |
| --- | --- | --- | --- | --- | --- |
| Native export (`PAURA-EXPORT-1`) | PBKDF2-HMAC-SHA256, 210 000 iterations, 256-bit | 16 bytes | 12 bytes | AES-256-GCM | `PassAuraExport.java:14-20` |
| Encrypted CSV (`PassAura-Encrypted-CSV`) | PBKDF2-HMAC-SHA256, 250 000, 256-bit | 16 bytes | 12 bytes | AES-256-GCM | `main.js:1933-1948` |
| Encrypted backup (`.pabackup`) | PBKDF2-HMAC-SHA256, 250 000, 256-bit | 16 bytes | 12 bytes | AES-256-GCM | `main.js:2168-2176` |
| Device-to-device transfer | `SHA-256("PassAuraTransferV3" \|\| secret \|\| salt)` | 16 bytes per file | 8-byte random prefix + 32-bit chunk counter | AES-256-GCM, AAD `"PassAuraTransferV3\|name\|size\|index"` | `TransferActivity.java:1415-1440` |
| Drive sync package | Argon2id + HKDF-SHA-256 (same as §2), parameters stored in the package | 32 bytes | 12 bytes | AES-256-GCM | `web_src/src/js/sync.js:59-200` |
| "Secure send" link | PBKDF2-HMAC-SHA256, 600 000 | random | 12 bytes | AES-256-GCM | `web_src/src/js/secure-send.js` |

The transfer secret is 128 random bits carried in the QR code; the chunk counter
makes nonce reuse within one transfer impossible. Sync packages store their
Argon2id parameters (`params`), so they open on a device with a different memory
profile.

Nothing in this section leaves the device except the file the user exports or
uploads, and that file is encrypted before it is written or sent. The Drive sync
key is derived from the sync password on the device; no key or password is sent
to Google or to any server of ours.

## 8. Randomness and memory hygiene

- Every random value comes from `crypto.getRandomValues` (WebView) or
  `java.security.SecureRandom` (native) — no `Math.random` in any crypto path.
- Keys and plaintext buffers are zeroed after use (`wipe()` in
  `crypto-worker.js:38-42`, `SecureMemory.wipe` in `crypto.js:1`). This is
  best-effort: JavaScript may already have copied the buffer, so it is not a
  guarantee (see Known gaps).
- The decrypted vault JSON is cached in RAM for 2 minutes
  (`PassAuraStorage.java:214`, `getStorageInfoJson` reports `cacheTtlMs: 120000`).

## Known gaps

These are real, and each one is written down with what would close it. None of
them is a claim that the app is broken; several are inherent to running a vault
inside a WebView.

1. ~~**The Autofill mirror is readable without the master password.**~~
   **Closed in 3.13 (1 Jan 2027).** 3.12 kept the mirror as plaintext in the
   `autofill` array of the vault container, under a Keystore key with no
   authentication requirement, and the service read it before asking the user for
   anything. 3.13 stores it sealed in `passaura.autofill.mirror.enc`
   (`autofill/AutofillSeal.java`, `autofill/AutofillMirrorStore.java`): the payload
   sits under its own DEK, and the DEK is only stored wrapped by a Keystore key
   created with `setUserAuthenticationRequired(true)`
   (`auth/AutofillDeviceKey.java`). Nothing is decrypted before the user passes
   the device lock; one authentication buys a 3-minute session, then the next fill
   asks again (`autofill/AutofillPolicy.java`). On a device without a secure lock
   screen no mirror is stored at all. What remains under the plain Keystore key is
   `passaura.autofill.pending.enc`: only logins Android captured and the web vault
   has not imported yet (max 100), which exist nowhere else and are cleared on the
   next unlock. Tests: `tools/test_autofill_mirror.sh` (72 checks, including the
   three-minute rule and a negative control that rebuilds the 3.12 shape).
   Migration from a 3.12 install: `AutofillMigration.java`.

2. **The vault Keystore key is not user-bound.** `PassAuraVaultKey.v2` is created
   without `setUserAuthenticationRequired`, without
   `setInvalidatedByBiometricEnrollment`, and without `setUnlockedDeviceRequired`
   (`PassAuraStorage.java:76-81`). Device unlock is therefore not required to use
   it, which is what makes item 1 possible. Only the optional biometric wrapper
   (`PassAuraBiometricWrap.v1`) is auth-bound, and it protects whatever secret the
   UI hands it.

3. **The Argon2id parameters are not stored with the auth record.** They are
   recomputed at every unlock from `navigator.deviceMemory` and
   `navigator.hardwareConcurrency` (`crypto.js:118-121`, `crypto.js:142`), while
   setup stored only the salt and the proof. A vault created on a device that
   reports 8 GB / 8 cores (256 MiB, parallelism 4) and opened on one that reports
   less (64 MiB, parallelism 2) derives a different master key and will not
   unlock. Sync packages already store their parameters (`sync.js:126-135`); the
   vault does not. Closing it means writing `{time, mem, parallelism}` into the
   auth record and using the stored values on unlock.

4. **IVs are random with no reuse detection.** Each record encryption draws 12
   fresh bytes (`crypto-worker.js:92`) under a key that is stable for the life of
   the vault. GCM with random 96-bit IVs has a birthday bound of roughly 2^32
   encryptions per key; at that point a collision becomes likely and a collision
   breaks both confidentiality and integrity for the colliding pair. Reaching it
   requires billions of saves, so it is a bound to know about rather than an
   active risk, but there is no counter and nothing checks for a repeat.

5. **Records are not bound to their identity.** The record ID and type are not
   part of the AAD, so a ciphertext with its own IV verifies wherever it is
   placed. Moving records around inside the vault is not detected by the GCM tag;
   it would be caught only by the JSON structure. The vault file magic (`PAURA2`)
   is not authenticated either. Reaching this requires the ability to write the
   vault file, which needs the Keystore key, so it matters for a compromised app
   process rather than for someone holding the file.

6. **The audit chains are only tamper-evident against accidents.** The native
   Autofill audit is an unkeyed SHA-256 chain (`PassAuraStorage.java:444-469`), so
   anyone who can rewrite the file can recompute it. The JavaScript audit chain
   gets an HMAC-SHA-256 only when a MAC key is passed in (`audit.js:8-18`).

7. **The key for the packed interface ships inside the APK — and what it opens is
   already public.** `assets/pa.dat` is the app's own user interface: the HTML,
   CSS and JavaScript that ship in `web_src/` in this repository, minified and
   packed. The 32-byte seed that derives its key is stored in `ResKey.java`
   inside the APK (as two XORed int arrays), so anyone who unpacks the APK can
   rebuild the key and decrypt the pack. What they get is the interface source —
   which is public anyway. **It is not a vault key and it opens no user data**: it
   cannot decrypt `passaura.vault.enc`, the account records, the backups or
   anything a user typed. **No user data is encrypted with this key at all** — it
   only ever encrypts the app's own UI files. Its only security value is against a repackaged APK
   running modified UI, and that is what `--bind-cert` addresses; the shipped
   build has `BOUND = false`, so that protection is not active in 3.12.2.

8. **The exported-file KDFs are PBKDF2, with three different iteration counts.**
   210 000 (`PassAuraExport.java`), 250 000 (`main.js`), 600 000
   (`secure-send.js`). All are AES-256-GCM with a random salt and IV, which is
   sound, but none uses the Argon2id the vault itself uses, and the difference
   between the three numbers has no stated reason.

9. **The transfer QR carries the key in a scannable image.** The session secret
   is 128 random bits shown as a QR code on the receiving phone. Anyone who can
   photograph that screen while the transfer is open can decrypt the files. The
   window is short and the transfer is local-only, but it is a shoulder-surfing
   risk by design.

10. **Memory wiping in JavaScript is best-effort.** `wipe()` zeroes a typed array,
    but the engine may have copied the same bytes elsewhere, and the decrypted
    vault JSON is deliberately kept in RAM for two minutes
    (`PassAuraStorage.java:214`).

## How to check this document

Every claim above names a file and a line range in this repository. To confirm a
number, open the file and read it; nothing here depends on a build-time setting
that is not visible in the source. If the code and this document ever disagree,
the code is right and this document is a bug.
