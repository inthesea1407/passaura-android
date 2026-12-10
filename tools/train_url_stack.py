#!/usr/bin/env python3
"""Stage 2 trainer: linear char/word n-gram score + structural URL features -> gradient-boosted trees.

    python3 tools/train_url_stack.py --data <datasets dir> --out <dir>

Writes model.json + weights.bin in format `passaura-url-model-2` (read by web_src/src/js/url-scanner.js).
Stage 1 scores for the training rows are out-of-fold (3 folds) so the trees never see a score the linear model
produced on its own training data.
"""
import argparse, json, math, os, re, struct, sys, time
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import train_url_model as T
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.feature_extraction.text import CountVectorizer
from sklearn.linear_model import SGDClassifier
from sklearn.metrics import roc_auc_score

KW_PATH = ['login', 'signin', 'verify', 'secure', 'account', 'update', 'confirm', 'password', 'wallet', 'bank', 'otp', 'webscr', 'paypal', 'support']
KW_HOST = ['login', 'secure', 'account', 'verify', 'update', 'bank', 'wallet', 'support', 'service', 'online', 'pay', 'free']
FEATURES = ['len', 'hostlen', 'pathlen', 'querylen', 'hostdots', 'hosthyph', 'hostdigits', 'digitratio', 'isip', 'at', 'port', 'https',
            'slashes', 'params', 'pct', 'pathsym', 'hostent', 'pathent', 'hostdigrun', 'pathdigrun', 'kwpath', 'kwhost', 'tld', 'tldlen',
            'firstlabel', 'longlabel', 'wwwmid', 'dslash', 'pathdots', 'eq', 'xn', 'ext', 'hexrun', 'labels', 'toprank', 'topdepth']
IP_RE = re.compile(r'^\d{1,3}(\.\d{1,3}){3}$')

def split_url(u):
    """Manual split shared with the JS runtime: scheme, authority, host, port, path, query."""
    i = u.find('://'); scheme = u[:i]; rest = u[i + 3:]
    j = len(rest)
    for ch in '/?#':
        k = rest.find(ch)
        if k != -1 and k < j: j = k
    auth, tail = rest[:j], rest[j:]
    at = auth.rfind('@'); hostport = auth[at + 1:]
    m = re.match(r'^(.*?)(?::(\d+))?$', hostport); host, port = m.group(1), m.group(2) or ''
    h = tail.find('#'); tail = tail[:h] if h != -1 else tail
    q = tail.find('?'); path, query = (tail[:q], tail[q + 1:]) if q != -1 else (tail, '')
    return scheme, auth, at != -1, host, port, path, query

def entropy(s):
    if not s: return 0.0
    c = {}
    for ch in s: c[ch] = c.get(ch, 0) + 1
    n = len(s)
    return -sum(v / n * math.log2(v / n) for v in c.values())

def longest(s, rx):
    best = 0
    for m in re.finditer(rx, s): best = max(best, len(m.group(0)))
    return best

def top_match(host, top):
    """(log10 rank of the best-ranked listed domain that host belongs to, labels before it); (5, -1) when not in the top list."""
    p = host.split('.')
    for i in range(len(p) - 1):
        r = top.get('.'.join(p[i:]))
        if r: return math.log10(r), i
    return 5.0, -1

