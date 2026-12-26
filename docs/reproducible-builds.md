# Reproducible builds

This page tells you how to rebuild the published PassAura APK from this source
tree and compare the two, and it records what was actually checked and when. It
is written so the result can be checked again by anyone.

**Read this first (updated 26 December 2026).** The published build is
**PassAura 3.12.3** (versionCode 329, 26 December 2026, 7 852 608 bytes, SHA-256
`47c1a38a5ca772c90278c8d693af34218ea672cfc2770f5082d5ab83af5e1b49`). The git
revision written inside that file is
`149dffb99b0d5c03e927d31206e4df685a987358`, and **that commit is in this public
repository**: https://github.com/inthesea1407/passaura-android/commit/149dffb99b0d5c03e927d31206e4df685a987358

The build's own comparison for this file, run on 26 December 2026 from the
pushed tree, reports `apksigcopier compare --unsigned` **PASS**, 119 entries in
both APKs and **zero differing entries**, with `tools/build_web.py` not run. That
result is recorded here as the build reported it; the steps below are how anyone
can reproduce or contradict it. Section 5 also keeps the earlier results,
including the two builds that did not pass and why.

## 1. What you need

| Tool | Version | Notes |
| --- | --- | --- |
| JDK | 17 | `app/build.gradle` targets Java 8 bytecode but AGP 8.5.2 needs a JDK 17 to run |
| Android SDK Platform | 34 | `compileSdkVersion 34` |
| Android Build-Tools | 34.0.0 | provides `aapt2`, `d8`, `apksigner` |
| Gradle | 8.9 | downloaded by `./gradlew`; do not install it yourself |
| Python | 3.x | only for the comparison step |
| Network | on the first build | Gradle and Maven Central downloads |

Disk: about 2 GB for the SDK, the Gradle cache and the build output. A signing
key is **not** needed.

## 2. Build it

```sh
export JAVA_HOME=/path/to/jdk-17
export ANDROID_HOME=/path/to/android-sdk          # contains platforms/android-34 and build-tools/34.0.0
git clone https://github.com/inthesea1407/passaura-android.git
cd passaura-android
git checkout 149dffb99b0d5c03e927d31206e4df685a987358
./gradlew assembleRelease
# app/build/outputs/apk/release/app-release-unsigned.apk
```

Do **not** run `tools/build_web.py` as part of a verification build. That script
generates a fresh random key seed and rewrites both `app/src/main/assets/pa.dat`
and `security/ResKey.java` every time it runs. The committed pair is the one the
published APK was built from; re-running the script guarantees a mismatch. The
3.12.3 build did not run it.

`keystore.properties` is not in the repository, so the build produces an
unsigned release APK. That is what you want: the signature is not part of the
comparison.

## 3. Compare it

### Option A: the script in this repository

```sh
tools/verify_apk.sh
```

It downloads the published APK, checks its SHA-256 against the checksum printed on
the download page, builds, and prints a per-entry comparison. Exit code 0 means
every entry matched; 2 means something differs; 3 means the APK you downloaded is
not the published file.

### Option B: by hand, with `apksigcopier`

```sh
pip install apksigcopier
# the published APK must be the FIRST argument: apksigcopier verifies the first
# APK's signature, then copies that signature onto the second one
apksigcopier compare --unsigned PassAura-3.12.3.apk \
    app/build/outputs/apk/release/app-release-unsigned.apk
```

`apksigcopier` copies the published signature block onto your unsigned build and
then runs `apksigner verify` on the result. Because an APK Signature Scheme v3
signature covers the whole file — including
`META-INF/version-control-info.textproto` — this check fails as soon as one entry
differs, even by a single commit hash. A pass therefore means the two files match
entry for entry and the recorded commit is the one you built from.

### Option C: by hand, entry by entry

```sh
python3 - <<'PY'
import zipfile
a = {i.filename: i for i in zipfile.ZipFile("PassAura-3.12.3.apk").infolist()}
b = {i.filename: i for i in zipfile.ZipFile("app/build/outputs/apk/release/app-release-unsigned.apk").infolist()}
print("only in published:", sorted(set(a) - set(b)))
print("only in built:    ", sorted(set(b) - set(a)))
print("differing CRC:    ", [n for n in sorted(set(a) & set(b)) if a[n].CRC != b[n].CRC])
PY
```

## 4. What differs, and why

Expected, and harmless:

- `META-INF/MANIFEST.MF`, `META-INF/INTHESEA.SF`, `META-INF/INTHESEA.RSA` — the
  signature block. It exists only in the signed, published file.

The zip timestamps are already normalised by AGP (every entry is stamped
1981-01-01 01:01), so time is not a source of difference. Neither is R8: the
release build enables `minifyEnabled` and `shrinkResources`, and `classes.dex`
comes out identical across runs of the same tree.

