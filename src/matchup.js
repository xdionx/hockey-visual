// Pregame matchup numbers from a season file: each team's season-to-date play driving, chances,
// finishing and goaltending with league ranks, goalie ranks, and each team's top skaters.
// Pure; no fetching. Used by the box score's Pregame view (public/game/d6-pregame.js).
import { gameObj, perGame, goalieSeasonPoints } from './seasonStats.js';
import { formsFor, recentRatings } from './hotHand.js';

/** How each team metric reads: true when fewer is better. */
export const LOWER_BETTER = { satAgPg: true, xgaPg: true };

const METRICS = {
  momShare: (t) => t.momF / (t.momF + t.momA), // momentum share, goals left out
  satShare: (t) => t.satF / (t.satF + t.satA),
  satPg: (t) => t.satF / t.gp,
  satAgPg: (t) => t.satA / t.gp,
  xgPg: (t, r) => (t.xgF * r) / t.gp, // goals an average shooter would score on these shots
  xgaPg: (t, r) => (t.xgA * r) / t.gp,
  finish: (t, r) => (t.ggF - t.xgF * r) / t.gp, // goals above an average shooter, per game
  saveAbove: (t, r) => (t.xgA * r - t.ggA) / t.gp, // goals saved above expected, per game
};

/**
 * Every team's metrics with league ranks (1 = best): Map(abbrev -> { gp, [metric]: { v, rank } }).
 * Rows before game number n only, so an old game shows the numbers as they stood that day.
 */
export function teamTable(total, rate = 1, n = Infinity) {
  const T = new Map();
  const get = (k) => T.get(k) ?? (T.set(k, { gp: 0, momF: 0, momA: 0, satF: 0, satA: 0, xgF: 0, xgA: 0, ggF: 0, ggA: 0, fin: 0 }), T.get(k));
  for (const g of (total?.g ?? []).map(gameObj)) {
    if (g.n >= n || g.an == null || g.hn == null) continue;
    for (const [s, o, team] of [['a', 'h', g.away], ['h', 'a', g.home]]) {
      const t = get(team);
      t.gp++;
      t.momF += g[`${s}n`]; t.momA += g[`${o}n`];
      t.satF += g[`${s}s`] ?? 0; t.satA += g[`${o}s`] ?? 0;
      if (g.axg != null && g.hxg != null) {
        t.fin++;
        t.xgF += g[`${s}xg`]; t.xgA += g[`${o}xg`]; t.ggF += g[`${s}gg`] ?? 0; t.ggA += g[`${o}gg`] ?? 0;
      }
    }
  }
  const out = new Map([...T].map(([k, t]) => [k, { gp: t.gp }]));
  for (const [key, f] of Object.entries(METRICS)) {
    const finishing = ['xgPg', 'xgaPg', 'finish', 'saveAbove'].includes(key);
    const vals = [...T].map(([k, t]) => [k, finishing ? (t.fin ? f({ ...t, gp: t.fin }, rate) : null) : f(t, rate)]).filter(([, v]) => v != null && Number.isFinite(v));
    vals.sort((a, b) => (LOWER_BETTER[key] ? a[1] - b[1] : b[1] - a[1]));
    vals.forEach(([k, v], i) => { out.get(k)[key] = { v, rank: i + 1 }; });
  }
  out.teams = T.size;
  return out;
}

/** Goals saved above expected for one goalie this season and rank among goalies with minStarts+. */
export function goalieLine(total, id, rate = 1, minStarts = 5) {
  const players = total?.players ?? {};
  const gsax = (p) => (p?.xga != null ? p.xga - (p.ga ?? 0) : null);
  const p = players[String(id)];
  if (!p) return null;
  const list = Object.entries(players).filter(([, q]) => q.p === 'G' && (q.gs ?? 0) >= minStarts && q.xga != null)
    .map(([k, q]) => [k, gsax(q)]).sort((a, b) => b[1] - a[1]);
  const at = list.findIndex(([k]) => k === String(id));
  return { id: Number(id), name: p.n, gp: p.gp ?? 0, gs: p.gs ?? 0, gsax: gsax(p), rank: at >= 0 ? at + 1 : null, of: list.length };
}

