#!/usr/bin/env bash
set +e
mkdir -p out; L=out/run.log; : > "$L"; S=${GITHUB_STEP_SUMMARY:-/dev/null}; P=com.inthesea.passaura
s(){ echo "$*" | tee -a "$L" >> "$S"; }
adb wait-for-device; adb shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'
adb root >/dev/null 2>&1; sleep 5; adb wait-for-device
s "## PassAura acceptance (3.12.5) on API 30"
s "WEBVIEW: $(adb shell dumpsys webviewupdate | grep -m1 'Current WebView package' | tr -d '\r')"
s "SCREEN: $(adb shell wm size | tr -d '\r' | grep -oE '[0-9]+x[0-9]+' | head -1)"
adb uninstall $P >/dev/null 2>&1
timeout 180 curl -sSL -o /tmp/a.apk "$BASELINE_URL"; s "APK bytes: $(wc -c </tmp/a.apk)"
s "INSTALL: $(adb install -r /tmp/a.apk 2>&1 | tail -1)"
adb logcat -c >/dev/null 2>&1
adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; sleep 30
PID=$(adb shell pidof $P | tr -d '\r'); s "PID: $PID"
s "WEBVIEW_ENGINE_MAPS: $(adb shell "grep -c webview /proc/$PID/maps 2>/dev/null" | tr -d '\r')"
s "FILES_DIR:"; adb shell "ls -la /data/data/$P/files 2>&1" | head -8 | tee -a "$L" >> "$S"
s "APP_WEBVIEW:"; adb shell "ls -la /data/data/$P/app_webview 2>&1" | head -12 | tee -a "$L" >> "$S"
s "LOCALSTORAGE:"; adb shell "ls -la '/data/data/$P/app_webview/Default/Local Storage/leveldb' 2>&1" | head -8 | tee -a "$L" >> "$S"
s "LICENSE_STATE:"; adb shell "cat /data/data/$P/files/license.state 2>&1" | head -3 | tee -a "$L" >> "$S"
s "CONSOLE_ERRORS:"; timeout 20 adb logcat -d -t 4000 2>/dev/null | grep -iE "CONSOLE|ReferenceError|randomUUID|Uncaught" | tail -8 | tee -a "$L" >> "$S"
s "DONE"
