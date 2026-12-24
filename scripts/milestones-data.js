// Writes seasons/milestones.json (src/milestones.js) for the Players page Milestones view.
// Career totals come from the NHL player landing, a few players per run (the closest first, then the stalest), kept in
// milestones-cache.json next to the other saved data. A mark reached this season is dated once from the game log and kept.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { getPlayer, getPlayerGameLog, getStandings } from '../src/nhlApi.js';
import { slimLanding, reachedMarks, reachedGame, leadGame, closeMarks, buildMilestones, recordLeaders, RECORD_KEYS, MILESTONES_VERSION } from '../src/milestones.js';

const readJson = async (f) => JSON.parse(await readFile(f, 'utf8').catch(() => 'null'));
const FETCH_PER_RUN = 120;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RECORDS_MS = 12 * 3600_000; // all-time lists are re-read this often
const STATS = 'https://api.nhle.com/stats/rest/en';
async function statsJson(url) {
  for (let i = 0; i < 5; i++) {
    const res = await fetch(url, { headers: { accept: 'application/json' } }).catch(() => null);
    if (res?.status === 429) { await sleep(2000 * (i + 1)); continue; }
    if (!res?.ok) return null;
    return res.json();
  }
  return null;
}
/** Top `limit` all-time (regular season, every season) for one category: [[playerId, name, total], ...]. The sort must be written without spaces. */
async function allTime(kind, stat, franchiseId = null, limit = 6) {
  const exp = `${franchiseId ? `franchiseId=${franchiseId} and ` : ''}gameTypeId=2 and seasonId<=20262027 and seasonId>=19171918`;
  const sort = JSON.stringify([{ property: stat, direction: 'DESC' }, { property: 'gamesPlayed', direction: 'ASC' }, { property: 'playerId', direction: 'ASC' }]);
  const j = await statsJson(`${STATS}/${kind}/summary?isAggregate=true&isGame=false&start=0&limit=${limit}&sort=${encodeURIComponent(sort)}&cayenneExp=${encodeURIComponent(exp)}`);
  return (j?.data ?? []).map((r) => [r.playerId, r.skaterFullName ?? r.goalieFullName, r[stat]]);
}
async function loadRecords(teams, now) {
  const tj = await statsJson(`${STATS}/team`);
  const franchise = {};
  for (const t of tj?.data ?? []) franchise[t.triCode] ??= t.franchiseId;
  const rec = { at: now, nhl: {}, fr: {} };
  for (const key of RECORD_KEYS) { const [kind, stat] = key.split(':'); rec.nhl[key] = await allTime(kind, stat); await sleep(150); }
  for (const t of teams) {
    if (!franchise[t]) continue;
    rec.fr[t] = {};
    for (const key of RECORD_KEYS) { const [kind, stat] = key.split(':'); rec.fr[t][key] = await allTime(kind, stat, franchise[t]); await sleep(120); }
  }
  return rec;
}
const REFRESH_MS = 6 * 3600_000; // a player is re-fetched at most this often, unless he is close to a mark

