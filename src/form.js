// Two things read from every player's nightly ratings, built by scripts/update-data.js into
// seasons/<season>-form.json:
//   Steady / Streaky tag (player card): how widely a skater's nightly rating swings, compared with skaters rated at the
//     same level, tagged only when he is at the same end of the league last season AND this one.
//   Quiet stars (Last Night): top 30 skaters by season rating who rated under 6 that night.

export const FORM_MIN_GAMES = 25; // rated games before a spread counts
export const FORM_END = 0.15; // share of the league at each end that gets a tag
export const QUIET_TOP = 30;
export const QUIET_UNDER = 6;
export const QUIET_MIN_GAMES = 10; // rated games before a skater can rank in the top 30

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
const round = (x, d = 3) => Number(x.toFixed(d));

/** Every rated skater in one saved game (games where he did not play are left out). */
export function skaterRatings(game) {
  return ['away', 'home'].flatMap((side) => ['forwards', 'defense'].flatMap((k) => game.players?.[side]?.[k] ?? [])
    .filter((p) => p.rating != null && (p.played ?? true))
    .map((p) => ({ id: p.id, name: p.fullName ?? p.name, team: game[side]?.abbrev, side, rating: p.rating })));
}

/** Least-squares fit of y = a + bx + cx² (falls back to the mean when the points can't carry a curve). */
function fitCurve(points) {
  const A = [0, 1, 2].map((i) => [0, 1, 2].map((j) => points.reduce((s, [x]) => s + x ** (i + j), 0)).concat(points.reduce((s, [x, y]) => s + y * x ** i, 0)));
  for (let i = 0; i < 3; i++) {
    if (Math.abs(A[i][i]) < 1e-9) { const m = mean(points.map((p) => p[1])); return () => m; }
    for (let k = 0; k < 3; k++) {
      if (k === i) continue;
      const f = A[k][i] / A[i][i];
      A[k] = A[k].map((v, j) => v - f * A[i][j]);
    }
  }
  const [a, b, c] = A.map((r, i) => r[3] / r[i]);
  return (x) => a + b * x + c * x * x;
}

/**
 * Spread of nightly ratings per skater. `ratings` is a Map of id -> [rating]. Returns { id: { n, sd, pct } } for
 * skaters with enough games; pct is where his spread sits among players rated like him (0 steadiest, 1 widest).
 */
export function spreadTable(ratings) {
  const rows = [...ratings].filter(([, r]) => r.length >= FORM_MIN_GAMES).map(([id, r]) => ({ id, n: r.length, avg: mean(r), sd: sd(r) }));
  if (!rows.length) return {};
  const expected = fitCurve(rows.map((p) => [p.avg, p.sd]));
  const sorted = rows.map((p) => p.sd - expected(p.avg)).sort((a, b) => a - b);
  return Object.fromEntries(rows.map((p) => [p.id, { n: p.n, sd: round(p.sd), pct: round(sorted.indexOf(p.sd - expected(p.avg)) / Math.max(1, sorted.length - 1)) }]));
}

/** 'steady', 'streaky' or null: both seasons have to agree. */
export function formTag(now, before) {
  if (!now || !before) return null;
  if (now.pct <= FORM_END && before.pct <= FORM_END) return 'steady';
  if (now.pct >= 1 - FORM_END && before.pct >= 1 - FORM_END) return 'streaky';
  return null;
}

/** Quiet stars by date, ranking each night's top 30 on the games before that date only. */
export function quietNights(games) {
  const dates = new Map();
  for (const g of games) (dates.get(g.gameDate) ?? dates.set(g.gameDate, []).get(g.gameDate)).push(g);
  const history = new Map();
  const out = {};
  for (const date of [...dates.keys()].sort()) {
    const top = [...history].filter(([, r]) => r.length >= QUIET_MIN_GAMES).map(([id, r]) => ({ id, r, avg: mean(r) }))
      .sort((a, b) => b.avg - a.avg).slice(0, QUIET_TOP);
    const rank = new Map(top.map((p, i) => [p.id, { ...p, rank: i + 1 }]));
    const night = dates.get(date).flatMap((g) => skaterRatings(g).map((p) => ({ ...p, gameId: g.id })));
    const quiet = top.length < QUIET_TOP ? [] : night.filter((p) => p.rating < QUIET_UNDER && rank.has(p.id)).map((p) => {
      const s = rank.get(p.id);
      return { id: p.id, name: p.name, team: p.team, gameId: p.gameId, rating: p.rating, rank: s.rank, avg: round(s.avg, 2), games: s.r.length + 1, under: s.r.filter((x) => x < QUIET_UNDER).length + 1 };
    }).sort((a, b) => a.rank - b.rank);
    if (quiet.length) out[date] = quiet;
    for (const p of night) (history.get(p.id) ?? history.set(p.id, []).get(p.id)).push(p.rating);
  }
  return out;
}

/** The season's form file from its finished regular-season games; `prev` is last season's file (or null). */
export function formFile(season, games, prev = null) {
  const ratings = new Map();
  for (const g of games) for (const p of skaterRatings(g)) (ratings.get(p.id) ?? ratings.set(p.id, []).get(p.id)).push(p.rating);
  const spread = spreadTable(ratings);
  for (const [id, s] of Object.entries(spread)) {
    const tag = formTag(s, prev?.spread?.[id]);
    if (tag) s.tag = tag;
  }
  return { season, v: 1, spread, quiet: quietNights(games) };
}
