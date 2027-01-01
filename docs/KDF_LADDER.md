# Unlocking a vault whose Argon2 parameters were never recorded

A vault created before 3.13 stores no `kdf` in its auth record, so the app has to find the parameters
the key was derived with. Getting that wrong is not a security bug but a data-loss bug: the user is
told "wrong password" while the vault is intact.

3.12.11 already tried a list - but every entry used `parallelism: 1`, plus one guess taken from the
current device's RAM. So a vault made on a phone with 8 GB of RAM (256 MiB, p=4) and restored onto a
smaller phone never opened, and a vault made on a small phone (64 MiB, p=2) failed in the other
direction (review finding H2).

## The list (`web_src/src/js/kdf-ladder.js`)

Every parameter set this app has ever written for a new vault, in likelihood order: the 3.12 baseline
(64 MiB / p=1), the small-device adaptive set (64 MiB / p=2 and the 19 MiB / p=2 floor), the
reduce-memory-until-fast steps (49/36/27/20/19 MiB, p=1), and the large-device adaptive set
(256 MiB / p=4).

Rules:
- a **recorded** `kdf` is authoritative and is the only candidate - no silent fallback, so a tampered
  record cannot unlock with weaker parameters;
- without one, the whole list is tried and the set that matched is written back to the auth record, so
  the next unlock costs one derivation instead of several;
- it is a closed list, not a search: an unknown set is rejected.

## Tests

`node web_src/test/kdf-ladder.mjs` - 26 checks. It loads the real `crypto.js` in a vm, replaces only
`sendToWorker` (deterministic stand-in for Argon2id, real HKDF), and proves that a legacy vault opens
for each historical set, that the match is recorded, that a wrong password still fails, that an unknown
set is rejected, and that a mismatched recorded `kdf` does not fall back to the list.
