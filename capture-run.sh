#!/usr/bin/env bash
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
textype() { T adb shell input text "$1"; }   # only ASCII-safe strings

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
T adb shell input keyevent KEYCODE_WAKEUP
T adb shell wm dismiss-keyguard
sleep 2

########## PART A : the install dialogs ##########
say "===== PART A ====="
say "a real user's path: download from the site in Chrome, then install"
T adb shell am start -a android.intent.action.VIEW -d "https://passaura.vercel.app/download" -p com.android.chrome
sleep 12
dismiss_chrome
T adb shell am start -a android.intent.action.VIEW -d "https://passaura.vercel.app/download" -p com.android.chrome
sleep 8
dump a01-download-page
say "scroll down to the download button"
for i in 1 2 3; do T adb shell input swipe 540 1700 540 600 250; sleep 1; done
sleep 2
dump a02-after-scroll
tapfirst apk-link "تحميل APK" "تحميل PassAura" ".apk" "Download" || true
sleep 6
dump a03-download-warning
say "go straight at the APK url in Chrome: same download, no hunting for the button"
T adb shell am start -a android.intent.action.VIEW -d "https://github.com/inthesea1407/passaura-android/releases/download/v3.12.5/PassAura-3.12.5.apk" -p com.android.chrome
sleep 10
dump a03b-direct-apk
tapfirst keep2 "Download anyway" "Keep" "تنزيل على أى حال" "تنزيل" || true
sleep 25
dump a03c-after-direct
tapfirst keep "Download anyway" "Keep" "تنزيل على أى حال" "تنزيل" || true
sleep 20
dump a04-downloaded

say "open the download notification"
T adb shell cmd statusbar expand-notifications
sleep 3
dump a04-notifications
tapfirst notif "PassAura-3.12.5.apk" "Download complete" "تم التنزيل" || true
sleep 8
dump a05-install-blocked
T adb shell cmd statusbar collapse
sleep 1

say "the unknown-sources dialog, then allow this source"
dump a06-before-allow
tapfirst allow "SETTINGS" "Settings" "الإعدادات" || true
sleep 4
dump a07-unknown-apps-settings
tapfirst toggle "switch_widget" "allow_from_source" "Allow from this source" || true
sleep 3
dump a08-after-toggle
T adb shell input keyevent KEYCODE_BACK
sleep 5
dump a09-installer-prompt
tapfirst install "INSTALL" "Install" "Install anyway" "تثبيت" || true
sleep 8
dump a10-after-install
sleep 8
dump a11-final
say "passaura after part A: $(T adb shell pm list packages | grep -i passaura)"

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
fi

if [ "${sdknum:-0}" -lt 33 ]; then
  say "SKIP PART B: this image's WebView is too old for the app (crypto.randomUUID), needs API 33+"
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

say "launch PassAura and create the vault"
T adb shell am start -n com.inthesea.passaura/.MainActivity
sleep 12
dump b01-app-launch
tapfirst edition "مجاني" "Free" "بريميوم" "Premium" || true
sleep 4
dump b01b-after-edition
tapfirst master "أدخل كلمة المرور الرئيسية" "كلمة المرور الرئيسية" "masterPasswordInput" || true
textype "Demo12345abc"
sleep 1
tapfirst confirm "أعد إدخال كلمة المرور" "تأكيد كلمة المرور" "confirmPasswordInput" || true
textype "Demo12345abc"
sleep 1
dump b02-credentials-typed
T adb shell input keyevent KEYCODE_BACK
sleep 1
tapfirst create "إنشاء" "فتح الخزنة" "دخول" "authSubmitBtn" || true
sleep 20
dump b03-after-create
tapfirst later "لاحقًا" "Later" || true
sleep 3
dump b04-home

say "add one login"
tapfirst addlogin "حساب جديد" "homeAddLoginBtn" "Login" || true
sleep 4
dump b05-modal
tapfirst namefield "Facebook / Gmail / GitHub" "platformName" || true
textype "GitHub"
tapfirst emailfield "accountEmail" "البريد الإلكتروني" || true
textype "demo@example.com"
tapfirst passfield "accountPassword" "كلمة المرور" || true
textype "DemoPass2026"
tapfirst urlfield "https://example.com" "accountUrl" || true
textype "http://10.0.2.2:8000/login.html"
sleep 1
dump b06-modal-filled
T adb shell input keyevent KEYCODE_BACK
sleep 1
tapfirst save "حفظ" "إضافة" "Save" || true
sleep 4
dump b07-saved

say "open the login page in Chrome"
T adb shell am start -a android.intent.action.VIEW -d "http://10.0.2.2:8000/login.html" -p com.android.chrome
sleep 14
dump b08-chrome-login
tapfirst chrome2 "Accept & continue" "No thanks" "Got it" "Next" "No, thanks" || true
sleep 3
dump b09-chrome-ready

say "record 20s while autofill fills the password"
(T adb shell screenrecord --time-limit 20 --bit-rate 8000000 /sdcard/autofill.mp4 >/dev/null 2>&1 &)
sleep 3
tapfirst userfield "name@example.com" "البريد الإلكتروني" "username" || true
sleep 3
dump b10-autofill-popup
tapfirst pick "PassAura" "GitHub" || true
sleep 4
dump b11-after-pick
sleep 12
T adb pull /sdcard/autofill.mp4 out/autofill.mp4
say "video: $(ls -l out/autofill.mp4 2>/dev/null)"

say "done"
