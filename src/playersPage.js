// Players page: season top lists, the past-two-weeks lists, and player search (active and past players).
// Pure logic (no DOM, no fetching). Ranking is the scorecard rating (RTG, the number on the player cards; goalies use the goalie
// season rating), never a second score. The "past 2 weeks" window is each team's last RECENT_WINDOW games, because the recent file
// (src/seasonStats.js) keeps player lines per team game, not per date; 6 games is about two weeks of NHL play.
import { perGame, leagueRate, scoringBase, leagueSavePct, minOfAvg, recentAll, emptySeason } from './seasonStats.js';

export const PLAYERS_INDEX_VERSION = 1;
export const RECENT_WINDOW = 6;
export const SEASON_SIZE = { F: 10, D: 5, G: 5 };
export const RECENT_SIZE = { F: 10, D: 5, G: 5 };
export const RECENT_MIN_GP = 4; // skaters; goalies need RECENT_MIN_GS starts
export const RECENT_MIN_GS = 3;

export const grp = (p) => (p === 'D' ? 'D' : p === 'G' ? 'G' : 'F');

/**
 * A goalie's GAA (goals against per 60 minutes), SV% (saves over shots, as on the goalie card) and SV% vs exp (the gap, in
 * percentage points, between his SV% and the save % an average goalie would have on the same shots, from xGA). null when unknown.
 */
export function goalieStats(r) {
  const sv = r.sa ? 1 - (r.sg ?? r.ga ?? 0) / r.sa : null;
  const expSv = r.sa && r.xga != null ? 1 - r.xga / r.sa : null;
  return { gaa: r.toi ? ((r.ga ?? 0) * 3600) / r.toi : null, sv, svx: sv != null && expSv != null ? (sv - expSv) * 100 : null };
}

/** One ranked row per player with a rating: { id, name, team, pos (F/D/G), gp, rtg, g, a, rookie }. */
function rows(total, { minGp, minGs, rookies }) {
  const rate = leagueRate(total);
  const base = scoringBase(total);
  const lgSv = leagueSavePct(total);
  const out = [];
  for (const [id, r] of Object.entries(total?.players ?? {})) {
    const a = perGame(r, rate, base, r.p === 'G' ? lgSv : null);
    if (a?.ratingAvg == null) continue;
    const pos = grp(r.p);
    if (pos === 'G' ? (r.gs ?? r.gp) < minGs : r.gp < minGp) continue;
    out.push({ id: String(id), name: r.n, team: r.t, pos, gp: r.gp, rtg: a.ratingAvg, g: r.g ?? 0, a: (r.a1 ?? 0) + (r.a2 ?? 0), rookie: rookies?.has(String(id)) ?? false, ...(pos === 'G' ? goalieStats(r) : {}) });
  }
  return out;
}

const rank = (list) => {
  list.sort((a, b) => b.rtg - a.rtg || b.gp - a.gp || a.name.localeCompare(b.name));
  return list;
};

/** Defaults for the season lists: the Momentum stats page minimums (1/4 of a team's games for skaters, 1/5 for goalie starts). */
export const seasonMins = (total) => ({ minGp: minOfAvg(total, 0.25), minGs: minOfAvg(total, 0.2) });

/** Season lists { F, D, G }, each ranked best first. team: tricode or '', rookiesOnly filters to rookies. size 0 = all. */
export function seasonLists(total, { rookies = new Set(), team = '', rookiesOnly = false, size = SEASON_SIZE } = {}) {
  const all = rows(total, { ...seasonMins(total), rookies });
  return pick(all, { team, rookiesOnly, size });
}

