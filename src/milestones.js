// Milestone watch (Players page > Milestones): career marks players are about to reach, and ones reached this season.
// Pure logic (no DOM, no fetching). Career totals come from the NHL player landing (whole career, our season files only reach 2009-10).
// Design and data check: project files milestones/ (STATUS.md).

export const MILESTONES_VERSION = 1;
export const CUR_WEIGHT = 1; // this season's pace counts fully
export const PREV_WEIGHT = 0.5; // last season's pace counts half

/** Stats we track per player (NHL landing names). */
export const STATS = { S: ['goals', 'assists', 'points', 'gamesPlayed'], G: ['wins', 'shutouts', 'gamesPlayed'] };
const range = (a, b, step) => Array.from({ length: Math.floor((b - a) / step) + 1 }, (_, i) => a + i * step);
const MARKS = {
  S: { goals: range(100, 1000, 100), assists: range(300, 1300, 100), points: range(300, 1800, 100), gamesPlayed: [500, ...range(1000, 1700, 100)] },
  G: { wins: [100, 200, 250, 300, 350, 400, 450, 500, 550], shutouts: [25, 50, 75], gamesPlayed: [500, ...range(1000, 1200, 100)] },
};
export const kindOf = (pos) => (pos === 'G' ? 'G' : 'S');
export const marksFor = (stat, pos) => MARKS[kindOf(pos)][stat] ?? [];

/** Sums the NHL regular-season rows of one season from a landing's seasonTotals into { goals, assists, points, gamesPlayed, wins, shutouts }. */
export function seasonSum(landing, season, team = null) {
  const out = {};
  for (const s of landing?.seasonTotals ?? []) {
    if (s.season !== season || s.leagueAbbrev !== 'NHL' || s.gameTypeId !== 2) continue;
    if (team && s.teamName?.default !== team) continue;
    for (const k of ['goals', 'assists', 'points', 'gamesPlayed', 'wins', 'shutouts']) out[k] = (out[k] ?? 0) + (s[k] ?? 0);
  }
  return out;
}

/** The slim record kept per player: career totals plus this and last season. null when the landing has no career totals. */
export function slimLanding(landing, season, prevSeason = season - 10001) {
  const c = landing?.careerTotals?.regularSeason;
  if (!c) return null;
  const pick = (o) => Object.fromEntries(['goals', 'assists', 'points', 'gamesPlayed', 'wins', 'shutouts'].filter((k) => o?.[k] != null).map((k) => [k, o[k]]));
  return {
    n: `${landing.firstName?.default ?? ''} ${landing.lastName?.default ?? ''}`.trim(),
    t: landing.currentTeamAbbrev ?? null,
    p: landing.position ?? 'C',
    c: pick(c),
    s: seasonSum(landing, season),
    ts: seasonSum(landing, season, landing.fullTeamName?.default), // this season with his current team only (franchise records)
    v: seasonSum(landing, prevSeason),
  };
}

const prevMark = (stat, m) => (stat === 'gamesPlayed' ? 100 : stat === 'wins' ? (m > 200 ? 50 : 100) : stat === 'shutouts' ? 25 : 100);

/**
 * Marks a player is projected to reach before the season ends. teamGames = games the team has played, left = games it has left.
 * Pace = this season's per-game rate (last season at half weight), times the share of team games he plays. Sorted by ETA.
 */
export function closeMarks(id, r, { teamGames, left }) {
  const gp = r.s.gamesPlayed ?? 0;
  if (!gp || left <= 0) return [];
  const pg = r.v.gamesPlayed ?? 0;
  const share = Math.min(1, gp / Math.max(1, teamGames));
  const out = [];
  for (const stat of STATS[kindOf(r.p)]) {
    const c = r.c[stat] ?? 0;
    const m = marksFor(stat, r.p).find((x) => x > c);
    if (m == null) continue;
    const need = m - c;
    const rate = stat === 'gamesPlayed' ? 1 : ((r.s[stat] ?? 0) * CUR_WEIGHT + (r.v[stat] ?? 0) * PREV_WEIGHT) / (gp * CUR_WEIGHT + pg * PREV_WEIGHT);
    if (rate <= 0) continue;
    const games = need / rate;
    const eta = Math.max(1, Math.round(games / share));
    if (games / share <= left) out.push({ id: String(id), n: r.n, t: r.t, p: kindOf(r.p), s: stat, m, c, need, eta, lo: m - prevMark(stat, m) });
  }
  return out;
}

