package com.inthesea.passaura.security;

import java.io.ByteArrayInputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.HashMap;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Reader for the encrypted UI resource pack (assets/pa.dat) produced by tools/build_web.py.
 * Pure Java (no Android classes) so it can be unit-tested on a normal JVM.
 *
 * Layout:  "PAD1" | flags(1) | indexNonce(12) | indexCipherLen(int32 BE) | indexCipher | blobs...
 * Every file is AES-256-GCM encrypted with its own random nonce and its path as AAD, so a file can neither be
 * edited nor swapped for another one without the tag check failing.
 * Honest limit: the key is derived inside the app, so this raises the bar against file browsers / MT Manager,
 * it is not protection against someone who can debug the running app.
 */
public final class AssetVault {
    private static final byte[] MAGIC = {'P', 'A', 'D', '1'};

    private final byte[] pack;
    private final int blobStart;
    private final SecretKeySpec key;
    private final HashMap<String, Entry> index = new HashMap<String, Entry>();

    private static final class Entry {
        int offset; int length; byte[] nonce;
    }

    private AssetVault(byte[] pack, int blobStart, SecretKeySpec key) {
        this.pack = pack; this.blobStart = blobStart; this.key = key;
    }

    /** certDigest = SHA-256 of the app signer certificate; only used when the pack was built signature-bound. */
    public static AssetVault open(byte[] pack, byte[] certDigest) throws GeneralSecurityException, IOException {
        if (pack == null || pack.length < 22) throw new IOException("pack too small");
        for (int i = 0; i < 4; i++) if (pack[i] != MAGIC[i]) throw new IOException("bad magic");
        boolean bound = (pack[4] & 1) != 0;
        if (bound && certDigest == null) throw new GeneralSecurityException("signature required");

        MessageDigest md = MessageDigest.getInstance("SHA-256");
        md.update(ResKey.seed());
        if (bound) md.update(certDigest);
        SecretKeySpec key = new SecretKeySpec(md.digest(), "AES");

        byte[] indexNonce = new byte[12];
        System.arraycopy(pack, 5, indexNonce, 0, 12);
        int indexLen = ((pack[17] & 0xff) << 24) | ((pack[18] & 0xff) << 16) | ((pack[19] & 0xff) << 8) | (pack[20] & 0xff);
        if (indexLen < 16 || 21 + indexLen > pack.length) throw new IOException("bad index length");

        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, indexNonce));
        c.updateAAD(new byte[]{'P', 'A', 'D', '1', '-', 'i', 'd', 'x'});
        byte[] plain = c.doFinal(pack, 21, indexLen);

        AssetVault v = new AssetVault(pack, 21 + indexLen, key);
        DataInputStream in = new DataInputStream(new ByteArrayInputStream(plain));
        int count = in.readInt();
        if (count < 0 || count > 100000) throw new IOException("bad entry count");
        for (int i = 0; i < count; i++) {
            String path = in.readUTF();
            Entry e = new Entry();
            e.offset = in.readInt();
            e.length = in.readInt();
            e.nonce = new byte[12];
            in.readFully(e.nonce);
            if (e.offset < 0 || e.length < 16 || (long) v.blobStart + e.offset + e.length > pack.length) throw new IOException("bad entry");
            v.index.put(path, e);
        }
        return v;
    }

    public boolean contains(String path) { return index.containsKey(path); }
    public int size() { return index.size(); }

    /** Decrypted bytes, or null when the path is not part of the pack. Throws if the data was tampered with. */
    public byte[] read(String path) throws GeneralSecurityException {
        Entry e = index.get(path);
        if (e == null) return null;
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, e.nonce));
        c.updateAAD(path.getBytes(StandardCharsets.UTF_8));
        return c.doFinal(pack, blobStart + e.offset, e.length);
    }
}
