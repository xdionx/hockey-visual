// When a game's radio buttons are up: from a pregame show before puck drop, through the game,
// to the end of the post-game show. Browser-safe; storage is handed in (localStorage in the browser).

// Many teams' radio broadcasts start with a pregame show, so the buttons show up this long before puck drop.
export const RADIO_PREGAME_MS = 30 * 60_000;
// Post-game shows: the buttons stay this long after the game ends (Dion, 2026-12-12).
export const RADIO_POSTGAME_MS = 30 * 60_000;

const LIVE_KEY = 'radioLiveSeen'; // { [gameId]: last time this browser saw the game live (ms) }
const END_KEY = 'radioEndAt'; // { [gameId]: when the game ended (ms), fixed the first time it is seen final }
const SEEN_GAP_MS = 3 * 60_000; // seen live this recently before final: the page watched it end
const KEEP_MS = 2 * 86_400_000; // forget games after 2 days

/**
 * When a finished game probably ended, in ms. The NHL feed has no end time, so this goes from the scheduled
 * start and how the game ended: puck drop comes a few minutes after the listed start and a regulation game
 * runs about 2.5 hours with intermissions; regular-season OT adds ~10 min, a shootout ~18, each playoff OT ~35.
 */
export function gameEndEstimate(game) {
  const start = Date.parse(game.startTimeUTC ?? '');
  if (!Number.isFinite(start)) return NaN;
  // From the status label: "Final", "Final/OT", "Final/3OT", "Final/SO", playoffs "Final/2nd OT".
  const label = game.status?.label ?? '';
  const ots = Number(/(\d+)(?:st|nd|rd|th)? ?OT/.exec(label)?.[1]) || 1;
  let min = 155;
  if (/SO/.test(label)) min += 18;
  else if (/OT/.test(label)) min += game.gameType === 3 ? 18 + 35 * (ots - 1) : 10;
  return start + min * 60_000;
}

function save(store, key, map, now) {
  for (const [id, t] of Object.entries(map)) if (!(now - t < KEEP_MS)) delete map[id];
  store.set(key, map);
}

/**
 * When the finished game ended (ms). If this browser saw it live moments before it went final, that moment
 * (close to the real end); otherwise the estimate. Remembered the first time, so a reload doesn't move it.
 */
export function gameEndedAt(game, now, store) {
  const ends = store.get(END_KEY);
  if (Number.isFinite(ends[game.id])) return ends[game.id];
  const seen = store.get(LIVE_KEY)[game.id];
  const end = Number.isFinite(seen) && now - seen >= 0 && now - seen < SEEN_GAP_MS ? seen : gameEndEstimate(game);
  if (!Number.isFinite(end)) return NaN;
  ends[game.id] = end;
  save(store, END_KEY, ends, now);
  return end;
}

/** True while a game's radio could be on: RADIO_PREGAME_MS before the start, live, or RADIO_POSTGAME_MS after the end. */
export function radioWindowOpen(game, now, store) {
  const state = game.status?.state;
  if (state === 'live') {
    if (game.id != null && store) {
      const seen = store.get(LIVE_KEY);
      if (!(now - (seen[game.id] ?? 0) < 20_000)) { seen[game.id] = now; save(store, LIVE_KEY, seen, now); } // a write every 20 s is plenty
    }
    return true;
  }
  if (state === 'final') {
    if (game.id == null || !store) return false;
    const end = gameEndedAt(game, now, store);
    return Number.isFinite(end) && now < end + RADIO_POSTGAME_MS;
  }
  if (state !== 'pre') return false;
  const start = Date.parse(game.startTimeUTC ?? game.status?.startTimeUTC ?? '');
  return Number.isFinite(start) && now >= start - RADIO_PREGAME_MS;
}
