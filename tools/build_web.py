#!/usr/bin/env python3
"""
PassAura web build: minify -> encrypt -> install into the Android assets.

    web_src/                      readable sources (edit ONLY here)
        |  1) esbuild minify JS/CSS, drop source maps
        |  2) AES-256-GCM pack of every UI file  ->  app/src/main/assets/pa.dat
        v  3) writes app/src/main/java/com/inthesea/passaura/security/ResKey.java (fresh random seed each run)
    app/src/main/assets/web/      what the APK contains (models/ and vendor/ stay plain: they are public files)

Usage:
    python3 tools/build_web.py                 # production: assets/web keeps ONLY models/ and vendor/
    python3 tools/build_web.py --keep-plain    # also leave the minified plain files (safe first test on a device)
    python3 tools/build_web.py --no-minify     # skip esbuild
    python3 tools/build_web.py --bind-cert <SHA256 hex of your signing cert>
                                               # decryption then also needs the real app signature:
                                               # a repackaged / re-signed APK cannot open its own UI files
Requires:  pip install cryptography      (and node + esbuild for minify: npm i esbuild)
Run it again after EVERY change in web_src/, then rebuild the APK.
"""
import argparse, hashlib, os, shutil, struct, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'web_src')
ASSETS = os.path.join(ROOT, 'app', 'src', 'main', 'assets')
WEB = os.path.join(ASSETS, 'web')
KEYJAVA = os.path.join(ROOT, 'app', 'src', 'main', 'java', 'com', 'inthesea', 'passaura', 'security', 'ResKey.java')
PLAIN_DIRS = ('models', 'vendor')       # public files, never encrypted

MINIFY_JS = r"""
const fs=require('fs'),path=require('path');
const esbuild=require(process.argv[2]);const root=process.argv[3];let a=0,b=0;
(function walk(d){for(const n of fs.readdirSync(d)){const p=path.join(d,n);
 if(fs.statSync(p).isDirectory()){walk(p);continue;}
 if(n.endsWith('.js')){const s=fs.readFileSync(p,'utf8');const o=esbuild.transformSync(s,{loader:'js',minify:true,target:'es2018',legalComments:'none',charset:'utf8'});fs.writeFileSync(p,o.code);a+=s.length;b+=o.code.length;}
 else if(n.endsWith('.css')){const s=fs.readFileSync(p,'utf8');const o=esbuild.transformSync(s,{loader:'css',minify:true,legalComments:'none',charset:'utf8'});
  // esbuild collapses top/right/bottom/left back into inset:, and inset: only exists from
  // Chromium 87 - on the WebView 83 the app must still run on, the offsets would be dropped
  // and the full-screen overlays would lose their box. Re-expand single-value insets here.
  o.code=o.code.replace(/(^|[;{])\s*inset:([^;}]+)/g,function(_,pre,v){v=v.trim();return pre+'top:'+v+';right:'+v+';bottom:'+v+';left:'+v+';inset:'+v;});
  fs.writeFileSync(p,o.code);a+=s.length;b+=o.code.length;}
}})(root);
console.log('minified',a,'->',b,'bytes');
"""

def find_esbuild(explicit):
    cands = [explicit, os.environ.get('ESBUILD_PATH'),
             os.path.join(ROOT, 'node_modules', 'esbuild'), os.path.join(ROOT, 'tools', 'node_modules', 'esbuild'),
             '/home/claude/.npm-global/lib/node_modules/tsx/node_modules/esbuild']
    try:
        g = subprocess.run(['npm', 'root', '-g'], capture_output=True, text=True).stdout.strip()
        if g: cands.append(os.path.join(g, 'esbuild'))
    except Exception:
        pass
    for c in cands:
        if c and os.path.isdir(c): return c
    return None

