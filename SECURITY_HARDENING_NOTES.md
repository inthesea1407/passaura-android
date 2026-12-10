PassAura layered security hardening (Android)

Changes in this revision:
- Keep Android backup disabled and explicitly disable full backup.
- Disable cleartext HTTP traffic at the app level.
- Re-assert FLAG_SECURE when the main activity returns to foreground.
- On Android 13+, disable Recents screenshot previews separately.
- Existing AES-GCM encrypted native vault with an Android Keystore-managed key remains in place.
- Existing WebView restrictions remain: local bundled assets only, file/content access disabled, mixed content blocked, external navigation blocked.

Limitations:
No app can guarantee protection against every modified/rooted device, OS exploit, malicious accessibility service, camera pointed at the screen, or a compromised running process. FLAG_SECURE is an Android OS policy, not a universal anti-recording API. The APK must be built and tested on real devices; this ZIP is source code, not a verified release binary.
