#!/usr/bin/env python3
"""Train the PassAura on-device phishing-URL model from the Phishing.Database + URL datasets.

    python3 tools/train_url_model.py --data <dir with the datasets> [--out <dir>] [--pos N] [--neg N]

Output (same format the app already reads, `passaura-url-model-1`, so no app code changes):
    model.json    vocabulary (word tokens + character 1-5-grams) and calibration constants
    weights.bin   five Platt-calibrated linear classifiers, float32, `dim` weights each
    report.json   held-out metrics (grouped by domain, never seen in training)

Features match web_src/src/js/url-scanner.js exactly: lower-cased URL (WHATWG-normalised), word tokens
[a-z0-9_]+ and character 1..5-grams, term-frequency counts L2-normalised separately per block.
Requires: numpy, pandas, scikit-learn, scipy.
"""
import argparse, glob, hashlib, json, os, random, re, struct, sys, time
from urllib.parse import urlsplit
import numpy as np
import pandas as pd
import scipy.sparse as sp
from sklearn.feature_extraction.text import CountVectorizer
from sklearn.linear_model import SGDClassifier, LogisticRegression
from sklearn.preprocessing import normalize
from sklearn.metrics import roc_auc_score, average_precision_score

SLD2 = {'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.au', 'net.au', 'org.au', 'co.in', 'com.br', 'co.jp', 'com.cn',
        'co.za', 'com.eg', 'gov.eg', 'edu.eg', 'org.eg', 'net.eg', 'com.sa', 'gov.sa', 'edu.sa', 'com.ae', 'gov.ae',
        'co.ae', 'com.tr', 'com.mx', 'com.sg', 'co.nz', 'com.pk', 'com.ng', 'co.ke', 'com.qa', 'com.kw', 'com.bh',
        'com.om', 'com.jo', 'com.lb', 'com.ly', 'com.dz', 'com.ma', 'co.ma'}
MAXLEN = 300            # training URLs longer than this are dropped (<1%); the app still scans up to 2048 chars
WORD_RE = re.compile(r'[a-z0-9_]+')
t0 = time.time()
def log(*a): print('[%5.0fs]' % (time.time() - t0), *a, flush=True)

def registrable(host):
    p = host.split('.')
    if len(p) <= 2: return host
    return '.'.join(p[-3:]) if '.'.join(p[-2:]) in SLD2 else '.'.join(p[-2:])

def norm_url(raw):
    """Mimic what the app feeds the model: new URL(text).href, with https:// assumed when missing."""
    s = str(raw).strip()
    if not s or re.search(r'\s', s): return None
    if not re.match(r'^[a-z][a-z0-9+.\-]*://', s, re.I):
        if re.match(r'^(javascript|data|file|vbscript|blob|intent|ftp|mailto):', s, re.I): return None
        s = 'https://' + s
    try:
        u = urlsplit(s)
        host = (u.hostname or '').lower()
    except ValueError:
        return None
    if u.scheme.lower() not in ('http', 'https') or not host or len(host) > 253: return None
    netloc = u.netloc.rsplit('@', 1)
    auth = netloc[0] + '@' if len(netloc) == 2 else ''
    port = ':%d' % u.port if (u.port and not ((u.scheme == 'http' and u.port == 80) or (u.scheme == 'https' and u.port == 443))) else ''
    out = u.scheme.lower() + '://' + auth + host + port + (u.path or '/')
    if u.query: out += '?' + u.query
    if u.fragment: out += '#' + u.fragment
    out = out.lower()
    return out if len(out) <= MAXLEN else None

def read_lines(path, limit=None):
    with open(path, encoding='utf-8', errors='ignore') as f:
        for i, line in enumerate(f):
            if limit and i >= limit: break
            line = line.strip()
            if line: yield line

