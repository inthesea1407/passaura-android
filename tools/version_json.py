#!/usr/bin/env python3
"""
version.json - generated from the version, never typed by hand.

The site serves /version.json; the app reads it for update announcements, and it must describe the APK that is
actually downloadable. In 3.12.1 -> 3.12.2 it drifted: version.json still said 3.12.1 while 3.12.2 was published.
This tool removes the hand-written copy and adds the check that catches that drift.

    python3 tools/version_json.py --print                 # canonical version.json for this tree (stdout)
    python3 tools/version_json.py --out version.json      # write it (what the site deploy publishes)
    python3 tools/version_json.py --check                 # compare tree <-> live version.json <-> published APK
    python3 tools/version_json.py --check --apk /path.apk # ... with a local APK instead of downloading it

--check exits 1 on any mismatch, so a release step can depend on it:
  * app/build.gradle versionCode/versionName
  * the live version.json (https://passaura.vercel.app/version.json by default)
  * the versionCode inside the APK served at version.json's downloadUrl (read with aapt2)

Where the APK versionCode comes from: build-tools' aapt2 (`aapt2 dump badging <apk>`). Set ANDROID_SDK_ROOT or pass
--aapt2. Without it the check fails loudly instead of guessing.
"""
import argparse
import glob
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GRADLE = os.path.join(ROOT, 'app', 'build.gradle')
DEFAULT_SITE = 'https://passaura.vercel.app'
DEFAULT_REPO = 'inthesea1407/passaura-android'


def tree_version():
    """(versionCode, versionName) from app/build.gradle - the one place the version is written."""
    text = open(GRADLE, encoding='utf-8').read()
    code = re.search(r'versionCode\s+(\d+)', text)
    name = re.search(r"versionName\s+'([^']+)'", text)
    if not code or not name:
        sys.exit('could not read versionCode/versionName from app/build.gradle')
    return int(code.group(1)), name.group(1)


def build_version_json(site=DEFAULT_SITE, status='available'):
    code, name = tree_version()
    return {
        'versionCode': code,
        'versionName': name,
        'downloadUrl': site.rstrip('/') + '/download',
        'status': status,
        'message': 'الإصدار %s متاح للتنزيل.' % name,
    }


def find_aapt2(explicit):
    for c in [explicit, os.environ.get('AAPT2')]:
        if c and os.path.exists(c):
            return c
    roots = [os.environ.get('ANDROID_SDK_ROOT'), os.environ.get('ANDROID_HOME'),
             os.path.expanduser('~/Android/Sdk'), '/opt/android-sdk', '/usr/lib/android-sdk']
    for root in [r for r in roots if r]:
        for c in sorted(glob.glob(os.path.join(root, 'build-tools', '*', 'aapt2')), reverse=True):
            if os.path.exists(c):
                return c
    return None


def apk_version(apk, aapt2):
    if not aapt2:
        sys.exit('aapt2 not found (set ANDROID_SDK_ROOT or pass --aapt2): cannot read the version inside the APK')
    out = subprocess.run([aapt2, 'dump', 'badging', apk], capture_output=True, text=True)
    if out.returncode != 0:
        sys.exit('aapt2 could not read %s: %s' % (apk, out.stderr.strip()[:300]))
    m = re.search(r"versionCode='(\d+)'", out.stdout)
    n = re.search(r"versionName='([^']+)'", out.stdout)
    if not m:
        sys.exit('no versionCode in %s' % apk)
    return int(m.group(1)), (n.group(1) if n else '')


def apk_revision(apk):
    """The git revision AGP wrote into META-INF/version-control-info.textproto, or '' when there is none."""
    import zipfile
    with zipfile.ZipFile(apk) as z:
        try:
            text = z.read('META-INF/version-control-info.textproto').decode('utf-8', 'replace')
        except KeyError:
            return ''
    m = re.search(r'revision:\s*"([0-9a-f]{40})"', text)
    return m.group(1) if m else ''


def revision_is_public(revision, repo):
    """True when GitHub answers 200 for that commit - i.e. anyone can fetch the source the APK claims to be built from."""
    url = 'https://api.github.com/repos/%s/commits/%s' % (repo, revision)
    req = urllib.request.Request(url, headers={'User-Agent': 'PassAura-release-check', 'Accept': 'application/vnd.github+json'})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status == 200, 'HTTP %d' % r.status
    except urllib.error.HTTPError as e:
        return False, 'HTTP %d' % e.code
    except Exception as e:
        return False, str(e)


def fetch_json(url):
    with urllib.request.urlopen(url, timeout=30) as r:
        return json.loads(r.read().decode('utf-8'))


