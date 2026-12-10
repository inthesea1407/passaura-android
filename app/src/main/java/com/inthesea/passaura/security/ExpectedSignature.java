package com.inthesea.passaura.security;

/**
 * SHA-256 (64 hex chars, lower case) of the certificate YOU sign the app with. Set by tools/bind_cert.sh.
 * Empty = not pinned yet (the signature check is skipped). When set, an APK that was modified and re-signed with another key
 * is detected at start-up and the app stops (SecurityPolicy BLOCK "signature_mismatch").
 */
public final class ExpectedSignature {
    private ExpectedSignature() { }
    public static final String SHA256 = "";
}
