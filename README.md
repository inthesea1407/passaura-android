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
- 200+ interface languages.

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

Vault data does not leave the device. A few optional features talk to the network and only when used: Premium activation and the coin system (licensing service), device-to-device transfer, and opening a link in the isolated browser. The link checker runs on the device.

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
