#!/usr/bin/env bash
# PassAura 3.12.5 - capture the real Android dialogs shown when installing the APK
# from outside Google Play. Runs on an Android emulator (GitHub runner, KVM).
# Everything it sees goes to out/ (screenshots, uiautomator dumps, run.log).
set +e

mkdir -p out
LOG=out/run.log
: > "$LOG"
say() { echo "[$(date -u +%H:%M:%S)] $*" >> "$LOG"; echo "[$(date -u +%H:%M:%S)] $*"; }
T() { timeout 25 "$@" || say "TIMEOUT/FAIL: $*"; }

dump() { # $1 = label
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

say "sdk=$(T adb shell getprop ro.build.version.sdk | tr -d '\r') model=$(T adb shell getprop ro.product.model | tr -d '\r') size=$(T adb shell wm size | tr -d '\r')"
T adb shell pm list packages 2>/dev/null | grep -iE 'chrome|vending|documentsui|packageinstaller|gms' | sort >> "$LOG"

T adb shell input keyevent KEYCODE_WAKEUP
T adb shell wm dismiss-keyguard
sleep 2

say "push the APK into Downloads and ask the media scanner about it"
T adb push /tmp/apk/PassAura-3.12.5.apk /sdcard/Download/
T adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/PassAura-3.12.5.apk >> "$LOG" 2>&1
sleep 3
T adb shell content query --uri content://media/external/file --projection _display_name:mime_type >> "$LOG" 2>&1

say "path 1: open Downloads and tap the APK"
T adb shell am start -a android.intent.action.VIEW_DOWNLOADS
sleep 4
dump 01-downloads
tapfirst downloads "PassAura-3.12.5.apk" "PassAura"
sleep 5
dump 02-after-tap-apk
say "focused window: $(T adb shell dumpsys window 2>/dev/null | grep -m2 mCurrentFocus | tr -d '\r')"

say "path 2: fire the package-archive intent straight at the file"
T adb shell am start -a android.intent.action.VIEW -d "file:///sdcard/Download/PassAura-3.12.5.apk" -t "application/vnd.android.package-archive"
sleep 5
dump 03-file-intent
say "focused window: $(T adb shell dumpsys window 2>/dev/null | grep -m2 mCurrentFocus | tr -d '\r')"

say "path 3: download it in Chrome from the site, like a real user"
T adb shell am start -a android.intent.action.VIEW -d "https://passaura.vercel.app/download" -p com.android.chrome
sleep 15
dump 04-chrome-first-run
tapfirst chrome "Accept & continue" "No thanks" "Use without an account" "Got it" "Next" "Turn on sync" "No, thanks" || true
sleep 4
dump 05-chrome-page
tapfirst apk-link "PassAura-3.12.5.apk" "تحميل" "Download" ".apk" || true
sleep 8
dump 06-after-download-tap
tapfirst keep "Download anyway" "Keep" "تنزيل على أى حال" "تنزيل" || true
sleep 10
dump 07-after-keep

say "open the notification shade and tap the finished download"
T adb shell cmd statusbar expand-notifications
sleep 3
dump 08-notifications
tapfirst notif "PassAura-3.12.5.apk" "Download complete" "تم التنزيل" || true
sleep 6
dump 09-after-notification
T adb shell cmd statusbar collapse
sleep 1

say "the unknown-sources dialog, if it is up"
tapfirst allow "SETTINGS" "Settings" "الإعدادات" || true
sleep 4
dump 10-unknown-apps-settings
tapfirst toggle "switch_widget" "allow_from_source" "Allow from this source" || true
sleep 3
dump 11-after-toggle
T adb shell input keyevent KEYCODE_BACK
sleep 4
dump 12-back-to-installer
tapfirst install "INSTALL" "Install" "Install anyway" "تثبيت" || true
sleep 8
dump 13-after-install
sleep 6
dump 14-final

say "passaura: $(T adb shell pm list packages 2>/dev/null | grep -i passaura)"
say "done"
