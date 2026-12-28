#!/usr/bin/env bash
set +e
mkdir -p out; L=out/run.log; : > "$L"; P=com.inthesea.passaura
s(){ echo "[$(date -u +%H:%M:%S)] $*" | tee -a "$L"; }
adb wait-for-device; adb shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'
adb root >/dev/null 2>&1; sleep 5; adb wait-for-device
s "WEBVIEW=$(adb shell dumpsys webviewupdate | grep -m1 'Current WebView package' | tr -d '\r')"
s "SCREEN=$(adb shell wm size | tr -d '\r' | grep -oE '[0-9]+x[0-9]+' | head -1)"
adb uninstall $P >/dev/null 2>&1
timeout 180 curl -sSL -o /tmp/a.apk "$BASELINE_URL"; s "apk=$(wc -c </tmp/a.apk)"
adb install -r /tmp/a.apk 2>&1 | tail -1 | tee -a "$L"
adb logcat -c >/dev/null 2>&1
adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; sleep 30
s "pid=$(adb shell pidof $P|tr -d '\r')"
s "--- maps: webview engine loaded? ---"; adb shell "cat /proc/$(adb shell pidof $P|tr -d '\r')/maps 2>/dev/null | grep -c webview" | tee -a "$L"
s "--- app_webview tree ---"; adb shell "ls -laR /data/data/$P/app_webview 2>&1 | head -30" | tee -a "$L"
s "--- license.state ---"; adb shell "cat /data/data/$P/files/license.state 2>&1" | tee -a "$L"
s "--- pa_notify ---"; adb shell "cat /data/data/$P/shared_prefs/pa_notify.xml 2>&1 | head -20" | tee -a "$L"
s "--- localStorage ---"; adb shell "ls -la '/data/data/$P/app_webview/Default/Local Storage/leveldb' 2>&1 | head -10" | tee -a "$L"
s "--- chromium logcat ---"; timeout 20 adb logcat -d -t 4000 2>/dev/null | grep -iE "chromium|CONSOLE|WebView" | tail -20 | tee -a "$L"
s DONE
