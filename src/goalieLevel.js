// 3-year level on the goalie card: how good a goalie usually is (his past three seasons), against how he is playing now.
// Pure, no fetching. Tested on 2009-10 to 2025-26 (project files goalies/three-year-level and goalies/decline-signal):
// - Level: each past season's SV% against that season's NHL AVG, weighted by shots and by recency (5, 4, 3), pulled toward
//   average. Goalies in the top quarter beat the bottom quarter the next season in 15 of 15 seasons.
// - Outlook: the level counted as 3,000 shots, blended with this season's shots. Beat the level alone and the season
//   alone at 5, 10, 20 and 30 starts.
// - Workload flag: 33 or older, a regular (40%+ of starts) before, with a start share 12+ points below his past three seasons. 79% then lost the job or fell
//   well below NHL AVG within two seasons, against 56% without the drop. It stays out of the level.
export const RECENCY = [5, 4, 3];
export const MIN_SHOTS = 1500; // over the past three seasons
export const OUTLOOK_SHOTS = 3000;
export const FLAG = { age: 33, drop: 0.12, regular: 0.4, teamGames: 20, withDrop: 79, without: 56 };
const PRIOR = 10000; // average-goalie weight (shots x recency)
const TALENT_SD = 0.006; // how far a season's true level strays from the 3-year level
const Z80 = 1.28;
const MIN_NOW = 150; // shots this season before we call him hot or cold
const TOP = 0.0041, BOTTOM = -0.0009; // quarter cut-offs of the level across those seasons

const goalies = (file) => Object.entries(file?.players ?? {}).filter(([, r]) => r.p === 'G' && r.sa > 0);

/** Goals per shot across the season. */
export function shotGoalRate(file) {
  let sa = 0, sg = 0;
  for (const [, r] of goalies(file)) { sa += r.sa; sg += r.sg ?? 0; }
  return sa ? sg / sa : null;
}

/** Team games played so far in a season file: { STL: 38 }. */
export function teamGames(file) {
  const out = {};
  for (const g of file?.g ?? []) for (const t of [g[1], g[2]]) out[t] = (out[t] ?? 0) + 1;
  return out;
}

/** Age on February 1 of the season (20262027 -> Feb 1, 2027). */
export function seasonAge(birthDate, season) {
  if (!birthDate || !season) return null;
  const [y, m, d] = birthDate.split('-').map(Number);
  return Number(String(season).slice(4, 8)) - y - (m > 2 || (m === 2 && d > 1) ? 1 : 0);
}

/** One past season's row for a goalie: { season, sv, rel (SV% minus NHL AVG), sa, gs, share (of team games started) }. */
function seasonRow(s, id) {
  const r = s?.file?.players?.[id];
  if (!r || r.p !== 'G' || !r.sa || s.rate == null) return null;
  const sv = 1 - (r.sg ?? 0) / r.sa;
  const tg = s.games[r.t];
  return { season: s.file.season, sv, rel: sv - (1 - s.rate), sa: r.sa, gs: r.gs ?? 0, share: tg ? Math.min(1, (r.gs ?? 0) / tg) : null, complete: s.file.complete !== false };
}

const prep = (file) => (file ? { file, rate: shotGoalRate(file), games: teamGames(file) } : null);

/** Level against NHL AVG from the past seasons' rows, most recent first (null = did not play). Null under MIN_SHOTS. */
export function levelFrom(rows) {
  let w = 0, sum = 0, shots = 0;
  rows.forEach((r, i) => {
    if (!r) return;
    shots += r.sa;
    w += r.sa * RECENCY[i];
    sum += r.rel * r.sa * RECENCY[i];
  });
  return shots >= MIN_SHOTS ? sum / (w + PRIOR) : null;
}

/**
 * Everything the card shows. file = this season's totals, past = the three seasons before it, most recent first (null when missing).
 * { avg, level, outlook, rank: { rank, of, tied }, band: [lo, hi], status: 'hot' | 'cold' | 'level' | null, tier: 'top' | 'middle' | 'bottom',
 *   shots3, now: { sv, rel, sa, gs, share }, seasons: [oldest first], flag: { was, now } | null }
 * level, outlook and band are save percentages at this season's NHL AVG; level is null when he has too few shots.
 */
export function goalieLevel({ id, file, past, birthDate = null, minStarts = 5 }) {
  const cur = prep(file);
  const now = seasonRow(cur, id);
  if (!now) return null;
  const old = past.slice(0, 3).map(prep);
  const rowsOf = (gid) => old.map((s) => seasonRow(s, gid));
  const mine = rowsOf(id);
  const avg = 1 - cur.rate;
  const shots3 = mine.reduce((a, r) => a + (r?.sa ?? 0), 0);
  const out = { avg, now, shots3, seasons: mine.filter(Boolean).reverse(), level: null, outlook: null, rank: null, band: null, status: null, tier: null, flag: workloadFlag(now, mine, cur, file.players[id].t, seasonAge(birthDate, file.season)) };
  const rel = levelFrom(mine);
  if (rel == null) return out;
  const levels = goalies(file).filter(([gid, r]) => (r.gs ?? 0) >= minStarts && gid !== String(id)).map(([gid]) => levelFrom(rowsOf(gid))).filter((v) => v != null);
  const half = Z80 * Math.sqrt((cur.rate * avg) / now.sa + TALENT_SD ** 2);
  out.level = avg + rel;
  out.outlook = avg + (rel * OUTLOOK_SHOTS + now.rel * now.sa) / (OUTLOOK_SHOTS + now.sa);
  if (now.gs >= minStarts) out.rank = { rank: 1 + levels.filter((v) => v > rel).length, of: levels.length + 1, tied: levels.includes(rel) };
  out.band = [out.level - half, out.level + half];
  if (now.sa >= MIN_NOW) out.status = now.sv > out.band[1] ? 'hot' : now.sv < out.band[0] ? 'cold' : 'level';
  out.tier = rel >= TOP ? 'top' : rel <= BOTTOM ? 'bottom' : 'middle';
  return out;
}

/** Start share this season against his past three seasons (weighted by shots), for goalies old enough for it to matter. */
function workloadFlag(now, mine, cur, team, age) {
  if (age == null || age < FLAG.age || now.share == null || (cur.games[team] ?? 0) < FLAG.teamGames) return null;
  const rows = mine.filter((r) => r?.share != null && r.complete);
  const sa = rows.reduce((a, r) => a + r.sa, 0);
  if (sa < 1200) return null;
  const was = rows.reduce((a, r) => a + r.share * r.sa, 0) / sa;
  return was >= FLAG.regular && was - now.share >= FLAG.drop ? { was, now: now.share } : null;
}
