// Pre-game prediction from our model (the v5 work in scripts/goalie-lab/, fit on 2021-24 and checked on
// 2024-27): each team's season-to-date momentum share (v4, goals counted as shots), its probable starting
// goalie's goals saved above expected, and whether it played yesterday. Pure; no fetching.
//
//   predictGame({ total, prev, away: 'TOR', home: 'MTL', n: 312, b2b: { away: false, home: true } })
//   -> { away: 0.57, home: 0.43, gap: 0.31, parts: {...} } or null when it's too early to say.
import { gameObj } from './seasonStats.js';

// Expected goal gap (away minus home) = 18.257 x share gap + 1.467 x goalie gap - 0.472 x back-to-back gap - 0.152,
// then a win chance from a logistic fit on the same games (a = -0.011, b = 0.665).
export const W = { share: 18.257, goalie: 1.467, b2b: -0.472, home: -0.152 };
export const LOGIT = { a: -0.011, b: 0.665 };
const GOALIE_SHRINK = 40; // expected goals of average goaltending added to every goalie's record
export const MIN_GAMES = 5;

/** Season-to-date momentum share (goals left out) per team, from game rows before game number n. */
export function shares(rows) {
  const t = new Map();
  const get = (k) => t.get(k) ?? (t.set(k, { gp: 0, f: 0, a: 0, starts: [] }), t.get(k));
  for (const g of rows) {
    if (g.an == null || g.hn == null) continue;
    const A = get(g.away);
    const H = get(g.home);
    A.gp++; A.f += g.an; A.a += g.hn; if (g.ags) A.starts.push(g.ags);
    H.gp++; H.f += g.hn; H.a += g.an; if (g.hgs) H.starts.push(g.hgs);
  }
  return t;
}

/**
 * The goalie expected to start: the one who started most of the team's last 5 games (ties: the most recent).
 * On the second night of a back-to-back (b2b) it is the team's most frequent OTHER goalie over the last 10 games,
 * since the starter almost never goes two nights in a row. Backtest 2021-27 (13,974 starts): 57.6% right with the
 * plain rule, 64.8% with this one (second nights 31% -> 77%).
 */
export function probableStarter(starts, b2b = false) {
  const mode = (list) => {
    let best = null;
    let most = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      const c = list.filter((x) => x === list[i]).length;
      if (c > most) { best = list[i]; most = c; }
    }
    return best;
  };
  if (b2b && starts.length) {
    const yesterday = starts.at(-1);
    const other = mode(starts.slice(-10).filter((x) => x !== yesterday));
    if (other) return other;
  }
  return mode(starts.slice(-5));
}

// Expected starter model: scores each goalie from the team's last 20 starts and picks the highest. Logistic fit on 2021-24
// (train) and checked on 2024-27 (4,318 rested games not used in the fit): right 68.1% vs 62.7% for the simple rule. A chain of bad starts
// (save % under .880) counts against the goalie: the main goalie starts the next rested game 69% of the time after none, 46% after two, 41% after three.
// Inputs are only what the pick already has: the team's sequence of starters and each goalie's per-start [shots, goals]
// (player.q). Second nights of a back-to-back use the simpler rule above (82% right there).
export const STARTER_MIN = 10; // starts a team needs before the model is used
const SV_PRIOR = 0.905;
export const STARTER_COEF = { sv_s: -0.0942, sv_l3: -0.1471, sv_diff: 0.812, sv_l3_diff: 0.3785, s5: 1.3161, s10: 0.8779, s20: 0.4484, sseason: 1.4921, last1: -0.6443, last2: 0.1419, last3: 0.346, since: -1.8922, cons: -1.0361, prim: 0.0518, badchain: -1.0268, const: -1.2955 };

/** Season-to-date and last-3-starts save % (shrunk to the league) for a goalie's first k starts. */
function form(q, k) {
  let sa = 0;
  let ga = 0;
  for (let i = 0; i < k && i < q.length; i++) { sa += q[i][0]; ga += q[i][1]; }
  let ra = 0;
  let rg = 0;
  for (let i = Math.max(0, Math.min(k, q.length) - 3); i < k && i < q.length; i++) { ra += q[i][0]; rg += q[i][1]; }
  // bad = consecutive starts at the end of that window under .880 save % (a coach benches after a chain of them), capped at 4
  let bad = 0;
  for (let i = Math.min(k, q.length) - 1; i >= 0 && bad < 4; i--) {
    if (1 - q[i][1] / Math.max(1, q[i][0]) < 0.88) bad++;
    else break;
  }
  return { sv: (sa - ga + SV_PRIOR * 300) / (sa + 300), l3: (ra - rg + SV_PRIOR * 60) / (ra + 60), bad: bad / 4 };
}

