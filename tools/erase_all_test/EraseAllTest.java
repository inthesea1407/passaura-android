import com.inthesea.passaura.StorageFiles;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * PassAura 3.12.4 - the erase path on a plain JVM.
 *
 *   sh tools/test_erase_all.sh
 *
 * "Delete all data" has to remove every file the app wrote. In 3.12.3 it did not: an empty write kept the
 * Autofill list, commit() kept the previous vault as .bak, and deleteVault() removed only the vault and its
 * .tmp. This test creates the files the app writes and checks what is left afterwards.
 *
 * The negative control matters as much as the assertions: it applies the OLD deletion set (vault + .tmp)
 * to the same folder and requires that data is still there. If that control ever passes, the test has
 * stopped being able to tell a wipe from a wipe that misses files.
 *
 * StorageFiles has no Android imports, so this runs with javac/java only - no SDK, no emulator.
 */
public final class EraseAllTest {

    private static int passed = 0;
    private static int failed = 0;

    /**
     * Files that are deliberately kept, each for a stated reason. Anything else that looks like a data
     * file has to be in StorageFiles.DATA_FILES or the completeness check fails.
     * license.state holds the activation code and this install's random device id (no password): erasing
     * the device id would strand a paid code on the server against a device the app can no longer name.
     */
    private static final List<String> KEPT_FILES = Arrays.asList("license.state", "license.state.tmp");

    private interface Check { void run() throws Exception; }

    public static void main(String[] args) throws Exception {
        File repoRoot = new File(args.length > 0 ? args[0] : ".");

        run("eraseAll() leaves no data file and no backup folder", EraseAllTest::everyFileGone);
        run("the old deletion set leaves data behind (negative control)", EraseAllTest::oldDeletionLeavesData);
        run("eraseAll() keeps files that are not user data", EraseAllTest::keepsNonDataFiles);
        run("every data file name in the sources is in StorageFiles.DATA_FILES", () -> everyNameListed(repoRoot));
        run("eraseAll() removes .pax backups from the legacy external folder only", EraseAllTest::legacyExternalPaxOnly);
        run("eraseAll() clears the cache folder (leftover transfer files, cached pages)", EraseAllTest::clearsCache);
        run("eraseAll() reports failure when a file cannot be deleted", EraseAllTest::reportsFailure);
        run("the startup sweep removes an interrupted transfer's password file", EraseAllTest::sweepsStaleTransferTemp);

        System.out.println();
        System.out.println((passed + failed) + " checks, " + passed + " passed, " + failed + " failed");
        if (failed > 0) System.exit(1);
    }

    // ---------------------------------------------------------------- checks

    private static void everyFileGone() throws Exception {
        File filesDir = tempDir();
        File externalDir = tempDir();
        seedDevice(filesDir, externalDir);

        boolean ok = StorageFiles.eraseAll(filesDir, externalDir);

        List<String> left = StorageFiles.remaining(filesDir);
        if (!left.isEmpty()) throw new AssertionError("still on disk: " + left);
        if (!ok) throw new AssertionError("eraseAll() returned false although nothing is left");
        if (new File(filesDir, "backups").exists()) throw new AssertionError("the backups folder is still there");
        if (new File(externalDir, "PassAura-1699999999999.pax").exists()) {
            throw new AssertionError("a .pax backup from the old external folder is still there");
        }
    }

    private static void oldDeletionLeavesData() throws Exception {
        File filesDir = tempDir();
        seedDevice(filesDir, null);

        // Exactly what PassAuraStorage.deleteVault() did in 3.12.3.
        new File(filesDir, StorageFiles.VAULT).delete();
        new File(filesDir, StorageFiles.VAULT_TMP).delete();

        List<String> left = StorageFiles.remaining(filesDir);
        for (String mustRemain : Arrays.asList(
                StorageFiles.VAULT_BAK, StorageFiles.VAULT_UNREADABLE,
                StorageFiles.AUTOFILL_AUDIT, StorageFiles.COOKIES, StorageFiles.DECOY_SHADOW)) {
            if (!left.contains(mustRemain)) {
                throw new AssertionError("the control expected " + mustRemain + " to survive the old deletion set,"
                        + " but it is gone: the test can no longer tell a wipe from a partial one");
            }
        }
    }

    private static void keepsNonDataFiles() throws Exception {
        File filesDir = tempDir();
        write(new File(filesDir, "adblock-user.txt"), "ads.example");
        write(new File(filesDir, "malware-hashes.txt"), "abc123");
        File icons = new File(filesDir, "site_icons");
        icons.mkdirs();
        write(new File(icons, "bank.png"), "png");

        StorageFiles.eraseAll(filesDir);

        if (!new File(filesDir, "adblock-user.txt").exists()) throw new AssertionError("the ad-block list was deleted");
        if (!new File(filesDir, "malware-hashes.txt").exists()) throw new AssertionError("the hash list was deleted");
        if (!new File(icons, "bank.png").exists()) throw new AssertionError("the icon cache was deleted");
    }

    private static void legacyExternalPaxOnly() throws Exception {
        File filesDir = tempDir();
        File externalDir = tempDir();
        write(new File(externalDir, "PassAura-1699999999999.pax"), "backup");
        write(new File(externalDir, "notes.txt"), "the user's own file");

        StorageFiles.eraseAll(filesDir, externalDir);

        if (new File(externalDir, "PassAura-1699999999999.pax").exists()) throw new AssertionError(".pax survived");
        if (!new File(externalDir, "notes.txt").exists()) throw new AssertionError("a file the user put there was deleted");
    }

