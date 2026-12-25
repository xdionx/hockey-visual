// Loads what the first-goal / first-point callouts need (src/firsts.js) and hands back marks for a game's goals.
// Returns what is known right away; when a player's history arrives, onChange runs so the page can redraw.
import { getData } from './data.js';
import { gameInfo, candidates, priorTotals, pointsBefore, firstMarks } from './src/firsts.js';

const cache = new Map(); // key -> history, or a pending marker
const RETRY_MS = 60_000;
let queue = Promise.resolve(); // one player at a time, gentle on the NHL API

async function load(id, info, gameId, date) {
  const prior = priorTotals(await getData(`players/${id}.json`), info);
  if (!prior) return { goals: null, points: null, season: null };
  // Only a player with no earlier points needs this season's game log.
  const season = prior.points ? null : pointsBefore(await getData(`gamelog/${id}/${info.season}/${info.type}.json`), date);
  return { ...prior, season };
}

export function firstsFor(gameId, date, goals, onChange) {
  const info = gameInfo(gameId);
  if (!info) return new Map();
  const history = new Map();
  for (const id of candidates(goals)) {
    const key = `${id}:${gameId}`;
    const hit = cache.get(key);
    if (hit?.data) history.set(id, hit.data);
    if (hit?.pending || (hit?.data && !hit.failed) || (hit?.failed && Date.now() - hit.at < RETRY_MS)) continue;
    cache.set(key, { pending: true });
    queue = queue.then(() => load(id, info, gameId, date)).then((data) => {
      cache.set(key, { data });
      if (data.goals === 0 || (data.points === 0 && data.season === 0)) onChange?.();
    }).catch(() => cache.set(key, { failed: true, at: Date.now() }));
  }
  return firstMarks(goals, history);
}
