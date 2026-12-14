// Writes seasons/milestones.json (src/milestones.js) for the Players page Milestones view.
// Career totals come from the NHL player landing, a few players per run (the closest first, then the stalest), kept in
// milestones-cache.json next to the other saved data. A mark reached this season is dated once from the game log and kept.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { getPlayer, getPlayerGameLog, getStandings } from '../src/nhlApi.js';
import { slimLanding, reachedMarks, reachedGame, closeMarks, buildMilestones, MILESTONES_VERSION } from '../src/milestones.js';

const readJson = async (f) => JSON.parse(await readFile(f, 'utf8').catch(() => 'null'));
const FETCH_PER_RUN = 120;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const REFRESH_MS = 6 * 3600_000; // a player is re-fetched at most this often, unless he is close to a mark

export async function writeMilestones({ season, outDir, totalPlayers, now = Date.now() }) {
  const cacheFile = join(outDir, 'milestones-cache.json');
  const cache = (await readJson(cacheFile)) ?? { v: MILESTONES_VERSION, season, players: {}, reached: [] };
  if (cache.v !== MILESTONES_VERSION || cache.season !== season) Object.assign(cache, { v: MILESTONES_VERSION, season, players: {}, reached: [] });
  const st = await getStandings();
  const teamGames = Object.fromEntries(st.standings.map((t) => [t.teamAbbrev.default, t.gamesPlayed]));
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
      if (cache.reached.some((x) => x.id === id && x.s === stat && x.m === m)) continue;
      const log = await getPlayerGameLog(id, season).catch(() => null);
      const hit = reachedGame(log, stat, m, slim.c[stat] - (slim.s[stat] ?? 0));
      if (hit) cache.reached.push({ id, n: slim.n, t: slim.t, p: slim.p === 'G' ? 'G' : 'S', s: stat, m, c: slim.c[stat], ...hit });
    }
  }
  await mkdir(outDir, { recursive: true });
  await writeFile(cacheFile, `${JSON.stringify(cache)}\n`);
  const out = buildMilestones({ players: cache.players, teamGames, reached: cache.reached, asof: new Date(now).toISOString().slice(0, 10), season });
  const file = join(outDir, 'seasons', 'milestones.json');
  await mkdir(join(outDir, 'seasons'), { recursive: true });
  const text = `${JSON.stringify(out)}\n`;
  const changed = (await readFile(file, 'utf8').catch(() => null)) !== text;
  if (changed) await writeFile(file, text);
  console.log(`Milestones: fetched ${fetched} players, ${out.close.length} close, ${out.done.length} reached`);
  return changed ? 1 : 0;
}
