#!/usr/bin/env bash
set +e
mkdir -p out; L=out/run.log; : > "$L"; P=com.inthesea.passaura
s(){ echo "[$(date -u +%H:%M:%S)] $*" | tee -a "$L"; }
adb wait-for-device; adb shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'
adb shell dumpsys webviewupdate > out/wv.txt 2>&1
WV=$(grep -oE "[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+" out/wv.txt | head -1); s "WEBVIEW_VERSION=$WV"
case "$WV" in 8[0-9].*) s "WEBVIEW_CHECK=PASS";; *) s "WEBVIEW_CHECK=FAIL";; esac
probe(){ lab=$1; url=$2
  s "=== $lab ==="
  adb uninstall $P >/dev/null 2>&1
  timeout 180 curl -sSL -o /tmp/a.apk "$url"; s "apk=$(wc -c </tmp/a.apk) sha=$(sha256sum /tmp/a.apk|cut -c1-16)"
  adb install -r /tmp/a.apk 2>&1 | tail -1 | tee -a "$L"
  adb logcat -c >/dev/null 2>&1
  adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  sleep 25
  [ -n "$(adb shell pidof $P|tr -d '\r')" ] && s "pid ALIVE" || s "pid DEAD"
  adb shell dumpsys window | grep -m1 mCurrentFocus | tee -a "$L"
  s "--- console + js errors ---"
  timeout 25 adb logcat -d -t 3000 > out/lc-$lab.txt 2>/dev/null
  grep -iE "CONSOLE|chromium|ReferenceError|randomUUID|Uncaught|FATAL" out/lc-$lab.txt | tail -25 | tee -a "$L"
  s "--- devtools ---"
  adb root >/dev/null 2>&1; sleep 4
  adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote[0-9_]*" | sort - u | head -3 | tee -a "$L"
  PID=$(adb shell pidof $P|tr -d '\r'); s "pid=$PID"
  adb forward tcp=9222 localabstract:webview_devtools_remote_$PID >/dev/null 2>&1
  timeout 20 curl -s http://127.0.0.1:9222/json > out/json-$lab.txt 2>&1; head -c 900 out/json-$lab.txt | tee -a "$L"; echo | tee -a "$L"
  s "--- app data ---"
  adb shell ls -la /data/data/$P/files 2>&1 | head -12 | tee -a "$L"
  adb shell ls -la /data/data/$P/shared_prefs 2>&1 | head -8 | tee -a "$L"
}
[ -n "$BASELINE_URL" ] && probe "3125" "$BASELINE_URL"
[ -n "$APK_URL" ] && probe "3126" "$APK_URL"
s DONE
