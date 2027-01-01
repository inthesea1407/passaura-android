#!/usr/bin/env python3
"""What key derivation does this PassAura vault actually use?

The site says the master password goes through Argon2id. A scan of the 3.12.8 APK on
1 Jan 2027 reported PBKDF2WithHmacSHA256 and "no trace of Argon2", which is a claim
about the same thing, so this tool answers it from evidence instead of from either
side: it reads the parameters a vault itself records and prints them.

Where the parameters live: the vault container keeps a settings record
`auth_record`, written when the vault is created (web_src/src/js/main.js, the
`setupVault` branch) as

    {algoVersion, hkdfSalt, authSalt, iv, proof, kdf}

`kdf` is the Argon2 parameter block the app used: {time, mem, parallelism, hashLen,
type} with type 2 = Argon2id. `algoVersion` is the format tag, currently
"argon2id-aes256gcm-v1".

Usage:
    python3 tools/kdf_audit.py path/to/vault.json          # a decrypted container
    python3 tools/kdf_audit.py --self-check                # the source tree's claim

Exit code 0 only when the vault records Argon2id with sane parameters, the salts and
proof are intact, and no raw key material was written into the record.

A note on what this can and cannot prove: it reads what the app wrote. To catch a
build that writes something else, run it on a container that build produced. The
`--self-check` mode reads the repository's own JavaScript, so a swap of the vault KDF
in the source fails here too.
"""
import argparse
import json
import os
import re
import sys

EXPECTED_ALGO = "argon2id-aes256gcm-v1"
ARGON_TYPES = {0: 'Argon2d', 1: 'Argon2i', 2: 'Argon2id'}
ARGON_ID = 2
# The app starts at 64 MiB (262144 KiB on a high-end device) and steps down to 19456 KiB
# if a derivation takes longer than 1.5 s (web_src/src/js/crypto.js, setupVault).
MIN_MEM_KIB = 19456
MIN_TIME = 3
HASH_LEN = 32
AUTH_SALT_BYTES = 16
HKDF_SALT_BYTES = 32
PROOF_TAG_BYTES = 16

KEY_MATERIAL_NAMES = ('encryptionKeyBackup', 'macKeyBackup', 'encryptionKey', 'macKey', 'rawKey', 'masterKey')

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Report:
    def __init__(self):
        self.verdict = 'UNKNOWN'
        self.facts = []
        self.problems = []
        self.warnings = []

    def fact(self, text):
        self.facts.append(text)

    def problem(self, text):
        self.problems.append(text)

    def warn(self, text):
        self.warnings.append(text)

    @property
    def ok(self):
        return not self.problems

    def render(self):
        out = ['PassAura key-derivation audit', '']
        for f in self.facts:
            out.append('  ' + f)
        if self.warnings:
            out.append('')
            for w in self.warnings:
                out.append('  warning: ' + w)
        if self.problems:
            out.append('')
            for p in self.problems:
                out.append('  PROBLEM: ' + p)
        out.append('')
        out.append('VERDICT: ' + self.verdict)
        return '\n'.join(out)


def _as_bytes(value):
    """The app writes byte arrays as lists of ints; tolerate base64 strings too."""
    if isinstance(value, list):
        return bytes(int(v) & 0xff for v in value)
    if isinstance(value, str):
        import base64
        try:
            return base64.b64decode(value)
        except Exception:
            return b''
    return b''


def find_auth_record(container):
    settings = container.get('settings') if isinstance(container, dict) else None
    if not isinstance(settings, list):
        return None
    for record in settings:
        if isinstance(record, dict) and record.get('key') == 'auth_record':
            return record
    return None