def build_dataset(root, n_pos, n_neg, seed, drop_platforms=True):
    rnd = random.Random(seed)
    def pick(lst, k):
        lst = list(lst); rnd.shuffle(lst); return lst[:k]
    rows = []   # (url, label, source)
    pdb = os.path.join(root, 'Phishing.Database-master')
    # ---------------- phishing (label 1)
    act = [l for l in read_lines(os.path.join(pdb, 'phishing-links-ACTIVE.txt')) if l.lower().startswith(('http://', 'https://'))]
    ina = [l for l in read_lines(os.path.join(pdb, 'phishing-links-INACTIVE.txt')) if l.lower().startswith(('http://', 'https://'))]
    log('Phishing.Database links', len(act), len(ina))
    ph_paths = pick(act, int(n_pos * 0.55)) + pick(ina, int(n_pos * 0.10))
    uph = pd.read_csv(os.path.join(root, 'URL_Phishing_Detection_Dataset-main', 'phishing_urls .csv'))
    ph_paths += pick(uph['url'].astype(str).tolist(), int(n_pos * 0.15))
    for u in ph_paths: rows.append((u, 1, 'phish-links'))
    doms = list(read_lines(os.path.join(pdb, 'phishing-domains-ACTIVE', 'phishing-domains-ACTIVE1.txt')))
    for d in pick(doms, int(n_pos * 0.20)): rows.append(('https://' + d, 1, 'phish-domains'))
    # ---------------- legitimate (label 0)
    leg = pd.read_csv(os.path.join(root, 'URL_Phishing_Detection_Dataset-main', 'legitimate_urls.csv'))
    for u in pick(leg['url'].astype(str).tolist(), int(n_neg * 0.60)): rows.append((u, 0, 'legit-urls'))
    tr = pd.read_csv(os.path.join(root, 'top-1m.csv'), header=None, names=['rank', 'domain'])
    # uniform over the whole rank range so long-tail legitimate domains (which look like phishing domains) are covered
    for d in pick(tr['domain'].astype(str).tolist(), int(n_neg * 0.40)):
        rows.append((('https://www.' + d) if rnd.random() < 0.3 else ('https://' + d), 0, 'tranco'))
    # ---------------- extra mixed-source URLs (malicious = phishing/malware/defacement) from the Malicious-URL repo
    mu = pd.read_csv(os.path.join(root, 'Malicious-URL-Detection-Dataset-main', 'Datasets', 'balanced_urls.csv'))
    mp = mu[mu.label != 'benign'].url.astype(str).tolist(); mb = mu[mu.label == 'benign'].url.astype(str).tolist()
    for u in pick(mp, int(n_pos * 0.45)): rows.append((u, 1, 'mal-mixed'))
    for u in pick(mb, int(n_neg * 0.45)): rows.append((u, 0, 'ben-mixed'))
    df = pd.DataFrame(rows, columns=['raw', 'y', 'src'])
    df['url'] = [norm_url(u) for u in df.raw]
    df = df.dropna(subset=['url']).drop_duplicates('url')
    ext = set()                       # three small benchmark sets are kept OUT of training for honest external testing
    D = os.path.join(root, 'Malicious-URL-Detection-Dataset-main', 'Datasets')
    for fn, col in (('Dataset II.csv', 0), ('Kaggle Dataset.csv', 0), ('ChatPhishDetector Dataset.csv', 0)):
        x = pd.read_csv(os.path.join(D, fn), header=None, skiprows=1, usecols=[col])[col]
        ext |= {norm_url(v) for v in x}
    ext_reg = {registrable(urlsplit(u).hostname or '') for u in ext if u}
    before = len(df)
    df = df[~df.url.isin(ext)]
    df = df[~df.src.isin(['mal-mixed', 'ben-mixed']) | ~pd.Series([registrable(urlsplit(u).hostname or '') in ext_reg for u in df.url], index=df.index)]
    log('removed benchmark overlap:', before - len(df))
    df['host'] = [urlsplit(u).hostname or '' for u in df.url]
    df['reg'] = [registrable(h) for h in df.host]
    # Big shared platforms (github, google, amazon...) host some phishing pages, but teaching the model "this big
    # site = phishing" makes every normal link on them look suspicious. The app's rules engine already handles
    # free-hosting abuse, so those platforms are removed from the phishing side.
    top = set(registrable(d) for d in tr['domain'].astype(str).head(5000))
    drop = (df.y == 1) & df.reg.isin(top)
    log('dropping phishing rows on top-5000 platforms:', int(drop.sum()))
    if drop_platforms: df = df[~drop]
    # a registrable domain that appears on both sides is ambiguous (hosting platforms): keep legit side only if tranco says so
    both = set(df[df.y == 1].reg) & set(df[df.y == 0].reg)
    log('domains on both sides:', len(both))
    df = df[~((df.y == 1) & df.reg.isin(both) & (df.src == 'phish-domains'))]
    return df.reset_index(drop=True)

