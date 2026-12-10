# PassAura V3.6 — changes

1. Fingerprint / device-lock login (Android native)
   - New `auth/BiometricKeyStore.java`: vault session keys wrapped with an Android Keystore AES-GCM key
     that requires a fresh device unlock (30 s window).
   - `PassAuraBridge`: `bioWrap`, `bioUnwrap`, `bioClear`.
   - Login screen shows the fingerprint button once enabled and asks for it automatically once per launch.
   - Enable it from Settings (re-enter master password -> device unlock). Changing the master password
     or the phone lock screen requires enabling it again.
2. All "browser" wording in error/unavailable messages replaced by
   "غير متوفرة حاليًا" / "Android لا يدعم هذه الميزة".
3. URL checker card now has a "🧪 تجريبية" tag above it.
4. Adaptive performance: `src/js/device-profile.js` sets `data-perf` = low | mid | high from device
   memory/cores/data-saver/reduced-motion and steps down if the main thread is blocked after launch.
   Glass blur/animations scale down; list items use content-visibility; glass decoration is batched.
   Encryption (Argon2) parameters were NOT changed.
5. Merged from assets.zip: local Argon2 (`src/libs/argon2-bundled.min.js`, no CDN) in `crypto-worker.js`,
   hardened `sync.js` (input validation, key wiping, no public transfer URL). The transfer UI in `main.js`
   now shows/copies the transfer token instead of a link.
6. CSV import: the Android file picker greyed out .csv files (MIME mismatch). `MainActivity.onShowFileChooser`
   now opens an unrestricted picker (images-only inputs keep their filter) and the CSV input accepts more types.
