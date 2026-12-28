#!/usr/bin/env bash
set +e
mkdir -p out; L=out/run.log; : > "$L"; P=com.inthesea.passaura
s(){ echo "[$(date -u +%H:%M:%S)] $*" | tee -a "$L"; }
adb wait-for-device; adb shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'
adb root >/dev/null 2>&1; sleep 5; adb wait-for-device
adb shell wm size 1080x1920 >/dev/null 2>&1; adb shell wm density 420 >/dev/null 2>&1; sleep 3
adb shell dumpsys webviewupdate > out/wv.txt 2>&1
WV=$(grep -oE "[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+" out/wv.txt | head -1); s "WEBVIEW_VERSION=$WV"
SIZE=$(adb shell wm size | tr -d '\r' | grep -oE "[0-9]+x[0-9]+" | head -1); s "SCREEN=$SIZE"
W=${SIZE%x*}; H=${SIZE#*x}; s "W=$W H=$H"
adb uninstall $P >/dev/null 2>&1
timeout 180 curl -sSL -o /tmp/a.apk "$BASELINE_URL"; s "apk=$(wc -c </tmp/a.apk)"
adb install -r /tmp/a.apk 2>&1 | tail -1 | tee -a "$L"
adb logcat -c >/dev/null 2>&1
adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; sleep 30
[ -n "$(adb shell pidof $P|tr -d '\r')" ] && s "pid ALIVE" || s "pid DEAD"
s "--- frames ---"; timeout 20 adb shell dumpsys gfxinfo $P 2>/dev/null | grep -iE "Total frames rendered|Janky frames" | head -3 | tee -a "$L"
tap(){ adb shell input tap $1 $2; s "tap $1 $2"; sleep 2; }
s "--- vault attempt ---"
tap $((W/2)) $((H*42/100)); adb shell input text 'DemoPass2026Strong'; sleep 2
tap $((W/2)) $((H*50/100)); adb shell input text 'DemoPass2026Strong'; sleep 2
adb shell input keyevent 111; sleep 1
tap $((W/2)) $((H*62/100)); sleep 40
[ -n "$(adb shell pidof $P|tr -d '\r')" ] && s "pid ALIVE after create" || s "pid DEAD after create"
s "--- files after create ---"
adb shell ls -la /data/data/$P/files 2>&1 | head -12 | tee -a "$L"
adb shell ls -la /data/data/$P/shared_prefs 2>&1 | head -10 | tee -a "$L"
s "--- js errors ---"; timeout 25 adb logcat -d -t 3000 > out/lc.txt 2>/dev/null
grep -iE "CONSOLE|ReferenceError|randomUUID|Uncaught|FATAL" out/lc.txt | tail -15 | tee -a "$L"
s DONE
