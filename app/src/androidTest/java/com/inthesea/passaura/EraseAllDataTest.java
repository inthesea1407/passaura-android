package com.inthesea.passaura;

import android.content.Context;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

/**
 * "Delete all data" on a real device.
 *
 * 3.12.3 emptied the vault through the normal writer, which is not a wipe: save() put the Autofill list
 * back, commit() kept the previous vault as .bak, and deleteVault() removed only the vault and its .tmp.
 * The user sold the phone and every login was still in the app's folder.
 *
 * This test writes every file the app writes, calls the same PassAuraStorage.deleteVault() the
 * "delete all data" button reaches through the bridge, and checks what is left on disk afterwards.
 * No Activity is launched on purpose: MainActivity enforces the pinned release signature, and a CI build
 * is signed with the debug key, so launching it would stop the app before the wipe could run.
 *
 *   ./gradlew connectedDebugAndroidTest
 */
@RunWith(AndroidJUnit4.class)
public class EraseAllDataTest {

    private Context context;

    @Before
    public void setUp() {
        context = InstrumentationRegistry.getInstrumentation().getTargetContext();
    }

    @Test
    public void deleteVault_erasesEveryDataFile_keepsTheCacheFolder_andKeepsLicenseState() throws Exception {
        seedDevice();

        List<String> missing = notSeeded();
        assertTrue("the test did not create: " + missing, missing.isEmpty());

        boolean ok = PassAuraStorage.get(context).deleteVault();
        assertTrue("deleteVault() returned false: something could not be deleted", ok);

        List<String> left = new ArrayList<>();
        for (String name : StorageFiles.DATA_FILES) {
            if (new File(context.getFilesDir(), name).exists()) left.add(name);
        }
        for (String dir : StorageFiles.DATA_DIRS) {
            if (new File(context.getFilesDir(), dir).exists()) left.add(dir + "/");
        }
        assertTrue("still on disk after the wipe: " + left, left.isEmpty());

        File cache = context.getCacheDir();
        assertTrue("the cache folder itself must stay: Android kills the app when it is missing", cache.isDirectory());
        assertFalse("the cache folder still holds files (transferSendPasswords writes the password CSV there): "
                + Arrays.toString(cache.list()), StorageFiles.cacheHasFiles(cache));

        File external = context.getExternalFilesDir("PassAura");
        if (external != null) {
            assertFalse("a .pax backup from an old build is still in the external folder",
                    new File(external, "PassAura-1699999999999.pax").exists());
        }

        assertTrue("license.state must survive a wipe, or a paid code stays bound to a device the app can no longer name",
                new File(context.getFilesDir(), "license.state").exists());
        assertTrue("a file that is not user data (the ad-block list) should not be deleted",
                new File(context.getFilesDir(), "adblock-user.txt").exists());
    }

    @Test
    public void deleteVault_twice_isStillClean() throws Exception {
        seedDevice();
        PassAuraStorage storage = PassAuraStorage.get(context);

        assertTrue(storage.deleteVault());
        assertTrue("the second wipe failed on an already-empty folder", storage.deleteVault());
        assertTrue("the second wipe left: " + StorageFiles.remaining(context.getFilesDir()),
                StorageFiles.remaining(context.getFilesDir()).isEmpty());
    }

    @Test
    public void theVaultIsGone_notJustEmpty() throws Exception {
        seedDevice();
        PassAuraStorage.get(context).deleteVault();

        // The defect was an EMPTY WRITE: the file stayed and still carried the Autofill list. A wipe has to
        // remove the file itself, otherwise the next read of "autofill" finds the logins again.
        File vault = new File(context.getFilesDir(), StorageFiles.VAULT);
        assertFalse("passaura.vault.enc still exists after the wipe", vault.exists());
        assertFalse("passaura.vault.enc.bak still exists after the wipe",
                new File(context.getFilesDir(), StorageFiles.VAULT_BAK).exists());
    }

    // ---------------------------------------------------------------- helpers

    private void seedDevice() throws Exception {
        File files = context.getFilesDir();
        for (String name : StorageFiles.DATA_FILES) write(new File(files, name), "data:" + name);
        File backups = new File(files, "backups");
        backups.mkdirs();
        write(new File(backups, "PassAura-1699999999998.pax"), "in-app backup");
        // Not user data: has to survive.
        write(new File(files, "adblock-user.txt"), "ads.example");
        // The activation state: has to survive.
        write(new File(files, "license.state"), "encrypted-license");

        File external = context.getExternalFilesDir("PassAura");
        if (external != null) {
            if (!external.exists()) external.mkdirs();
            write(new File(external, "PassAura-1699999999999.pax"), "old external backup");
        }

        File cache = context.getCacheDir();
        write(new File(cache, "pa_send_pw_1699999999999.tmp"), "site,user,password\n");
        File webviewCache = new File(cache, "WebView/Default/HTTP Cache");
        webviewCache.mkdirs();
        write(new File(webviewCache, "page"), "rendered page");
    }

    private List<String> notSeeded() {
        List<String> missing = new ArrayList<>();
        for (String name : StorageFiles.DATA_FILES) {
            if (!new File(context.getFilesDir(), name).exists()) missing.add(name);
        }
        if (!new File(context.getCacheDir(), "pa_send_pw_1699999999999.tmp").exists()) missing.add("cache/pa_send_pw_*.tmp");
        return missing;
    }

    private static void write(File file, String content) throws Exception {
        File parent = file.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        FileOutputStream out = new FileOutputStream(file);
        try {
            out.write(content.getBytes(StandardCharsets.UTF_8));
        } finally {
            out.close();
        }
    }
}
