# PassAura Transfer — merge notes

## What changed
- Added a native `TransferActivity` and a guarded bridge method `PassAuraAndroid.openTransferCenter()`.
- Added a PassAura Transfer card to both the root web UI and the WebView-bundled UI.
- Added Wi-Fi Direct permissions and a non-exported transfer activity.
- Added file selection and installed-app APK selection, a TCP transfer channel over the Wi-Fi Direct group, per-file PBKDF2-SHA256 key derivation, AES-256-GCM authenticated encryption in 64 KiB chunks, and saving received files under `Downloads/PassAura Received` on Android 10+.
- No third-party dependency was added. The implementation uses Android APIs and Java cryptography.

## Pairing workflow in this initial implementation
1. On the receiving phone, open PassAura Transfer, tap **Receive files**, and enter a strong shared passphrase.
2. On the sending phone, open PassAura Transfer, tap **Search for a device**, select the receiving phone, and wait for connection.
3. On the sending phone, choose files or installed apps. Enter the exact same passphrase when prompted.
4. The passphrase is not sent over the connection. File chunks are encrypted with AES-GCM and authenticated before the temporary file is published to the receive folder.

Share the passphrase with the other phone through a separate trusted channel. Use a long, unique phrase; the minimum 8 characters is a compatibility floor, not a recommended strength.

## Important limitations
- The supplied `Share it.zip` is a packaged app contents archive (binary AndroidManifest, DEX files, resources), not an editable original source project. Its proprietary implementation was not copied into PassAura. The transfer feature was implemented independently.
- Wi-Fi Direct availability and behavior vary by device/vendor. This module has not yet been tested on two physical phones in this environment.
- This is an initial transfer implementation, not a claim of SHAREit's full feature parity. No QR pairing, resume-after-interruption, or live throughput graph is included yet.
- Installed-app export sends the base APK only. Apps using split APKs, expansion files, device-specific signing/install constraints, or private app data may not transfer/install fully. App data is never copied.
- On Android 10+, received files are saved in `Downloads/PassAura Received`. On Android 8/9 they are saved under PassAura's app-specific external files directory.
- `QUERY_ALL_PACKAGES` is needed for the installed-app picker. Google Play distribution may require a permitted core use and policy declaration; review this before publishing.
- Build and device QA still must be performed in AIDE with the intended Android SDK. This runtime did not have the Android SDK/Gradle build environment available, so the APK was not built or represented as tested here.

## Static checks performed
- AndroidManifest XML parsed successfully.
- `main.js` passed Node syntax checking.
- Review the new Java activity and test the flow on two devices before putting the feature into a release build.
