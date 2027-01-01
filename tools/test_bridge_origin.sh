#!/bin/sh
# PassAura 3.13 (P1) - the JavaScript bridge's caller rule, and the update-flow host allowlist.
#
#   sh tools/test_bridge_origin.sh
#
# BridgeOrigin has no Android imports, so this runs with javac/java only. Set JAVA_HOME to use a
# specific JDK.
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
  "$ROOT/app/src/main/java/com/inthesea/passaura/security/BridgeOrigin.java" \
  "$ROOT/tools/bridge_origin_test/BridgeOriginTest.java"
"$JAVA" -cp "$OUT" BridgeOriginTest
