# Security policy

## Reporting a vulnerability

Please report security problems privately. Do not open a public issue for a vulnerability, and do not test against devices, accounts or data that are not yours.

Two private channels, either is fine:

1. **Email:** inthesea1407@gmail.com — put "PassAura security" in the subject line.
2. **GitHub private vulnerability reporting:** on this repository, Security tab → "Report a vulnerability". The report stays private between you and the maintainers.
3. The form on the project site (**https://passaura.vercel.app/security-report**) also reaches the same inbox.

A useful report includes:

- the app version (Settings → About, or the APK file name) and the versionCode;
- the Android version and the device model;
- what you did, step by step, and what happened;
- the impact you think it has, and any proof of concept;
- whether you want to be credited, and under what name.

## What to expect from us

- **Acknowledgement:** within 5 working days.
- **Initial assessment:** within 14 days — whether we reproduced it, how we rate the severity, and the fix or mitigation we plan.
- **Fixes:** security fixes ship in the next release. We will tell you the release version before it goes out, and we will coordinate disclosure with you. If a report is out of scope or not reproducible, we say so and explain why.

These are targets for a small independent project, not a contractual SLA. If you have not heard back inside the windows above, send a reminder to the same address.

We do not pay cash bounties. Reports that lead to a fix are rewarded with PassAura Premium licence keys, scaled by severity, at our discretion.

## Bug bounty

The program is free to take part in and open to anyone. There is no cash, no contract and no employment: the reward is PassAura licence keys, scaled by severity.

Full rules, scope and the reward table: **https://passaura.vercel.app/security-report** (English: **https://passaura.vercel.app/en/security-report**).

| Severity | Examples | Reward | Key value |
| --- | --- | --- | --- |
| Critical | Vault decryption or master-password extraction without authorisation, remote code execution, credential disclosure affecting many users | Premium key, lifetime | 2,700 EGP |
| High | Bypassing the app lock or the signature check, unauthorised access to sensitive data, disabling a core protection | Plus key, one-time | 450 EGP |
| Medium | XSS on a site page, limited information disclosure, partial bypass of a local check | Plus key, one year | 150 EGP |
| Low | Hardening issues with no direct impact | Credit in [security/HALL_OF_FAME.md](security/HALL_OF_FAME.md) | No cash value |

Key values are computed from the site's current prices (23 December 2026) and cannot be exchanged for cash.

### Disclosure policy

- Report privately first: by email, or through this repository's Security tab, "Report a vulnerability". Never a public issue.
- Do not publish before the fix. The embargo is 90 days from our first reply; once the fix ships, or when the embargo ends, you are free to publish. Publishing earlier makes the report ineligible for a reward.
- Do not access other users' data, test other people's devices or accounts, run denial of service, use social engineering, or test third-party services. The full list is on the program page.
- The first complete, reproducible report gets the reward for a duplicate issue.
- Accepted reports are published in full in [security/reports/](security/reports/), under the researcher's name or as "anonymous" if they ask.


## Supported versions

| Version | Supported |
| --- | --- |
| 3.12.x (current: 3.12.2, versionCode 328) | Yes — security fixes |
| 3.11.x and older | No — not patched; please update |
| 3.13 | Not released yet; nothing to report against until it ships |

Only the official build from the project site (with its published SHA-256 checksum) is supported. Copies from third-party APK stores are mirrors: if the checksum does not match, that file is not ours.

## Scope

In scope: the Android app, its native code and the packed web interface, the encrypted vault format, backup and transfer formats, the Autofill service, the in-app browser and cookie vault, the link checker (PAG), and the licensing client.

Out of scope: the website's own infrastructure beyond the app's use of it, third-party services (Google, Supabase, Have I Been Pwned, GitHub), APK mirrors, social engineering of the maintainer, physical access attacks, and denial-of-service or spam testing. Reports produced by an automated scanner with no demonstrated impact are welcome as hardening suggestions, but they are not treated as vulnerabilities.

## How the app handles data

Full detail, including every network connection and exactly what each one sends, is in [docs/encryption-and-network.md](docs/encryption-and-network.md).

- **The vault is offline.** Records are encrypted on the device with AES-256-GCM under keys derived from the master password (Argon2id, then HKDF-SHA-256), and the vault file itself is wrapped by an Android Keystore key. There is no cloud vault and no account to sign in to.
- **Data leaves the device only when you ask it to:** an encrypted backup file you export, a device-to-device transfer you start, or a link you open in the isolated browser. A transfer package carries encrypted vault data only; the master password and plaintext credentials are never sent to a server.
- **The interface ships packed.** The web UI is stored as an encrypted asset pack (`app/src/main/assets/pa.dat`), optionally bound to the app signing certificate, so a repackaged APK cannot open its own UI files.
- **Link checking runs on the device.**

## Known limits

These are by design or by platform, not bugs:

- Android Autofill only works in apps and sites that expose compatible Autofill metadata, and only while PassAura is the selected Autofill service. It cannot capture arbitrary fields in every app.
- The native Autofill mirror is readable by the app without the master password (it lives behind the Keystore layer only), because Autofill has to work while the vault is locked. It is excluded from backups, transfers and exports.
- Clipboard clearing is best effort. Android blocks clipboard access to backgrounded apps, so a copy may outlive the timer.
- Cookie vault snapshots store name/value pairs. Restoring them cannot guarantee the original path, domain, expiry, SameSite or HttpOnly flags, and the app cannot read or delete cookies owned by Chrome or other applications.
- The offline grace period for Premium activation uses the device clock. Moving the clock backwards is detected and forces an online check.
- Anything shipped in an APK can be extracted by someone who holds the device. Encryption protects the vault contents; it does not hide the app binary.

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

This is an automated scan and a code review, not an independent human security audit. No audit is published yet, and this file makes no claim that the app is free of vulnerabilities.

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

ده فحص آلي ومراجعة كود، مش تدقيق أمني بشري مستقل. مفيش تدقيق منشور لحد دلوقتي، والملف ده مش بيدّعي إن التطبيق خالي من الثغرات.

## الإبلاغ عن ثغرة (بالعربي)

- **الإيميل:** inthesea1407@gmail.com — واكتب في العنوان "PassAura security".
- أو من تبويب Security في الريبو ده: "Report a vulnerability" (تقرير خاص بينك وبين المشرفين).
- أو من صفحة الإبلاغ على الموقع: https://passaura.vercel.app/security-report

من غير فتح Issue عام للثغرة، ومن غير اختبار على أجهزة أو حسابات مش بتاعتك.

- **تأكيد الاستلام:** خلال 5 أيام عمل.
- **تقييم أولي** (هل اتأكدنا منها، شدتها، وخطة الإصلاح): خلال 14 يوم.
- **الإصلاح:** في أقرب إصدار، وهنبلغك برقم الإصدار قبل النشر وننسّق الإفصاح معاك.

مفيش مكافآت نقدية. التقارير اللي بتوصل لإصلاح بتتكافئ بمفاتيح PassAura Premium حسب الشدة.