/** A team's goalies who started this season, most starts first. */
export function teamGoalies(total, team, rate = 1) {
  return Object.entries(total?.players ?? {}).filter(([, p]) => p.p === 'G' && p.t === team && (p.gs ?? 0) > 0)
    .map(([id]) => goalieLine(total, id, rate)).sort((a, b) => b.gs - a.gs);
}

/** A team's skaters by momentum per game (minGp+ games): [{ id, name, pos, gp, momPg, satPg, gax, above, below }]. */
export function teamSkaters(total, team, rate = 1, { n = 6, minGp = 5 } = {}) {
  return Object.entries(total?.players ?? {})
    .filter(([, p]) => p.t === team && p.p !== 'G' && (p.gp ?? 0) >= minGp)
    .map(([id, p]) => {
      const pg = perGame(p, rate);
      return { id: Number(id), name: p.n, pos: p.p, gp: p.gp, momPg: pg.momPerGame, satPg: pg.satPerGame, gax: pg.gaa, above: pg.abovePct, below: pg.belowPct };
    })
    .sort((a, b) => b.momPg - a.momPg).slice(0, n);
}

/**
 * The same numbers as teamTable, but each team over only its own last `last` games before game number n, ranked against
 * every other team's last `last`. Map(abbrev -> { gp, [metric]: { v, rank } }); same shape as teamTable's rows.
 */
export function lastTable(total, rate = 1, n = Infinity, last = 10) {
  const season = teamTable(total, rate, n);
  const rows = (total?.g ?? []).map((r) => [r, gameObj(r)]).filter(([, g]) => g.n < n && g.an != null && g.hn != null);
  const own = new Map();
  for (const t of season.keys()) {
    const mine = rows.filter(([, g]) => g.away === t || g.home === t).sort((a, b) => a[1].n - b[1].n).slice(-last).map(([r]) => r);
    own.set(t, teamTable({ g: mine }, rate).get(t) ?? { gp: 0 });
  }
  const out = new Map([...own].map(([t, r]) => [t, { gp: r.gp }]));
  for (const key of Object.keys(METRICS)) {
    const vals = [...own].map(([t, r]) => [t, r[key]?.v]).filter(([, v]) => v != null && Number.isFinite(v));
    vals.sort((a, b) => (LOWER_BETTER[key] ? a[1] - b[1] : b[1] - a[1]));
    vals.forEach(([t, v], i) => { out.get(t)[key] = { v, rank: i + 1 }; });
  }
  out.teams = season.teams;
  return out;
}

/** A team's last `last` results, newest first: 'W', 'L' or 'OTL' (overtime and shootout losses together). */
export function lastResults(total, team, n = Infinity, last = 10) {
  return (total?.g ?? []).map(gameObj).filter((g) => g.n < n && (g.away === team || g.home === team))
    .sort((a, b) => a.n - b.n).slice(-last).reverse().map((g) => {
      const [f, a] = g.away === team ? [g.ag, g.hg] : [g.hg, g.ag];
      return f > a ? 'W' : /OT|SO/.test(g.end ?? '') ? 'OTL' : 'L';
    });
}

/** How a team has been doing: record, goals and shot-attempt share over its last `last` games before game number n. */
export function recentForm(total, team, n = Infinity, last = 10) {
  const games = (total?.g ?? []).map(gameObj).filter((g) => g.n < n && g.ag != null && g.hg != null && (g.away === team || g.home === team))
    .sort((a, b) => a.n - b.n).slice(-last);
  if (games.length < 3) return null;
  const out = { games: games.length, w: 0, l: 0, otl: 0, gf: 0, ga: 0 };
  let satF = 0; let satA = 0;
  const rows = games.map((g) => {
    const away = g.away === team;
    const [f, a] = away ? [g.ag, g.hg] : [g.hg, g.ag];
    const result = f > a ? 'W' : /OT|SO/.test(g.end ?? '') ? 'OTL' : 'L';
    out[result === 'W' ? 'w' : result === 'L' ? 'l' : 'otl']++;
    out.gf += f; out.ga += a;
    satF += (away ? g.as : g.hs) ?? 0; satA += (away ? g.hs : g.as) ?? 0;
    return { opp: away ? g.home : g.away, home: !away, f, a, result, end: g.end };
  });
  return { ...out, satShare: satF + satA ? satF / (satF + satA) : null, last: rows.at(-1) };
}

