// Writes seasons/<season>-rookies.json (src/rookies.js) for the current season on every run, and for any past season whose file is
// missing or older than ROOKIES_VERSION. Draft info and birth dates come from the NHL player landing, saved once per player in
// rookie-bio.json (seed/rookie-bio.json holds everyone through 2026-27; new rookies are fetched, a few per run).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { buildHistory, rookieCandidates, rookieClasses, goalieClasses, buildRookies, ROOKIES_VERSION, FIRST_CLASS } from '../src/rookies.js';

const readJson = async (f) => JSON.parse(await readFile(f, 'utf8').catch(() => 'null'));
const FETCH_PER_RUN = 40;

async function landing(id) {
  for (let i = 0; i < 4; i++) {
    const res = await fetch(`https://api-web.nhle.com/v1/player/${id}/landing`, { headers: { accept: 'application/json' } }).catch(() => null);
    if (res?.status === 429) { await new Promise((r) => setTimeout(r, 2000 * (i + 1))); continue; }
    if (!res?.ok) return null;
    const j = await res.json();
    const d = j.draftDetails;
    const n = {};
    for (const t of j.seasonTotals ?? []) if (t.leagueAbbrev === 'NHL' && t.gameTypeId === 2) n[t.season] = (n[t.season] ?? 0) + (t.gamesPlayed ?? 0);
    return { b: j.birthDate ?? null, n, c: j.birthCountry ?? null, d: d ? [d.year, d.round, d.overallPick, d.teamAbbrev] : null };
  }
  return null;
}

/** season: current season (e.g. 20262027); outDir: scores-data checkout; pastDir: seasons-data checkout (seasons/<season>.json). */
export async function writeRookies({ season, outDir, pastDir, agingFile = new URL('../public/player/aging-data.json', import.meta.url), seedFile = new URL('../seed/rookie-bio.json', import.meta.url) }) {
  const aging = await readJson(agingFile);
  if (!aging) { console.warn('Rookies: no aging-data.json'); return 0; }
  const bioFile = join(outDir, 'rookie-bio.json');
  const bio = { ...(await readJson(seedFile)), ...(await readJson(bioFile)) };
  const bySeason = {};
  for (let s = 20092010; s <= season; s += 10001) {
    const f = (await readJson(join(outDir, 'seasons', `${s}.json`))) ?? (await readJson(join(pastDir, `${s}.json`)));
    if (f?.players) bySeason[s] = f.players;
  }
  if (!bySeason[season]) return 0;
  const hist = buildHistory(bySeason);
  // Birth dates and draft info for rookie-eligible players we haven't saved yet (the current class first).
  let fetched = 0;
  const missing = [];
  for (let s = season; s >= FIRST_CLASS; s -= 10001) for (const c of rookieCandidates(hist, s)) if (!bio[c.id]?.n && !missing.includes(c.id)) missing.push(c.id);
  for (const id of missing.slice(0, FETCH_PER_RUN)) {
    const b = await landing(id);
    if (b) { bio[id] = b; fetched++; }
    await new Promise((r) => setTimeout(r, 300));
  }
  if (fetched) await writeFile(bioFile, `${JSON.stringify(Object.fromEntries(Object.entries(bio).filter(([id]) => hist[id])))}\n`);
  const seasons = Object.keys(bySeason).map(Number).sort((a, b) => a - b);
  const classes = rookieClasses(hist, bio, seasons, aging);
  const gclasses = goalieClasses(hist, bio, seasons, aging);
  await mkdir(join(outDir, 'seasons'), { recursive: true });
  let written = 0;
  for (const s of seasons) {
    if (s < FIRST_CLASS) continue;
    const name = `${s}-rookies.json`;
    const prev = (await readJson(join(outDir, 'seasons', name))) ?? (await readJson(join(pastDir, name)));
    if (s !== season && prev?.v === ROOKIES_VERSION) continue;
    const file = buildRookies({ season: s, hist, bio, aging, classes, gclasses, prev });
    const strip = (x) => JSON.stringify({ ...x, built: null });
    if (prev && strip(prev) === strip(file)) continue;
    await writeFile(join(outDir, 'seasons', name), `${JSON.stringify(file)}\n`);
    written++;
  }
  console.log(`Rookies: ${written} files written, ${fetched} players fetched, ${Math.max(0, missing.length - fetched)} still missing`);
  return written;
}