/** Marks crossed this season: career total now is at or past the mark, and at the start of the season it was below it. */
export function reachedMarks(r) {
  const out = [];
  for (const stat of STATS[kindOf(r.p)]) {
    const c = r.c[stat] ?? 0;
    const start = c - (r.s[stat] ?? 0);
    for (const m of marksFor(stat, r.p)) if (c >= m && start < m) out.push({ stat, m });
  }
  return out;
}

/** Date and game a mark was reached, from a regular-season game log (newest first, as the NHL returns it). */
export function reachedGame(log, stat, m, startTotal, team = null) {
  let run = startTotal;
  for (const g of [...(log?.gameLog ?? [])].reverse()) {
    if (team && g.teamAbbrev !== team) continue;
    run += stat === 'gamesPlayed' ? 1 : stat === 'wins' ? (g.decision === 'W' ? 1 : 0) : stat === 'shutouts' ? (g.goalsAgainst === 0 && g.decision === 'W' ? 1 : 0) : g[stat] ?? 0;
    if (run >= m) return { d: g.gameDate, o: g.opponentAbbrev, ha: g.homeRoadFlag, g: g.gameId };
  }
  return null;
}

/** Builds the published file from the per-player cache and the standings' team games played. */
export function buildMilestones({ players, teamGames, reached = [], asof, season, games = 82, records = null, names = {} }) {
  const close = [];
  for (const [id, r] of Object.entries(players)) {
    const tg = teamGames[r.t];
    if (tg == null) continue;
    const best = closeMarks(id, r, { teamGames: tg, left: games - tg });
    close.push(...best);
  }
  if (records) close.push(...recordChase(records, players, teamGames));
  close.sort((a, b) => a.eta - b.eta || a.need - b.need || a.n.localeCompare(b.n));
  const seasonOver = Object.values(teamGames).length > 0 && Object.values(teamGames).every((g) => g >= games);
  const done = reached.filter((r) => !r.rec || seasonOver || !teammates(players, r.id, r.rec.pid)).sort((a, b) => b.d.localeCompare(a.d) || b.m - a.m);
  return { v: MILESTONES_VERSION, season, asof, names, close, done };
}

const DAY = 86_400_000;
/** Marks reached in the last `days` days (relative to the file's date), newest first. All-time records stay `recordDays` days. */
export const recentDone = (done, asof, days = 14, recordDays = 60) => done.filter((r) => Date.parse(asof) - Date.parse(r.d) <= (r.rec ? recordDays : days) * DAY);

export const markLabel = (stat) => ({ goals: 'goals', assists: 'assists', points: 'points', gamesPlayed: 'games', wins: 'wins', shutouts: 'shutouts' }[stat] ?? stat);

/** The three headline marks: the biggest round numbers within about 8 games, one per player (skater points/goals/assists, goalie wins, then games). */
export function milestoneTiles(close, n = 3, maxEta = 8) {
  const weight = (r) => (r.rec ? (r.rec.sc === 'NHL' ? 1e6 : 2 * r.m) : r.m * (r.s === 'gamesPlayed' || r.s === 'shutouts' ? 0.5 : 1));
  const seen = new Set();
  const out = [];
  for (const r of close.filter((x) => x.eta <= maxEta).sort((a, b) => weight(b) - weight(a))) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    out.push(r);
    if (out.length === n) break;
  }
  return out;
}

// ── All-time records: becoming the NHL or franchise all-time leader in a category (Dion, 2026-12-24) ──
// Lists come from the NHL stats API (api.nhle.com .../summary, aggregated over every season), the top few per category for the NHL and
// for each team's franchise: { nhl: { 'skater:goals': [[id, name, total], ...] }, fr: { TBL: { ... } } }, best first.

/** Categories tracked for records: skater goals, assists, points; goalie wins, shutouts. */
export const RECORD_KEYS = ['skater:goals', 'skater:assists', 'skater:points', 'goalie:wins', 'goalie:shutouts'];

/** Two active teammates (same current team): the lead can swap back and forth, so it waits for the end of the regular season. */
const teammates = (players, a, b) => !!players[a] && !!players[b] && players[a].t === players[b].t;

const recScopes = (records) => [['NHL', records?.nhl ?? {}], ...Object.entries(records?.fr ?? {})];

