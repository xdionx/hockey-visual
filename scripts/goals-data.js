// Goal finder data: seasons/<season>-goals.json (src/goalFinder.js). Past seasons ship in seed/goals/; the current
// season starts from its seed and adds finished games from the saved box scores, a few per run.
//
//   node scripts/goals-data.js <season> [...]   builds whole seasons into seed/goals/
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { getPlayByPlay, getLanding } from '../src/nhlApi.js';
import { goalsFromGame, goalsFile, GOALS_VERSION, FIRST_GOALS_SEASON } from '../src/goalFinder.js';

const SEED = fileURLToPath(new URL('../seed/goals/', import.meta.url));
const PER_RUN = 80;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = async (f) => JSON.parse(await readFile(f, 'utf8').catch(() => 'null'));
const empty = (season) => ({ v: GOALS_VERSION, season, names: {}, teams: {}, games: {} });

async function retry(fn) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (err) {
      if (i >= 5 || /\b404\b/.test(err.message)) throw err;
      await sleep(2000 * (i + 1));
    }
  }
}
async function addGame(file, id) {
  const pbp = await retry(() => getPlayByPlay(id));
  if (!['OFF', 'FINAL'].includes(pbp?.gameState)) return false;
  const { info, rows, names, teams } = goalsFromGame(pbp, await retry(() => getLanding(id)));
  file.games[id] = [...info, rows];
  Object.assign(file.names, names);
  Object.assign(file.teams, teams);
  return true;
}
async function load(dir, season) {
  const f = await readJson(join(dir, goalsFile(season)));
  return f?.v === GOALS_VERSION ? f : null;
}

/** Called by scripts/update-data.js. Returns the number of files changed. */
export async function writeGoals({ season, outDir, today }) {
  const dir = join(outDir, 'seasons');
  await mkdir(dir, { recursive: true });
  let changed = 0;
  for (let s = FIRST_GOALS_SEASON; s < season; s += 10001) {
    if (await load(dir, s)) continue;
    const seed = await load(SEED, s);
    if (seed) { await writeFile(join(dir, goalsFile(s)), JSON.stringify(seed)); changed++; }
  }
  const saved = await load(dir, season);
  const file = saved ?? (await load(SEED, season)) ?? empty(season);
  const before = saved ? JSON.stringify(saved) : '';
  // Re-read the last two days too: clips and scoring corrections can arrive after the horn.
  const recent = new Date(Date.parse(`${today}T12:00:00Z`) - 2 * 86400_000).toISOString().slice(0, 10);
  let fetched = 0;
  for (const name of (await readdir(join(outDir, 'games'))).filter((n) => n.endsWith('.json')).sort()) {
    const id = name.slice(0, -5);
    if (!id.startsWith(String(season).slice(0, 4)) || !['02', '03'].includes(id.slice(4, 6))) continue;
    const have = file.games[id];
    if (have && have[0] < recent) continue;
    const g = await readJson(join(outDir, 'games', name));
    if (g?.status?.state !== 'final') continue;
    if (fetched >= PER_RUN) break;
    fetched++;
    try { await addGame(file, id); } catch (err) { console.warn(`Goals ${id} failed: ${err.message}`); }
    await sleep(200);
  }
  if (Object.keys(file.games).length && JSON.stringify(file) !== before) {
    await writeFile(join(dir, goalsFile(season)), JSON.stringify(file));
    changed++;
  }
  return changed;
}

/** Every game of a season (1,312 regular season games and the playoff series). */
async function buildSeason(season) {
  const y = String(season).slice(0, 4);
  const ids = [];
  for (let i = 1; i <= 1312; i++) ids.push(`${y}02${String(i).padStart(4, '0')}`);
  for (let r = 1; r <= 4; r++) for (let s = 1; s <= 2 ** (4 - r); s++) for (let g = 1; g <= 7; g++) ids.push(`${y}030${r}${s}${g}`);
  const file = (await load(SEED, season)) ?? empty(season);
  let n = 0;
  let failed = 0;
  await Promise.all([0, 1, 2, 3].map(async () => {
    while (n < ids.length) {
      const id = ids[n++];
      if (file.games[id]) continue;
      try { await addGame(file, id); } catch (err) { if (!/\b404\b/.test(err.message)) failed++; }
    }
  }));
  file.games = Object.fromEntries(Object.entries(file.games).sort(([a], [b]) => a.localeCompare(b)));
  await mkdir(SEED, { recursive: true });
  await writeFile(join(SEED, goalsFile(season)), JSON.stringify(file));
  console.log(`${season}: ${Object.keys(file.games).length} games, ${Object.values(file.games).reduce((a, g) => a + g[3].length, 0)} goals, ${failed} failed`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  for (const s of process.argv.slice(2)) await buildSeason(Number(s));
}
