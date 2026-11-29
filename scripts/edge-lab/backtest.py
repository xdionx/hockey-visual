"""EDGE team backtest (research, not used by the site).
   python3 -I scripts/edge-lab/backtest.py <edgeDir> <seasonsDir>
Does last season's EDGE profile add to our pick model's momentum share when predicting this season's games?
Leave-one-season-out, so no season is scored by a model that saw it. Needs numpy only."""
import json, sys, os, math
import numpy as np
edge, sdir = sys.argv[1], sys.argv[2]
SEAS = [20212022, 20222023, 20232024, 20242025, 20252026]
def load(season, team, ep):
    p = f"{edge}/{season}_{team}_{ep}.json"
    try: d = json.load(open(p))
    except Exception: return None
    return None if 'error' in d else d
def feats(season, team):
    f = {}
    z = load(season, team, 'team-zone-time-details')
    if z:
        for r in z['zoneTimeDetails']:
            if r['strengthCode'] in ('all', 'es'): f[f"oz_{r['strengthCode']}"] = r['offensiveZonePctg']
            if r['strengthCode'] == 'es': f['dz_es'] = r['defensiveZonePctg']
        f['sa_diff'] = z['shotDifferential']['shotAttemptDifferential']; f['sog_diff'] = z['shotDifferential']['sogDifferential']
    sl = load(season, team, 'team-shot-location-detail')
    if sl:
        t = {(r['locationCode'], r['position']): r for r in sl['shotLocationTotals']}
        a = t[('all', 'all')]; h = t[('high', 'all')]
        f['hd_share'] = h['sog'] / a['sog']; f['shoot_pct'] = a['shootingPctg']; f['hd_pct'] = h['shootingPctg']
    ss = load(season, team, 'team-shot-speed-detail')
    if ss:
        r = ss['shotSpeedDetails'][0]; f['avg_shot_mph'] = r['avgShotSpeed']['imperial']; f['top_shot_mph'] = r['topShotSpeed']['imperial']
    sk = load(season, team, 'team-skating-speed-detail')
    if sk:
        r = sk['skatingSpeedDetails'][0]; f['bursts22'] = r['burstsOver22']['value']; f['top_speed'] = r['maxSkatingSpeed']['imperial']
    di = load(season, team, 'team-skating-distance-detail')
    if di:
        r = [x for x in di['skatingDistanceDetails'] if x['strengthCode'] == 'es' and x['positionCode'] == 'all'] or di['skatingDistanceDetails']
        f['dist60_es'] = r[0]['distancePer60']['imperial']
    return f
teams = [t for t, _ in json.load(open(f"{edge}/teams.json"))]
E = {}
for s in SEAS:
    raw = {t: feats(s, t) for t in teams}
    raw = {t: v for t, v in raw.items() if v}
    keys = sorted({k for v in raw.values() for k in v})
    for k in keys:  # z-score within the season (per-game metrics differ little, but it removes league drift)
        vals = np.array([v[k] for v in raw.values() if k in v], float); mu, sd = vals.mean(), vals.std() or 1
        for t, v in raw.items():
            if k in v: E[(s, t, k)] = (v[k] - mu) / sd
METRICS = sorted({k for (_, _, k) in E})
# games: share to date before each game
rows = []
for s in SEAS:
    g = json.load(open(f"{sdir}/{s}.json"))['g']
    f = {}; a = {}
    for r in g:
        n, A, H, ag, hg, an, hn = r[0], r[1], r[2], r[3], r[4], r[7], r[8]
        if an is None or hn is None: continue
        fa, aa = f.get(A, [0, 0, 0]), f.get(H, [0, 0, 0])
        def sh(t): x = f.get(t); return x[0] / (x[0] + x[1]) if x else None
        if f.get(A, [0, 0, 0])[2] >= 5 and f.get(H, [0, 0, 0])[2] >= 5:
            rows.append((s, A, H, sh(A) - sh(H), ag - hg))
        for t, fo, ag_ in ((A, an, hn), (H, hn, an)):
            x = f.setdefault(t, [0, 0, 0]); x[0] += fo; x[1] += ag_; x[2] += 1
print('games', len(rows))
def design(extra):
    X, y, ss = [], [], []
    for s, A, H, gap, d in rows:
        prev = s - 10001
        if prev not in SEAS: continue
        row = [1.0, gap]
        ok = True
        for m in extra:
            if (prev, A, m) in E and (prev, H, m) in E: row.append(E[(prev, A, m)] - E[(prev, H, m)])
            else: ok = False
        if ok: X.append(row); y.append(d); ss.append(s)
    return np.array(X), np.array(y), np.array(ss)
def loso(extra):
    X, y, ss = design(extra); err = []; ll = []; acc = []
    for s in sorted(set(ss)):
        tr, te = ss != s, ss == s
        b = np.linalg.lstsq(X[tr], y[tr], rcond=None)[0]
        p = X[te] @ b; err.append(((p - y[te]) ** 2).mean())
        sd = (y[tr] - X[tr] @ b).std()
        win = (y[te] > 0)  # ties don't exist (OT/SO decide); 0 never happens
        pw = 1 / (1 + np.exp(-1.7 * p / sd * 0.0 - 0.0)) if False else 0.5 * (1 + np.vectorize(math.erf)(p / (sd * 2 ** 0.5)))
        pw = np.clip(pw, 0.01, 0.99)
        ll.append(-(win * np.log(pw) + (~win) * np.log(1 - pw)).mean()); acc.append(((p > 0) == win).mean())
    return np.mean(err), np.mean(ll), np.mean(acc), len(y)
base = loso([])
print(f"baseline (momentum share gap + home): mse {base[0]:.4f} logloss {base[1]:.4f} acc {base[2]:.4f} n={base[3]}")
print(f"{'metric added alone':22} {'dMSE':>8} {'dLogLoss':>9} {'dAcc':>7}  coef(all-data)")
res = []
for m in METRICS:
    r = loso([m]); X, y, _ = design([m]); b = np.linalg.lstsq(X, y, rcond=None)[0]
    res.append((m, r[0] - base[0], r[1] - base[1], r[2] - base[2], b[2]))
for m, a, b_, c, k in sorted(res, key=lambda x: x[1]): print(f"{m:22} {a:+8.4f} {b_:+9.4f} {c:+7.4f}  {k:+.3f}")
# the stability check: sign of the coefficient in each season
print('\nper-season coefficient (z-diff -> goal diff), a metric that helps should keep its sign:')
for m in METRICS:
    X, y, ss = design([m]); cs = []
    for s in sorted(set(ss)): cs.append(np.linalg.lstsq(X[ss == s], y[ss == s], rcond=None)[0][2])
    print(f"{m:22}", ' '.join(f"{c:+.2f}" for c in cs))
best = [m for m, a, *_ in sorted(res, key=lambda x: x[1]) if a < 0][:4]
if best:
    r = loso(best); print(f"\ntop helpers together {best}: dMSE {r[0]-base[0]:+.4f} dLogLoss {r[1]-base[1]:+.4f} dAcc {r[2]-base[2]:+.4f}")
r = loso(METRICS); print(f"all {len(METRICS)} metrics: dMSE {r[0]-base[0]:+.4f} dLogLoss {r[1]-base[1]:+.4f} dAcc {r[2]-base[2]:+.4f}")
