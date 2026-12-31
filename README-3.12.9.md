# PassAura 3.12.9 — source of the published APK

Two copies of the files that changed in this release:

* `web_src/` — **exactly what built the published APK** (`versionCode 335`, sha256 `4bb78e3e2e22b0f2b12610a28bbabaa88940936327d0311925fae5055feac4c4`).
  The UI files are minified because the 3.12.8 development tree was lost; they were recovered
  byte-for-byte from the shipped 3.12.8 APK and then rebuilt into `pa.dat` for this release.
* `readable/` — the same files after `prettier` formatting only. No code was changed, renamed or
  rewritten: this is the form for reading and editing.

Everything else in this tree is unchanged from tag `v3.12.5`.
