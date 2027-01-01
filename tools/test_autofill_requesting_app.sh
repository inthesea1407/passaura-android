#!/bin/sh
# PassAura 3.13 - which app may receive a fill (debuggable / test-only / changed signer).
#
#   sh tools/test_autofill_requesting_app.sh
#
# RequestingApp has no Android imports, so this runs with javac/java only.
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT
JAVAC=javac
JAVA=java
if [ -n "$JAVA_HOME" ]; then JAVAC="$JAVA_HOME/bin/javac"; JAVA="$JAVA_HOME/bin/java"; fi
"$JAVAC" -encoding UTF-8 -d "$OUT" \
  "$ROOT/app/src/main/java/com/inthesea/passaura/autofill/RequestingApp.java" \
  "$ROOT/tools/autofill_requesting_app_test/RequestingAppTest.java"
"$JAVA" -cp "$OUT" RequestingAppTest
