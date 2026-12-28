#!/usr/bin/env bash
# v21 - single-workflow branch: only the API 33 workflow lives here now.
# PassAura 3.12.5 - two captures on a real Android emulator (GitHub runner, KVM):
#   A) the dialogs Android shows when installing the APK from outside Google Play
#   B) a screen recording of PassAura filling a password with autofill
# Everything it sees goes to out/ (screenshots, uiautomator dumps, run.log, mp4).
set +e

mkdir -p out
LOG=out/run.log
: > "$LOG"
say() { echo "[$(date -u +%H:%M:%S)] $*" >> "$LOG"; echo "[$(date -u +%H:%M:%S)] $*"; }
T() { timeout 30 "$@" || say "TIMEOUT/FAIL: $*"; }

dump() {
  T adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  T adb pull /sdcard/ui.xml "out/$1.xml" >/dev/null 2>&1
  cp -f "out/$1.xml" out/ui-last.xml 2>/dev/null
  # This emulator is slow enough that the launcher (or the app) throws an ANR dialog that
  # covers everything. Dismiss it and read the screen again, or every later tap goes nowhere.
  if grep -q aerr_wait out/ui-last.xml 2>/dev/null; then
    say "ANR dialog over the screen before $1 - tapping Wait"
    T adb shell input tap 540 1339
    sleep 3
    T adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
    T adb pull /sdcard/ui.xml "out/$1.xml" >/dev/null 2>&1
    cp -f "out/$1.xml" out/ui-last.xml 2>/dev/null
  fi
  T adb exec-out screencap -p > "out/$1.png" 2>/dev/null
  say "--- dump $1 ($(wc -c < "out/$1.xml" 2>/dev/null || echo 0) bytes)"
  texts
}

texts() {
  python3 - <<'PY' >> "$LOG" 2>&1
from xml.etree import ElementTree as ET
try:
    root = ET.parse('out/ui-last.xml').getroot()
except Exception as e:
    print('  (no dump)', e); raise SystemExit
for n in root.iter('node'):
    t = (n.get('text') or '').strip()
    d = (n.get('content-desc') or '').strip()
    r = (n.get('resource-id') or '').strip()
    if t or d or 'switch' in r.lower():
        print('  node|%s|%s|%s|%s' % (t, d, r, n.get('bounds')))
PY
}

