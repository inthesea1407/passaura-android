# PassAura

PassAura is an offline password manager for Android. The vault stays on the phone: records are encrypted on the device with AES-256-GCM, and the keys live in the Android Keystore. There is no cloud vault and no account to create.

This repository holds the source of the Android app, version 3.12.

## What is in here

| Path | What it is |
| --- | --- |
| `app/` | The Android app: native shell, Autofill service, widgets, quick-settings tiles, crypto and storage layers. |
| `web_src/` | The user interface: plain HTML/CSS/JS, rendered inside an in-app WebView. This is the source of the screens. |
| `tools/build_web.py` | Packs `web_src/` into `app/src/main/assets/pa.dat`, the encrypted asset pack the app reads at runtime. |
| `docs/` | Cryptography notes, threat model and a security audit summary. |
| `*.md`, `*.txt` at the root | Development notes for each 3.x round (mostly Arabic). |

## Features

- Password vault with folders, favourites, recycle bin (30 days) and per-account password history.
- Android Autofill, plus save prompts for apps and sites, with a brand/app catalog for naming.
- TOTP authenticator for two-factor codes.
- Encrypted backup and restore, CSV import/export, and device-to-device transfer.
- Cookie vault in an isolated HTTPS browser.
- Home-screen widgets (vault summary, security, weak/reused/old passwords, 2FA gaps, financial accounts).
- Local link checker: imitation-domain detection plus an on-device page analyzer.
- Quick Settings tiles for copy and quick-save.
- Interface in Arabic and English, switched in settings. More languages are planned for 3.13.

## Build

Requirements: JDK 17, Android SDK Platform 34 and Build-Tools 34.0.0. Gradle 8.9 comes from the wrapper.

```sh
export ANDROID_HOME=/path/to/android-sdk
./gradlew assembleDebug
# app/build/outputs/apk/debug/app-debug.apk
```

Signing is optional for a local build. With no `keystore.properties` the debug build uses the standard debug key and a release build produces an unsigned APK. To sign release builds, create `keystore.properties` next to `settings.gradle`:

```properties
storeFile=/absolute/path/to/release.jks
storePassword=...
keyAlias=...
keyPassword=...
```

That file is gitignored, together with `*.jks`, `app/build/` and `.gradle/`. Never commit a keystore or its passwords.

The web UI is shipped packed. If you change anything under `web_src/`, rebuild the pack before assembling:

```sh
pip install cryptography   # esbuild is optional; it minifies JS/CSS when present
python3 tools/build_web.py
```

## Privacy

Vault data does not leave the device. A few optional features talk to the network and only when used: Premium activation (licensing service), device-to-device transfer, and opening a link in the isolated browser. The link checker runs on the device.

## Licence

GNU General Public License v3.0. See [LICENSE](LICENSE).

---

# PassAura (بالعربية)

مدير كلمات مرور يعمل بدون إنترنت على أندرويد. الخزنة تفضل على الموبايل، مشفّرة بـAES-256-GCM والمفاتيح في Android Keystore. مفيش خزنة سحابية ومفيش حساب.

الريبو ده فيه سورس تطبيق أندرويد إصدار 3.12: كود التطبيق في `app/`، واجهة المستخدم في `web_src/`، وملف تجميع الواجهة `tools/build_web.py`.

## البناء

محتاج JDK 17 و Android SDK Platform 34 و Build-Tools 34.0.0.

```sh
export ANDROID_HOME=/path/to/android-sdk
./gradlew assembleDebug
```

لو حابب تبني نسخة موقّعة، اعمل `keystore.properties` جنب `settings.gradle` بمفاتيح التوقيع. الملف ده مستثنى من git مع `*.jks` و`app/build/` و`.gradle/`. ما ترفعش مفتاح توقيع ولا باسورده على الريبو.

## الترخيص

GNU GPLv3، شوف ملف [LICENSE](LICENSE).

## Security changes in the 3.12 build (22 December 2026)

