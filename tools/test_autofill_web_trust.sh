#!/bin/sh
# PassAura 3.12.10 - checks the Autofill web-domain trust rule (CWE-290 / CWE-345).
#
#   sh tools/test_autofill_web_trust.sh
#
# Needs a JDK (javac + java). WebTrust/TrustGuard/LoginMatcher have no Android imports beyond
# android.net.Uri and the catalog's Context, which tools/autofill_web_trust_test/shims/ stands in
# for, so no SDK and no emulator are needed. Set JAVA_HOME to use a specific JDK; otherwise
# javac/java from PATH are used.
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
  "$ROOT/app/src/main/java/com/inthesea/passaura/autofill/TrustGuard.java" \
  "$ROOT/tools/autofill_web_trust_test/shims/android/net/Uri.java" \
  "$ROOT/tools/autofill_web_trust_test/shims/android/content/Context.java" \
  "$ROOT/tools/autofill_web_trust_test/shims/android/content/res/Resources.java" \
  "$ROOT/tools/autofill_web_trust_test/shims/com/inthesea/passaura/R.java" \
  "$ROOT/tools/autofill_web_trust_test/AutofillWebTrustTest.java"
"$JAVA" -cp "$OUT" AutofillWebTrustTest
