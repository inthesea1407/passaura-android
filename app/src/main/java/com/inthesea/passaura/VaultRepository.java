package com.inthesea.passaura;

import android.content.Context;

import com.inthesea.passaura.autofill.AutofillMirror;
import com.inthesea.passaura.autofill.AutofillMirrorStore;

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
 * The web vault is encrypted with the master password, so the native Autofill service cannot read it.
 * The unlocked web layer mirrors its logins into a separate list for Autofill. 3.12 kept that list as
 * plaintext inside the vault container, under a device Keystore key that needed no user authentication:
 * an unlocked phone could give up every password and 2FA secret without the master password.
 *
 * 3.13 splits it in two, and neither half is readable at rest without the user:
 *  - {@link AutofillMirrorStore} holds the whole mirror, sealed under a key that needs a recent device
 *    authentication (see its own comment). Reading it needs an open session.
 *  - {@link AutofillPendingStore} holds only logins Android captured and the web vault has not imported
 *    yet, because a save arrives while the app is in the background and must not be lost.
 *
 * So {@link #all()} returns the mirror only while a session is open, plus the pending saves. Outside a
 * session it returns those pending saves alone, and nothing else on disk is decryptable.
 */
public final class VaultRepository {
    private final Context context;

    public VaultRepository(Context context) {
        this.context = context.getApplicationContext();
    }

    private AutofillMirrorStore mirror() {
        return AutofillMirror.get(context);
    }

    /** The mirror (only inside a session) plus the logins that still wait to be imported. */
    public synchronized List<VaultRecord> all() throws Exception {
        List<VaultRecord> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();

        String payload = mirror().sessionPayload();
        if (payload != null) {
            for (VaultRecord record : parse(payload)) {
                if (record.id != null && seen.add(record.id)) out.add(record);
            }
        }
        JSONArray pending = new AutofillPendingStore(context).all();
        for (int i = 0; i < pending.length(); i++) {
            JSONObject row = pending.optJSONObject(i);
            if (row == null) continue;
            VaultRecord record = from(row);
            if (record.id != null && seen.add(record.id)) out.add(record);
        }
        return out;
    }

    /** Parses a mirror payload (a JSON array of records). */
    public static List<VaultRecord> parse(String json) throws Exception {
        JSONArray array = new JSONArray(json);
        List<VaultRecord> out = new ArrayList<>();
        for (int i = 0; i < array.length(); i++) {
            JSONObject row = array.optJSONObject(i);
            if (row != null) out.add(from(row));
        }
        return out;
    }

    public void logAutofillAudit(String action, String trustLevel, String domain,
                                 String packageName, String reason) {
        PassAuraStorage.get(context).appendAutofillAudit(action, trustLevel, domain, packageName, reason);
    }

    public synchronized VaultRecord find(String id) throws Exception {
        for (VaultRecord r : all()) if (id != null && id.equals(r.id)) return r;
        return null;
    }

    /**
     * Native save/update (Save Login, autosave). Written to the pending store, which needs no
     * authentication, and imported into the vault by the unlocked web layer on the next unlock.
     */
    public synchronized void upsert(VaultRecord record) throws Exception {
        if (record == null) throw new IllegalArgumentException("record");
        String user = normalizeUser(record.username);
        String domain = com.inthesea.passaura.autofill.LoginMatcher.normalize(
                record.domain == null || record.domain.isEmpty() ? record.url : record.domain);
        String pkg = record.packageName == null ? "" : record.packageName.trim().toLowerCase(java.util.Locale.ROOT);

        // Resolve an existing identity before writing. This prevents a second
        // row when Android fires multiple save callbacks for the same login.
        String keepId = record.id == null ? "" : record.id;
        List<VaultRecord> known = all();
        if (!user.isEmpty()) {
            for (VaultRecord other : known) {
                if (!user.equals(normalizeUser(other.username))) continue;
                String od = com.inthesea.passaura.autofill.LoginMatcher.normalize(
                        other.domain == null || other.domain.isEmpty() ? other.url : other.domain);
                String op = other.packageName == null ? "" : other.packageName.trim().toLowerCase(java.util.Locale.ROOT);
                boolean sameIdentity = !domain.isEmpty() ? domain.equals(od)
                        : (domain.isEmpty() && !pkg.isEmpty() && pkg.equals(op));
                if (sameIdentity) { keepId = other.id; break; }
            }
        }
        if (keepId.isEmpty()) keepId = UUID.randomUUID().toString();
        record.id = keepId;
        record.pending = true;

        // A native Save/Update Login never carries the 2FA secret: keep the one the vault already has.
        if (record.totp == null || record.totp.isEmpty()) {
            for (VaultRecord other : known) {
                if (keepId.equals(other.id) && other.totp != null && !other.totp.isEmpty()) {
                    record.totp = other.totp;
                    break;
                }
            }
        }
        new AutofillPendingStore(context).upsert(record);
    }

    private static String normalizeUser(String value) {
        return value == null ? "" : value.trim().toLowerCase(java.util.Locale.ROOT);
    }

    /** Deletes a login from the pending store, and from the mirror while a session is open. */
    public synchronized void delete(String id) throws Exception {
        if (id == null) return;
        new AutofillPendingStore(context).delete(id);
        AutofillMirrorStore store = mirror();
        String payload = store.sessionPayload();
        if (payload == null) return;   // the mirror cannot be rewritten without an authenticated session
        JSONArray current = new JSONArray(payload);
        JSONArray next = new JSONArray();
        boolean changed = false;
        for (int i = 0; i < current.length(); i++) {
            JSONObject row = current.optJSONObject(i);
            if (row == null) continue;
            if (id.equals(row.optString("id"))) { changed = true; continue; }
            next.put(row);
        }
        if (changed) store.save(next.toString());
    }

    /**
     * Called by the unlocked web layer: replace the sealed mirror.
     *
     * Returns the number of records stored, or -1 when the mirror could not be sealed - which happens
     * when the user has not passed the device lock in the last 30 seconds. The caller then runs the
     * confirmation screen (AutofillSealActivity) and stores the same payload there.
     */
    public synchronized int replaceFromWeb(JSONArray incoming) throws Exception {
        if (incoming == null) return -1;
        JSONArray clean = new JSONArray();
        Set<String> webIds = new HashSet<>();
        for (int i = 0; i < incoming.length(); i++) {
            JSONObject w = incoming.optJSONObject(i);
            if (w == null) continue;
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
            clean.put(to(r));
        }
        // A native save the web layer has not imported yet stays in the pending store and wins later.
        return mirror().save(clean.toString()) ? clean.length() : -1;
    }

    public synchronized JSONArray pending() throws Exception {
        return new AutofillPendingStore(context).all();
    }

    public synchronized void markSynced(JSONArray ids) throws Exception {
        Set<String> set = new HashSet<>();
        for (int i = 0; i < ids.length(); i++) set.add(ids.optString(i));
        new AutofillPendingStore(context).markSynced(set);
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

    public static VaultRecord from(JSONObject o) {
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

    public static JSONObject to(VaultRecord r) throws Exception {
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
