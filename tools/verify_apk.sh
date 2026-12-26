#!/usr/bin/env bash
# Rebuild PassAura from this source tree and compare the result with a published APK.
#
#   tools/verify_apk.sh                          # downloads the published APK, builds, compares
#   APK=/path/to/local.apk tools/verify_apk.sh   # compares against a file you already have
#
# Needs: JDK 17, Android SDK Platform 34 + Build-Tools 34.0.0, python3, curl.
# Gradle 8.9 comes from the wrapper. No signing key is required: the comparison is
# entry-by-entry and ignores the signature block.
#
# Exit codes: 0 = every entry identical, 2 = entries differ (details printed),
#             3 = the downloaded APK does not match its published SHA-256.
#
# A note on what "success" looks like for 3.12.2: a full match is NOT possible for
# the file published today, and that is a fact about that file, not a fault in this
# script. Its one non-identical entry records the git commit it was built from, and
# that commit is not in the public repository. See docs/reproducible-builds.md §5.
# The script therefore reports the real state instead of a pass/fail badge.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APK_URL="${APK_URL:-https://passaura.vercel.app/downloads/PassAura-3.12.2.apk}"
# Published on https://passaura.vercel.app/download next to the download button.
APK_SHA256="${APK_SHA256:-e5c722894bf22ebadc8775cabfd920b864403a1d336ccf78cefeee789d03d991}"
OUT="${OUT:-$ROOT/build-verify}"
APK="${APK:-}"

mkdir -p "$OUT"

if [ -z "$APK" ]; then
  APK="$OUT/$(basename "$APK_URL")"
  if [ ! -f "$APK" ]; then
    echo "== downloading $APK_URL"
    curl -fsSL -o "$APK" "$APK_URL"
  fi
fi

echo "== checking SHA-256 of $APK"
GOT="$(sha256sum "$APK" | cut -d' ' -f1)"
if [ "$GOT" != "$APK_SHA256" ]; then
  echo "   MISMATCH: got $GOT"
  echo "   expected $APK_SHA256"
  echo "   This file is not the published build; nothing below would mean anything."
  exit 3
fi
echo "   ok: $GOT"

echo "== building (assembleRelease, unsigned when no keystore.properties is present)"
cd "$ROOT"
./gradlew --no-daemon assembleRelease -PallowUnsigned=true   # source comparison: no key, so the release gate is skipped on purpose

BUILT="$ROOT/app/build/outputs/apk/release/app-release-unsigned.apk"
if [ ! -f "$BUILT" ]; then
  BUILT="$(ls -t "$ROOT"/app/build/outputs/apk/release/*.apk | head -1)"
fi
echo "   built: $BUILT ($(stat -c%s "$BUILT") bytes)"

echo "== comparing entries"
python3 - "$APK" "$BUILT" <<'PY'
import sys, zipfile

published, built = sys.argv[1], sys.argv[2]
A = {i.filename: i for i in zipfile.ZipFile(published).infolist()}
B = {i.filename: i for i in zipfile.ZipFile(built).infolist()}

# The signature block only exists in the signed, published APK, so it is expected
# to be missing from a locally built unsigned APK. Everything else must match.
signature = {n for n in A if n.startswith("META-INF/") and
             (n.endswith(".SF") or n.endswith(".RSA") or n.endswith(".DSA")
              or n == "META-INF/MANIFEST.MF")}

only_pub = sorted(set(A) - set(B) - signature)
only_built = sorted(set(B) - set(A))
differ = [n for n in sorted(set(A) & set(B)) if A[n].CRC != B[n].CRC]
identical = len(set(A) & set(B)) - len(differ)

print(f"   published entries: {len(A)}   built entries: {len(B)}")
print(f"   identical entries: {identical}")
if signature & set(A):
    print(f"   signature files (expected, not compared): {len(signature & set(A))}")
if only_pub:
    print(f"   only in published: {only_pub}")
if only_built:
    print(f"   only in built:     {only_built}")
for n in differ:
    print(f"   DIFFERS: {n}  published crc={A[n].CRC:08x} built crc={B[n].CRC:08x}")

VCS = "META-INF/version-control-info.textproto"

if not only_pub and not only_built and not differ:
    print()
    print("   FULL MATCH: every entry in the published APK is byte-identical to this build.")
    sys.exit(0)

if not only_pub and not only_built and differ == [VCS]:
    print()
    print(f"   RESULT: {identical} of {len(set(A) & set(B))} entries are byte-identical.")
    print(f"   The only difference is {VCS},")
    print("   the record the Android build system writes of the git commit it built from.")
    print("   That is the expected state for the 3.12.2 file published today: the commit it")
    print("   records is not present in the public repository, so no public tree can produce")
    print("   that exact entry. This is not a failure of this script and not a difference in")
    print("   the app itself — the code, resources, manifest and packed UI are identical.")
    print("   See docs/reproducible-builds.md section 5 for what has to change.")
    sys.exit(2)

print()
print("   RESULT: the build does not reproduce the published APK.")
print("   Entries other than the commit record differ; see the list above and")
print("   docs/reproducible-builds.md section 4 for what is expected.")
sys.exit(2)
PY