def group_split(df, seed):
    """80/10/10 by registrable domain: no domain appears in two splits."""
    def bucket(reg):
        h = int(hashlib.md5((str(seed) + reg).encode()).hexdigest()[:8], 16) % 10
        return 0 if h < 8 else (1 if h == 8 else 2)
    return np.array([bucket(r) for r in df.reg])

def count_matrix(vec, texts, chunk=40000):
    mats = []
    for i in range(0, len(texts), chunk):
        mats.append(vec.transform(texts[i:i + chunk]).astype(np.float32))
    return sp.vstack(mats).tocsr()

def features(urls, vw, vc, chunk=40000):
    Xw = normalize(count_matrix(vw, urls, chunk), norm='l2')
    Xc = normalize(count_matrix(vc, urls, chunk), norm='l2')
    return sp.hstack([Xw, Xc]).tocsr().astype(np.float32)

def metrics(y, p):
    out = {'n': int(len(y)), 'auc': float(roc_auc_score(y, p)), 'ap': float(average_precision_score(y, p))}
    for t in (0.5, 0.55, 0.7, 0.9):
        pred = p >= t
        tp = int(((pred) & (y == 1)).sum()); fp = int(((pred) & (y == 0)).sum())
        fn = int(((~pred) & (y == 1)).sum()); tn = int(((~pred) & (y == 0)).sum())
        out['t%.2f' % t] = {'precision': tp / max(1, tp + fp), 'recall': tp / max(1, tp + fn), 'fpr': fp / max(1, fp + tn),
                            'accuracy': (tp + tn) / len(y)}
    return out

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--data', required=True)
    ap.add_argument('--out', default=os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                                                  'app', 'src', 'main', 'assets', 'web', 'models', 'url-scanner'))
    ap.add_argument('--pos', type=int, default=200000)
    ap.add_argument('--neg', type=int, default=200000)
    ap.add_argument('--char-features', type=int, default=220000)
    ap.add_argument('--word-features', type=int, default=60000)
    ap.add_argument('--vocab-docs', type=int, default=60000)
    ap.add_argument('--seed', type=int, default=7)
    ap.add_argument('--cache', default='')
    a = ap.parse_args()

    df = build_dataset(a.data, a.pos, a.neg, a.seed)
    log('dataset', len(df), 'pos', int(df.y.sum()), 'neg', int((1 - df.y).sum()))
    split = group_split(df, a.seed)
    tr, ca, te = (df[split == i].reset_index(drop=True) for i in range(3))
    log('train/calib/test', len(tr), len(ca), len(te))

    # ---- vocabulary (from the training split only)
    # The vocabulary is counted on a random subsample: counting every character 5-gram of the whole training split
    # needs several GB of RAM (it is killed on a 4 GB machine); frequent grams are the ones that matter anyway.
    vdocs = tr.url.sample(min(len(tr), a.vocab_docs), random_state=a.seed).tolist()
    vc = CountVectorizer(analyzer='char', ngram_range=(1, 5), lowercase=False, min_df=4, max_features=a.char_features, dtype=np.float32)
    vw = CountVectorizer(analyzer=lambda s: WORD_RE.findall(s), lowercase=False, min_df=3, max_features=a.word_features, dtype=np.float32)
    vc.fit(vdocs); vw.fit(vdocs); del vdocs
    log('vocab char', len(vc.vocabulary_), 'word', len(vw.vocabulary_))
    # keep the unigram-only restriction the JS runtime has
    Xtr = features(tr.url.tolist(), vw, vc); ytr = tr.y.values
    Xca = features(ca.url.tolist(), vw, vc); yca = ca.y.values
    Xte = features(te.url.tolist(), vw, vc); yte = te.y.values
    log('matrices', Xtr.shape, Xtr.nnz)

    # ---- five different linear classifiers (bagged on 85% of train), Platt-calibrated on the calibration split
    cfgs = [('log_loss', 4e-7), ('log_loss', 1e-6), ('log_loss', 2e-6), ('modified_huber', 1e-6), ('modified_huber', 3e-6)]
    rng = np.random.RandomState(a.seed)
    coefs, icpt, A, B, probs_te = [], [], [], [], []
    for k, (loss, alpha) in enumerate(cfgs):
        sw = (rng.rand(len(ytr)) < 0.85).astype(np.float64)   # bagging by weights: slicing would copy the whole matrix (OOM)
        clf = SGDClassifier(loss=loss, alpha=alpha, max_iter=50, tol=1e-4, average=True, random_state=a.seed + k)
        clf.fit(Xtr, ytr, sample_weight=sw)
        s_ca = clf.decision_function(Xca)
        pl = LogisticRegression(C=1e6, max_iter=1000).fit(s_ca.reshape(-1, 1), yca)
        w, c = float(pl.coef_[0][0]), float(pl.intercept_[0])
        A.append(-w); B.append(-c)                      # p = 1 / (1 + exp(a*s + b))
        coefs.append(clf.coef_.ravel().astype(np.float32)); icpt.append(float(clf.intercept_[0]))
        s_te = clf.decision_function(Xte)
        p_te = 1 / (1 + np.exp(A[-1] * s_te + B[-1])); probs_te.append(p_te)
        log('clf', k, loss, alpha, 'test AUC %.4f' % roc_auc_score(yte, p_te))
    p_ens = np.mean(probs_te, axis=0)
    rep = {'ensemble_test': metrics(yte, p_ens), 'train_rows': len(tr), 'calib_rows': len(ca), 'test_rows': len(te),
           'by_source': {}}
    for s in te.src.unique():
        m = (te.src == s).values
        rep['by_source'][s] = {'n': int(m.sum()), 'mean_p': float(p_ens[m].mean()), 'label': int(te.y[m].iloc[0])}
    log('ENSEMBLE test', json.dumps(rep['ensemble_test']))

    # ---- export in the format the app reads
    dimw, dimc = len(vw.vocabulary_), len(vc.vocabulary_)
    dim = dimw + dimc
    W = np.stack(coefs)
    assert W.shape == (5, dim)
    os.makedirs(a.out, exist_ok=True)
    meta = {'format': 'passaura-url-model-1',
            'source': 'PassAura retrain on Phishing.Database + URL phishing/legitimate datasets + Tranco (grouped-by-domain split)',
            'wordDim': dimw, 'charDim': dimc, 'dim': dim, 'charN': 5, 'icpt': icpt, 'a': A, 'b': B,
            'word': {g: int(i) for g, i in vw.vocabulary_.items()}, 'char': {g: int(i) for g, i in vc.vocabulary_.items()}}
    with open(os.path.join(a.out, 'model.json'), 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False, separators=(',', ':'))
    with open(os.path.join(a.out, 'weights.bin'), 'wb') as f:
        for k in range(5): f.write(struct.pack('<%df' % dim, *W[k].tolist()))
    json.dump(rep, open(os.path.join(a.out, 'report.json'), 'w'), indent=1)
    te[['url', 'y', 'src']].assign(p=p_ens).to_csv(os.path.join(a.out, '..', '_test_predictions.csv'), index=False)
    log('exported', dim, 'features;', os.path.getsize(os.path.join(a.out, 'model.json')), 'bytes json,', 5 * 4 * dim, 'bytes weights')

if __name__ == '__main__':
    main()
