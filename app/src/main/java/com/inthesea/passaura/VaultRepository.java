package com.inthesea.passaura;

import android.content.Context;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * Native Autofill credential list.
 *
 * The web vault ("vault") is encrypted with the master password, so the native
 * Autofill service cannot read it. Instead the unlocked web layer mirrors its
 * logins into a separate "autofill" list inside the Keystore-encrypted native
 * container, and Save Login writes new/updated logins into the same list with
 * pending=true until the web layer imports them into the real vault.
 */
public final class VaultRepository {
    private static final String KEY = "autofill";
    private final PassAuraStorage storage;

    public VaultRepository(Context context) {
        storage = PassAuraStorage.get(context);
    }

    private JSONObject readRoot() throws Exception {
        JSONObject root = new JSONObject(storage.load());
        if (root.optJSONArray(KEY) == null) root.put(KEY, new JSONArray());
        return root;
    }

    private void writeRoot(JSONObject root) throws Exception {
        storage.commit(root.toString());
    }

    public synchronized List<VaultRecord> all() throws Exception {
        JSONArray a = readRoot().optJSONArray(KEY);
        List<VaultRecord> out = new ArrayList<>();
        for (int i = 0; i < a.length(); i++) out.add(from(a.getJSONObject(i)));
        return out;
    }

    public void logAutofillAudit(String action, String trustLevel, String domain,
                                 String packageName, String reason) {
        storage.appendAutofillAudit(action, trustLevel, domain, packageName, reason);
    }

    public synchronized VaultRecord find(String id) throws Exception {
        for (VaultRecord r : all()) if (id != null && id.equals(r.id)) return r;
        return null;
    }

    /** Native save/update (Save Login flow). Marked pending until the web vault imports it. */
    public synchronized void upsert(VaultRecord record) throws Exception {
        if (record == null) throw new IllegalArgumentException("record");
        JSONObject root = readRoot();
        JSONArray old = root.optJSONArray(KEY);
        String user = normalizeUser(record.username);
        String domain = com.inthesea.passaura.autofill.LoginMatcher.normalize(
                record.domain == null || record.domain.isEmpty() ? record.url : record.domain);
        String pkg = record.packageName == null ? "" : record.packageName.trim().toLowerCase(java.util.Locale.ROOT);

        // Resolve an existing identity before writing. This prevents a second
        // row when Android fires multiple save callbacks for the same login.
        String keepId = record.id == null ? "" : record.id;
        if (!user.isEmpty()) {
            for (int i = 0; i < old.length(); i++) {
                JSONObject o = old.optJSONObject(i);
                if (o == null || !user.equals(normalizeUser(o.optString("username")))) continue;
                String od = com.inthesea.passaura.autofill.LoginMatcher.normalize(storedDomain(o));
                String op = o.optString("packageName").trim().toLowerCase(java.util.Locale.ROOT);
                boolean sameIdentity = !domain.isEmpty() ? domain.equals(od)
                        : (domain.isEmpty() && !pkg.isEmpty() && pkg.equals(op));
                if (sameIdentity) { keepId = o.optString("id"); break; }
            }
        }
        if (keepId.isEmpty()) keepId = UUID.randomUUID().toString();
        record.id = keepId;
        record.pending = true;
        // A native Save/Update Login never carries the 2FA secret: keep the one the vault already has for this account.
        if (record.totp == null || record.totp.isEmpty()) {
            for (int i = 0; i < old.length(); i++) {
                JSONObject o = old.optJSONObject(i);
                if (o != null && keepId.equals(o.optString("id"))) { record.totp = o.optString("totp"); break; }
            }
        }

        JSONArray next = new JSONArray();
        boolean inserted = false;
        for (int i = 0; i < old.length(); i++) {
            JSONObject o = old.optJSONObject(i);
            if (o == null) continue;
            String oid = o.optString("id");
            boolean sameId = keepId.equals(oid);
            boolean duplicateIdentity = false;
            if (!user.isEmpty() && user.equals(normalizeUser(o.optString("username")))) {
                String od = com.inthesea.passaura.autofill.LoginMatcher.normalize(storedDomain(o));
                String op = o.optString("packageName").trim().toLowerCase(java.util.Locale.ROOT);
                duplicateIdentity = !domain.isEmpty() ? domain.equals(od)
                        : (domain.isEmpty() && !pkg.isEmpty() && pkg.equals(op));
            }
            if (sameId || duplicateIdentity) {
                if (!inserted) { next.put(to(record)); inserted = true; }
                continue;
            }
            next.put(o);
        }
        if (!inserted) next.put(to(record));
        root.put(KEY, next);
        writeRoot(root);
    }

    private static String storedDomain(JSONObject value) {
        String domain = value.optString("domain");
        return domain == null || domain.trim().isEmpty() ? value.optString("url") : domain;
    }

    private static String normalizeUser(String value) {
        return value == null ? "" : value.trim().toLowerCase(java.util.Locale.ROOT);
    }

