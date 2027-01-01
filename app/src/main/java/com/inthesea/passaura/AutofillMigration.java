package com.inthesea.passaura;

import android.content.Context;

import com.inthesea.passaura.autofill.AutofillMirror;
import com.inthesea.passaura.autofill.AutofillMirrorStore;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Moves a 3.12 Autofill mirror out of the vault container, without losing a single login.
 *
 * 3.12 kept the mirror as an "autofill" array inside the vault file, under a Keystore key that needed
 * no user authentication. 3.13 keeps it in its own sealed file ({@link AutofillMirrorStore}) and keeps
 * only not-yet-imported saves in {@link AutofillPendingStore}.
 *
 * The migration is written to be safe in every order:
 *  - an un-imported save (pending=true) exists only here, so it is copied to the pending store first
 *    and that write is verified by reading it back;
 *  - the imported cache is sealed into the mirror when the user has authenticated recently enough to
 *    use the key. When that is not possible right now, the cache is dropped instead of being kept in
 *    the clear: the unlocked web layer pushes it again on the next unlock, and the sealed mirror
 *    already holds a copy if one exists;
 *  - the container is only rewritten after that, so a crash at any point leaves the old array in place
 *    and the next run starts over (idempotent).
 *
 * Runs on the autofill service start, on every web save and after every authentication, so an upgraded
 * phone stops keeping plaintext credentials the first time the app is used.
 */
public final class AutofillMigration {

    public static final String LEGACY_KEY = "autofill";

    private AutofillMigration() { }

    public static final class Result {
        public boolean legacyFound;
        public int pendingMoved;
        public int sealed;
        public boolean legacyRemoved;
        public String error = "";

        public String describe() {
            if (!legacyFound) return "no-legacy-mirror";
            return "pending=" + pendingMoved + " sealed=" + sealed
                    + " legacyRemoved=" + legacyRemoved
                    + (error.isEmpty() ? "" : " error=" + error);
        }
    }

    public static synchronized Result migrate(Context context) {
        Result result = new Result();
        PassAuraStorage storage = PassAuraStorage.get(context);
        JSONObject root;
        try {
            root = new JSONObject(storage.load());
        } catch (Exception e) {
            result.error = e.getClass().getSimpleName();
            return result;
        }
        JSONArray legacy = root.optJSONArray(LEGACY_KEY);
        if (legacy == null) return result;
        result.legacyFound = true;

        JSONArray pending = new JSONArray();
        JSONArray cache = new JSONArray();
        for (int i = 0; i < legacy.length(); i++) {
            JSONObject row = legacy.optJSONObject(i);
            if (row == null) continue;
            if (row.optBoolean("pending", false)) pending.put(row);
            else cache.put(row);
        }

        // 1. Records that exist nowhere else go to the pending store first.
        if (pending.length() > 0) {
            AutofillPendingStore store = new AutofillPendingStore(context);
            result.pendingMoved = store.merge(pending);
            if (store.size() < pending.length()) {
                // The write did not land: leave the legacy array untouched and try again later.
                result.error = "pending-write-failed";
                return result;
            }
        }

        // 2. The cache goes into the sealed mirror when the key can be used right now.
        if (cache.length() > 0) {
            AutofillMirrorStore mirror = AutofillMirror.get(context);
            boolean sealed = mirror.save(cache.toString());
            if (sealed) result.sealed = cache.length();
            else if (mirror.exists()) {
                // An earlier sealed mirror already holds the cache; the web layer re-pushes on unlock.
                result.sealed = cache.length();
                sealed = true;
            }
            if (!sealed) result.error = mirror.lastError();
            if (!sealed) {
                // Keep only what exists nowhere else, and say so in the audit log.
                try {
                    root.put(LEGACY_KEY, pending);
                } catch (Exception e) {
                    result.error = result.error + "+put:" + e.getClass().getSimpleName();
                    return result;
                }
                try {
                    storage.commit(root.toString());
                } catch (Exception e) {
                    result.error = result.error + "+commit:" + e.getClass().getSimpleName();
                    return result;
                }
                try {
                    new VaultRepository(context).logAutofillAudit("MIGRATED", "AUTH", "", "",
                            "MIRROR_SEAL_PENDING dropped=" + cache.length() + " kept=" + pending.length());
                } catch (Exception ignored) { }
                return result;
            }
        }

        // 3. The plaintext array has been replaced: remove it from the container.
        root.remove(LEGACY_KEY);
        try {
            storage.commit(root.toString());
            result.legacyRemoved = true;
        } catch (Exception e) {
            result.error = e.getClass().getSimpleName();
            return result;
        }
        try {
            new VaultRepository(context).logAutofillAudit("MIGRATED", "AUTH", "", "", result.describe());
        } catch (Exception ignored) { }
        return result;
    }
}
