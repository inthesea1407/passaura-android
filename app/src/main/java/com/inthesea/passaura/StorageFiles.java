package com.inthesea.passaura;

import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/**
 * Every data file PassAura keeps in its private folder, and the one place that erases them.
 *
 * Why this class exists: "delete all data" used to empty the vault through the normal writer, and the
 * normal writer is not a wipe.
 *  - save() puts the Autofill list back (it is the native copy of the logins the Autofill service reads,
 *    and the web layer never sees it), so an "empty" write still held every username and password;
 *  - commit() keeps the previous vault as .bak, and a failed read keeps a copy as .unreadable;
 *  - deleteVault() removed only the main file and its .tmp.
 * The user pressed "delete all data", sold the phone, and the logins were still in the app's folder.
 *
 * Both paths now go through eraseAll(), and EraseAllTest fails when a data file name in the sources is
 * missing from DATA_FILES, so a file added later cannot be forgotten.
 */
public final class StorageFiles {

    public static final String VAULT = "passaura.vault.enc";
    public static final String VAULT_TMP = "passaura.vault.enc.tmp";
    public static final String VAULT_BAK = "passaura.vault.enc.bak";
    public static final String VAULT_UNREADABLE = "passaura.vault.enc.unreadable";
    public static final String AUTOFILL_AUDIT = "passaura.autofill.audit.enc";
    public static final String AUTOFILL_AUDIT_TMP = "passaura.autofill.audit.enc.tmp";
    public static final String AUTOFILL_MIRROR = "passaura.autofill.mirror.enc";
    public static final String AUTOFILL_MIRROR_TMP = "passaura.autofill.mirror.enc.tmp";
    public static final String AUTOFILL_MIRROR_BAK = "passaura.autofill.mirror.enc.bak";
    public static final String AUTOFILL_PENDING = "passaura.autofill.pending.enc";
    public static final String AUTOFILL_PENDING_TMP = "passaura.autofill.pending.enc.tmp";
    public static final String COOKIES = "passaura.cookies.enc";
    public static final String COOKIES_TMP = "passaura.cookies.enc.tmp";
    public static final String DECOY_SHADOW = "decoy.shadow";
    public static final String DECOY_SHADOW_TMP = "decoy.shadow.tmp";

    /** Files that hold user data. Every one of them has to go on "delete all data". */
    public static final List<String> DATA_FILES = Collections.unmodifiableList(Arrays.asList(
            VAULT, VAULT_TMP, VAULT_BAK, VAULT_UNREADABLE,
            AUTOFILL_AUDIT, AUTOFILL_AUDIT_TMP,
            AUTOFILL_MIRROR, AUTOFILL_MIRROR_TMP, AUTOFILL_MIRROR_BAK,
            AUTOFILL_PENDING, AUTOFILL_PENDING_TMP,
            COOKIES, COOKIES_TMP,
            DECOY_SHADOW, DECOY_SHADOW_TMP));

    /** Folders that hold user data, erased recursively. */
    public static final List<String> DATA_DIRS = Collections.unmodifiableList(
            Collections.singletonList("backups"));

    /** Only files written by builds up to 3.12.238 live in the app's external folder. */
    private static final String LEGACY_BACKUP_SUFFIX = ".pax";

    /**
     * Deliberately NOT erased: license.state and license.state.tmp (LicenseStore). They hold the activation
     * code and this install's random device id, no password. Erasing the device id would leave the code
     * bound on the server to a device the app can no longer name, so a paying user could not activate it
     * again without the admin freeing the old device. A wipe that keeps them is the one that stays usable.
     */

    private StorageFiles() { }

    /** Names of the data files still present in {@code dir} (empty when the wipe is complete). */
    public static List<String> remaining(File dir) {
        List<String> left = new ArrayList<>();
        if (dir == null) return left;
        for (String name : DATA_FILES) {
            if (new File(dir, name).exists()) left.add(name);
        }
        for (String name : DATA_DIRS) {
            File sub = new File(dir, name);
            if (sub.exists()) left.add(name + "/");
        }
        return left;
    }

    /** Erases every data file in the app's private folder. */
    public static boolean eraseAll(File filesDir) {
        return eraseAll(filesDir, null);
    }