findtap() {
  python3 - "$1" <<'PY'
import sys, re
from xml.etree import ElementTree as ET
want = sys.argv[1].lower()
try:
    root = ET.parse('out/ui-last.xml').getroot()
except Exception:
    raise SystemExit
for n in root.iter('node'):
    blob = ' '.join([(n.get('text') or ''), (n.get('content-desc') or ''), (n.get('resource-id') or '')]).lower()
    if want in blob:
        m = [int(v) for v in re.findall(r'-?\d+', n.get('bounds', '[0,0][0,0]'))]
        if (m[2] - m[0]) <= 1 or (m[3] - m[1]) <= 1:
            continue          # laid out off-screen; scroll and look again
        print((m[0] + m[2]) // 2, (m[1] + m[3]) // 2)
        break
PY
}

tapfirst() {
  label="$1"; shift
  for t in "$@"; do
    xy=$(findtap "$t")
    if [ -n "$xy" ]; then
      say "tap[$label] '$t' -> $xy"
      T adb shell input tap $xy
      return 0
    fi
  done
  say "tap[$label] no match in: $*"
  return 1
}

has() { [ -n "$(findtap "$1")" ]; }
# The main-thread stack from the moment of the ANR, so the cause can be named instead of guessed.
grab_anr() {
  [ -n "$ANR_GRABBED" ] && return 0
  ANR_GRABBED=1
  T adb shell dumpsys activity lastanr > out/lastanr.txt 2>/dev/null
  T adb shell cat /data/anr/traces.txt > out/anr-traces.txt 2>/dev/null
  T adb shell dumpsys dropbox --print data_app_anr > out/dropbox-anr.txt 2>/dev/null
  say "anr files: $(ls -l out/lastanr.txt out/anr-traces.txt out/dropbox-anr.txt 2>/dev/null | awk '{print $5, $9}' | tr '\n' ' ')"
}
textype() { T adb shell input text "$1"; }   # only ASCII-safe strings

# Push the results from inside the run. The emulator action's cleanup sometimes hangs,
# and then the workflow's own publish step never starts and the files are lost.
publish() {
  say "===== PUBLISH ====="
  case "${GITHUB_WORKFLOW:-}" in
    *33*) TARGET=assets/capture-emulator-33 ;;
    *)    TARGET="${GITHUB_REF_NAME:-assets/capture-emulator}" ;;
  esac
  say "publishing to $TARGET"
  mkdir -p capture
  cp -a out/* capture/ 2>/dev/null || true
  git config user.name "github-actions[bot]"
  git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
  git add -f capture >/dev/null 2>&1 || true
  git commit -m "capture: emulator run ${GITHUB_RUN_ID:-local}" >/dev/null 2>&1 || say "nothing to commit"
  for i in 1 2 3; do
    if git push origin HEAD:"$TARGET" >>"$LOG" 2>&1; then say "pushed to $TARGET"; return 0; fi
    say "push attempt $i failed; rebasing onto $TARGET"
    git pull --rebase origin "$TARGET" >>"$LOG" 2>&1 || true
    sleep 5
  done
  say "publish failed"
}

dismiss_chrome() {
  for i in 1 2 3 4 5 6 7; do
    dump "chrome-step-$i"
    if tapfirst chrome "Accept & continue" "No thanks" "No, thanks" "Got it" "Next" "Skip" "Not now" "Use without an account"; then
      sleep 3
    else
      say "chrome onboarding finished at step $i"
      return 0
    fi
  done
  return 0
}


say "sdk=$(T adb shell getprop ro.build.version.sdk | tr -d '\r') model=$(T adb shell getprop ro.product.model | tr -d '\r') size=$(T adb shell wm size | tr -d '\r')"
T adb shell pm list packages 2>/dev/null | grep -iE 'chrome|vending|documentsui|packageinstaller' | sort >> "$LOG"
T adb shell settings put global hide_error_dialogs 1
say "hide_error_dialogs=$(T adb shell settings get global hide_error_dialogs | tr -d '\r')"
T adb shell input keyevent KEYCODE_WAKEUP
T adb shell wm dismiss-keyguard
sleep 2

########## PART A : the install dialogs ##########
SDKNOW=$(T adb shell getprop ro.build.version.sdk | tr -d '\r')
if [ "${SDKNOW:-0}" -ge 33 ]; then
  say "PART A skipped on this image: the install dialogs are captured on API 30, and this emulator is too slow to carry both"
else
say "===== PART A ====="
# v9: the APK is pushed (Chrome never finishes the download on this image). The Files app
# did not open it on a title tap, so this tries the icon, then the provider URI, then
# pm install (which installs with no dialog - the shell holds INSTALL_PACKAGES - and is
# what makes the startup-error evidence possible on API 30).
T adb wait-for-device
for i in 1 2 3; do
  if T adb push /tmp/apk/PassAura-3.12.5.apk /sdcard/Download/; then break; fi
  say "push to /sdcard failed, retry $i"
  sleep 5
done
T adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/PassAura-3.12.5.apk >/dev/null 2>&1
T adb shell content call --uri content://media/external/file --method scan_file --arg /sdcard/Download/PassAura-3.12.5.apk >> "$LOG" 2>&1
sleep 2
say "downloads dir: $(T adb shell ls -l /sdcard/Download/ | tr -d '\r')"
say "files app asks for install permission: $(T adb shell dumpsys package com.google.android.documentsui | grep -c REQUEST_INSTALL_PACKAGES)"

say "a1: Downloads app, tap the APK icon"
T adb shell am start -a android.intent.action.VIEW_DOWNLOADS
sleep 5
dump a1-downloads
T adb shell input tap 297 1024
T adb exec-out screencap -p > out/a2-frame1.png 2>/dev/null
sleep 1; T adb exec-out screencap -p > out/a2-frame2.png 2>/dev/null
sleep 1; T adb exec-out screencap -p > out/a2-frame3.png 2>/dev/null
sleep 2
dump a2-tap-icon
tapfirst apk "PassAura-3.12.5.apk" "PassAura" || true
T adb exec-out screencap -p > out/a2b-frame1.png 2>/dev/null
sleep 1; T adb exec-out screencap -p > out/a2b-frame2.png 2>/dev/null
sleep 1; T adb exec-out screencap -p > out/a2b-frame3.png 2>/dev/null
sleep 3
dump a2b-tap-title
if has "unknown apps" || has "not allowed"; then say "a2: the block dialog appeared"; else say "a2: still no dialog from the Files app"; fi

say "a2c: the same file through the storage provider URI"
T adb shell am start -a android.intent.action.VIEW -d "content://com.android.externalstorage.documents/document/primary%3ADownload%2FPassAura-3.12.5.apk" -t "application/vnd.android.package-archive"
sleep 8
dump a2c-content-uri
if has "unknown apps" || has "not allowed"; then say "a2c: the block dialog appeared"; fi

say "a3: pm install from /data/local/tmp - /sdcard is blocked for system_server by SELinux"
T adb push /tmp/apk/PassAura-3.12.5.apk /data/local/tmp/PassAura.apk
T adb shell pm install -r -d /data/local/tmp/PassAura.apk >> "$LOG" 2>&1
say "passaura after pm install: $(T adb shell pm list packages | grep -i passaura)"
sleep 3
dump a3-after-pm-install

fi

########## PART B : the autofill recording ##########
say "===== PART B ====="
say "webview: $(T adb shell dumpsys package com.google.android.webview 2>/dev/null | grep -m1 versionName | tr -d '\r')"
say "chrome:  $(T adb shell dumpsys package com.android.chrome 2>/dev/null | grep -m1 versionName | tr -d '\r')"
sdknum=$(T adb shell getprop ro.build.version.sdk | tr -d '\r')
say "webview package version: $(T adb shell dumpsys package com.google.android.webview 2>/dev/null | grep -m1 versionName | tr -d '\r')"

# Evidence for the startup error on an old WebView: relaunch, catch the toast, keep the logcat.
if [ "${sdknum:-0}" -lt 33 ]; then
  say "===== PART C: startup error evidence ====="
  T adb shell am force-stop com.inthesea.passaura
  T adb logcat -c
  T adb shell am start -n com.inthesea.passaura/.MainActivity
  for i in 1 2 3 4 5 6 7 8 9; do
    T adb exec-out screencap -p > "out/c$i.png" 2>/dev/null
    sleep 1
  done
  dump c10-after-relaunch
  T adb logcat -d -v brief > out/logcat.txt 2>/dev/null
  say "logcat hits:"
  grep -iE 'randomUUID|CONSOLE|IndexedDB|chromium|fatal' out/logcat.txt 2>/dev/null | tail -25 >> "$LOG"

  # C2: the app's own web code in this image's Chrome 83. The app windows are
  # FLAG_SECURE (screencap comes back black), Chrome is not, so this is how the
  # error can actually be photographed. Same code, same engine version.
  say "===== PART C2: the same app code in Chrome 83 (screenshot-able) ====="
  (cd web_src && nohup python3 -m http.server 8099 >/dev/null 2>&1 &)
  sleep 2
  say "web build: $(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8099/index.html)"
  T adb reverse tcp:8099 tcp:8099
  T adb shell am force-stop com.android.chrome
  sleep 2
  T adb shell am start -a android.intent.action.VIEW -d "http://localhost:8099/index.html" -p com.android.chrome
  sleep 6
  dismiss_chrome
  sleep 3
  for i in 1 2 3 4 5 6 7 8; do
    sleep 2
    T adb exec-out screencap -p > "out/w$i.png" 2>/dev/null
    T adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
    T adb pull /sdcard/ui.xml "out/w$i.xml" >/dev/null 2>&1
  done
  say "web shots: $(ls -l out/w*.png | awk '{print $5, $9}' | tr '\n' ' ')"
  say "web dumps: $(ls -l out/w*.xml | awk '{print $5, $9}' | tr '\n' ' ')"
  say "toast text seen: $(grep -o 'تعذر الوصول[^"]*' out/w*.xml 2>/dev/null | head -2 | tr '\n' ' ')"
fi

if [ "${sdknum:-0}" -lt 33 ]; then
  say "SKIP PART B: this image's WebView is too old for the app (crypto.randomUUID), needs API 33+"
  publish
  say "killing the emulator"
  T adb emu kill || true
  sleep 3
  say "done"
  exit 0
fi
T adb install -r -g /tmp/apk/PassAura-3.12.5.apk
say "installed: $(T adb shell pm list packages | grep -i passaura)"
T adb root
sleep 5
T adb wait-for-device
sleep 3

say "enable PassAura as the autofill service"
T adb shell settings put secure autofill_service com.inthesea.passaura/.autofill.PassAuraAutofillService
say "autofill_service=$(T adb shell settings get secure autofill_service | tr -d '\r')"

# Demo device only: the fingerprint-before-fill setting is turned OFF so the recording
# shows the fill itself instead of a black FLAG_SECURE unlock screen.
T adb shell am force-stop com.inthesea.passaura
T adb shell "mkdir -p /data/data/com.inthesea.passaura/shared_prefs"
T adb shell "printf '%s' '<?xml version=\"1.0\" encoding=\"utf-8\" standalone=\"yes\" ?><map><boolean name=\"require_auth\" value=\"false\" /></map>' > /data/data/com.inthesea.passaura/shared_prefs/pa_autofill.xml"
uid=$(T adb shell stat -c %u /data/data/com.inthesea.passaura | tr -d '\r')
T adb shell "chown -R ${uid}:${uid} /data/data/com.inthesea.passaura/shared_prefs"
T adb shell "restorecon -R /data/data/com.inthesea.passaura/shared_prefs"
say "pref now: $(T adb shell cat /data/data/com.inthesea.passaura/shared_prefs/pa_autofill.xml | tr -d '\r')"

mkdir -p /tmp/site
cat > /tmp/site/login.html <<'HTML'
<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>تسجيل الدخول</title>
<style>
body{margin:0;font-family:system-ui,Roboto,sans-serif;background:#f2f5fb;display:flex;align-items:center;justify-content:center;min-height:100vh}
.card{background:#fff;width:86%;max-width:420px;border-radius:22px;padding:34px 26px;box-shadow:0 12px 40px rgba(16,32,64,.12)}
.logo{width:56px;height:56px;border-radius:16px;background:#0a66c2;margin:0 auto 18px;display:flex;align-items:center;justify-content:center;color:#fff;font-size:26px;font-weight:700}
h1{font-size:22px;margin:0 0 6px;text-align:center;color:#12203c}
p.sub{margin:0 0 22px;text-align:center;color:#68738a;font-size:14px}
label{display:block;font-size:13px;color:#3c4761;margin:14px 0 6px}
input{width:100%;box-sizing:border-box;padding:14px;border:1px solid #d5dbe8;border-radius:12px;font-size:15px;background:#fbfcfe}
button{width:100%;margin-top:22px;padding:15px;border:0;border-radius:12px;background:#0a66c2;color:#fff;font-size:16px;font-weight:600}
.foot{text-align:center;font-size:11px;color:#9aa3b6;margin-top:16px}
</style></head><body>
<div class="card">
<div class="logo">M</div>
<h1>تسجيل الدخول</h1>
<p class="sub">أدخل بياناتك للمتابعة</p>
<form onsubmit="return false">
<label for="username">البريد الإلكتروني</label>
<input id="username" name="username" type="text" autocomplete="username" placeholder="name@example.com">
<label for="password">كلمة المرور</label>
<input id="password" name="password" type="password" autocomplete="current-password" placeholder="********">
<button type="submit">دخول</button>
</form>
<div class="foot">صفحة مثال للعرض فقط</div>
</div></body></html>
HTML
(cd /tmp/site && nohup python3 -m http.server 8000 >/dev/null 2>&1 &)
sleep 2
say "local login page: $(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8000/login.html)"

say "launch PassAura and create the vault (6 GB emulator, long waits)"
T adb shell am start -n com.inthesea.passaura/.MainActivity
for i in 1 2 3 4 5 6 7 8; do
  sleep 10
  T adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  T adb pull /sdcard/ui.xml out/ui-last.xml >/dev/null 2>&1
  if has "epTitle" || has "authTitle" || has "homeAddLoginBtn"; then say "step $i: the app is up"; break; fi
  say "step $i: waiting for the app"
done
dump b01-app-launch
say "edition picker: the free card"
T adb shell input tap 550 1022
sleep 5
dump b01b-after-edition
tapfirst master "masterPasswordInput" || true
sleep 2
textype "DemoPass2026Strong"
sleep 2
dump b02a-typed-master
tapfirst confirm "confirmPasswordInput" || true
sleep 2
textype "DemoPass2026Strong"
sleep 2
dump b02b-typed-both
for i in 1 2; do T adb shell input swipe 540 1700 540 700 250; sleep 1; done
sleep 1
tapfirst create "authSubmitBtn" "إنشاء وتشفير" || true
say "waiting out the key derivation"
for i in 1 2 3 4 5 6; do
  sleep 20
  if T adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; then
    T adb pull /sdcard/ui.xml out/ui-last.xml >/dev/null 2>&1
    say "step $i: device answers, screen now: $(grep -o 'homeAddLoginBtn\|authTitle\|masterPasswordInput' out/ui-last.xml | head -1)"
    if has "homeAddLoginBtn" || has "vaultTitle"; then say "the vault is open"; break; fi
  else
    say "step $i: adb is not answering yet"
  fi
done
dump b03-after-create
tapfirst later "لاحقًا" "Later" "تخطي" || true
sleep 3
dump b04-home

say "add the saucedemo login through the app"
tapfirst addlogin "حساب جديد" "homeAddLoginBtn" "Login" || true
sleep 5
dump b05-modal
tapfirst namefield "platformName" "Facebook / Gmail / GitHub" || true
textype "SauceDemo"
tapfirst emailfield "accountEmail" || true
textype "standard_user"
tapfirst passfield "accountPassword" || true
textype "secret_sauce"
tapfirst urlfield "accountUrl" "https://example.com" || true
textype "https://www.saucedemo.com"
sleep 1
dump b06-modal-filled
T adb shell input keyevent KEYCODE_BACK
sleep 1
tapfirst save "حفظ" "إضافة" "Save" || true
sleep 6
dump b07-saved

say "open saucedemo.com in Chrome"
T adb shell am start -a android.intent.action.VIEW -d "https://www.saucedemo.com" -p com.android.chrome
sleep 10
dismiss_chrome
sleep 4
for i in 1 2 3 4 5; do
  if has "user-name" || has "login-button"; then say "the login form is up at step $i"; break; fi
  sleep 5
  dump b08-chrome-login
done
dump b08-chrome-login

say "record 30s while PassAura fills the password"
(T adb shell screenrecord --time-limit 30 --bit-rate 8000000 /sdcard/autofill.mp4 >/dev/null 2>&1 &)
sleep 3
tapfirst user2 "user-name" || true
sleep 5
dump b09-autofill-popup
tapfirst pick "PassAura" || true
sleep 5
dump b10-after-pick
say "the autofill service audit trail"
T adb shell "find /data/data/com.inthesea.passaura -name '*audit*'" > out/audit-files.txt 2>&1
say "wait for screenrecord to close the file"
T adb shell 'for i in $(seq 1 20); do pidof screenrecord >/dev/null 2>&1 || break; sleep 2; done'
sleep 3
T adb pull /sdcard/autofill.mp4 out/autofill.mp4
say "video: $(ls -l out/autofill.mp4 2>/dev/null)"

publish

# Kill the emulator ourselves: the emulator action's own cleanup hangs on this image,
# which leaves the job "in progress" for the full 45 minutes and starves later runs.
say "killing the emulator"
T adb emu kill || true
sleep 3
say "done"
