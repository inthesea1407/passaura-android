# Security policy

## Reporting a vulnerability

Report it privately through the form on the project site: **https://passaura.vercel.app/security-report**

Include the app version, the Android version and device, the steps you took, what happened, and the impact you think it has. Please do not open a public issue for a security problem, and do not test against devices or accounts that are not yours.

Accepted reports are handled by the project maintainers and fixed in the next release.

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

## Hardening in 3.12 (22 December 2026)

The 3.12 build was reviewed with MobSF 4.7.2, an OSV dependency audit and a manual pass over the WebView, backup and signing code. These are the fixes in this release:

- The QR scanner WebView no longer loads arbitrary `file://` URLs and no longer stores form data or passwords.
- The main WebView disables form-data and password saving, logs to the console only in debug builds, and exposes a single launcher alias.
- The icon picker was removed from the interface and the JavaScript bridge.
- Backups are written to the app-private `filesDir/backups` directory instead of shared external storage. The previous directory is still read for restoring older backups.
- `REQUEST_INSTALL_PACKAGES` was removed; the app opens the download page in the browser instead of installing packages itself.
- The update check reads `https://passaura.vercel.app/version.json`; the WebView host allowlist and the content security policy are limited to that path.
- `SYSTEM_ALERT_WINDOW` was removed, `ACCESS_FINE_LOCATION` is limited to `maxSdkVersion="32"`, and the camera is declared optional.
- Asset hashing uses SHA-256 instead of SHA-1.
- Guava is pinned to 33.7.2-android, which carries the fixes for CVE-2026-102554 and the older Guava issues.
- Release builds strip `android.util.Log` calls and assemble the Supabase publishable keys at runtime.

The static-analysis report for this build is published on the project site. Every finding in it is either fixed in this source tree or listed with a written reason for suppression; nothing was silenced without an explanation.

## تقوية الأمان في 3.12 (22 ديسمبر 2026)

بناء 3.12 اتراجع بـMobSF 4.7.2 ومراجعة مكتبات OSV ومراجعة يدوية لكود الـWebView والنسخ الاحتياطي والتوقيع. الإصلاحات اللي في الإصدار ده:

- قارئ QR مبقتش صفحته تفتح روابط `file://` عشوائية ومبقتش تحفظ بيانات الفورم أو الباسوردات.
- واجهة التطبيق الأساسية قافلة حفظ الفورم والباسورد، واللوج في نسخة الديبج بس، وفيه launcher alias واحد.
- مبدّل الأيقونات اتشال من الواجهة ومن الـbridge.
- النسخ الاحتياطي بقى في `filesDir/backups` الخاص بالتطبيق بدل التخزين المشترك، ولسه بيقرا المجلد القديم.
- `REQUEST_INSTALL_PACKAGES` اتشالت، والتطبيق بيفتح صفحة التحميل في المتصفح بدل ما يثبّت باكدجات بنفسه.
- فحص التحديث بيقرا `https://passaura.vercel.app/version.json`، والـallowlist والـCSP محدودين على المسار ده.
- `SYSTEM_ALERT_WINDOW` اتشالت، `ACCESS_FINE_LOCATION` محدودة بـ`maxSdkVersion="32"`، والكاميرا اختيارية.
- الهاش بقى SHA-256 بدل SHA-1.
- Guava مثبّت على 33.7.2-android.
- نسخة الريلز بتشيل نداءات `android.util.Log` وبتجمّع مفاتيح Supabase وقت التشغيل.

تقرير التحليل الساكن للبناء ده منشور على موقع المشروع. كل ملاحظة فيه إما متصلّحة في السورس ده أو مكتوب جنبها سبب الاستبعاد؛ مفيش حاجة اتسكتت من غير تفسير.
