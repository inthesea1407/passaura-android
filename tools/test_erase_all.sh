#!/bin/sh
# PassAura 3.12.4 - checks that "delete all data" erases every file the app wrote.
#
#   sh tools/test_erase_all.sh
#
# Needs a JDK (javac + java). StorageFiles.java has no Android imports, so no SDK and no emulator are
# needed. Set JAVA_HOME to use a specific JDK; otherwise javac/java from PATH are used.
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

"$JAVAC" -d "$OUT" \
  "$ROOT/app/src/main/java/com/inthesea/passaura/StorageFiles.java" \
  "$ROOT/tools/erase_all_test/EraseAllTest.java"
"$JAVA" -cp "$OUT" EraseAllTest "$ROOT"
