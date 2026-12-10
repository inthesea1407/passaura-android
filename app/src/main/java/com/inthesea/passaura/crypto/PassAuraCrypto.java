package com.inthesea.passaura.crypto;

import android.content.Context;
import java.security.GeneralSecurityException;

/**
 * Crypto boundary. Storage owns the vault format; this class is the place to
 * move the wrapping key into Android Keystore without changing UI/Autofill APIs.
 */
public final class PassAuraCrypto {
    private PassAuraCrypto() {}

    public static boolean isAesGcmAvailable() {
        try {
            javax.crypto.Cipher.getInstance("AES/GCM/NoPadding");
            return true;
        } catch (GeneralSecurityException e) {
            return false;
        }
    }
}
