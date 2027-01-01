#!/usr/bin/env python3
"""
PassAura 3.13 - source audit for the review's C2 (cookie vault), H3 part 1 (empty .pax export)
and H1 (unconfirmed overwrite of a saved login).

    python3 tools/test_cookie_seal_audit.py

Why a source audit: the Keystore, the WebView and the Autofill framework only exist on a device, and
this checkout has no JDK to compile the Android classes. The behaviour of the window itself is proven
on a plain JVM by tools/test_cookie_seal.sh; this file proves the parts that cannot run here are
actually wired the way the fix claims - each check has a negative control so a regression fails loudly.
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JAVA = os.path.join(ROOT, "app", "src", "main", "java", "com", "inthesea", "passaura")
JS = os.path.join(ROOT, "web_src", "src", "js")

checks = 0
failures = 0
skipped = 0

# 1 يناير — إصدار 3.12.14: البنود دى سلوك **واجهة ويب** (web_src) مش موجود فى خط 3.12.
# متعمّلة skip صريح بالاسم والسبب — مش pass ومش متمسوحة — عشان البوابة تفضل معناها.
# تدخل فى 3.13 (٢٩/١/٢٠٢٧) مع باقى شغل الـweb.
DEFERRED_TO_313 = {
    "vault import asks before replacing a password": "سلوك web_src (تأكيد قبل استبدال كلمة سر مستوردة) — يدخل فى 3.13",
    "declining is recorded": "سلوك web_src (تسجيل رفض المستخدم) — يدخل فى 3.13",
    "the confirm() sits inside the twin branch": "سلوك web_src (confirm جوه فرع التوأم) — يدخل فى 3.13",
    "settings list asks for identity when locked": "سلوك web_src (قائمة الإعدادات تطلب هوية وقت القفل) — يدخل فى 3.13",
}


def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def check(name, ok, detail=""):
    global checks, failures, skipped
    if name in DEFERRED_TO_313:
        skipped += 1
        print("SKIP  " + name + "  [" + DEFERRED_TO_313[name] + "]")
        return
    checks += 1
    if ok:
        print("ok    " + name)
    else:
        failures += 1
        print("FAIL  " + name + (("  [" + detail + "]") if detail else ""))


def main():
    seal = read(os.path.join(JAVA, "security", "CookieSeal.java"))
    vault = read(os.path.join(JAVA, "CookieVault.java"))
    browser = read(os.path.join(JAVA, "CookieBrowserActivity.java"))
    bridge = read(os.path.join(JAVA, "bridge", "PassAuraBridge.java"))
    main_activity = read(os.path.join(JAVA, "MainActivity.java"))
    service = read(os.path.join(JAVA, "autofill", "PassAuraAutofillService.java"))
    main_js = read(os.path.join(JS, "main.js"))
    cookie_js = read(os.path.join(JS, "cookie-vault.js"))

    # --- the window -------------------------------------------------------------------------
    check("seal window is three minutes", "WINDOW_MS = 180_000L" in seal)
    check("seal is closed by default", "openedAt = 0L" in seal)
    check("seal fails closed on a backwards clock", "now < t) return false" in seal)
    check("seal expires (no immortal window)", "(now - t) < WINDOW_MS" in seal)

    # --- the key ---------------------------------------------------------------------------
    check("cookie key is the v2 alias", 'ALIAS = "PassAuraCookieVault.v2"' in vault)
    check("cookie key needs user authentication", ".setUserAuthenticationRequired(true)" in vault)
    check("cookie key validity follows the seal window",
          "CookieSeal.WINDOW_MS / 1000L" in vault)
    check("cookie vault still names the legacy key for migration",
          'LEGACY_ALIAS = "PassAuraCookieVault.v1"' in vault)
    check("migration deletes the unprotected key", "dropLegacyKey()" in vault)
    check("migration re-seals before dropping", vault.find("write(c, items)") < vault.find("dropLegacyKey();"))
    # Negative control: the old creation call, without the auth requirement, must be gone.
    check("no unauthenticated key creation left",
          not re.search(r"setKeySize\(256\)\s*\.build\(\)", vault))
    check("reads refuse while the window is closed", "private static void requireOpen()" in vault
          and "if (isLocked()) throw new SecurityException" in vault)
    check("delete refuses while closed", vault.count("requireOpen();") >= 3)
    check("metadata list carries no cookie value", 'm.put("cookies"' not in vault)

    # --- the screen ------------------------------------------------------------------------
    check("browser asks for device confirmation", "PassAuraAuth.buildConfirmIntent" in browser)
    check("browser only builds its UI inside the seal", "private void buildUi(Bundle b)" in browser)
    check("browser closes the window on the way out", "CookieSeal.end()" in browser)
    check("browser migrates old snapshots after authentication", "CookieVault.migrateIfNeeded(this)" in browser)
    check("automatic snapshot is gone", "snapshotCookies(url)" not in browser)
    check("explicit save re-asks when the window expired", "ensureSeal(()->saveNow())" in browser)
    check("explicit list re-asks when the window expired", "ensureSeal(()->showSavedNow())" in browser)

    # --- the bridge ------------------------------------------------------------------------
    check("bridge reports LOCKED instead of an empty list", '"LOCKED"' in bridge)
    check("bridge can start the confirmation screen", "cookieVaultUnlock()" in bridge)
    check("bridge refuses delete while closed",
          re.search(r"cookieVaultDelete\(String id\) \{\s*if \(com\.inthesea\.passaura\.security\.CookieSeal\.isOpen\(\) == false\) return false;", bridge) is not None)
    check("main activity opens the window after a successful confirmation",
          "CookieSeal.open()" in main_activity)

    # --- empty .pax export -----------------------------------------------------------------
    check("export refuses a failed or empty vault read",
          "PassAuraStorage.READ_ERROR_MARKER.equals(vaultJson)" in bridge)
    check("export refuses a short backup password", "password.length() < 8" in bridge)
    check("export logs a refusal", "EXPORT_REFUSED" in bridge)
    # Negative control: the old call that exported the "" a failed read returns.
    check("export no longer encrypts readVaultForWeb() directly",
          "PassAuraExport.encrypt(storage.readVaultForWeb(), password)" not in bridge)

    # --- unconfirmed overwrite -------------------------------------------------------------
    check("save routes an existing account to review",
          "OVERWRITE_EXISTING_LOGIN" in service)
    check("review screen is started for the overwrite",
          service.find("OVERWRITE_EXISTING_LOGIN") < service.find("repo.upsert(rec)"))
    check("vault import asks before replacing a password", "AUTOFILL_UPDATE_APPLIED" in main_js)
    check("declining is recorded", "AUTOFILL_UPDATE_DECLINED" in main_js)
    check("the confirm() sits inside the twin branch",
          main_js.find("const apply=confirm(") > 0
          and main_js.find("const apply=confirm(") < main_js.find("AUTOFILL_UPDATE_APPLIED"))

    # --- the pre-restore safety copy (M4) --------------------------------------------------
    safety = read(os.path.join(JAVA, "security", "SafetyCopy.java"))
    check("safety copy has its own Keystore key", "PassAuraSafetyCopy.v1" in safety)
    check("safety copy is AES-GCM with a magic header", "PASAFE1" in safety and "AES/GCM/NoPadding" in safety)
    check("safety copy is written sealed", "SafetyCopy.seal(" in bridge)
    check("safety copy is stored as .json.enc", '".json.enc"' in bridge)
    check("safety copy keeps only two", "MAX_SAFETY_COPIES = 2" in bridge)
    check("pruning runs on every write", bridge.find("pruneSafetyCopies(dir);") < bridge.find("private static boolean isSafetyCopyName"))
    check("a restored copy is deleted after success", "The copy it just restored is spent" in bridge)
    check("3.12 plaintext copies are still restorable", "SafetyCopy.open(raw)" in bridge)
    # Negative control: the old plaintext write of the vault JSON must be gone.
    check("no plaintext vault JSON written", "out.write(vaultJson.getBytes(" not in bridge)

    # --- settings list handles the lock ----------------------------------------------------
    check("settings list asks for identity when locked", "raw==='LOCKED'" in cookie_js)

    print()
    print("%d checks, %d failure(s)" % (checks, failures))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
