#!/bin/sh
# PassAura 3.13 - per-field Autofill sources (cross-origin iframe rule).
#
#   sh tools/test_autofill_field_origin.sh
#
# FieldOrigin has no Android imports; LoginMatcher needs only the android.net.Uri shim, so this runs
# with javac/java only.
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
  "$ROOT/app/src/main/java/com/inthesea/passaura/VaultRecord.java" \
  "$ROOT/app/src/main/java/com/inthesea/passaura/autofill/WebTrust.java" \
  "$ROOT/app/src/main/java/com/inthesea/passaura/autofill/LoginRecord.java" \
  "$ROOT/app/src/main/java/com/inthesea/passaura/autofill/LoginMatcher.java" \
  "$ROOT/app/src/main/java/com/inthesea/passaura/autofill/AppCatalogNative.java" \
  "$ROOT/app/src/main/java/com/inthesea/passaura/autofill/FieldOrigin.java" \
  "$ROOT/tools/autofill_web_trust_test/shims/android/net/Uri.java" \
  "$ROOT/tools/autofill_web_trust_test/shims/android/content/Context.java" \
  "$ROOT/tools/autofill_web_trust_test/shims/android/content/res/Resources.java" \
  "$ROOT/tools/autofill_web_trust_test/shims/com/inthesea/passaura/R.java" \
  "$ROOT/tools/autofill_field_origin_test/FieldOriginTest.java"
"$JAVA" -cp "$OUT" FieldOriginTest