def audit(container):
    report = Report()
    if not isinstance(container, dict) or not isinstance(container.get('settings'), list):
        report.problem('not a PassAura vault container (expected a JSON object with a settings list)')
        report.verdict = 'NOT A VAULT'
        return report

    record = find_auth_record(container)
    if record is None:
        report.problem('no auth_record in settings: this container has no key-derivation record')
        report.verdict = 'NO KDF RECORD'
        return report

    algo = record.get('algoVersion')
    report.fact('algoVersion: %s' % (algo or '(missing)'))
    if algo != EXPECTED_ALGO:
        report.problem('algoVersion is %r, not %r' % (algo, EXPECTED_ALGO))

    kdf = record.get('kdf')
    if not isinstance(kdf, dict):
        report.problem('no kdf block in the auth record: the vault re-derives with whatever '
                       'the current device reports, so another device can fail to open it')
        report.verdict = 'PARAMETERS NOT RECORDED'
        return report

    kind = kdf.get('type')
    name = ARGON_TYPES.get(kind if isinstance(kind, int) else -1)
    mem = kdf.get('mem')
    time = kdf.get('time')
    parallelism = kdf.get('parallelism')
    hash_len = kdf.get('hashLen')
    report.fact('algorithm: %s' % (name or 'unknown (type=%r)' % (kind,)))
    report.fact('memory: %s KiB' % (mem,))
    report.fact('iterations: %s' % (time,))
    report.fact('parallelism: %s' % (parallelism,))
    report.fact('output: %s bytes' % (hash_len,))

    if kind != ARGON_ID:
        report.problem('the recorded KDF is %s, not Argon2id' % (name or 'type=%r' % (kind,)))
    if not isinstance(mem, int) or mem < MIN_MEM_KIB:
        report.problem('memory cost %r KiB is below the %d KiB floor the app allows' % (mem, MIN_MEM_KIB))
    if not isinstance(time, int) or time < MIN_TIME:
        report.problem('time cost %r is below %d' % (time, MIN_TIME))
    if not isinstance(parallelism, int) or parallelism < 1:
        report.problem('parallelism %r is not a valid lane count' % (parallelism,))
    if hash_len != HASH_LEN:
        report.problem('output length %r is not %d bytes' % (hash_len, HASH_LEN))

    auth_salt = _as_bytes(record.get('authSalt'))
    hkdf_salt = _as_bytes(record.get('hkdfSalt'))
    report.fact('auth salt: %d bytes' % len(auth_salt))
    report.fact('hkdf salt: %d bytes' % len(hkdf_salt))
    if len(auth_salt) != AUTH_SALT_BYTES:
        report.problem('auth salt is %d bytes, expected %d' % (len(auth_salt), AUTH_SALT_BYTES))
    if len(hkdf_salt) != HKDF_SALT_BYTES:
        report.problem('hkdf salt is %d bytes, expected %d' % (len(hkdf_salt), HKDF_SALT_BYTES))

    proof = record.get('proof')
    if not isinstance(proof, dict):
        report.problem('no password proof in the auth record')
    else:
        data = _as_bytes(proof.get('data'))
        iv = _as_bytes(proof.get('iv'))
        report.fact('proof: %d bytes ciphertext, %d byte iv' % (len(data), len(iv)))
        if len(data) < PROOF_TAG_BYTES:
            report.problem('proof ciphertext is shorter than a GCM tag')
        if len(iv) != 12:
            report.problem('proof iv is %d bytes, expected 12' % len(iv))

    for name_key in KEY_MATERIAL_NAMES:
        if name_key in record:
            report.problem('the auth record holds %r: key material must never be written to disk' % name_key)

    if report.ok:
        report.verdict = 'ARGON2ID - the vault records Argon2id with %d KiB, t=%d, p=%d' % (mem, time, parallelism)
    else:
        report.verdict = 'NOT CONFIRMED'
    return report


# ---------------------------------------------------------------- source self-check

VAULT_KDF_SOURCES = ('web_src/src/js/crypto.js', 'web_src/src/js/crypto-worker.js')


def self_check(root=ROOT):
    """The claim has to hold in the code that derives the key, not only in a document."""
    report = Report()
    for rel in VAULT_KDF_SOURCES:
        path = os.path.join(root, rel)
        if not os.path.exists(path):
            report.problem('%s is missing' % rel)
            continue
        with open(path, encoding='utf-8') as handle:
            text = handle.read()
        argon = len(re.findall(r'ArgonType\.Argon2id|Argon2id', text))
        pbkdf = len(re.findall(r'PBKDF2', text))
        report.fact('%s: %d Argon2id reference(s), %d PBKDF2 reference(s)' % (rel, argon, pbkdf))
        if argon == 0:
            report.problem('%s does not use Argon2id' % rel)
        if pbkdf:
            report.problem('%s mentions PBKDF2: the vault key path must not use it' % rel)

    worker = os.path.join(root, 'web_src/src/js/crypto-worker.js')
    library = os.path.join(root, 'web_src/src/libs/argon2-bundled.min.js')
    if not os.path.exists(library):
        report.problem('the Argon2 library web_src/src/libs/argon2-bundled.min.js is missing')
    elif os.path.exists(worker):
        with open(worker, encoding='utf-8') as handle:
            wtext = handle.read()
        if 'argon2-bundled' not in wtext:
            report.problem('crypto-worker.js does not load the bundled Argon2 library')
        else:
            report.fact('crypto-worker.js loads %s (%d bytes)' % ('argon2-bundled.min.js', os.path.getsize(library)))
            with open(library, 'rb') as handle:
                blob = handle.read()
            if b'WebAssembly' not in blob:
                report.warn('the Argon2 library has no WebAssembly path: the site says it runs in WebAssembly')

    if report.ok:
        report.verdict = 'ARGON2ID - the vault key path in the source is Argon2id'
    else:
        report.verdict = 'NOT CONFIRMED'
    return report


def main():
    ap = argparse.ArgumentParser(description='Report the key derivation a PassAura vault records.')
    ap.add_argument('vault', nargs='?', help='decrypted vault container (JSON)')
    ap.add_argument('--self-check', action='store_true', help='check the source tree instead of a vault')
    args = ap.parse_args()

    if args.self_check:
        report = self_check()
    elif args.vault:
        with open(args.vault, encoding='utf-8') as handle:
            report = audit(json.load(handle))
    else:
        ap.error('give a vault file or --self-check')

    print(report.render())
    return 0 if report.ok else 1


if __name__ == '__main__':
    sys.exit(main())
