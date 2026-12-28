#!/usr/bin/env bash
set +e
mkdir -p out; L=out/run.log; : > "$L"; P=com.inthesea.passaura
s(){ echo "[$(date -u +%H:%M:%S)] $*" | tee -a "$L"; }
alive(){ [ -n "$(adb shell pidof $P|tr -d '\r')" ] && s "pid ALIVE" || s "pid DEAD"; }
lg(){ adb logcat -d -v brief 2>/dev/null | grep -iE "passaura|chromium|webview|FATAL|AndroidRuntime|ReferenceError|randomUUID|Uncaught|SyntaxError|TypeError" | tail -${1:-30} | tee -a "$L"; }
adb wait-for-device; adb shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'
adb shell dumpsys webviewupdate > out/wv.txt 2>&1
WV=$(grep -oE "[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+" out/wv.txt | head -1)
s "WEBVIEW_VERSION=$WV"; grep -i "Current WebView package" out/wv.txt | tee -a "$L"
case "$WV" in 8[0-9].*) s "WEBVIEW_CHECK=PASS";; *) s "WEBVIEW_CHECK=FAIL not 8x";; esac
run(){ lab=$1; url=$2
  s "=== CASE $lab ==="; adb uninstall $P >/dev/null 2>&1
  curl -sSL -o /tmp/a.apk "$url" 2>>"$L"
  s "apk bytes=$(wc -c </tmp/a.apk) sha256=$(sha256sum /tmp/a.apk|cut -d' ' -f1)"
  adb install -r /tmp/a.apk > out/inst-$lab.txt 2>&1; tail -2 out/inst-$lab.txt | tee -a "$L"
  adb logcat -c; adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 > out/lau-$lab.txt 2>&1; sleep 25
  alive; adb shell dumpsys window | grep -m1 mCurrentFocus | tee -a "$L"
  adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; adb pull /sdcard/u.xml out/ui-$lab.xml >/dev/null 2>&1
  grep -oE 'text="[^"]{1,60}"' out/ui-$lab.xml | head -25 | tee -a "$L"
  lg 30
  s "crashes=$(adb logcat -d | grep -ciE 'FATAL EXCEPTION|ReferenceError')"
}
[ -n "$BASELINE_URL" ] && run baseline "$BASELINE_URL"
{ [ -n "$APK_URL" ] || [ -n "$LOCAL_APK" ]; } && run target "$APK_URL"
s DONE