def main():
    # animated scenes (web_src/motion/*.json -> pa-motion-data.js) are regenerated on every build
    try:
        import runpy, os as _os
        runpy.run_path(_os.path.join(_os.path.dirname(_os.path.abspath(__file__)), 'build_motion.py'), run_name='__main__')
    except Exception as e:
        print('WARNING: motion build skipped:', e)
    ap = argparse.ArgumentParser()
    ap.add_argument('--keep-plain', action='store_true')
    ap.add_argument('--no-minify', action='store_true')
    ap.add_argument('--bind-cert', default='')
    ap.add_argument('--esbuild', default='')
    a = ap.parse_args()
    try:
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    except ImportError:
        sys.exit('missing dependency: pip install cryptography')
    if not os.path.isdir(SRC): sys.exit('web_src/ not found')

    stage = tempfile.mkdtemp(prefix='pa_stage_')
    shutil.copytree(SRC, os.path.join(stage, 'w'))
    stage = os.path.join(stage, 'w')
    for d in PLAIN_DIRS:
        shutil.rmtree(os.path.join(stage, d), ignore_errors=True)
    for dp, _, fs in os.walk(stage):
        for f in fs:
            if f.endswith('.map'): os.remove(os.path.join(dp, f))

    # 1) minify
    if not a.no_minify:
        es = find_esbuild(a.esbuild)
        if es and shutil.which('node'):
            sc = os.path.join(tempfile.mkdtemp(), 'min.js'); open(sc, 'w').write(MINIFY_JS)
            r = subprocess.run(['node', sc, es, stage], capture_output=True, text=True)
            print(r.stdout.strip() or r.stderr.strip())
            if r.returncode: sys.exit('minify failed')
        else:
            print('WARNING: esbuild/node not found, skipping minify (npm i esbuild)')

    # 2) pack
    cert = bytes.fromhex(a.bind_cert) if a.bind_cert else b''
    if a.bind_cert and len(cert) != 32: sys.exit('--bind-cert must be a 64-hex-char SHA-256')
    seed = os.urandom(32)
    key = hashlib.sha256(seed + cert).digest()
    gcm = AESGCM(key)
    entries, blobs, off = [], bytearray(), 0
    files = []
    for dp, _, fs in os.walk(stage):
        for f in fs:
            full = os.path.join(dp, f)
            files.append(('web/' + os.path.relpath(full, stage).replace(os.sep, '/'), full))
    for path, full in sorted(files):
        assert all(ord(ch) < 128 for ch in path), 'ASCII paths only: ' + path
        nonce = os.urandom(12)
        ct = gcm.encrypt(nonce, open(full, 'rb').read(), path.encode())
        entries.append((path, off, len(ct), nonce)); blobs += ct; off += len(ct)
    idx = struct.pack('>i', len(entries))
    for path, o, l, n in entries:
        pb = path.encode()
        idx += struct.pack('>H', len(pb)) + pb + struct.pack('>ii', o, l) + n
    inonce = os.urandom(12)
    ict = gcm.encrypt(inonce, idx, b'PAD1-idx')
    pack = b'PAD1' + bytes([1 if cert else 0]) + inonce + struct.pack('>i', len(ict)) + ict + bytes(blobs)
    open(os.path.join(ASSETS, 'pa.dat'), 'wb').write(pack)

    # 3) ResKey.java (seed split in two XOR halves so it is not one visible constant)
    m = os.urandom(32)
    x = bytes(s ^ k for s, k in zip(seed, m))
    arr = lambda b: ', '.join(str(v) for v in b)
    open(KEYJAVA, 'w').write(f'''package com.inthesea.passaura.security;

/** GENERATED by tools/build_web.py - do not edit, do not commit a stale copy (it must match assets/pa.dat). */
final class ResKey {{
    private ResKey() {{ }}
    static final boolean BOUND = {'true' if cert else 'false'};
    private static final int[] A = {{ {arr(m)} }};
    private static final int[] B = {{ {arr(x)} }};
    static byte[] seed() {{
        byte[] s = new byte[32];
        for (int i = 0; i < 32; i++) s[i] = (byte) (A[i] ^ B[i]);
        return s;
    }}
}}
''')

    # 4) install into assets/web
    for name in os.listdir(WEB):
        if name in PLAIN_DIRS: continue
        p = os.path.join(WEB, name)
        shutil.rmtree(p) if os.path.isdir(p) else os.remove(p)
    if a.keep_plain:
        for name in os.listdir(stage):
            s, d = os.path.join(stage, name), os.path.join(WEB, name)
            shutil.copytree(s, d) if os.path.isdir(s) else shutil.copy2(s, d)
    print(f'packed {len(entries)} files -> pa.dat ({len(pack)//1024} KB)  bound_to_signature={bool(cert)}  keep_plain={a.keep_plain}')
    shutil.rmtree(os.path.dirname(stage), ignore_errors=True)

if __name__ == '__main__':
    main()