/**
 * The goalie expected to start the team's next game. starts = the team's starters so far this season, oldest first;
 * b2b = it is the second night of a back-to-back; players = season file players (for per-start save totals).
 */
export function expectedStarter(starts, b2b, players = {}) {
  if (b2b || starts.length < STARTER_MIN) return probableStarter(starts, b2b);
  const n = starts.length;
  const cands = [...new Set(starts.slice(-20))];
  const counts = new Map();
  for (const id of starts) counts.set(id, (counts.get(id) ?? 0) + 1);
  const prim = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const forms = new Map(cands.map((id) => [id, form(players[String(id)]?.q ?? [], counts.get(id))]));
  const share = (id, k) => starts.slice(-k).filter((x) => x === id).length / Math.min(k, n);
  const C = STARTER_COEF;
  let best = null;
  let bestScore = -Infinity;
  for (const id of cands) {
    const f = forms.get(id);
    const others = cands.filter((o) => o !== id).map((o) => forms.get(o));
    const dsv = others.length ? f.sv - Math.max(...others.map((o) => o.sv)) : 0;
    const dl3 = others.length ? f.l3 - Math.max(...others.map((o) => o.l3)) : 0;
    const last1 = starts[n - 1] === id;
    const last2 = last1 && starts[n - 2] === id;
    const last3 = last2 && starts[n - 3] === id;
    let since = 0;
    while (since < n && starts[n - 1 - since] !== id) since++;
    let cons = 0;
    while (cons < n && starts[n - 1 - cons] === id) cons++;
    const score = C.sv_s * (f.sv - SV_PRIOR) * 20 + C.sv_l3 * (f.l3 - SV_PRIOR) * 20 + C.sv_diff * dsv * 20 + C.sv_l3_diff * dl3 * 20
      + C.s5 * share(id, 5) + C.s10 * share(id, 10) + C.s20 * share(id, 20) + C.sseason * (counts.get(id) / n)
      + C.last1 * last1 + C.last2 * last2 + C.last3 * last3 + C.since * (Math.min(since, 20) === 20 ? 1 : Math.min(since, 10) / 10)
      + C.cons * (Math.min(cons, 5) / 5) + C.prim * (id === prim) + C.badchain * f.bad + C.const;
    if (score > bestScore) { best = id; bestScore = score; }
  }
  return best;
}

/** Goals saved above expected per expected goal (shrunk), over this season and last. Scaled to real goal totals. */
export function goalieRating(id, total, prev) {
  if (!id) return { id: null, value: 0 };
  const league = (tot) => Object.values(tot?.players ?? {}).filter((p) => p.p === 'G' && p.xga != null).reduce((a, p) => [a[0] + p.ga, a[1] + p.xga], [0, 0]);
  const [lg, lx] = [league(total), league(prev)].reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [0, 0]);
  const scale = lx > 100 ? lg / lx : 1.1;
  let ga = 0;
  let xga = 0;
  let name = null;
  for (const tot of [total, prev]) {
    const p = tot?.players?.[String(id)];
    if (!p || p.xga == null) continue;
    ga += p.ga ?? 0; xga += p.xga * scale; name ??= p.n;
  }
  return { id, name: name ?? total?.players?.[String(id)]?.n ?? null, gsax: xga - ga, value: (xga - ga) / (xga + GOALIE_SHRINK) };
}

/** starters = { away?, home? }: goalie ids already confirmed by the NHL (box score starter flag); they replace our guess. */
export function predictGame({ total, prev = null, away, home, n = Infinity, b2b = {}, starters = {} }) {
  const rows = (total?.g ?? []).map(gameObj).filter((g) => g.n < n);
  const t = shares(rows);
  const A = t.get(away);
  const H = t.get(home);
  if (!A || !H || A.gp < MIN_GAMES || H.gp < MIN_GAMES) return null;
  const share = (x) => x.f / (x.f + x.a);
  const ga = goalieRating(starters.away ?? expectedStarter(A.starts, b2b.away, total?.players), total, prev);
  const gh = goalieRating(starters.home ?? expectedStarter(H.starts, b2b.home, total?.players), total, prev);
  const bb = (b2b.away ? 1 : 0) - (b2b.home ? 1 : 0);
  const gap = W.share * (share(A) - share(H)) + W.goalie * (ga.value - gh.value) + W.b2b * bb + W.home;
  const pAway = 1 / (1 + Math.exp(-(LOGIT.a + LOGIT.b * gap)));
  return {
    away: pAway,
    home: 1 - pAway,
    gap,
    parts: {
      share: { away: share(A), home: share(H), gp: { away: A.gp, home: H.gp } },
      goalie: { away: { ...ga, confirmed: starters.away != null }, home: { ...gh, confirmed: starters.home != null } },
      b2b: { away: !!b2b.away, home: !!b2b.home },
    },
  };
}
