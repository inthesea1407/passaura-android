# Pre-release checklist (PassAura)

No APK is published unless every line below passes. Each line is a command or a gate, not a memory of what was done.
One failing line = no release.

## 1. Tests are green
```sh
node web_src/test/clear-all.mjs         # "delete all data" leaves no file behind (fails on 3.12.3: try --ref v3.12.3)
sh tools/test_erase_all.sh              # the erase path on a plain JVM, with a negative control
node web_src/test/license.mjs          # activation: Plus needs a code, migration, request shape
node web_src/test/header.mjs           # vault header
node web_src/test/kdbx.mjs             # .kdbx import/export
node web_src/test/vectors.mjs          # crypto vectors
```

**Any change to `StorageFiles`, `eraseAll()` or the `deleteVault()` / `eraseAllData()` path also has to pass
the instrumentation test on a real emulator**, because the JVM tests cannot prove what a device's folders
really hold:

```
.github/workflows/erase-all-data-test.yml   # connectedDebugAndroidTest on an API 30 emulator, ubuntu-latest
```
It runs on every push that touches `app/src/androidTest/**` or that workflow, and can be started by hand
(`workflow_dispatch`). A green run means the wipe left nothing but `license.state` and the non-user files,
and that the cache folder survived empty. Do not merge a change to the erase path on a red run; the job
fails when any assertion fails, so a green job with `Finished 3 tests` is the proof.

## 2. The packed UI is rebuilt from web_src
```sh
python3 tools/build_web.py             # after ANY change in web_src/, otherwise the APK ships the old UI
```
`app/src/main/assets/pa.dat` and `security/ResKey.java` must be part of the same commit as the source change.
`assembleRelease` runs `verifyWebAssetsFresh` and fails when `pa.dat` is older than any file in `web_src/`, so a forgotten
`build_web.py` cannot ship the old UI.

## 3. The signature is real
```sh
sh tools/bind_cert.sh <keystore> <alias> <storepass>   # pins the certificate + binds the packed UI to it
./gradlew assembleRelease
```
`assembleRelease` runs `verifyReleaseSignatureGate` and **fails** when:
- `keystore.properties` is missing (no release key on this machine),
- `ExpectedSignature.SHA256` is empty or not 64 hex characters,
- `ResKey.BOUND` is `false`,
- the keystore's certificate is not the one `ExpectedSignature` pins.

`-PallowUnsigned=true` skips the gate and exists only for `tools/verify_apk.sh` (source comparison, no key). A build made
with it must never be published.

The release certificate must be the same one every published build uses. Its SHA-256 is in `ExpectedSignature.java`;
signing with any other key stops the app on every phone that already has PassAura (`SecurityPolicy` -> `signature_mismatch`).

## 4. version.json matches what is published
```sh
python3 tools/version_json.py --out version.json       # generate it from app/build.gradle, never by hand
python3 tools/version_json.py --check                  # tree <-> live version.json <-> the APK behind downloadUrl
```
`--check` exits non-zero when the tree, the served `version.json` and the downloadable APK are not the same version.
Publish the APK first, then `version.json`, then run `--check` and expect `ok`.

The same check also proves the APK's provenance (`apk-revision-public`): it reads the git revision inside
`META-INF/version-control-info.textproto` and asks GitHub for that commit. An APK whose revision is missing or is not a
published commit in `inthesea1407/passaura-android` fails, so a binary can never again claim a source nobody can fetch.

Build the release APK from a **real clone** of the published commit, not from a git worktree: inside a worktree the
Android build plugin cannot read the repository and writes `generate_error_reason: NO_VALID_GIT_FOUND` instead of the
revision, which this gate then rejects.

## 5. Licence keys are tagged
Every key is created with an edition tag (`[ed:plus]` or `[ed:premium]`) and `max_devices = 1`:
- Plus yearly: `expires_at` = creation + 12 months, `offline_grace_days` 3-7,
- Plus lifetime: `expires_at = NULL`, `offline_grace_days = 0`,
- Premium: same durations as Plus.

An untagged key is read by the app as Premium (older keys predate the tag), so an untagged key must be refused at
creation time - otherwise a Plus purchase silently unlocks Premium.

## 6. Release notes are written
`web_src/updates.json` gets an entry for the version, and the release text says what changed in plain words.
`python3 tools/version_json.py --check` fails when `updates.json` has no entry for the version being published (or an
entry with an empty `changes` list), so this one is checked too.
