#!/usr/bin/env python3
"""
First paint: an existing vault must never be shown as "set up PassAura for the first time".

    python3 tools/test_first_paint.py

The defect (seen on a real device, 23 Dec): the first relaunch after leaving the home screen showed the
first-time setup screen while passaura.vault.enc existed; a second force-stop showed the login screen.
A user who believes there is no vault invents a new password over the real one.

Three causes, all checked here with negative controls:
  1. the bridge asked the WebView for its URL from the JavaBridge thread (throws, and the refusal was
     reported to the page as an empty vault);
  2. an empty string meant both "no vault yet" and "the read was refused";
  3. the setup screen was chosen from "no auth_record", without asking whether the vault file exists.

The device-only part (that a real relaunch now lands on the login screen) is not covered here.
"""
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JAVA = os.path.join(ROOT, "app", "src", "main", "java", "com", "inthesea", "passaura")
JS = os.path.join(ROOT, "web_src", "src", "js")

checks = 0
failures = 0


def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def check(name, ok, detail=""):
    global checks, failures
    checks += 1
    if ok:
        print("ok    " + name)
    else:
        failures += 1
        print("FAIL  " + name + (("  [" + detail + "]") if detail else ""))


def main():
    bridge = read(os.path.join(JAVA, "bridge", "PassAuraBridge.java"))
    main_activity = read(os.path.join(JAVA, "MainActivity.java"))
    storage = read(os.path.join(JAVA, "PassAuraStorage.java"))
    db = read(os.path.join(JS, "db.js"))
    main_js = read(os.path.join(JS, "main.js"))

    # --- 1. the bridge never touches the WebView from the JavaBridge thread -----------------
    check("bridge does not call webView.getUrl()", "webView.getUrl()" not in bridge)
    check("bridge keeps the page URL in a volatile field", "private volatile String pageUrl;" in bridge)
    check("bridge exposes setPageUrl", "public void setPageUrl(String url)" in bridge)
    check("caller rule reads the field, not the WebView", "isAppOrigin(pageUrl)" in bridge)
    check("main activity records the URL when a page starts", "bridge.setPageUrl(url);" in main_activity
          and "onPageStarted" in main_activity)
    check("main activity records the URL when a page finishes",
          main_activity.count("bridge.setPageUrl(url);") >= 2)
    check("the bridge is a field, so both callbacks can reach it", "private PassAuraBridge bridge;" in main_activity)
    # Negative control: the old local variable would leave the field null and the guard blind.
    check("the bridge is no longer a local variable", "PassAuraBridge bridge = new PassAuraBridge(this);" not in main_activity)

    # --- 2. a refusal must never look like an empty vault ----------------------------------
    check("getVault reports a refusal as a read error",
          'if (!callerAllowed()) { storage.noteError("caller-refused"); return PassAuraStorage.READ_ERROR_MARKER; }' in bridge)
    check("saveVault records why it refused", bridge.count('storage.noteError("caller-refused")') >= 3)
    check("storage can record a reason", "public void noteError(String reason)" in storage)
    # Negative control: the old "return \"\"" in getVault is exactly what created the empty-vault
    # illusion. exportPax may still answer "" (a refused export writes nothing), so check the method body.
    gv = bridge[bridge.find("public String getVault()"):bridge.find("public boolean saveVault(")]
    check("getVault no longer returns an empty string on refusal",
          gv and 'return ""' not in gv, gv[:80])
    check("db.js asks the native side whether a vault file exists", "vaultFileExists()" in db)
    check("db.js reads hasVault", "hasVault" in db)
    check("db.js turns an empty answer into a read error when the file exists",
          "if (raw === '' && this.vaultFileExists()) return this.READ_ERROR;" in db)
    check("db.js still returns READ_ERROR when the bridge throws",
          "catch (_) { return this.READ_ERROR; }" in db)

    # --- 3. the first screen follows the rule in fresh-install.js -------------------------
    check("main.js has a native vault-file check", "nativeVaultExists(){" in main_js)
    check("the first screen is decided by the fresh-install rule",
          "firstScreen=window.PassAuraFreshInstall.decide({" in main_js)
    check("the rule is given the auth record, the file and the accounts",
          "hasAuthRecord:!!a,vaultFileExists:vaultOnDisk,accountsOnDisk:DBManager.hasAccounts()" in main_js)
    check("setup mode comes from the rule", 'this.isFirstTimeSetup=firstScreen.mode==="create"' in main_js)
    check("the confirm field follows the rule",
          'this.confirmGroup.style.display=firstScreen.showConfirm?"block":"none"' in main_js)
    check("an unreadable vault gets its own title", "vaultUnreadable" in main_js)
    check("creating a vault is refused when the vault holds accounts",
          'else{if(this.vaultUnreadable||DBManager.hasAccounts()){this.showToast(\"\u26d4\"' in main_js)
    check("the refusal comes before setupVault()",
          0 < main_js.find("else{if(this.vaultUnreadable||DBManager.hasAccounts())")
          < main_js.find("CryptoManager.setupVault("))
    check("db.js exposes hasAccounts()", "hasAccounts() {" in db)
    # Negative controls: the two decisions that each broke a launch. The first showed the setup
    # screen over a real vault; the second locked a brand-new install out, because the bootstrap
    # settings the app writes on its very first launch made the vault file exist.
    check("the old 'no auth record means first time' is gone",
          "this.isFirstTimeSetup=!a,this.updateAuthScreenTexts()" not in main_js)
    check("'the vault file exists' no longer means 'a vault is here'",
          "this.vaultUnreadable=!a&&vaultOnDisk" not in main_js
          and 'else{if(this.nativeVaultExists()){this.showToast(\"\u26d4\"' not in main_js)
    print()
    print("%d checks, %d failure(s)" % (checks, failures))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
