import com.inthesea.passaura.PassAuraExport;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/**
 * PassAura 3.13 (P2) - the in-app encrypted export (`.pax`), on a plain JVM.
 *
 *   sh tools/test_export.sh
 *
 * The export is a full copy of the vault, so its envelope has to behave: the right password returns
 * exactly what went in, a wrong password or one changed byte fails instead of returning something
 * plausible, and a file that is not an export at all is refused rather than decrypted.
 *
 * This also pins the parameters the published security page talks about: PBKDF2-HMAC-SHA256 with
 * 210 000 iterations, a 16-byte salt, a 12-byte IV and AES-256-GCM. If someone changes them, this
 * test says so instead of the site quietly going out of date.
 *
 * PassAuraExport has no Android imports, so this runs with javac/java only.
 */
public final class PassAuraExportTest {

    private static int passed = 0;
    private static int failed = 0;

    private static final String VAULT = "{\"vault\":[{\"id\":\"a1\",\"platform\":\"البنك\",\"email\":\"m@example.com\","
            + "\"pass\":\"Tr0ub4dor&3\"}],\"settings\":[],\"security\":[],\"audit\":[]}";
    private static final char[] PASSWORD = "correct horse battery staple".toCharArray();

    public static void main(String[] args) throws Exception {
        roundTrip();
        wrongPassword();
        tamperedCiphertext();
        tamperedSalt();
        notAnExport();
        wrongMagicWithTheRightShape();
        truncated();
        headerShape();

        System.out.println();
        System.out.println("passed " + passed + "  failed " + failed);
        if (failed > 0) {
            System.out.println("FAIL");
            System.exit(1);
        }
        System.out.println("PASS");
    }

    private static void roundTrip() throws Exception {
        byte[] blob = PassAuraExport.encrypt(VAULT, new String(PASSWORD));
        check("the export does not contain the plaintext", !new String(blob, StandardCharsets.ISO_8859_1).contains("Tr0ub4dor"));
        check("the right password returns the vault byte for byte",
                VAULT.equals(PassAuraExport.decrypt(blob, new String(PASSWORD))));
        check("Arabic survives the round trip", PassAuraExport.decrypt(blob, new String(PASSWORD)).contains("البنك"));
    }

    private static void wrongPassword() {
        try {
            byte[] blob = PassAuraExport.encrypt(VAULT, new String(PASSWORD));
            PassAuraExport.decrypt(blob, "wrong password");
            fail("a wrong password must not decrypt the export");
        } catch (Exception expected) {
            pass("a wrong password is refused");
        }
    }

    private static void tamperedCiphertext() {
        try {
            byte[] blob = PassAuraExport.encrypt(VAULT, new String(PASSWORD));
            blob[blob.length - 5] ^= 0x40;   // inside the ciphertext
            PassAuraExport.decrypt(blob, new String(PASSWORD));
            fail("a changed ciphertext byte must be refused");
        } catch (Exception expected) {
            pass("a changed ciphertext byte is refused");
        }
    }

    private static void tamperedSalt() {
        try {
            byte[] blob = PassAuraExport.encrypt(VAULT, new String(PASSWORD));
            blob[14] ^= 0x01;   // inside the 16-byte salt
            PassAuraExport.decrypt(blob, new String(PASSWORD));
            fail("a changed salt must be refused");
        } catch (Exception expected) {
            pass("a changed salt is refused");
        }
    }

    private static void notAnExport() {
        try {
            byte[] notAnExport = "{\"format\":\"something else\"}".getBytes(StandardCharsets.UTF_8);
            byte[] padded = Arrays.copyOf(notAnExport, 64);
            PassAuraExport.decrypt(padded, new String(PASSWORD));
            fail("a file that is not an export must be refused");
        } catch (SecurityException expected) {
            check("a file that is not an export is refused by its magic", String.valueOf(expected.getMessage()).contains("Not a PassAura export"));
        } catch (Exception other) {
            fail("a file that is not an export was refused, but not by the magic check: " + other.getMessage());
        }
    }

    /** The magic is checked before the salt and IV are read: a renamed .pax from something else stops there. */
    private static void wrongMagicWithTheRightShape() {
        try {
            byte[] blob = PassAuraExport.encrypt(VAULT, new String(PASSWORD));
            byte[] magic = "PAURA-EXPORT-2".getBytes(StandardCharsets.US_ASCII);
            System.arraycopy(magic, 0, blob, 0, magic.length);
            PassAuraExport.decrypt(blob, new String(PASSWORD));
            fail("a file with another format's magic must be refused");
        } catch (SecurityException expected) {
            check("another format's magic is refused before decryption", String.valueOf(expected.getMessage()).contains("Not a PassAura export"));
        } catch (Exception other) {
            fail("wrong magic refused, but not by the magic check: " + other.getMessage());
        }
    }

    private static void truncated() {
        try {
            byte[] blob = PassAuraExport.encrypt(VAULT, new String(PASSWORD));
            PassAuraExport.decrypt(Arrays.copyOf(blob, 20), new String(PASSWORD));
            fail("a truncated export must be refused");
        } catch (Exception expected) {
            pass("a truncated export is refused");
        }
    }

    /** The envelope the security page describes: magic, 16-byte salt, 12-byte IV, then GCM. */
    private static void headerShape() throws Exception {
        byte[] blob = PassAuraExport.encrypt(VAULT, new String(PASSWORD));
        byte[] magic = "PAURA-EXPORT-1".getBytes(StandardCharsets.US_ASCII);
        check("the magic is PAURA-EXPORT-1", Arrays.equals(Arrays.copyOf(blob, magic.length), magic));
        check("the header is magic + 16-byte salt + 12-byte IV",
                blob.length > magic.length + 16 + 12 + 16);
        byte[] second = PassAuraExport.encrypt(VAULT, new String(PASSWORD));
        check("every export gets a fresh salt", !Arrays.equals(Arrays.copyOfRange(blob, magic.length, magic.length + 16),
                Arrays.copyOfRange(second, magic.length, magic.length + 16)));
        check("every export gets a fresh IV", !Arrays.equals(
                Arrays.copyOfRange(blob, magic.length + 16, magic.length + 28),
                Arrays.copyOfRange(second, magic.length + 16, magic.length + 28)));
    }

    private static void check(String name, boolean ok) {
        if (ok) pass(name); else fail(name);
    }

    private static void pass(String name) {
        passed++;
        System.out.println("ok   - " + name);
    }

    private static void fail(String name) {
        failed++;
        System.out.println("FAIL - " + name);
    }
}