    public synchronized void delete(String id) throws Exception {
        JSONObject root = readRoot();
        JSONArray old = root.optJSONArray(KEY);
        JSONArray next = new JSONArray();
        for (int i = 0; i < old.length(); i++) {
            JSONObject o = old.getJSONObject(i);
            if (id == null || !id.equals(o.optString("id"))) next.put(o);
        }
        root.put(KEY, next);
        writeRoot(root);
    }

    /** Called by the unlocked web layer: replace the mirror, keep logins not yet imported. */
    public synchronized int replaceFromWeb(JSONArray incoming) throws Exception {
        JSONObject root = readRoot();
        JSONArray old = root.optJSONArray(KEY);
        Set<String> webIds = new HashSet<>();
        JSONArray next = new JSONArray();

        for (int i = 0; i < incoming.length(); i++) {
            JSONObject w = incoming.getJSONObject(i);
            String id = w.optString("id");
            if (id.isEmpty()) continue;
            webIds.add(id);
            VaultRecord r = new VaultRecord();
            r.id = id;
            r.name = w.optString("name");
            r.username = w.optString("username");
            r.password = w.optString("password");
            r.url = w.optString("url");
            r.domain = w.optString("domain");
            r.packageName = w.optString("packageName");
            r.category = w.optString("category");
            r.totp = w.optString("totp");
            r.pending = false;

            // A native edit that the web layer has not imported yet wins over the mirror.
            for (int j = 0; j < old.length(); j++) {
                JSONObject o = old.getJSONObject(j);
                if (id.equals(o.optString("id")) && o.optBoolean("pending")) { r = from(o); break; }
            }
            next.put(to(r));
        }
        for (int j = 0; j < old.length(); j++) {
            JSONObject o = old.getJSONObject(j);
            if (o.optBoolean("pending") && !webIds.contains(o.optString("id"))) next.put(o);
        }
        root.put(KEY, next);
        writeRoot(root);
        return next.length();
    }

    public synchronized JSONArray pending() throws Exception {
        JSONArray a = readRoot().optJSONArray(KEY);
        JSONArray out = new JSONArray();
        for (int i = 0; i < a.length(); i++) {
            if (a.getJSONObject(i).optBoolean("pending")) out.put(a.getJSONObject(i));
        }
        return out;
    }

    public synchronized void markSynced(JSONArray ids) throws Exception {
        Set<String> set = new HashSet<>();
        for (int i = 0; i < ids.length(); i++) set.add(ids.optString(i));
        JSONObject root = readRoot();
        JSONArray a = root.optJSONArray(KEY);
        for (int i = 0; i < a.length(); i++) {
            JSONObject o = a.getJSONObject(i);
            if (set.contains(o.optString("id"))) o.put("pending", false);
        }
        root.put(KEY, a);
        writeRoot(root);
    }

    public synchronized VaultRecord findExisting(
            String username, String domain, String pkg) throws Exception {
        if (username == null || username.trim().isEmpty()) return null;
        String u = normalizeUser(username);
        String d = com.inthesea.passaura.autofill.LoginMatcher.normalize(domain);
        String p = pkg == null ? "" : pkg.trim().toLowerCase(java.util.Locale.ROOT);
        VaultRecord byDomain = null, byPackage = null;
        for (VaultRecord r : all()) {
            if (!u.equals(normalizeUser(r.username))) continue;
            String rd = com.inthesea.passaura.autofill.LoginMatcher.normalize(
                    r.domain == null || r.domain.isEmpty() ? r.url : r.domain);
            if (!d.isEmpty() && d.equals(rd)) { byDomain = r; break; }
            if (d.isEmpty() && !p.isEmpty() && p.equals(r.packageName == null ? "" : r.packageName.trim().toLowerCase(java.util.Locale.ROOT))) byPackage = r;
        }
        return byDomain != null ? byDomain : byPackage;
    }

    public synchronized VaultRecord findByUsernameAndPackage(
            String username, String pkg) throws Exception {
        return findExisting(username, null, pkg);
    }

    static VaultRecord from(JSONObject o) {
        VaultRecord r = new VaultRecord();
        r.id = o.optString("id");
        r.name = o.optString("name", o.optString("title"));
        r.username = o.optString("username", o.optString("email"));
        r.password = o.optString("password");
        r.url = o.optString("url");
        r.notes = o.optString("notes");
        r.packageName = o.optString("packageName");
        r.category = o.optString("category");
        r.domain = o.optString("domain");
        r.totp = o.optString("totp");
        r.pending = o.optBoolean("pending", false);
        return r;
    }

    static JSONObject to(VaultRecord r) throws Exception {
        JSONObject o = new JSONObject();
        o.put("id", r.id == null ? "" : r.id);
        o.put("name", r.name == null ? "" : r.name);
        o.put("username", r.username == null ? "" : r.username);
        o.put("password", r.password == null ? "" : r.password);
        o.put("url", r.url == null ? "" : r.url);
        o.put("notes", r.notes == null ? "" : r.notes);
        o.put("packageName", r.packageName == null ? "" : r.packageName);
        o.put("category", r.category == null ? "" : r.category);
        o.put("domain", r.domain == null ? "" : r.domain);
        o.put("totp", r.totp == null ? "" : r.totp);
        o.put("pending", r.pending);
        return o;
    }
}