/**
 * Earlier meetings this season between these two teams, oldest first: [{ id, away, home, awayScore, homeScore, end }].
 * `season` is the season file's own season number (e.g. 20262027), used to rebuild each game's id from its number.
 */
export function seasonSeries(total, away, home, n = Infinity) {
  const season = String(total?.season ?? '').slice(0, 4);
  return (total?.g ?? []).map(gameObj)
    .filter((g) => g.n < n && g.ag != null && g.hg != null && ((g.away === away && g.home === home) || (g.away === home && g.home === away)))
    .sort((a, b) => a.n - b.n)
    .map((g) => ({ id: Number(`${season}02${String(g.n).padStart(4, '0')}`), away: g.away, home: g.home, awayScore: g.ag, homeScore: g.hg, end: g.end }));
}

/**
 * Players to watch for one team coming into a game (skaters): hot ones first (up to 3, biggest gap first), then the team's
 * top momentum skaters to fill 4, then one cold skater. Each: { id, name, pos, why: 'hot'|'top'|'cold', flag: 'hot'|'cold'|'' (a top skater can be cold too), momPg, l5, dev, l5avg, early }.
 * `forms` is formsFor(total, recent) (built once for both teams).
 */
export function playersToWatch(total, recent, team, rate = 1, forms = formsFor(total, recent)) {
  const sk = teamSkaters(total, team, rate, { n: 40, minGp: 10 });
  const add = (p, why) => {
    const f = forms.get(String(p.id));
    return { id: p.id, name: p.name, pos: p.pos, why, momPg: p.momPg, l5: recentRatings(recent, p.id), dev: f?.dev ?? null, flag: f?.flag ?? '', l5avg: f?.l5avg ?? null, early: f?.early ?? null };
  };
  const flagged = (flag) => sk.filter((p) => forms.get(String(p.id))?.flag === flag).sort((a, b) => (flag === 'hot' ? -1 : 1) * (forms.get(String(a.id)).dev - forms.get(String(b.id)).dev));
  const hot = flagged('hot').slice(0, 3);
  const top = sk.filter((p) => !hot.includes(p)).slice(0, 4 - hot.length);
  const cold = flagged('cold').filter((p) => !top.includes(p)).slice(0, 1);
  return [...hot.map((p) => add(p, 'hot')), ...top.map((p) => add(p, 'top')), ...cold.map((p) => add(p, 'cold'))];
}

/** The starting goalie as a player to watch: season GSAx, last 5 starts (points on the season-line scale) and his hot/cold form. null without a form. */
export function goalieToWatch(recent, starter, forms) {
  if (!starter) return null;
  const f = forms?.get(String(starter.id));
  const pts = [];
  for (const list of Object.values(recent?.teams ?? {})) for (const g of list) for (const l of g.l) {
    if (String(l.id) === String(starter.id) && l.st && l.xga != null) pts.push([g.n, goalieSeasonPoints(l)]);
  }
  const l5 = pts.sort((a, b) => a[0] - b[0]).slice(-5).map((x) => x[1]);
  return { id: starter.id, name: starter.name, pos: 'G', why: 'starter', gsax: starter.gsax, confirmed: Boolean(starter.confirmed), l5, dev: f?.dev ?? null, l5avg: f?.l5avg ?? null, early: f?.early ?? null, flag: f?.flag ?? '' };
}
