#!/usr/bin/env bash
set +e
mkdir -p out; L=out/run.log; : > "$L"; P=com.inthesea.passaura
s(){ echo "[$(date -u +%H:%M:%S)] $*" | tee -a "$L"; }
adb wait-for-device; adb shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'
adb root >/dev/null 2>&1; sleep 5; adb wait-for-device
adb shell dumpsys webviewupdate > out/wv.txt 2>&1
WV=$(grep -oE "[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+" out/wv.txt | head -1); s "WEBVIEW_VERSION=$WV"
s "SCREEN=$(adb shell wm size | tr -d '\r' | grep -oE '[0-9]+x[0-9]+' | head -1)"
adb uninstall $P >/dev/null 2>&1
timeout 180 curl -sSL -o /tmp/a.apk "$BASELINE_URL"; s "apk=$(wc -c </tmp/a.apk)"
adb install -r /tmp/a.apk 2>&1 | tail -1 | tee -a "$L"
adb logcat -c >/dev/null 2>&1
adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; sleep 30
s "pid=$(adb shell pidof $P | tr -d '\r')"
adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; adb pull /sdcard/u.xml out/u.xml >/dev/null 2>&1
s "--- hierarchy ($(wc -c < out/u.xml 2>/dev/null) bytes) ---"
python3 - <<'PY' 2>&1 | tee -a "$L"
import re,xml.etree.ElementTree as ET
try: r=ET.parse('out/u.xml').getroot()
except Exception as e: print('PARSE_FAIL',e); raise SystemExit
n=0
for e in r.iter('node'):
    b=e.get('bounds') or ''
    print(e.get('class','').split('.')[-1], b, repr((e.get('text') or '')[:40]), repr((e.get('content-desc') or '')[:30]))
    n+=1
    if n>45: break
PY
python3 - <<'PY' > /tmp/taps.txt 2>&1
import re,xml.etree.ElementTree as ET
r=ET.parse('out/u.xml').getroot()
def c(b):
    a,bb,cc,d=map(int,re.match(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]',b).groups()); return (a+cc)//2,(bb+d)//2
eds=[]
for e in r.iter('node'):
    if 'EditText' in (e.get('class') or '') or 'WebView' in (e.get('class') or ''):
        eds.append(c(e.get('bounds')))
print(' '.join(f'{x},{y}' for x,y in eds[:3]))
PY
s "targets: $(cat /tmp/taps.txt)"
set -- $(cat /tmp/taps.txt | tr ' ' '\n')
if [ -n "$1" ]; then X=${1%,*}; Y=${1#*,}; s "tap1 $X $Y"; adb shell input tap $X $Y; sleep 2; adb shell input text 'DemoPass2026Strong'; sleep 2; fi
if [ -n "$2" ]; then X=${2%,*}; Y=${2#*,}; s "tap2 $X $Y"; adb shell input tap $X $Y; sleep 2; adb shell input text 'DemoPass2026Strong'; sleep 2; fi
adb shell input keyevent 111; sleep 2
adb shell input keyevent 66; sleep 30
s "pid after=$(adb shell pidof $P | tr -d '\r')"
s "--- files ---"; adb shell ls -la /data/data/$P/files 2>&1 | head -12 | tee -a "$L"
adb shell ls -la /data/data/$P/shared_prefs 2>&1 | head -10 | tee -a "$L"
s "--- js errors ---"; timeout 25 adb logcat -d -t 3000 > out/lc.txt 2>/dev/null
grep -iE "CONSOLE|ReferenceError|randomUUID|Uncaught|FATAL" out/lc.txt | tail -15 | tee -a "$L"
s DONE