    private static void clearsCache() throws Exception {
        File filesDir = tempDir();
        File cacheDir = tempDir();
        write(new File(cacheDir, "pa_send_pw_1699999999999.tmp"), "site,user,password\n");
        File webviewCache = new File(cacheDir, "WebView/Default/HTTP Cache");
        webviewCache.mkdirs();
        write(new File(webviewCache, "page"), "rendered page");

        StorageFiles.eraseAll(filesDir, null, cacheDir);

        if (StorageFiles.cacheHasFiles(cacheDir)) {
            throw new AssertionError("the cache folder still holds: " + Arrays.toString(cacheDir.list())
                    + " (transferSendPasswords() writes the password CSV there)");
        }
        if (!cacheDir.isDirectory()) throw new AssertionError("the cache folder itself should stay");
    }

    /**
     * transferSendPasswords() leaves a plaintext CSV in the cache; the normal paths delete it, the
     * startup sweep is for the crash in between. A file from a transfer that is still running (younger
     * than the cutoff) must survive, or the sweep would break a live send.
     */
    private static void sweepsStaleTransferTemp() throws Exception {
        File cache = tempDir();
        File stale = new File(cache, "pa_send_pw_1699999999999.tmp");
        File live = new File(cache, "pa_send_pw_1700000000000.tmp");
        File unrelated = new File(cache, "keep-me.tmp");
        write(stale, "username,password\na,b");
        write(live, "username,password\nc,d");
        write(unrelated, "not a transfer");
        stale.setLastModified(System.currentTimeMillis() - 10 * 60 * 1000L);

        int removed = StorageFiles.sweepTransferTemp(cache, 60_000L);

        if (removed != 1) throw new AssertionError("removed " + removed + " files, expected 1");
        if (stale.exists()) throw new AssertionError("the stale password file is still there");
        if (!live.exists()) throw new AssertionError("a live transfer's file was deleted");
        if (!unrelated.exists()) throw new AssertionError("an unrelated cache file was deleted");
    }

    private static void reportsFailure() throws Exception {
        File filesDir = tempDir();
        // A directory where the vault file should be: delete() fails, so the wipe cannot be complete.
        File blocker = new File(filesDir, StorageFiles.VAULT);
        if (!blocker.mkdirs()) throw new AssertionError("could not create the blocking folder");
        write(new File(blocker, "keep"), "x");

        boolean ok = StorageFiles.eraseAll(filesDir);

        if (ok) throw new AssertionError("eraseAll() returned true while the vault path still exists");
        if (!StorageFiles.remaining(filesDir).contains(StorageFiles.VAULT)) {
            throw new AssertionError("the blocking folder should still be reported as left");
        }
    }

    /**
     * Every data file name declared in the Java sources has to be in StorageFiles.DATA_FILES, otherwise a
     * file added later would survive a wipe without anyone noticing. Looked for in three shapes: a constant
     * whose name ends in FILE, the "FILE + \".tmp\"" pattern, and a literal passed to new File(...).
     */
    private static void everyNameListed(File repoRoot) throws Exception {
        File src = new File(repoRoot, "app/src/main/java");
        if (!src.isDirectory()) throw new AssertionError("sources not found under " + src);
        List<File> sources = new ArrayList<>();
        collectJava(src, sources);
        Pattern constDecl = Pattern.compile("String\\s+\\w*FILE\\w*\\s*=\\s*\"([^\"]+)\"");
        Pattern tmpFromFile = Pattern.compile("\\bFILE\\s*\\+\\s*\"\\.tmp\"");
        Pattern newFileLiteral = Pattern.compile("new\\s+File\\s*\\([^;]*?\"(passaura\\.[a-z0-9._]+|decoy\\.shadow)\"");
        List<String> missing = new ArrayList<>();
        for (File file : sources) {
            String text = new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8);
            List<String> names = new ArrayList<>();
            Matcher m = constDecl.matcher(text);
            while (m.find()) {
                names.add(m.group(1));
                if (tmpFromFile.matcher(text).find()) names.add(m.group(1) + ".tmp");
            }
            Matcher direct = newFileLiteral.matcher(text);
            while (direct.find()) names.add(direct.group(1));
            for (String name : names) {
                if (!name.contains(".")) continue;          // an Intent extra such as "pw_file", not a file name
                if (KEPT_FILES.contains(name)) continue;     // a decision, recorded with its reason above
                if (!StorageFiles.DATA_FILES.contains(name) && !missing.contains(name)) {
                    missing.add(name + " (in " + file.getName() + ")");
                }
            }
        }
        if (!missing.isEmpty()) {
            throw new AssertionError("data files that eraseAll() would leave behind: " + missing);
        }
    }

    // ---------------------------------------------------------------- helpers

    private static void seedDevice(File filesDir, File externalDir) throws Exception {
        for (String name : StorageFiles.DATA_FILES) write(new File(filesDir, name), "data:" + name);
        File backups = new File(filesDir, "backups");
        backups.mkdirs();
        write(new File(backups, "PassAura-1699999999998.pax"), "in-app backup");
        if (externalDir != null) write(new File(externalDir, "PassAura-1699999999999.pax"), "old external backup");
    }

    private static File tempDir() throws IOException {
        Path dir = Files.createTempDirectory("passaura-erase-");
        return dir.toFile();
    }

    private static void write(File file, String content) throws IOException {
        File parent = file.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        Files.write(file.toPath(), content.getBytes(StandardCharsets.UTF_8));
    }

    private static void collectJava(File dir, List<File> out) {
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File child : children) {
            if (child.isDirectory()) collectJava(child, out);
            else if (child.getName().endsWith(".java")) out.add(child);
        }
    }

    private static void run(String name, Check check) {
        try {
            check.run();
            passed++;
            System.out.println("ok   - " + name);
        } catch (Throwable t) {
            failed++;
            System.out.println("FAIL - " + name);
            System.out.println("       " + t.getMessage());
        }
    }
}