    /**
     * Erases every data file: the vault, its .tmp/.bak/.unreadable copies, the Autofill list and its
     * audit log, the cookie vault, the decoy shadow and the in-app backups. Returns true only when
     * nothing from {@link #remaining(File)} is left.
     *
     * @param legacyExternalDir the app's external folder, where builds up to 3.12.238 wrote .pax
     *                          backups; only *.pax files are removed there, nothing the user put there.
     */
    public static boolean eraseAll(File filesDir, File legacyExternalDir) {
        return eraseAll(filesDir, legacyExternalDir, null);
    }

    /**
     * Erases every data file: the vault, its .tmp/.bak/.unreadable copies, the Autofill list and its
     * audit log, the cookie vault, the decoy shadow, the in-app backups and the app's cache.
     * Returns true only when nothing from {@link #remaining(File)} is left.
     *
     * @param legacyExternalDir the app's external folder, where builds up to 3.12.238 wrote .pax
     *                          backups; only *.pax files are removed there, nothing the user put there.
     * @param cacheDir the app's cache folder. transferSendPasswords() writes the password CSV there
     *                 (pa_send_pw_*.tmp) before a transfer, and the WebView keeps rendered pages from the
     *                 cookie browser there, so an interrupted transfer used to leave plain-text passwords
     *                 behind after "delete all data". The folder itself stays; its contents go.
     */
    public static boolean eraseAll(File filesDir, File legacyExternalDir, File cacheDir) {
        if (filesDir == null) return false;
        for (String name : DATA_FILES) {
            delete(new File(filesDir, name));
        }
        for (String name : DATA_DIRS) {
            deleteTree(new File(filesDir, name));
        }
        if (legacyExternalDir != null && legacyExternalDir.isDirectory()) {
            File[] children = legacyExternalDir.listFiles();
            if (children != null) {
                for (File child : children) {
                    if (child.isFile() && child.getName().endsWith(LEGACY_BACKUP_SUFFIX)) delete(child);
                }
            }
        }
        if (cacheDir != null && cacheDir.isDirectory()) {
            File[] children = cacheDir.listFiles();
            if (children != null) {
                for (File child : children) {
                    if (child.isDirectory()) deleteTree(child); else delete(child);
                }
            }
        }
        return remaining(filesDir).isEmpty();
    }

    /**
     * Deletes plaintext password files left by an interrupted transfer.
     *
     * transferSendPasswords() writes the export to pa_send_pw_*.tmp in the cache so TransferActivity can
     * send it, and the normal paths delete it afterwards. If the app dies between the two - a crash, the
     * user swiping it away - the file stayed behind until the next "delete all data". Called at startup
     * for anything older than a minute (a live transfer's file is younger than that).
     *
     * @return how many files were removed
     */
    public static int sweepTransferTemp(File cacheDir, long olderThanMs) {
        if (cacheDir == null || !cacheDir.isDirectory()) return 0;
        File[] children = cacheDir.listFiles();
        if (children == null) return 0;
        long cutoff = System.currentTimeMillis() - Math.max(0L, olderThanMs);
        int removed = 0;
        for (File child : children) {
            if (child == null || !child.isFile()) continue;
            String name = child.getName();
            if (!name.startsWith("pa_send_pw_") || !name.endsWith(".tmp")) continue;
            if (child.lastModified() > cutoff) continue;
            if (child.delete()) removed++;
        }
        return removed;
    }

    /** True when the cache folder still holds anything (a leftover transfer file, a cached page). */
    public static boolean cacheHasFiles(File cacheDir) {
        if (cacheDir == null || !cacheDir.isDirectory()) return false;
        File[] children = cacheDir.listFiles();
        return children != null && children.length > 0;
    }

    private static void delete(File file) {
        try {
            if (file.exists()) file.delete();
        } catch (Exception ignored) { }
    }

    private static void deleteTree(File dir) {
        if (dir == null || !dir.exists()) return;
        File[] children = dir.listFiles();
        if (children != null) {
            for (File child : children) {
                if (child.isDirectory()) deleteTree(child); else delete(child);
            }
        }
        delete(dir);
    }
}
