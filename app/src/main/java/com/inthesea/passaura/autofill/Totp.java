package com.inthesea.passaura.autofill;

import java.net.URLDecoder;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * RFC 6238 TOTP (RFC 4226 HOTP) with no Android dependencies, so it can be unit-tested on a plain JVM.
 * Accepts either a bare Base32 secret or a full otpauth://totp/... URI (algorithm / digits / period honoured).
 * The secret is never logged.
 */
public final class Totp {
    public final byte[] key;
    public final String algorithm;   // SHA1 | SHA256 | SHA512
    public final int digits;         // 6..8
    public final int period;         // seconds

    private Totp(byte[] key, String algorithm, int digits, int period) {
        this.key = key; this.algorithm = algorithm; this.digits = digits; this.period = period;
    }

    /** Returns null when the text is not a usable secret. */
    public static Totp parse(String input) {
        if (input == null) return null;
        String s = input.trim();
        if (s.isEmpty()) return null;
        String secret = s, algo = "SHA1";
        int digits = 6, period = 30;
        if (s.regionMatches(true, 0, "otpauth://", 0, 10)) {
            int q = s.indexOf('?');
            if (q < 0) return null;
            String type = s.substring(10, Math.max(10, s.indexOf('/', 10) < 0 ? q : s.indexOf('/', 10)));
            if (!type.equalsIgnoreCase("totp")) return null;   // HOTP / Steam are not supported
            secret = "";
            for (String pair : s.substring(q + 1).split("&")) {
                int eq = pair.indexOf('=');
                if (eq < 0) continue;
                String k = pair.substring(0, eq).toLowerCase(java.util.Locale.ROOT), v;
                try { v = URLDecoder.decode(pair.substring(eq + 1), "UTF-8"); } catch (Exception e) { continue; }
                if (k.equals("secret")) secret = v;
                else if (k.equals("algorithm")) { String a = v.toUpperCase(java.util.Locale.ROOT).replace("-", ""); if (a.equals("SHA1") || a.equals("SHA256") || a.equals("SHA512")) algo = a; }
                else if (k.equals("digits")) { try { int d = Integer.parseInt(v.trim()); if (d >= 6 && d <= 8) digits = d; } catch (Exception ignored) { } }
                else if (k.equals("period")) { try { int p = Integer.parseInt(v.trim()); if (p >= 5 && p <= 300) period = p; } catch (Exception ignored) { } }
            }
        }
        byte[] key = base32(secret);
        if (key == null || key.length < 10) return null;
        return new Totp(key, algo, digits, period);
    }

    /** Code for the given Unix time in milliseconds. */
    public String at(long millis) {
        try {
            long counter = Math.floorDiv(millis / 1000L, (long) period);
            byte[] msg = new byte[8];
            for (int i = 7; i >= 0; i--) { msg[i] = (byte) (counter & 0xff); counter >>>= 8; }
            String jca = algorithm.equals("SHA256") ? "HmacSHA256" : algorithm.equals("SHA512") ? "HmacSHA512" : "HmacSHA1";
            Mac mac = Mac.getInstance(jca);
            mac.init(new SecretKeySpec(key, jca));
            byte[] h = mac.doFinal(msg);
            int off = h[h.length - 1] & 0x0f;
            int bin = ((h[off] & 0x7f) << 24) | ((h[off + 1] & 0xff) << 16) | ((h[off + 2] & 0xff) << 8) | (h[off + 3] & 0xff);
            long mod = 1;
            for (int i = 0; i < digits; i++) mod *= 10;
            String out = Long.toString(bin % mod);
            while (out.length() < digits) out = "0" + out;
            return out;
        } catch (Exception e) {
            return null;
        }
    }

    public String now() { return at(System.currentTimeMillis()); }

    /** RFC 4648 Base32, tolerant of spaces, dashes, padding and lower case. Null when invalid. */
    static byte[] base32(String in) {
        if (in == null) return null;
        String s = in.replaceAll("[\\s\\-=]", "").toUpperCase(java.util.Locale.ROOT);
        if (s.isEmpty()) return null;
        byte[] out = new byte[s.length() * 5 / 8];
        int buffer = 0, bits = 0, idx = 0;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            int v = c >= 'A' && c <= 'Z' ? c - 'A' : (c >= '2' && c <= '7' ? c - '2' + 26 : -1);
            if (v < 0) return null;
            buffer = (buffer << 5) | v; bits += 5;
            if (bits >= 8) { bits -= 8; if (idx < out.length) out[idx++] = (byte) ((buffer >> bits) & 0xff); }
        }
        return out;
    }
}