/** Active players projected to pass the all-time leader before the season ends. Rows look like closeMarks rows, plus rec: { sc, nm, v }. */
export function recordChase(records, players, teamGames) {
  // Active teammates trading the lead wait until the regular season ends (Dion, 2026-12-24); the same player on another team (Stamkos now on NSH, Kucherov on TBL) doesn't count.
  const out = [];
  for (const [sc, byKey] of recScopes(records)) {
    for (const [key, list] of Object.entries(byKey)) {
      const stat = key.split(':')[1];
      const [, lname, lv] = list[0] ?? [];
      if (lv == null) continue;
      for (const [pid, name, v] of list.slice(1)) {
        const r = players[pid];
        if (teammates(players, pid, list[0][0])) continue;
        if (!r || (sc !== 'NHL' && r.t !== sc) || kindOf(r.p) !== (key.startsWith('goalie') ? 'G' : 'S')) continue;
        const gp = r.s?.gamesPlayed ?? 0;
        const tg = teamGames[r.t];
        if (!gp || tg == null) continue;
        const pg = r.v?.gamesPlayed ?? 0;
        const rate = ((r.s[stat] ?? 0) * CUR_WEIGHT + (r.v?.[stat] ?? 0) * PREV_WEIGHT) / (gp * CUR_WEIGHT + pg * PREV_WEIGHT);
        if (rate <= 0) continue;
        const need = lv - v + 1; // a tie is not the record
        const share = Math.min(1, gp / Math.max(1, tg));
        const games = need / rate / share;
        if (games <= 82 - tg) out.push({ id: String(pid), n: r.n, t: r.t, p: kindOf(r.p), s: stat, m: lv + 1, c: v, need, eta: Math.max(1, Math.round(games)), lo: 0, rec: { sc, nm: lname, v: lv } });
      }
    }
  }
  return out;
}

/**
 * Active players who now lead a list and took the lead this season (his total before the season was not above the runner-up's now).
 * Returns { id, sc, key, stat, v, start, passed: { id, name, v } } (to date the moment in the game log).
 */
export function recordLeaders(records, players, { seasonOver = false } = {}) {
  const out = [];
  for (const [sc, byKey] of recScopes(records)) {
    for (const [key, list] of Object.entries(byKey)) {
      const stat = key.split(':')[1];
      const [pid, , v] = list[0] ?? [];
      const [rid, rname, rv] = list[1] ?? [];
      const r = players[pid];
      if (!r || rv == null || v <= rv || (sc !== 'NHL' && r.t !== sc)) continue;
      if (teammates(players, pid, rid) && !seasonOver) continue; // active teammates swapping the lead: wait for the end of the regular season
      const start = v - ((sc === 'NHL' ? r.s : r.ts ?? r.s)?.[stat] ?? 0);
      if (start <= rv) out.push({ id: String(pid), sc, key, stat, v, start, passed: { id: String(rid), name: rname, v: rv } });
    }
  }
  return out;
}

const gameInc = (g, stat) => (stat === 'gamesPlayed' ? 1 : stat === 'wins' ? (g.decision === 'W' ? 1 : 0) : stat === 'shutouts' ? (g.goalsAgainst === 0 && g.decision === 'W' ? 1 : 0) : g[stat] ?? 0);

/**
 * The game in which a player passed a rival for the lead of a list. rival = { v } for someone whose total no longer changes, or
 * { log, start, team } for an active rival (his total at each date is counted too, since he kept adding). Ties don't count.
 */
export function leadGame(log, stat, start, team, rival) {
  const games = [...(log?.gameLog ?? [])].reverse().filter((g) => !team || g.teamAbbrev === team);
  const rg = rival.log ? [...(rival.log.gameLog ?? [])].reverse().filter((g) => !rival.team || g.teamAbbrev === rival.team) : [];
  if (start > (rival.log ? rival.start : rival.v)) return null; // already ahead before the season
  let run = start;
  for (const g of games) {
    run += gameInc(g, stat);
    const other = rival.log ? rg.filter((x) => x.gameDate <= g.gameDate).reduce((a, x) => a + gameInc(x, stat), rival.start) : rival.v;
    if (run > other) return { d: g.gameDate, o: g.opponentAbbrev, ha: g.homeRoadFlag, g: g.gameId };
  }
  return null;
}
