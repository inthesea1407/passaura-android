#!/bin/sh
# Pins YOUR signing certificate into the app so a modified / re-signed copy cannot run:
#   1) native check  : security/ExpectedSignature.java  (SecurityPolicy stops the app on a mismatch)
#   2) UI encryption : pa.dat is rebuilt with --bind-cert (a re-signed APK cannot even decrypt its own interface)
#
# Usage:   sh tools/bind_cert.sh <keystore> <alias> <storepass>
#   release: sh tools/bind_cert.sh ~/passaura.jks passaura passaura123
#   debug  : sh tools/bind_cert.sh ~/.android/debug.keystore androiddebugkey android
# IMPORTANT: build and install ONLY with the key you pinned. Switching keys (debug <-> release) needs a re-run of this script,
#            otherwise the app refuses to start on purpose.
set -e
KS="$1"; AL="$2"; PW="$3"
[ -n "$KS" ] && [ -n "$AL" ] && [ -n "$PW" ] || { echo "usage: sh tools/bind_cert.sh <keystore> <alias> <storepass>"; exit 1; }
HEX=$(keytool -list -v -keystore "$KS" -alias "$AL" -storepass "$PW" 2>/dev/null | grep -i "SHA256:" | head -1 | sed 's/.*SHA256:[ ]*//' | tr -d ': ' | tr 'A-F' 'a-f')
[ ${#HEX} -eq 64 ] || { echo "could not read the SHA-256 of the certificate (wrong keystore / alias / password?)"; exit 1; }
echo "certificate SHA-256: $HEX"
F=app/src/main/java/com/inthesea/passaura/security/ExpectedSignature.java
sed -i "s/SHA256 = \"[0-9a-f]*\";/SHA256 = \"$HEX\";/" "$F"
python3 tools/build_web.py --bind-cert "$HEX"
echo "done: now build with gradle and sign with the SAME key."
