#!/usr/bin/env python3
"""Read the packed UI bundle (app/src/main/assets/pa.dat) without the app.

The bundle is the encrypted copy of web_src that the APK actually serves. A static
scanner that only looks at DEX/strings cannot see inside it, so this script answers
"what does the shipped APK really contain" - used on 1 Jan 2027 to check whether the
Argon2id library is in the build, after a scan of 3.12.8 reported "no trace of Argon2".

Usage: python3 tools/unpack_pa.py [--list] [--extract NAME] [--grep TEXT]
"""
import argparse, hashlib, os, re, struct, sys
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PACK = os.path.join(ROOT, 'app', 'src', 'main', 'assets', 'pa.dat')
KEYJAVA = os.path.join(ROOT, 'app', 'src', 'main', 'java', 'com', 'inthesea', 'passaura', 'security', 'ResKey.java')


def seed():
    src = open(KEYJAVA, encoding='utf-8').read()
    a = [int(v) for v in re.search(r'int\[\] A = \{([^}]*)\}', src).group(1).replace('\n', ' ').split(',') if v.strip()]
    b = [int(v) for v in re.search(r'int\[\] B = \{([^}]*)\}', src).group(1).replace('\n', ' ').split(',') if v.strip()]
    if len(a) != 32 or len(b) != 32:
        sys.exit('ResKey.java does not hold two 32-byte halves')
    return bytes(x ^ y for x, y in zip(a, b))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--list', action='store_true')
    ap.add_argument('--extract')
    ap.add_argument('--grep')
    args = ap.parse_args()

    raw = open(PACK, 'rb').read()
    if raw[:4] != b'PAD1':
        sys.exit('not a PA pack')
    bound = raw[4]
    inonce = raw[5:17]
    ilen = struct.unpack('>i', raw[17:21])[0]
    ict = raw[21:21 + ilen]
    blobs = raw[21 + ilen:]
    cert = b'' if bound == 0 else None
    if cert is None:
        sys.exit('this pack is bound to the release certificate: the seed alone cannot open it')
    key = hashlib.sha256(seed() + cert).digest()
    idx = AESGCM(key).decrypt(inonce, ict, b'PAD1-idx')

    entries, at = [], 0
    count = struct.unpack('>i', idx[:4])[0]
    at = 4
    for _ in range(count):
        n = struct.unpack('>H', idx[at:at + 2])[0]; at += 2
        path = idx[at:at + n].decode(); at += n
        off, ln = struct.unpack('>ii', idx[at:at + 8]); at += 8
        nonce = idx[at:at + 12]; at += 12
        entries.append((path, off, ln, nonce))

    if args.list or (not args.extract and not args.grep):
        print('%d files in the packed UI' % len(entries))
        for path, off, ln, _ in entries:
            print('  %-58s %7d bytes' % (path, ln))
        return

    if args.extract:
        for path, off, ln, nonce in entries:
            if path.endswith(args.extract):
                data = AESGCM(key).decrypt(nonce, blobs[off:off + ln], path.encode())
                sys.stdout.buffer.write(data)
                return
        sys.exit('not in the pack: ' + args.extract)

    if args.grep:
        needle = args.grep.encode()
        hits = 0
        for path, off, ln, nonce in entries:
            data = AESGCM(key).decrypt(nonce, blobs[off:off + ln], path.encode())
            if needle in data:
                hits += 1
                print('hit  %-58s (%d occurrences)' % (path, data.count(needle)))
        if not hits:
            print('no file in the packed UI contains %r' % args.grep)


if __name__ == '__main__':
    main()
