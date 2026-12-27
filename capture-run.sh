#!/usr/bin/env bash
# PassAura 3.12.5 - capture the real Android dialogs shown when installing the APK
# from outside Google Play. Runs on an Android emulator (GitHub runner, KVM).
# Everything it sees is written to out/ (screenshots, uiautomator dumps, run.log).
set +e

mkdir -p out
LOG=out/run.log
: > "$LOG"
say() { echo "[$(date -u +%H:%M:%S)] $*" >> "$LOG"; echo "[$(date -u +%H:%M:%S)] $*"; }

dump() { # $1 = label
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  adb pull /sdcard/ui.xml "out/$1.xml" >/dev/null 2>&1
  cp -f "out/$1.xml" out/ui-last.xml 2>/dev/null
  adb exec-out screencap -p > "out/$1.png" 2>/dev/null
  say "--- dump $1 ($(wc -c < "out/$1.xml" 2>/dev/null || echo 0) bytes)"
  texts
}

texts() { # print every visible node as text | desc | id | bounds
  python3 - <<'PY' >> "$LOG" 2>&1
import re
from xml.etree import ElementTree as ET
try:
    root = ET.parse('out/ui-last.xml').getroot()
except Exception as e:
    print('  (no dump)', e); raise SystemExit
for n in root.iter('node'):
    t = (n.get('text') or '').strip()
    d = (n.get('content-desc') or '').strip()
    r = (n.get('resource-id') or '').strip()
    c = (n.get('class') or '').strip()
    if t or d or 'switch' in r.lower():
        print('  node|%s|%s|%s|%s|%s' % (t, d, r, c, n.get('bounds')))
PY
}

findtap() { # $1 = substring -> "x y" or empty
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

tapfirst() { # $1 label, then candidate substrings
  label="$1"; shift
  for t in "$@"; do
    xy=$(findtap "$t")
    if [ -n "$xy" ]; then
      say "tap[$label] '$t' -> $xy"
      adb shell input tap $xy
      return 0
    fi
  done
  say "tap[$label] no match in: $*"
  return 1
}

wait_text() { # $1 substring, $2 seconds, $3 label
  for i in $(seq 1 "${2:-10}"); do
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
    adb pull /sdcard/ui.xml out/ui-last.xml >/dev/null 2>&1
    if [ -n "$(findtap "$1")" ]; then say "wait[$3] '$1' appeared after ${i}s"; return 0; fi
    sleep 1
  done
  say "wait[$3] '$1' never appeared"
  return 1
}

say "sdk=$(adb shell getprop ro.build.version.sdk | tr -d '\r') release=$(adb shell getprop ro.build.version.release | tr -d '\r') model=$(adb shell getprop ro.product.model | tr -d '\r') size=$(adb shell wm size | tr -d '\r') density=$(adb shell wm density | tr -d '\r')"
adb shell pm list packages 2>/dev/null | grep -iE 'browser|chrome|documentsui|packageinstaller|vending' | sort >> "$LOG"

adb shell input keyevent KEYCODE_WAKEUP >/dev/null 2>&1
adb shell wm dismiss-keyguard >/dev/null 2>&1
sleep 2

say "push the APK into Downloads"
adb push /tmp/apk/PassAura-3.12.5.apk /sdcard/Download/ >/dev/null 2>&1
adb shell ls -l /sdcard/Download/ >> "$LOG" 2>&1

say "open the Downloads app"
adb shell am start -a android.intent.action.VIEW_DOWNLOADS >/dev/null 2>&1
sleep 5
dump 01-downloads

tapfirst downloads "PassAura-3.12.5.apk" "PassAura" || true
sleep 5
dump 02-after-open-apk

# Android 8+ : "your phone is not allowed to install unknown apps from this source"
if [ -n "$(findtap "settings")" ] || [ -n "$(findtap "settings")" ]; then
  say "unknown-source dialog is on screen"
fi
tapfirst allow "SETTINGS" "Settings" "الإعدادات" || true
sleep 4
dump 03-install-unknown-apps

xy=$(findtap "switch_widget")
[ -z "$xy" ] && xy=$(findtap "allow_from_source")
[ -z "$xy" ] && xy=$(findtap "allow this source")
if [ -n "$xy" ]; then
  say "allow toggle -> $xy"
  adb shell input tap $xy
  sleep 3
  dump 04-after-toggle
else
  say "no allow toggle found"
fi

adb shell input keyevent KEYCODE_BACK >/dev/null 2>&1
sleep 4
dump 05-installer-prompt

tapfirst install "INSTALL" "Install" "تثبيت" "UPDATE" "Install anyway" || true
sleep 10
dump 06-after-install
sleep 8
dump 07-final

say "passaura package:"
adb shell pm list packages 2>/dev/null | grep -i passaura >> "$LOG"
say "done"
