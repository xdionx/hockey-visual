// Goal finder data: seasons/<season>-goals.json (src/goalFinder.js). Past seasons ship in seed/goals/; the current
// season starts from its seed and adds finished games from the saved box scores, a few per run.
//
//   node scripts/goals-data.js <season> [...]            builds whole seasons into seed/goals/
//   node scripts/goals-data.js --firsts <season> [...]   fills public/goals/firsts.json (first NHL goals and points)
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { getPlayByPlay, getLanding, getPlayer, getPlayerGameLog } from '../src/nhlApi.js';
import { goalsFromGame, goalsFile, mergeFirsts, unknownFirsts, beforeSeason, firstsOf, GOALS_VERSION, FIRST_GOALS_SEASON } from '../src/goalFinder.js';

const SEED = fileURLToPath(new URL('../seed/goals/', import.meta.url));
const PER_RUN = 80;
const FIRSTS_SEED = fileURLToPath(new URL('../public/goals/firsts.json', import.meta.url)); // also read by the page
const FIRSTS_PER_RUN = 60;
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
  const { info, rows, names, teams, fights } = goalsFromGame(pbp, await retry(() => getLanding(id)));
  file.games[id] = [...info, rows, fights];
  Object.assign(file.names, names);
  Object.assign(file.teams, teams);
  return true;
}
/** Looks up first goals / points for up to `limit` players of a goals file and records them in `firsts`. */
async function addFirsts(firsts, file, season, limit) {
  const known = (firsts[season] ??= {});
  const todo = unknownFirsts(file, known).slice(0, limit);
  let n = 0;
  await Promise.all([0, 1, 2].map(async () => {
    while (n < todo.length) {
      const id = todo[n++];
      try {
        const before = beforeSeason(await retry(() => getPlayer(id)), season);
        const logs = [];
        if (before && (!before.goals || !before.points)) {
          for (const type of [2, 3]) {
            const log = await retry(() => getPlayerGameLog(id, season, type)).catch((err) => { if (/\b404\b/.test(err.message)) return null; throw err; });
            // Read from the raw rows: the slimmed log drops a goalie's goals and assists.
            logs.push({ games: (log?.gameLog ?? []).map((x) => ({ id: x.gameId, date: x.gameDate, g: x.goals ?? 0, a: x.assists ?? 0, p: (x.goals ?? 0) + (x.assists ?? 0) })) });
          }
        }
        if (before) known[id] = firstsOf(before, logs);
      } catch (err) {
        console.warn(`Firsts ${id} failed: ${err.message}`);
      }
      await sleep(100);
    }
  }));
  return todo.length;
}

/** seasons/goal-firsts.json: the shipped list plus players found since, a few per run. */
async function writeFirsts(dir, season) {
  const out = join(dir, 'goal-firsts.json');
  const before = await readFile(out, 'utf8').catch(() => '');
  const firsts = mergeFirsts(await readJson(FIRSTS_SEED), await readJson(out));
  let left = FIRSTS_PER_RUN;
  // Newest season first: that's where the new firsts are.
  for (let s = season; s >= FIRST_GOALS_SEASON && left > 0; s -= 10001) {
    const file = await load(dir, s);
    if (file) left -= await addFirsts(firsts, file, s, left);
  }
  const text = JSON.stringify(firsts);
  if (text === before) return 0;
  await writeFile(out, text);
  return 1;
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
  return changed + await writeFirsts(dir, season);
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
  const [mode, ...rest] = process.argv.slice(2);
  if (mode === '--firsts') {
    // Fill public/goals/firsts.json for the seasons named (from the seed goal files).
    const firsts = (await readJson(FIRSTS_SEED)) ?? {};
    for (const s of rest.map(Number)) {
      const file = await load(SEED, s);
      // Saved after every batch, so a stopped run picks up where it left off.
      for (let n; (n = await addFirsts(firsts, file, s, 100)); ) {
        await writeFile(FIRSTS_SEED, JSON.stringify(firsts));
        console.log(`${s}: looked up ${n}, ${unknownFirsts(file, firsts[s]).length} still open`);
        if (n < 100) break;
      }
    }
  } else for (const s of process.argv.slice(2)) await buildSeason(Number(s));
}
