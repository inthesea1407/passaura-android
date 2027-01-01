#!/bin/sh
# PassAura 3.13 - the sealed Autofill mirror, and the three-minute session rule.
#
#   sh tools/test_autofill_mirror.sh
#
# Needs a JDK (javac + java). AutofillSeal, AutofillMirrorStore, AutofillPolicy and StorageFiles have
# no Android imports; TrustGuard/LoginMatcher come in through the same shims the web-domain test uses,
# so no SDK and no emulator are needed. Set JAVA_HOME to use a specific JDK.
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
  "$ROOT/app/src/main/java/com/inthesea/passaura/StorageFiles.java" \
  "$ROOT/app/src/main/java/com/inthesea/passaura/VaultRecord.java" \
  "$ROOT/app/src/main/java/com/inthesea/passaura/autofill/AutofillSeal.java" \
  "$ROOT/app/src/main/java/com/inthesea/passaura/autofill/AutofillMirrorStore.java" \
  "$ROOT/app/src/main/java/com/inthesea/passaura/autofill/AutofillPolicy.java" \
  "$ROOT/app/src/main/java/com/inthesea/passaura/autofill/WebTrust.java" \
  "$ROOT/app/src/main/java/com/inthesea/passaura/autofill/LoginRecord.java" \
  "$ROOT/app/src/main/java/com/inthesea/passaura/autofill/LoginMatcher.java" \
  "$ROOT/app/src/main/java/com/inthesea/passaura/autofill/AppCatalogNative.java" \
  "$ROOT/app/src/main/java/com/inthesea/passaura/autofill/TrustGuard.java" \
  "$ROOT/tools/autofill_web_trust_test/shims/android/net/Uri.java" \
  "$ROOT/tools/autofill_web_trust_test/shims/android/content/Context.java" \
  "$ROOT/tools/autofill_web_trust_test/shims/android/content/res/Resources.java" \
  "$ROOT/tools/autofill_web_trust_test/shims/com/inthesea/passaura/R.java" \
  "$ROOT/tools/autofill_mirror_test/AutofillMirrorTest.java"
"$JAVA" -cp "$OUT" AutofillMirrorTest
