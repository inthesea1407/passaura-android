package com.inthesea.passaura.autofill;

import com.inthesea.passaura.VaultRecord;

/** Thin match-time wrapper around a vault record; keeps LoginMatcher storage-agnostic. */
public final class LoginRecord {
    public final VaultRecord record;
    public final String domain, packageName;
    public LoginRecord(VaultRecord record, String domain, String packageName) {
        this.record = record; this.domain = domain; this.packageName = packageName;
    }
}
