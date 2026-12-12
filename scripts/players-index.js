// Writes seasons/players-index.json (src/playersPage.js buildPlayersIndex): one short row per past player, for the Players page search.
// Built from the season files before the current one, so it only changes when a season ends; it is rebuilt when missing, when the
// version changes, or when it doesn't yet reach the latest finished season.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { buildPlayersIndex, PLAYERS_INDEX_VERSION } from '../src/playersPage.js';

const readJson = async (f) => JSON.parse(await readFile(f, 'utf8').catch(() => 'null'));

export async function writePlayersIndex({ season, outDir, pastDir }) {
  const name = join(outDir, 'seasons', 'players-index.json');
  const last = season - 10001;
  const prev = await readJson(name);
  if (prev?.v === PLAYERS_INDEX_VERSION && prev.through === last) return 0;
  const bySeason = {};
  for (let s = 20092010; s <= last; s += 10001) {
    const f = (await readJson(join(outDir, 'seasons', `${s}.json`))) ?? (await readJson(join(pastDir, `${s}.json`)));
    if (f?.players) bySeason[s] = f.players;
  }
  if (!bySeason[last]) return 0; // the latest finished season isn't available yet; try again next run
  await mkdir(join(outDir, 'seasons'), { recursive: true });
  await writeFile(name, `${JSON.stringify({ v: PLAYERS_INDEX_VERSION, through: last, players: buildPlayersIndex(bySeason) })}\n`);
  console.log('Players index written');
  return 1;
}
