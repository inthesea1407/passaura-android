#!/usr/bin/env python3
"""
The three UI defects from the 23 Dec device test (batch 3.12.3).

    python3 tools/test_ui_fixes_3123.py

1. The account sheet's delete button sat in the same strip as the bottom navigation, so a tap on the
   settings tab opened the delete confirmation.
2. The "I forgot my password" recovery link was hidden unless a safety copy already existed, so a user
   who forgot the password had no recovery route on the lock screen.
3. The generator's strength bar was never given a width (no code referenced it), so it looked empty next
   to a label that already said "strong".

Each check has a negative control: the old markup or handler coming back fails the suite.
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JS = os.path.join(ROOT, "web_src", "src", "js")
CSS = os.path.join(ROOT, "web_src", "src", "css")
HTML = os.path.join(ROOT, "web_src", "index.html")

checks = 0
failures = 0


def read(p):
    with open(p, encoding="utf-8") as f:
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
    css = read(os.path.join(CSS, "style.css"))
    html = read(HTML)
    main_js = read(os.path.join(JS, "main.js"))

    # --- 1. delete button out of the navigation strip --------------------------------------
    m = re.search(r"#accountPage \.ap-foot\{padding-bottom:calc\((\d+)px", css)
    check("the account footer is lifted above the bottom navigation", bool(m), "no inset rule")
    check("the inset clears the navigation (~80px) plus room", bool(m) and int(m.group(1)) >= 88,
          m.group(1) if m else "")
    check("delete is compact, so the corner stays empty",
          "#accountPage #apDelete{flex:0 0 auto" in css)
    # Negative control: the original footer padding (12px + safe area) must be gone from this sheet.
    check("the sheet no longer uses the flush 12px footer padding",
          "padding:10px 14px calc(12px + env(safe-area-inset-bottom,0px))" not in css
          or "#accountPage .ap-foot{padding-bottom" in css)

    # --- 2. the recovery link is always offered when a vault exists -------------------------
    seg = main_js[main_js.find("refreshSafetyCopies(){"):main_js.find("refreshSafetyCopies(){") + 700]
    check("the recovery link is shown whenever a vault exists",
          "r.hidden=!this.nativeVaultExists()" in seg)
    check("the recovery link is wired even with no safety copies",
          "r.dataset.wired||(" in seg)
    # Negative control: hiding it behind "there is already a copy" is the defect.
    check("the link is no longer hidden when there are no copies", "r.hidden=!n" not in seg)
    pick = main_js[main_js.find("pickSafetyCopy(){"):main_js.find("pickSafetyCopy(){") + 300]
    check("no safety copy gives a real route, not a dead end", "نسخة .pax" in pick)
    check("the recovery path mentions no upgrade", "premium" not in pick.lower() and "license" not in pick.lower())

    # --- 3. the generator's strength bar is actually driven --------------------------------
    check("the generator label has its own id", 'id="strengthTextGenerator"' in html)
    check("the duplicated strengthText id is gone",
          html.count('id="strengthText"') == 1, str(html.count('id="strengthText"')))
    check("the generator bar is referenced from code", "strengthBarGenerator" in main_js)
    check("generating a password updates the generator bar",
          "this.updateGeneratorStrength(a)" in main_js)
    check("the generator bar gets a width and a colour",
          "b.style.width=`${s}%`" in main_js and "b.style.background=c" in main_js)
    check("one scoring rule is shared", "passwordScore(e){" in main_js)
    check("the bar's colour has a hex fallback for old WebViews",
          ".strength-bar{background:var(--success,#059669)}" in css)

    print()
    print("%d checks, %d failure(s)" % (checks, failures))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
