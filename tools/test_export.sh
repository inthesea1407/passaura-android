#!/bin/sh
# PassAura 3.13 (P2) - the in-app encrypted export (.pax) on a plain JVM.
#
#   sh tools/test_export.sh
#
# PassAuraExport has no Android imports, so this runs with javac/java only. Set JAVA_HOME to use a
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
  "$ROOT/app/src/main/java/com/inthesea/passaura/PassAuraExport.java" \
  "$ROOT/tools/autofill_web_trust_test/shims/android/content/Context.java" \
  "$ROOT/tools/autofill_web_trust_test/shims/android/content/res/Resources.java" \
  "$ROOT/tools/export_test/PassAuraExportTest.java"
"$JAVA" -cp "$OUT" PassAuraExportTest