export async function writeMilestones({ season, outDir, totalPlayers, now = Date.now() }) {
  const cacheFile = join(outDir, 'milestones-cache.json');
  const cache = (await readJson(cacheFile)) ?? { v: MILESTONES_VERSION, season, players: {}, reached: [] };
  if (cache.v !== MILESTONES_VERSION || cache.season !== season) Object.assign(cache, { v: MILESTONES_VERSION, season, players: {}, reached: [] });
  const st = await getStandings();
  const teamGames = Object.fromEntries(st.standings.map((t) => [t.teamAbbrev.default, t.gamesPlayed]));
  const names = Object.fromEntries(st.standings.map((t) => [t.teamAbbrev.default, t.teamCommonName?.default ?? t.teamAbbrev.default]));
  // Who to fetch: every player with a game this season. Close-to-a-mark players first, then the stalest.
  const ids = Object.entries(totalPlayers ?? {}).filter(([, p]) => p.gp > 0).map(([id]) => id);
  const rank = (id) => {
    const c = cache.players[id];
    if (!c) return -1; // never fetched
    const age = now - (c.f ?? 0);
    const tg = teamGames[c.t];
    const near = tg != null && closeMarks(id, c, { teamGames: tg, left: 82 - tg }).some((x) => x.need <= 12);
    return near && age > 20 * 60_000 ? 0 : age > REFRESH_MS ? 1 : 9;
  };
  const todo = ids.map((id) => [id, rank(id)]).filter(([, r]) => r < 9).sort((a, b) => a[1] - b[1] || (cache.players[a[0]]?.f ?? 0) - (cache.players[b[0]]?.f ?? 0)).slice(0, FETCH_PER_RUN).map(([id]) => id);
  let fetched = 0;
  for (const id of todo) {
    if (fetched) await sleep(150);
    fetched++;
    const landing = await getPlayer(id).catch(() => null);
    const slim = slimLanding(landing, season);
    if (!slim) continue;
    cache.players[id] = { ...slim, f: now };
    for (const { stat, m } of reachedMarks(slim)) {
      if (cache.reached.some((x) => x.id === id && x.s === stat && x.m === m && !x.rec)) continue;
      const log = await getPlayerGameLog(id, season).catch(() => null);
      const hit = reachedGame(log, stat, m, slim.c[stat] - (slim.s[stat] ?? 0));
      if (hit) cache.reached.push({ id, n: slim.n, t: slim.t, p: slim.p === 'G' ? 'G' : 'S', s: stat, m, c: slim.c[stat], ...hit });
    }
  }
  // All-time leaders (NHL and each franchise): re-read twice a day. A failure keeps the old lists.
  if (!cache.records || now - cache.records.at > RECORDS_MS) {
    const rec = await loadRecords(Object.keys(teamGames), now).catch((err) => { console.warn(`Records failed: ${err.message}`); return null; });
    if (rec && Object.keys(rec.fr).length > 20 && Object.values(rec.nhl).every((l) => l.length)) cache.records = rec;
  }
  // Players who took the lead this season: dated once from the game log (only his games with that team count for a franchise record).
  cache.reached = cache.reached.filter((x) => !x.rec || x.rec.pid); // older record rows had no rival id: re-derived below
  const seasonOver = Object.values(teamGames).every((g) => g >= 82);
  for (const h of recordLeaders(cache.records, cache.players, { seasonOver })) {
    if (cache.reached.some((x) => x.id === h.id && x.s === h.stat && x.rec?.sc === h.sc)) continue;
    const r = cache.players[h.id];
    const log = await getPlayerGameLog(h.id, season).catch(() => null);
    const rv = cache.players[h.passed.id]; // an active runner-up keeps adding, so his own log decides when the lead changed
    const rlog = rv && (h.sc === 'NHL' || rv.t === h.sc) ? await getPlayerGameLog(h.passed.id, season).catch(() => null) : null;
    const rival = rlog ? { log: rlog, start: h.passed.v - ((h.sc === 'NHL' ? rv.s : rv.ts ?? rv.s)?.[h.stat] ?? 0), team: h.sc === 'NHL' ? null : h.sc } : { v: h.passed.v };
    const hit = leadGame(log, h.stat, h.start, h.sc === 'NHL' ? null : h.sc, rival);
    if (hit) cache.reached.push({ id: h.id, n: r.n, t: r.t, p: r.p === 'G' ? 'G' : 'S', s: h.stat, m: h.passed.v + 1, c: h.v, ...hit, rec: { sc: h.sc, nm: h.passed.name, v: h.passed.v, pid: h.passed.id } });
    await sleep(150);
  }
  await mkdir(outDir, { recursive: true });
  await writeFile(cacheFile, `${JSON.stringify(cache)}\n`);
  const out = buildMilestones({ players: cache.players, teamGames, reached: cache.reached, records: cache.records, names, asof: new Date(now).toISOString().slice(0, 10), season });
  const file = join(outDir, 'seasons', 'milestones.json');
  await mkdir(join(outDir, 'seasons'), { recursive: true });
  const text = `${JSON.stringify(out)}\n`;
  const changed = (await readFile(file, 'utf8').catch(() => null)) !== text;
  if (changed) await writeFile(file, text);
  console.log(`Milestones: fetched ${fetched} players, ${out.close.length} close, ${out.done.length} reached`);
  return changed ? 1 : 0;
}