This build went through a static-analysis pass (MobSF 4.7.2), a dependency audit (OSV) and a code review. Everything below is in the source in this repository and in the signed APK published for 3.12.

- **QR scanner:** `QrActivity` no longer loads arbitrary `file://` URLs, and the WebView no longer stores form data or passwords.
- **Main WebView:** form-data and password saving are disabled, console logging runs only in debug builds, and the launcher aliases went from 22 to one (`LauncherIconDefault`).
- **Icon picker:** removed from the web UI and the bridge.
- **Backups:** `PassAuraBackup` and `PassAuraBridge` write to the app-private `filesDir/backups` instead of shared external storage. The old directory is still read so existing backups restore.
- **Install prompt:** `REQUEST_INSTALL_PACKAGES` removed; the in-app install path now opens the download page in the browser.
- **Update check:** the button reads `https://passaura.vercel.app/version.json` and reports available / paused / latest. The WebView host allowlist and the CSP were narrowed to that one path.
- **Integrity check:** the loopback address is built from bytes instead of a hostname lookup.
- **Permissions:** `SYSTEM_ALERT_WINDOW` removed, `ACCESS_FINE_LOCATION` limited to `maxSdkVersion="32"`, camera declared optional.
- **Icons:** asset hashing moved from SHA-1 to SHA-256.
- **Dependencies:** Guava pinned to 33.7.2-android.
- **Release builds:** R8 strips `android.util.Log` calls, and the Supabase publishable keys are assembled at runtime instead of sitting in the dex as single literals.

The built interface ships only as `app/src/main/assets/pa.dat`. The plain copy under `app/src/main/assets/web/` is no longer committed; rebuild it with `python3 tools/build_web.py`, adding `--keep-plain` if you also want the plain files on disk.

## تغييرات الأمان في بناء 3.12 (22 ديسمبر 2026)

البناء ده عدّى على تحليل ساكن (MobSF 4.7.2) ومراجعة مكتبات (OSV) ومراجعة كود. كل اللي تحت موجود في السورس هنا وفي الـAPK الموقّع المنشور لـ3.12.

- **قارئ QR:** صفحة `QrActivity` مبقتش تفتح روابط `file://` عشوائية، والـWebView مبقتش تحفظ بيانات الفورم ولا الباسوردات.
- **واجهة التطبيق الأساسية:** حفظ الفورم والباسورد مقفول، ولوج الكونسول شغال في نسخة الديبج بس، والـlauncher aliases بقت واحد بدل ٢٢.
- **مبدّل الأيقونات:** اتشال من الواجهة ومن الـbridge.
- **النسخ الاحتياطي:** بقى في `filesDir/backups` الخاص بالتطبيق بدل التخزين المشترك، ولسه بيقرا المجلد القديم عشان النسخ القديمة ترجع.
- **تثبيت تحديثات:** صلاحية `REQUEST_INSTALL_PACKAGES` اتشالت، والتثبيت من جوه التطبيق بقى بيفتح صفحة التحميل في المتصفح.
- **زر التحديث:** بيقرا `https://passaura.vercel.app/version.json` ويقول متاح / متوقف / آخر إصدار، والـallowlist والـCSP اتضيّقوا على المسار ده بس.
- **فحص السلامة:** عنوان اللوب باك بقى يتكوّن من بايتات بدل استعلام DNS.
- **الصلاحيات:** `SYSTEM_ALERT_WINDOW` اتشالت، `ACCESS_FINE_LOCATION` بقت لـ`maxSdkVersion="32"`، والكاميرا اتعلنت اختيارية.
- **الأيقونات:** الهاش بقى SHA-256 بدل SHA-1.
- **المكتبات:** Guava مثبّت على 33.7.2-android.
- **نسخة الريلز:** R8 بيشيل نداءات `android.util.Log`، ومفاتيح Supabase بتتجمّع وقت التشغيل بدل ما تكون نص واحد في الـdex.
