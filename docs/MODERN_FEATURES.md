# PassAura Modern Identity Features — v1.0.13

Implemented/represented in the app UI:
- Secure transfer center with Android/Credential Manager readiness checks.
- Passkey/WebAuthn online gating: network-required features explicitly ask for internet.
- Domain Guard: native Android Autofill matches the web domain before releasing credentials.
- Native Android Autofill settings entry point.
- Multi-type vault roadmap: passwords and TOTP are local now; data model remains extensible for Passkeys, notes and identities.
- Local device unlock readiness check.
- Recovery readiness check for encrypted `.pax` backups on Android.
- Compatibility diagnostics for Android/Web/PWA and secure-context state.

Important: direct Android Credential Exchange Protocol (CXP) transfer is only available when the OS and the other credential provider expose compatible APIs. PassAura does not pretend to implement an unavailable system API. Website Passkeys, cloud sync, SSO, sharing and emergency access require an online backend/service and are explicitly gated when offline.

## v1.0.15 Complete Autofill/Save Flow

The Android layer now exposes a complete user-facing Autofill setup flow: the app reports the active Autofill provider, opens the Android provider-selection screen, advertises username/password saving, shows a save confirmation screen, and requires device/biometric authentication before committing a new or updated login. TrustGuard remains the authorization layer for Autofill offers.


## V3 additions
- Zero-Knowledge `.pasync` sync package using Argon2id + HKDF-SHA256 + AES-256-GCM.
- Local PassAura WebAuthn Passkey registration/authentication layer.
- Security Health now includes domain-binding and Passkey coverage.
- Android 14+ Credential Provider settings entry point is available; full provider service remains a separately testable native integration and is not represented as complete until real Credential Manager flows pass.
