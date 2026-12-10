package com.inthesea.passaura;

import org.json.JSONObject;

/**
 * Holds a Save Login request only in process memory.
 *
 * We intentionally do not write the submitted password to a plaintext file
 * before the user confirms the save. If Android kills the process, the pending
 * save is discarded and the user can submit again.
 */
public final class PendingLogin {
    private static final long TTL_MS = 120_000L;

    private static JSONObject value;
    private static long expiresAt;

    private PendingLogin() {}

    public static synchronized void write(
            String username,
            String password,
            String packageName,
            String domain) throws Exception {

        JSONObject o = new JSONObject();
        o.put("username", username == null ? "" : username);
        o.put("password", password == null ? "" : password);
        o.put("packageName", packageName == null ? "" : packageName);
        o.put("domain", domain == null ? "" : domain);

        value = o;
        expiresAt = System.currentTimeMillis() + TTL_MS;
    }

    public static synchronized JSONObject read() {
        if (value == null) return null;
        if (System.currentTimeMillis() >= expiresAt) {
            value = null;
            expiresAt = 0L;
            return null;
        }
        try { return new JSONObject(value.toString()); } catch (Exception e) { e.printStackTrace(); return null; }
    }

    public static synchronized void clear() {
        value = null;
        expiresAt = 0L;
    }
}