def download(url, dest):
    # Some links (the bot worker's /dl/android) sit behind a bot filter that answers urllib's default
    # User-Agent with 403; ask the way a browser does.
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (PassAura version check)'})
    with urllib.request.urlopen(req, timeout=120) as r, open(dest, 'wb') as f:
        f.write(r.read())
    return dest


def check(site, apk_path, aapt2, repo=DEFAULT_REPO):
    code, name = tree_version()
    problems = []
    print('tree      : versionCode %d  versionName %s' % (code, name))

    # release notes: web_src/updates.json must have an entry for this exact version
    try:
        rels = json.load(open(os.path.join(ROOT, 'web_src', 'updates.json'), encoding='utf-8')).get('releases', [])
        if not any(str(r.get('version')) == name for r in rels):
            problems.append('web_src/updates.json has no release entry for %s' % name)
        elif not [r for r in rels if str(r.get('version')) == name][0].get('changes'):
            problems.append('the updates.json entry for %s has no changes listed' % name)
    except Exception as e:
        problems.append('could not read web_src/updates.json: %s' % e)

    live_url = site.rstrip('/') + '/version.json'
    try:
        live = fetch_json(live_url)
    except Exception as e:
        sys.exit('could not read %s: %s' % (live_url, e))
    print('live      : versionCode %s  versionName %s  (%s)' % (live.get('versionCode'), live.get('versionName'), live_url))
    if int(live.get('versionCode') or 0) != code:
        problems.append('version.json says versionCode %s, this tree builds %d' % (live.get('versionCode'), code))
    if str(live.get('versionName') or '') != name:
        problems.append('version.json says versionName %s, this tree builds %s' % (live.get('versionName'), name))

    # The APK that is actually downloadable has to be the same version as version.json.
    url = live.get('downloadUrl') or ''
    if not apk_path:
        if not url:
            problems.append('version.json has no downloadUrl, so the published APK cannot be checked')
        else:
            page = fetch_json(live_url) and url
            # downloadUrl points at the download page; take the APK link from it
            html = urllib.request.urlopen(page, timeout=30).read().decode('utf-8', 'replace')
            m = re.search(r'href="([^"]*PassAura-[0-9.]+\.apk)"', html)
            if not m:
                # The download button may hand the download to the bot worker (…/dl/android), which 302s to the
                # APK; follow it like a browser does instead of calling the page broken.
                m = re.search(r'href="(https?://[^"]*/dl/[^"]*)"', html)
            if not m:
                problems.append('no APK link found on %s' % page)
            else:
                apk_url = m.group(1)
                if apk_url.startswith('/'):
                    apk_url = site.rstrip('/') + apk_url
                apk_path = download(apk_url, '/tmp/version-check.apk')
                print('apk       : %s' % apk_url)
    if apk_path:
        acode, aname = apk_version(apk_path, aapt2)
        print('apk file  : versionCode %d  versionName %s  (%s)' % (acode, aname, apk_path))
        if acode != int(live.get('versionCode') or 0):
            problems.append('the published APK is versionCode %d but version.json says %s' % (acode, live.get('versionCode')))
        if acode != code:
            problems.append('the published APK is versionCode %d but this tree builds %d' % (acode, code))
        rev = apk_revision(apk_path)
        if not rev:
            problems.append('the APK records no git revision (META-INF/version-control-info.textproto), so nobody can '
                            'fetch the source it was built from')
        else:
            ok, why = revision_is_public(rev, repo)
            print('revision  : %s  (%s)' % (rev, 'public' if ok else 'NOT public, %s' % why))
            if not ok:
                problems.append('the APK records revision %s, which is not a commit in %s (%s)' % (rev, repo, why))

    if problems:
        print('\nMISMATCH - do not publish:')
        for p in problems:
            print(' - ' + p)
        return 1
    print('\nok: tree, version.json and the published APK are the same version')
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--print', action='store_true', help='print the canonical version.json')
    ap.add_argument('--out', help='write the canonical version.json to this path')
    ap.add_argument('--check', action='store_true', help='compare tree, live version.json and the published APK')
    ap.add_argument('--site', default=DEFAULT_SITE)
    ap.add_argument('--apk', default='')
    ap.add_argument('--aapt2', default='')
    ap.add_argument('--repo', default=DEFAULT_REPO, help='owner/repo the published APK must come from')
    a = ap.parse_args()
    if a.check:
        return check(a.site, a.apk, find_aapt2(a.aapt2), a.repo)
    doc = build_version_json(a.site)
    text = json.dumps(doc, ensure_ascii=False, indent=2) + '\n'
    if a.out:
        open(a.out, 'w', encoding='utf-8').write(text)
        print('wrote %s' % a.out)
    else:
        sys.stdout.write(text)
    return 0


if __name__ == '__main__':
    sys.exit(main())