`META-INF/version-control-info.textproto` contains, in full:

```
repositories {
  system: GIT
  local_root_path: "$PROJECT_DIR"
  revision: "<40-hex commit id>"
}
```

It changes whenever the commit changes, even if the tree is identical. In the
published 3.12.3 APK it names `149dffb99b0d5c03e927d31206e4df685a987358`. If your
rebuild is made from a different commit — or from a working copy with local
changes — this one entry will differ and `apksigcopier` will fail even though
everything else matches.

## 5. Results

### 5.1 3.12.3, published 26 December 2026 — PASS

| | |
| --- | --- |
| Published APK | `PassAura-3.12.3.apk`, 7 852 608 bytes, SHA-256 `47c1a38a5ca772c90278c8d693af34218ea672cfc2770f5082d5ab83af5e1b49` |
| Revision inside the APK | `149dffb99b0d5c03e927d31206e4df685a987358` — present in this public repository |
| Entries in both | 119 |
| Differing entries | **0** |
| `apksigcopier compare --unsigned` | **PASS** |
| `tools/build_web.py` run during the build | No |
| Reported by | the build, 26 December 2026 |

Anyone can re-run section 3 against the published file and should get the same
result; if you do not, record the number here as it came out.

### 5.2 Earlier builds

**3.12.3, first build, superseded on the same day.** SHA-256
`a5c73dceb3386a5b12cc71fe7e55cc1777e6af275cc78527b6bc752c28fffe2a`, 7 852 608
bytes, same versionCode. It recorded revision
`79704bab4ff1c2bb5e0ed9ae2d12a9de14d8806f`, which is **not** in this public
repository (the commit page returned 404 and the GitHub API returned `422`). No
comparison was ever run for it. It was replaced by the build above and kept in the site repository's archive
rather than deleted, so the two files can be compared:
https://passaura.vercel.app/downloads/archive/PassAura-3.12.3-a5c73dce.apk
(SHA-256 `a5c73dce…`, checked live).

**3.12.2, compared on 23 December 2026 — 118 of 119.** Built with JDK
17.0.21.1, SDK Platform 34, Build-Tools 34.0.0 and Gradle 8.9 from the wrapper,
from the public tree at `8fffdb5` (HEAD on that day):

| | |
| --- | --- |
| Published APK | `PassAura-3.12.2.apk`, 8 117 411 bytes, SHA-256 `e5c722894bf22ebadc8775cabfd920b864403a1d336ccf78cefeee789d03d991` |
| Rebuilt APK | `app-release-unsigned.apk`, 8 096 392 bytes |
| Entries in both | 119 |
| Byte-identical entries | **118** — including `classes.dex`, `resources.arsc`, `AndroidManifest.xml` and `assets/pa.dat` |
| Only difference | `META-INF/version-control-info.textproto` |
| `apksigcopier compare --unsigned` | `DOES NOT VERIFY` — `APK Signature Scheme v3: CHUNKED_SHA512 digest mismatch` |

That build recorded revision `d57c8527c667c688ac0ff04c584315d5ddda33a6`, which
also returned `No commit found for SHA` from the GitHub API. The contents
reproduced; the recorded source snapshot could not be fetched.

### What changed to get from 5.2 to 5.1

1. Build and publish from a commit that exists in the public repository, and
   sign that build. Done for 3.12.3.
2. Publish the checksum of the new file on the download page next to the button,
   keep the old file archived rather than replaced silently, and state the commit
   on the page. Done.
3. Run the comparison for each release and record the real number here, including
   when it is not a full match. Done for 3.12.3.

Still open, and recommended: add `android.enableVcsInfo=false` to
`gradle.properties` if you ever need the same tree to produce the same bytes
regardless of commit. The cost is losing the commit id inside the file, which is
worth it only while the release page states the commit explicitly.

## 6. Notes for the person running this

- The first build downloads Gradle, AGP and the AndroidX dependencies; later
  builds reuse `~/.gradle`.
- On a small machine (1 GB RAM, 1 CPU) the build still completes, but pass a
  smaller heap: `./gradlew --no-daemon -Dorg.gradle.jvmargs=-Xmx700m assembleRelease`.
  `gradle.properties` asks for 2048 MB, which such a machine does not have.
- `SOURCE_DATE_EPOCH` has no effect on this build: nothing in it reads the clock.
  AGP stamps every zip entry with a fixed date, and the dex and resource outputs
  came out identical across runs.
- If you build with `keystore.properties` present, you get a signed APK instead.
  Compare it with `apksigcopier compare --signed` (different keys are fine), or
  strip the signature block and use the entry-by-entry comparison.
- 3.12.3 changes `web_src/` (the licence and edition code), so `pa.dat` differs
  from 3.12.2's. The committed `pa.dat` is the one the published build used; do
  not regenerate it before comparing.
