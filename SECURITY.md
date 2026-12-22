# Security policy

## Reporting a vulnerability

Report it privately through the form on the project site: **https://passaura.vercel.app/security-report**

Include the app version, the Android version and device, the steps you took, what happened, and the impact you think it has. Please do not open a public issue for a security problem, and do not test against devices or accounts that are not yours.

Accepted reports are handled by the project maintainers and fixed in the next release. We reply to most reports within 14 days, and the fix ships in the next release.

## How the app handles data

- **The vault is offline.** Records are encrypted on the device with AES-256-GCM, and the keys are held by the Android Keystore. There is no cloud vault and no account to sign in to.
- **Data leaves the device only when you ask it to:** an encrypted backup file you export, a device-to-device transfer you start, or a link you open in the isolated browser. A transfer package carries encrypted vault data only; the master password and plaintext credentials are never sent to a server.
- **The interface ships packed.** The web UI is stored as an encrypted asset pack (`app/src/main/assets/pa.dat`), optionally bound to the app signing certificate, so a repackaged APK cannot open its own UI files.
- **Link checking runs on the device.**

## Known limits

These are by design or by platform, not bugs:

- Android Autofill only works in apps and sites that expose compatible Autofill metadata, and only while PassAura is the selected Autofill service. It cannot capture arbitrary fields in every app.
- Clipboard clearing is best effort. Android blocks clipboard access to backgrounded apps, so a copy may outlive the timer.
- Cookie vault snapshots store name/value pairs. Restoring them cannot guarantee the original path, domain, expiry, SameSite or HttpOnly flags, and the app cannot read or delete cookies owned by Chrome or other applications.
- The offline grace period for Premium activation uses the device clock. Moving the clock backwards is detected and forces an online check.
- Anything shipped in an APK can be extracted by someone who holds the device. Encryption protects the vault contents; it does not hide the app binary.

## Supported versions

The latest 3.x release. Older builds are not patched.
