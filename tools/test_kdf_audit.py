#!/usr/bin/env python3
"""Unit tests for tools/kdf_audit.py - what a vault records about key derivation.

    python3 tools/test_kdf_audit.py

The point of these tests: the site claims Argon2id, an APK scan claimed PBKDF2, and
both are claims. This file pins the audit to the shape the app actually writes, so a
vault that records PBKDF2, a missing parameter block, weak parameters or key material
in the auth record cannot pass as "Argon2id, as advertised".

The fixtures are built exactly like web_src/src/js/main.js writes the auth record
(the setupVault branch): {algoVersion, hkdfSalt, authSalt, iv, proof, kdf}.
"""
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kdf_audit  # noqa: E402


def auth_record(algo='argon2id-aes256gcm-v1', kdf=None, auth_salt=None, hkdf_salt=None, **extra):
    record = {
        'key': 'auth_record',
        'algoVersion': algo,
        'hkdfSalt': list(hkdf_salt if hkdf_salt is not None else range(32)),
        'authSalt': list(auth_salt if auth_salt is not None else range(16)),
        'iv': list(range(12)),
        'proof': {'iv': list(range(12)), 'data': list(range(48)), 'aad': 'PA|v3.13|auth'},
    }
    if kdf is not None:
        record['kdf'] = kdf
    record.update(extra)
    return record


def vault(*records):
    return {'vault': [], 'settings': list(records), 'security': [], 'audit': [], '_auditSeq': 1}


ARGON_64 = {'time': 3, 'mem': 65536, 'parallelism': 2, 'hashLen': 32, 'type': 2}
ARGON_256 = {'time': 3, 'mem': 262144, 'parallelism': 4, 'hashLen': 32, 'type': 2}
ARGON_FLOOR = {'time': 3, 'mem': 19456, 'parallelism': 2, 'hashLen': 32, 'type': 2}


class ArgonVaults(unittest.TestCase):

    def test_standard_parameters_pass(self):
        report = kdf_audit.audit(vault(auth_record(kdf=ARGON_64)))
        self.assertTrue(report.ok, report.render())
        self.assertIn('ARGON2ID', report.verdict)
        self.assertIn('65536 KiB', report.verdict)

    def test_high_end_parameters_pass(self):
        report = kdf_audit.audit(vault(auth_record(kdf=ARGON_256)))
        self.assertTrue(report.ok, report.render())
        self.assertIn('262144', ' '.join(report.facts))

    def test_the_stepped_down_floor_still_passes(self):
        report = kdf_audit.audit(vault(auth_record(kdf=ARGON_FLOOR)))
        self.assertTrue(report.ok, report.render())

    def test_the_report_states_the_algorithm_it_found(self):
        report = kdf_audit.audit(vault(auth_record(kdf=ARGON_64)))
        facts = '\n'.join(report.facts)
        self.assertIn('algorithm: Argon2id', facts)
        self.assertIn('iterations: 3', facts)
        self.assertIn('parallelism: 2', facts)
        self.assertIn('output: 32 bytes', facts)


class NotArgon(unittest.TestCase):

    def test_a_pbkdf2_vault_fails(self):
        record = auth_record(algo='pbkdf2-sha256-aes256gcm-v1',
                             kdf={'time': 250000, 'mem': 0, 'parallelism': 1, 'hashLen': 32, 'type': None})
        report = kdf_audit.audit(vault(record))
        self.assertFalse(report.ok)
        text = report.render()
        self.assertIn('not Argon2id', text)
        self.assertIn('algoVersion', text)

    def test_argon2d_or_argon2i_fails(self):
        for kind, name in ((0, 'Argon2d'), (1, 'Argon2i')):
            kdf = dict(ARGON_64)
            kdf['type'] = kind
            report = kdf_audit.audit(vault(auth_record(kdf=kdf)))
            self.assertFalse(report.ok, name)
            self.assertIn('not Argon2id', report.render())

    def test_missing_parameter_block_fails(self):
        report = kdf_audit.audit(vault(auth_record(kdf=None)))
        self.assertFalse(report.ok)
        self.assertEqual(report.verdict, 'PARAMETERS NOT RECORDED')
        self.assertIn('re-derives with whatever', report.render())

    def test_weak_memory_cost_fails(self):
        kdf = dict(ARGON_64)
        kdf['mem'] = 8192
        report = kdf_audit.audit(vault(auth_record(kdf=kdf)))
        self.assertFalse(report.ok)
        self.assertIn('below the 19456 KiB floor', report.render())

    def test_low_time_cost_fails(self):
        kdf = dict(ARGON_64)
        kdf['time'] = 1
        report = kdf_audit.audit(vault(auth_record(kdf=kdf)))
        self.assertFalse(report.ok)
        self.assertIn('time cost', report.render())

    def test_short_output_fails(self):
        kdf = dict(ARGON_64)
        kdf['hashLen'] = 16
        report = kdf_audit.audit(vault(auth_record(kdf=kdf)))
        self.assertFalse(report.ok)

    def test_short_salt_fails(self):
        report = kdf_audit.audit(vault(auth_record(kdf=ARGON_64, auth_salt=range(8))))
        self.assertFalse(report.ok)
        self.assertIn('auth salt', report.render())

    def test_missing_proof_fails(self):
        record = auth_record(kdf=ARGON_64)
        del record['proof']
        report = kdf_audit.audit(vault(record))
        self.assertFalse(report.ok)

    def test_key_material_in_the_auth_record_fails(self):
        record = auth_record(kdf=ARGON_64, encryptionKeyBackup=list(range(32)))
        report = kdf_audit.audit(vault(record))
        self.assertFalse(report.ok)
        self.assertIn('key material must never be written to disk', report.render())

    def test_a_container_without_an_auth_record_fails(self):
        report = kdf_audit.audit(vault())
        self.assertFalse(report.ok)
        self.assertEqual(report.verdict, 'NO KDF RECORD')

    def test_something_that_is_not_a_vault_fails(self):
        report = kdf_audit.audit({'accounts': []})
        self.assertFalse(report.ok)
        self.assertEqual(report.verdict, 'NOT A VAULT')


class TheSourceTree(unittest.TestCase):

    def test_the_vault_key_path_in_this_tree_is_argon2id(self):
        report = kdf_audit.self_check()
        self.assertTrue(report.ok, report.render())
        facts = '\n'.join(report.facts)
        self.assertIn('crypto-worker.js', facts)
        self.assertIn('argon2-bundled.min.js', facts)


class TheCommandLine(unittest.TestCase):

    def test_the_cli_exits_zero_for_argon2id_and_one_otherwise(self):
        import subprocess
        import tempfile
        here = os.path.dirname(os.path.abspath(__file__))
        script = os.path.join(here, 'kdf_audit.py')

        with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False, encoding='utf-8') as handle:
            json.dump(vault(auth_record(kdf=ARGON_64)), handle)
            good = handle.name
        with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False, encoding='utf-8') as handle:
            json.dump(vault(auth_record(kdf=None)), handle)
            bad = handle.name
        try:
            ok = subprocess.run([sys.executable, script, good], capture_output=True, text=True)
            self.assertEqual(ok.returncode, 0, ok.stdout + ok.stderr)
            self.assertIn('VERDICT: ARGON2ID', ok.stdout)
            not_ok = subprocess.run([sys.executable, script, bad], capture_output=True, text=True)
            self.assertEqual(not_ok.returncode, 1, not_ok.stdout + not_ok.stderr)
        finally:
            os.unlink(good)
            os.unlink(bad)


if __name__ == '__main__':
    unittest.main(verbosity=2)
