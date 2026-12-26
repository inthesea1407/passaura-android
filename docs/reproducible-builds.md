# Reproducible builds

This page tells you how to rebuild the published PassAura APK from this source
tree and compare the two, and it records the result of doing exactly that on
23 December 2026. It is written so the result can be checked again by anyone.

**Read this first:** the build reproduces **118 of 119 files byte for byte**. The
one file that differs is `META-INF/version-control-info.textproto`, a 120-byte
record that the Android Gradle Plugin writes into every APK and that contains the
git revision the build was made from. In the published APK that record names a
commit (`d57c8527…`) that **does not exist in the public repository**. So the
contents are reproducible, but the exact source snapshot the published file
claims to come from cannot currently be fetched. Section 5 explains what has to
change to make the check pass completely.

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

For the 3.12.2 file published today, **exit code 2 is the correct and expected
result** — see section 5. The script says so in its own output; it is not a fault
in the script and not a difference in the app.

### Option B: by hand, with `apksigcopier`

```sh
pip install apksigcopier
# the published APK must be the FIRST argument: apksigcopier verifies the first
# APK's signature, then copies that signature onto the second one
apksigcopier compare --unsigned PassAura-3.12.2.apk \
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
a = {i.filename: i for i in zipfile.ZipFile("PassAura-3.12.2.apk").infolist()}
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
release build enables `minifyEnabled` and `shrinkResources`, and `classes.dex`
still came out identical.

`META-INF/version-control-info.textproto` contains, in full:

```
repositories {
  system: GIT
  local_root_path: "$PROJECT_DIR"
  revision: "<40-hex commit id>"
}
```

It changes whenever the commit changes, even if the tree is identical. In the
published 3.12.2 APK it names `d57c8527c667c688ac0ff04c584315d5ddda33a6`.

## 5. The result on 23 December 2026, and the one thing that is wrong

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

And the part that matters more than the byte count: the revision written inside
the published APK, `d57c8527c667c688ac0ff04c584315d5ddda33a6`, returns
`No commit found for SHA` from the GitHub API, and the public repository holds 10
commits, none of them that one. The published binary therefore records a source
snapshot that a reader cannot fetch. Either it was built from a private tree, or
the public history was rewritten after the build.

What that means in practice: the code in the public repository does build into
the same APK, but "the APK you downloaded was built from this commit" is not a
statement anyone can currently verify.

### What has to change (build side only — no application code)

1. **Rebuild the published APK from a commit that exists in the public
   repository, and publish that file.** Then the textproto will name a real
   commit, and `apksigcopier compare --unsigned` will pass end to end instead of
   only entry by entry.
2. **Publish the checksum of the new file** on the download page next to the
   button, and keep the old file archived rather than replaced silently.
3. **Optional, and recommended for every future release:** add
   `android.enableVcsInfo=false` to `gradle.properties`. The APK then carries no
   git record, so the same tree always produces the same bytes regardless of
   which commit (or working copy) it was built from. The cost is losing the
   commit id inside the file — which is worth it only if the release page states
   the commit explicitly instead.

Until step 1 is done, the honest description of the current release is:

> The published 3.12.2 APK reproduces from the public source except for one
> metadata file that records a commit which is not in the public history.

## 6. Notes for the person running this

- The first build downloads Gradle, AGP and the AndroidX dependencies; later
  builds reuse `~/.gradle`.
- On a small machine (1 GB RAM, 1 CPU) the build still completes, but pass a
  smaller heap: `./gradlew --no-daemon -Dorg.gradle.jvmargs=-Xmx700m assembleRelease`.
  `gradle.properties` asks for 2048 MB, which such a machine does not have.
- `SOURCE_DATE_EPOCH` has no effect on this build: nothing in it reads the clock.
  AGP stamps every zip entry with a fixed date and the dex and resource outputs
  came out identical across runs.
- If you build with `keystore.properties` present, you get a signed APK instead.
  Compare it with `apksigcopier compare --signed` (different keys are fine), or
  strip the signature block and use the entry-by-entry comparison.

## 6. 3.12.3 (26 December 2026)

The first 3.12.3 build (`PassAura-3.12.3.apk`, SHA-256
`a5c73dceb3386a5b12cc71fe7e55cc1777e6af275cc78527b6bc752c28fffe2a`) recorded
`revision: "79704bab4ff1c2bb5e0ed9ae2d12a9de14d8806f"` in
`META-INF/version-control-info.textproto`. **That commit was never published**, so the
file repeated the 3.12.2 fault: it named a source snapshot nobody can fetch. It was
withdrawn and rebuilt from the commit below.

What changed for 3.12.3:

- The release commit carries the signed-build inputs, so a reader can rebuild the
  same tree: `app/src/main/assets/pa.dat` and `security/ResKey.java` are the packed,
  signature-bound pair (`ResKey.BOUND = true`), and `security/ExpectedSignature.java`
  holds the pinned certificate `ba2d1f0c…4b2c16`.
- `assembleRelease` refuses to build such an APK from anything else:
  `verifyReleaseSignatureGate` fails on a missing keystore, an empty pin, an unbound
  UI, or a keystore whose certificate is not the pinned one, and
  `verifyWebAssetsFresh` fails when `pa.dat` is older than `web_src/`.
- `tools/version_json.py --check` compares the tree, the served `version.json` and the
  versionCode inside the downloadable APK, so the release page cannot drift again.

Verification of the released file (fill in after the push, from the published commit):

| | |
| --- | --- |
| Commit | the commit this file was built from, present in this repository |
| APK | `PassAura-3.12.3.apk`, 7 852 608 bytes, versionCode 329, versionName 3.12.3 |
| Certificate SHA-256 | `BA:2D:1F:0C:A1:F4:50:FB:D5:25:57:80:20:BC:33:82:93:28:7F:54:EE:CF:5D:8C:7E:44:34:67:5D:4B:2C:16` |

A full `apksigcopier compare --unsigned` has **not** been run on 3.12.3 yet; only the
certificate, the versionCode and the packed UI were checked. Until that comparison is
run and passes, this document does not claim the published file is byte-identical to a
rebuild.
