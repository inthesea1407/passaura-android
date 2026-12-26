# Reproducible builds

This page tells you how to rebuild a published PassAura APK from this source
tree and compare the two, and it records what was actually checked and when. It
is written so the result can be checked again by anyone.

**Read this first (updated 26 December 2026).** The current published build is
**PassAura 3.12.3** (versionCode 329, 26 December 2026, 7 852 608 bytes, SHA-256
`a5c73dceb3386a5b12cc71fe7e55cc1777e6af275cc78527b6bc752c28fffe2a`). The git
revision written inside that file is `79704bab4ff1c2bb5e0ed9ae2d12a9de14d8806f`,
and **that commit does not exist in this public repository**: the commit page
returns 404 and the GitHub API returns `422` for it. The public repository holds
two branches (`main` and `release/3.12.3`) and neither contains it.

**No rebuild comparison has been run for 3.12.3.** This page therefore makes no
claim that 3.12.3 reproduces. The last comparison that was actually executed is
the one for 3.12.2, recorded in section 5.1: **118 of 119 files byte for byte**,
with the one difference being the same `META-INF/version-control-info.textproto`
record that names a commit missing from the public history. Section 5.2 records
exactly what is and is not known about 3.12.3.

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
./gradlew assembleRelease
# app/build/outputs/apk/release/app-release-unsigned.apk
```

Do **not** run `tools/build_web.py` as part of a verification build. That script
generates a fresh random key seed and rewrites both `app/src/main/assets/pa.dat`
and `security/ResKey.java` every time it runs. The committed pair is the one the
published APK was built from; re-running the script guarantees a mismatch.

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

For the 3.12.2 file, **exit code 2 was the correct and expected result** — see
section 5.1. The script says so in its own output; it is not a fault in the
script and not a difference in the app.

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
differs, even by a single commit hash. That is why the entry-by-entry comparison
in Option A is the one that tells you *what* is different.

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
- `META-INF/version-control-info.textproto` — see below.

The zip timestamps are already normalised by AGP (every entry is stamped
1981-01-01 01:01), so time is not a source of difference. Neither is R8: the
release build enables `minifyEnabled` and `shrinkResources`, and in the 3.12.2
comparison `classes.dex` still came out identical.

`META-INF/version-control-info.textproto` contains, in full:

```
repositories {
  system: GIT
  local_root_path: "$PROJECT_DIR"
  revision: "<40-hex commit id>"
}
```

It changes whenever the commit changes, even if the tree is identical. In the
published 3.12.2 APK it names `d57c8527c667c688ac0ff04c584315d5ddda33a6`. In the
published 3.12.3 APK it names `79704bab4ff1c2bb5e0ed9ae2d12a9de14d8806f`. Neither
commit is in the public repository.

## 5. Results

### 5.1 The 3.12.2 comparison, run on 23 December 2026

Built with JDK 17.0.21.1, SDK Platform 34, Build-Tools 34.0.0 and Gradle 8.9 from
the wrapper, from the public tree at `8fffdb5` (HEAD on that day):

| | |
| --- | --- |
| Published APK | `PassAura-3.12.2.apk`, 8 117 411 bytes, SHA-256 `e5c722894bf22ebadc8775cabfd920b864403a1d336ccf78cefeee789d03d991` |
| Rebuilt APK | `app-release-unsigned.apk`, 8 096 392 bytes |
| Entries in both | 119 |
| Byte-identical entries | **118** — including `classes.dex`, `resources.arsc`, `AndroidManifest.xml` and `assets/pa.dat` |
| Only difference | `META-INF/version-control-info.textproto` |
| `apksigcopier compare --unsigned` | `DOES NOT VERIFY` — `APK Signature Scheme v3: CHUNKED_SHA512 digest mismatch`, caused by that single entry |

The revision written inside that published APK, `d57c8527…`, returns `No commit
found for SHA` from the GitHub API. The published binary therefore recorded a
source snapshot that a reader could not fetch.

### 5.2 3.12.3 (published 26 December 2026): what is known and what is not

| | |
| --- | --- |
| Published APK | `PassAura-3.12.3.apk`, 7 852 608 bytes, SHA-256 `a5c73dceb3386a5b12cc71fe7e55cc1777e6af275cc78527b6bc752c28fffe2a` |
| Revision recorded inside the APK | `79704bab4ff1c2bb5e0ed9ae2d12a9de14d8806f` |
| Does that commit exist in this public repository? | **No.** Commit page: 404. GitHub API: 422. Branches present: `main` (at `4fb35e4`) and `release/3.12.3`. |
| Rebuild comparison run for 3.12.3? | **No.** No rebuild has been produced or compared for this version. |
| Claim made on this page about 3.12.3 | None. It is **not** stated to be reproducible. |

So for 3.12.3 the position is: the file is published with a checksum you can
verify, and the source tree is public — but the build records a source snapshot
that is not in the public history, and nobody has yet rebuilt this version to
compare. Anyone who runs the steps above and reports the result is welcome to;
the numbers should be recorded here as they come out, whatever they are.

### What has to change (build side only — no application code)

1. **Build and publish from a commit that exists in the public repository**, and
   publish that file. Then the textproto names a real commit, and
   `apksigcopier compare --unsigned` can pass end to end instead of only entry by
   entry.
2. **Run the comparison for each release and record the real number here**,
   including when it is not a full match.
3. **Publish the checksum of the new file** on the download page next to the
   button, and keep the old file archived rather than replaced silently.
4. **Optional, and recommended for every future release:** add
   `android.enableVcsInfo=false` to `gradle.properties`. The APK then carries no
   git record, so the same tree always produces the same bytes regardless of
   which commit (or working copy) it was built from. The cost is losing the
   commit id inside the file — which is worth it only if the release page states
   the commit explicitly instead.

## 6. Notes for the person running this

- The first build downloads Gradle, AGP and the AndroidX dependencies; later
  builds reuse `~/.gradle`.
- On a small machine (1 GB RAM, 1 CPU) the build still completes, but pass a
  smaller heap: `./gradlew --no-daemon -Dorg.gradle.jvmargs=-Xmx700m assembleRelease`.
  `gradle.properties` asks for 2048 MB, which such a machine does not have.
- `SOURCE_DATE_EPOCH` has no effect on this build: nothing in it reads the clock.
  AGP stamps every zip entry with a fixed date, and in the 3.12.2 run the dex and
  resource outputs came out identical across runs.
- If you build with `keystore.properties` present, you get a signed APK instead.
  Compare it with `apksigcopier compare --signed` (different keys are fine), or
  strip the signature block and use the entry-by-entry comparison.
- 3.12.3 changes `web_src/` (the licence and edition code), so `pa.dat` differs
  from 3.12.2's. The committed `pa.dat` is the one the published build used;
  do not regenerate it before comparing.