def struct_feats(u, tld_te, prior, top):
    scheme, auth, has_at, host, port, path, query = split_url(u)
    labels = host.split('.')
    pq = path + ('?' + query if query else '')
    tld = labels[-1]
    last = path.rsplit('/', 1)[-1]
    ext = 0
    if re.search(r'\.(php|html?|aspx?|jsp|cgi)$', last): ext = 1
    elif re.search(r'\.(exe|apk|zip|rar|mips|sh|bin|msi|dll|jar|scr)$', last): ext = 2
    return [len(u), len(host), len(path), len(query), host.count('.'), host.count('-'), sum(c.isdigit() for c in host),
            sum(c.isdigit() for c in u) / max(1, len(u)), 1 if IP_RE.match(host) else 0, 1 if has_at else 0, 1 if port else 0,
            1 if scheme == 'https' else 0, path.count('/'), (query.count('&') + 1) if query else 0, u.count('%'),
            sum(1 for c in path if not c.isalnum()), entropy(host), entropy(pq), longest(host, r'\d+'), longest(path, r'\d+'),
            sum(1 for k in KW_PATH if k in pq), sum(1 for k in KW_HOST if k in host), tld_te.get(tld, prior), len(tld),
            len(labels[0]), max(len(x) for x in labels), 1 if 'www' in labels[1:] else 0, 1 if '//' in path else 0,
            path.count('.'), u.count('='), 1 if 'xn--' in host else 0, ext, longest(pq, r'[0-9a-f]{16,}'), len(labels), *top_match(host, top)]

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--data', required=True); ap.add_argument('--out', required=True)
    ap.add_argument('--pos', type=int, default=200000); ap.add_argument('--neg', type=int, default=200000)
    ap.add_argument('--trees', type=int, default=400); ap.add_argument('--seed', type=int, default=7)
    a = ap.parse_args()
    t0 = time.time()
    def log(*x): print('[%5.0fs]' % (time.time() - t0), *x, flush=True)

    df = T.build_dataset(a.data, a.pos, a.neg, a.seed, drop_platforms=False)
    trd = pd.read_csv(os.path.join(a.data, 'top-1m.csv'), header=None, names=['rank', 'domain']).head(10000)
    top = {str(d): int(r) for r, d in zip(trd['rank'], trd['domain']) if '.' in str(d)}
    split = T.group_split(df, a.seed)
    tr, ca, te = (df[split == i].reset_index(drop=True) for i in range(3))
    log('rows', len(tr), len(ca), len(te))
    vdocs = tr.url.sample(min(len(tr), 60000), random_state=a.seed).tolist()
    vc = CountVectorizer(analyzer='char', ngram_range=(1, 5), lowercase=False, min_df=4, max_features=220000, dtype=np.float32)
    vw = CountVectorizer(analyzer=lambda s: T.WORD_RE.findall(s), lowercase=False, min_df=3, max_features=60000, dtype=np.float32)
    vc.fit(vdocs); vw.fit(vdocs); del vdocs
    Xtr = T.features(tr.url.tolist(), vw, vc); ytr = tr.y.values
    Xca = T.features(ca.url.tolist(), vw, vc); yca = ca.y.values
    Xte = T.features(te.url.tolist(), vw, vc); yte = te.y.values
    log('features', Xtr.shape)

    def lin(): return SGDClassifier(loss='log_loss', alpha=1e-6, max_iter=40, tol=1e-4, average=True, random_state=a.seed)
    rng = np.random.RandomState(a.seed); folds = rng.randint(0, 3, len(ytr))
    oof = np.zeros(len(ytr))
    for f in range(3):
        c = lin().fit(Xtr, ytr, sample_weight=(folds != f).astype(np.float64))
        oof[folds == f] = c.decision_function(Xtr[folds == f])
        log('fold', f)
    full = lin().fit(Xtr, ytr)
    s_ca, s_te = full.decision_function(Xca), full.decision_function(Xte)
    log('linear alone test AUC %.4f' % roc_auc_score(yte, s_te))

    # TLD target encoding (smoothed phishing rate) from the training split
    tl = pd.Series([u_split[3].split('.')[-1] for u_split in map(split_url, tr.url)])
    prior = float(ytr.mean()); g = pd.DataFrame({'t': tl, 'y': ytr}).groupby('t').y.agg(['sum', 'count'])
    g = g[g['count'] >= 30]
    tld_te = {t: float((r['sum'] + 5 * prior) / (r['count'] + 5)) for t, r in g.iterrows()}
    def S(urls): return np.array([struct_feats(u, tld_te, prior, top) for u in urls], dtype=np.float64)
    Str, Sca, Ste = S(tr.url), S(ca.url), S(te.url)
    log('structural features', Str.shape)
    Ftr = np.column_stack([oof, Str]); Fca = np.column_stack([s_ca, Sca]); Fte = np.column_stack([s_te, Ste])
    gb = HistGradientBoostingClassifier(max_iter=a.trees, learning_rate=0.08, max_depth=7, max_leaf_nodes=48, min_samples_leaf=60,
                                        l2_regularization=1.0, early_stopping=False, random_state=a.seed)
    gb.fit(Ftr, ytr)
    p_te = gb.predict_proba(Fte)[:, 1]; p_ca = gb.predict_proba(Fca)[:, 1]
    log('STACK test AUC %.4f (linear alone %.4f)' % (roc_auc_score(yte, p_te), roc_auc_score(yte, s_te)))

    # export trees
    trees = []
    for pred in gb._predictors:
        n = pred[0].nodes
        trees.append({'f': [-1 if x else int(f) for x, f in zip(n['is_leaf'], n['feature_idx'])],
                      't': [round(float(v), 6) for v in n['num_threshold']], 'l': [int(v) for v in n['left']],
                      'r': [int(v) for v in n['right']], 'v': [round(float(v), 6) for v in n['value']]})
    base = float(np.ravel(gb._baseline_prediction)[0])
    dimw, dimc = len(vw.vocabulary_), len(vc.vocabulary_)
    meta = {'format': 'passaura-url-model-2', 'source': 'PassAura stacked model: n-gram linear + structural features + gradient-boosted trees',
            'wordDim': dimw, 'charDim': dimc, 'dim': dimw + dimc, 'charN': 5, 'icpt': float(full.intercept_[0]),
            'word': {k: int(v) for k, v in vw.vocabulary_.items()}, 'char': {k: int(v) for k, v in vc.vocabulary_.items()},
            'tldTE': {k: round(v, 5) for k, v in tld_te.items()}, 'top': top, 'prior': prior, 'baseline': base, 'trees': trees, 'features': FEATURES}
    os.makedirs(a.out, exist_ok=True)
    json.dump(meta, open(os.path.join(a.out, 'model.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    open(os.path.join(a.out, 'weights.bin'), 'wb').write(struct.pack('<%df' % (dimw + dimc), *full.coef_.ravel().astype(np.float32).tolist()))
    te[['url', 'y', 'src']].assign(p=p_te).to_csv(os.path.join(a.out, '_test_predictions.csv'), index=False)
    log('exported; trees', len(trees), 'json bytes', os.path.getsize(os.path.join(a.out, 'model.json')))

if __name__ == '__main__':
    main()
