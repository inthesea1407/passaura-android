F-Droid MR template for PassAura (fdroiddata)
=============================================

Paste this as the merge request body when opening the fdroiddata MR. It follows
`.gitlab/merge_request_templates/Default.md` from fdroiddata master
(https://gitlab.com/fdroid/fdroiddata/-/raw/master/.gitlab/merge_request_templates/Default.md).
Title must be exactly: `New app: PassAura`

Do not add Summary/Description/Changelog to the metadata: the Fastlane folder
(`fastlane/metadata/android/en-US/`) carries them. Keep the metadata in
`fdroid rewritemeta` order, or the CI job `fdroid rewritemeta` fails.

---

## Abstract for new app inclusion

### Please introduce the functions and usage of your app in summary, and also attach some screenshots.

PassAura is an offline password manager for Android. The vault stays on the phone: every record is
encrypted on the device with AES-256-GCM, the key is derived from the master password with Argon2id,
and the derived keys are held in the Android Keystore. There is no cloud vault and no account to
create. It has autofill for apps and sites, a TOTP authenticator, encrypted backup and restore, CSV
import/export, device-to-device transfer, an on-device link checker, a cookie vault in an isolated
HTTPS browser, home-screen widgets for vault health and Quick Settings tiles.

Screenshots, icon, title, short and full description and changelogs are in the upstream repo at
`fastlane/metadata/android/en-US/`.

### Please elaborate why you wrote this app. Please highlight the unique functions it provides over other similar apps in F-Droid.

The vault never leaves the device and there is no cloud account. The link checker runs on-device from
a model committed in the repo, so it works offline, and the cookie browser keeps session cookies in
the encrypted vault instead of the system WebView. Free, Plus and Premium editions share the same
code; no ads, no analytics, no trackers.

## Checklist

### Policy

* [x] The app complies with the [inclusion policy](https://f-droid.org/docs/Inclusion_Policy). **We require the app the be actively maintained for at least 6 month in public.** If the exceptions apply here, please declare that.
  * The source repository has been public since 2026-12-10, so the six-month public-development period in Quality point 6 is not yet met. The app has been distributed on APKPure since November 2026 and releases are tagged.
* [x] The original app author has been notified (and does not oppose the inclusion). If you are not the author, please paste the link of the reply from the author.
  * The submitter is the author (In The Sea).
* [x] The upstream app source code repo contains the app metadata in a [Fastlane](https://gitlab.com/snippets/1895688) or [Triple-T](https://gitlab.com/snippets/1901490) folder structure. The summary and description must be included and images, icon, and changelog should also be provided for better user experience. The `en-US` locale must be included.
  * `fastlane/metadata/android/en-US/`: title, short_description, full_description, icon, six phone screenshots, changelogs.

### Docs

* [x] Please read [the guide](https://gitlab.com/fdroid/fdroiddata/-/blob/master/CONTRIBUTING.md) first if this is your first contribution.
* [x] Please make sure your metadata follows the best practice in [our templates](https://gitlab.com/fdroid/fdroiddata/tree/master/templates).
* [x] Please read the [Build Metadata Reference](https://f-droid.org/docs/Build_Metadata_Reference/) and make sure your metadata is valid.
* [x] Please read the [Quick Start Guide](https://f-droid.org/en/docs/Submitting_to_F-Droid_Quick_Start_Guide/).

### Merge Request Setup

* [x] The title of this merge request should follow "New app: app name" format.
* [x] Please make sure your fdroiddata fork is public and your branch is not protected. See <https://docs.gitlab.com/user/project/repository/branches/protected/>.
* [x] Please read [our Git guide](https://gitlab.com/fdroid/wiki/-/wikis/Tips-for-fdroiddata-contributors/Git-Usage) if you don't know how to rebase your branch. Don't rebase your branch if there is no conflict.
* [x] All related [fdroiddata](https://gitlab.com/fdroid/fdroiddata/issues) and [RFP issues](https://gitlab.com/fdroid/rfp/issues) have been referenced in this merge request
* [x] Please only submit one app in one MR.

### Metadata

* [x] Metadata must be put in `metadata/<applicationId>.yml`.
* [x] Metadata must be a valid YAML file.
* [x] Metadata must use LF as line ending.
* [x] Don't add summary/description/changelog/images or anything that should be provided in upstream repo. Please check the Changes tab to make sure there is no other unrelated files added in the MR.
* [x] Releases are tagged and auto update is enabled unless there is a special reason. (`AutoUpdateMode: Version`, `UpdateCheckMode: Tags`, releases tagged `vX.Y.Z`)
* [x] There is an issue tracker and contact info of the author so that we can report bugs and contact the author.
* [x] An AuthorName must be added. It doesn't need to be the real name.
* [x] External repos are added as git submodules instead of srclibs. (No external repos are used.)
* [ ] Enable [Reproducible Builds](https://f-droid.org/docs/Reproducible_Builds). We'll use your signature for improved security/reliability, also allowing users to switch between different channels. Do note that if you don't enable reproducible build then the apk will be signed with our key so you can't enable it later. If you can't enable this, please add the reasons here.
  * Not enabled yet: we would like the build verified once first, then we will add `Binaries:` and `AllowedAPKSigningKeys:` (the release APK and its certificate fingerprint are published, and the APK served from our site is byte-identical to the GitHub release asset).
* [x] Setup abi split if the APK is large and the splitted ones can be much smaller. (Single universal APK, 8.1 MB.)
* [x] Only the latest versions should be kept in the metadata before it's merged. If you update the metadata, please replace the old versions with the new ones.
* [x] Don't add any disabled versions in the metadata.
* [x] The `commit` field should be the full hash. Please don't use tag or branch in commit.
* [x] Choose exact categories from the [list](https://gitlab.com/fdroid/fdroiddata/-/blob/master/config/categories.yml). **Please avoid those wide categories if possible.** They'll be removed in the future.
  * `Password & 2FA` and `Security` (both exist in `config/categories.yml`).

### Pipeline

* [x] All pipelines should pass.
* [x] All warnings and errors in the Reports tab should be fixed or explained.
  * Scanner: `app/src/main/assets/web/models/url-scanner/weights.bin` is an asset (on-device link-checker model), generated by `tools/export_url_model.py` from `tools/model-source/model.onnx` in the repo, committed so the build needs no network. Covered by `scanignore` and explained in `MaintainerNotes`.
* [x] F-Droid CI runners are under GitLab's FOSS program, so there's no need for you to pay for any CI time.

---------------------

Closes rfp#5108

/label ~"New App"
