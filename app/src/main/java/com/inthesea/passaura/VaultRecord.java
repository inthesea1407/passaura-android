package com.inthesea.passaura;

public class VaultRecord {
    public String id = "", name = "", username = "", password = "", url = "", notes = "", packageName = "", domain = "", category = "";
    /** TOTP secret (Base32) or otpauth:// URI; empty when the account has no 2FA. Used only for OTP autofill. */
    public String totp = "";
    /** true = created/updated natively (Save Login) and not yet pulled into the web vault. */
    public boolean pending = false;
    public VaultRecord() {}
}
