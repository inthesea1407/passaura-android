#!/bin/sh
# PassAura 3.13 - the cookie-vault window on a plain JVM.
#
#   sh tools/test_cookie_seal.sh
#
# CookieSeal has no Android imports, so this needs javac/java only. Set JAVA_HOME to pick a JDK.
# (The Keystore side of CookieVault needs a device; tools/test_cookie_seal_audit.py checks the source
#  invariants for that part where no JDK is available.)
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT

JAVAC=javac
JAVA=java
if [ -n "$JAVA_HOME" ]; then
  JAVAC="$JAVA_HOME/bin/javac"
  JAVA="$JAVA_HOME/bin/java"
fi

"$JAVAC" -encoding UTF-8 -d "$OUT" \
  "$ROOT/app/src/main/java/com/inthesea/passaura/security/CookieSeal.java" \
  "$ROOT/tools/cookie_seal_test/CookieSealTest.java"
"$JAVA" -cp "$OUT" CookieSealTest
