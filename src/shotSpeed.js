// Shot speed on a goal, estimated from the NHL tracking sprite (about 10 puck positions a second, 12 units per foot).
// The estimate is the puck's fastest single-frame move on its way into the net. Checked against 546 goals with an NHL EDGE
// measured speed (2024-25 and 2025-26): typically within 1 mph, but it can miss when the tracking is off.

const FPS = 10;
const UNITS_PER_FOOT = 12;
const MPH = (unitsPerFrame) => (unitsPerFrame * FPS / UNITS_PER_FOOT) * (3600 / 5280);

export const SHOT_MPH_MIN = 65;  // below this the fastest move is too often an earlier pass, so nothing is shown
export const SHOT_MPH_MILESTONE = 100; // above this the estimate waits for NHL EDGE, unless EDGE already has a shot this hard from the shooter
export const SHOT_MPH_MAX = 105;       // above this it always waits for NHL EDGE's measurement of the goal
export const EDGE_FIRST_SEASON = 2021; // EDGE shot speeds start in 2021-22

const LOOK_BACK = 25;                          // frames before the puck crosses the line
const FAST = 40, SLOW = 20, LULL = 4;          // mph, mph, frames: a fast puck that then slows this long was an earlier play
const AFTER_GOAL = 40;                         // a sprite runs about this many frames past the goal

/** The frame where the puck crosses a goal line between the posts (the crossing nearest to where goals sit in a sprite), or null. */
export function lineCrossing(frames) {
  let best = null;
  const usual = frames.length - 1 - AFTER_GOAL;
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1]?.['1'], b = frames[i]?.['1'];
    if (!a || !b) continue;
    for (const [line, dir] of [[132, -1], [2268, 1]]) {
      if (!((a[0] - line) * dir < 0 && (b[0] - line) * dir >= 0)) continue;
      const y = a[1] + ((line - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
      if (Math.abs(y - 510) <= 48 && (best == null || Math.abs(i - usual) < Math.abs(best - usual))) best = i;
    }
  }
  return best;
}

/** Estimated speed (mph, unrounded) of the shot that scored, from the sprite's frames ({ "1": [x, y] } is the puck), or null. */
export function estimateShotMph(frames) {
  const goal = lineCrossing(frames);
  if (goal == null) return null;
  const moves = [];
  for (let i = Math.max(1, goal - LOOK_BACK + 1); i <= goal; i++) {
    const a = frames[i - 1]?.['1'], b = frames[i]?.['1'];
    if (a && b) moves.push(MPH(Math.hypot(b[0] - a[0], b[1] - a[1])));
  }
  // Drop everything before the last lull that follows a fast puck (a pass, or a first shot before the rebound).
  let from = 0, slow = 0, wasFast = false;
  moves.forEach((v, i) => {
    if (v < SLOW) { slow++; return; }
    if (slow >= LULL && wasFast && Math.max(...moves.slice(i)) >= SLOW) from = i;
    slow = 0;
    if (v >= FAST) wasFast = true;
  });
  return moves.length ? Math.max(...moves.slice(from)) : null;
}

/** NHL EDGE's hardest shots for one player and season, slimmed: [{ game, period, time, mph }] (period and time as the box score shows them). */
export function slimHardestShots(raw, periodLabel) {
  return (raw?.hardestShots ?? []).map((s) => ({
    game: Number(String(s.gameCenterLink ?? '').split('/').pop()),
    period: periodLabel(s.periodDescriptor),
    time: String(s.timeInPeriod ?? '').replace(/^0/, ''),
    mph: s.shotSpeed?.imperial ?? null,
  })).filter((s) => s.game && s.mph != null);
}

/** EDGE's measured speed for the goal at { game, period, time } in a slimHardestShots list, or null. */
export function measuredMph(shots, goal) {
  return (shots ?? []).find((s) => s.game === Number(goal.game) && s.period === goal.period && s.time === goal.time)?.mph ?? null;
}

/**
 * What a replay shows for the goal, given the sprite's estimate and the shooter's EDGE hardest shots (only needed over
 * SHOT_MPH_MILESTONE): { mph, measured } or null. EDGE's own measurement of the goal wins over the estimate.
 */
export function shotReadout(estimate, shots = [], goal = null) {
  const mph = Math.round(estimate ?? 0);
  if (mph < SHOT_MPH_MIN) return null;
  if (mph <= SHOT_MPH_MILESTONE) return { mph, measured: false };
  const measured = goal ? measuredMph(shots, goal) : null;
  if (measured != null) return { mph: Math.round(measured), measured: true };
  return mph <= SHOT_MPH_MAX && shots.some((s) => s.mph >= SHOT_MPH_MILESTONE) ? { mph, measured: false } : null;
}