/** Past-two-weeks lists from the recent file: each team's last `window` games, ranked by average rating (games played shown). */
export function recentLists(recent, { rookies = new Set(), team = '', rookiesOnly = false, size = RECENT_SIZE, window = RECENT_WINDOW } = {}) {
  const total = recentAll(recent, window) ?? emptySeason(recent?.season ?? 0);
  // Rate and the league save% come from the window itself, which is what a goalie's season-rating formula needs per game.
  const all = rows(total, { minGp: RECENT_MIN_GP, minGs: RECENT_MIN_GS, rookies });
  // A goalie's season total uses the season-line scale (goalieSeasonPoints, 7.3 + 2.0 per goal saved above expected, which runs
  // above 10 on a hot week). The past-2-weeks list shows the average of the game ratings instead, the numbers in his game log.
  const games = new Map();
  for (const list of Object.values(recent?.teams ?? {})) {
    for (const g of list.slice(-window)) for (const l of g.l) if (l.pos === 'G' && l.rating != null) { const a = games.get(String(l.id)) ?? [0, 0]; games.set(String(l.id), [a[0] + l.rating, a[1] + 1]); }
  }
  for (const r of all) if (r.pos === 'G' && games.has(r.id)) { const [s, n] = games.get(r.id); r.rtg = s / n; }
  return pick(all, { team, rookiesOnly, size });
}

function pick(all, { team, rookiesOnly, size }) {
  const out = { F: [], D: [], G: [] };
  for (const r of rank(all)) {
    if (team && r.team !== team) continue;
    if (rookiesOnly && !r.rookie) continue;
    out[r.pos].push(r);
  }
  for (const k of Object.keys(out)) if (size?.[k]) out[k] = out[k].slice(0, size[k]);
  return out;
}

export const teamsOf = (total) => [...new Set(Object.values(total?.players ?? {}).map((p) => p.t).filter(Boolean))].sort();

/**
 * Past players for the search (seasons/players-index.json): everyone in the season files before the current one, one short row
 * each: [id, name, pos (F/D/G), last team, first season start year, last season end year, games played]. Only the seasons we
 * have are covered (2009-10 on), so a player's earlier years are missing.
 */
export function buildPlayersIndex(bySeason) {
  const m = {};
  for (const s of Object.keys(bySeason).map(Number).sort((a, b) => a - b)) {
    for (const [id, r] of Object.entries(bySeason[s] ?? {})) {
      const o = (m[id] ??= { n: r.n, p: grp(r.p), gp: 0, a: s, b: s, t: r.t });
      o.gp += r.gp ?? 0;
      o.b = s;
      o.t = r.t ?? o.t;
      o.n = r.n || o.n;
    }
  }
  return Object.entries(m).map(([id, o]) => [id, o.n, o.p, o.t, Math.floor(o.a / 10000), Math.floor(o.b / 10000) + 1, o.gp]);
}

const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Search by name (accents ignored, every word must match). current: the current season's players object (they are the "active"
 * players); past: the index rows. Past players only appear when activeOnly is false. Most games first.
 * Returns { active: [{id,name,team,pos,gp,rtg,rookie}], past: [{id,name,team,pos,from,to,gp}] }.
 */
export function searchPlayers(q, { current = {}, past = [], activeOnly = true, ratings = {}, rookies = new Set(), limit = 6 } = {}) {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (words.join('').length < 2) return { active: [], past: [] };
  const hit = (name) => { const f = fold(name); return words.every((w) => f.includes(w)); };
  const active = Object.entries(current)
    .filter(([, r]) => hit(r.n))
    .map(([id, r]) => ({ id, name: r.n, team: r.t, pos: grp(r.p), gp: r.gp, rtg: ratings[id] ?? null, rookie: rookies.has(id) }))
    .sort((a, b) => b.gp - a.gp)
    .slice(0, limit);
  if (activeOnly) return { active, past: [] };
  const ids = new Set(Object.keys(current));
  const old = past.filter((r) => !ids.has(String(r[0])) && hit(r[1]))
    .sort((a, b) => b[6] - a[6])
    .slice(0, limit)
    .map((r) => ({ id: String(r[0]), name: r[1], pos: r[2], team: r[3], from: r[4], to: r[5], gp: r[6] }));
  return { active, past: old };
}
