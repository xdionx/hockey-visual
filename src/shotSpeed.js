// Shot speed on a goal, estimated from the NHL tracking sprite (about 10 puck positions a second, 12 units per foot).
// The estimate is the puck's fastest single-frame move on its way into the net. Checked against 546 goals with an NHL EDGE
// measured speed (2024-25 and 2025-26): typically within 1 mph, but it can miss when the tracking is off.
// Not displayed: it was not consistent enough. Replays keep the number and its confidence as hidden data.

const FPS = 10;
const UNITS_PER_FOOT = 12;
const MPH = (unitsPerFrame) => (unitsPerFrame * FPS / UNITS_PER_FOOT) * (3600 / 5280);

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

// Smallest angle between two headings, in degrees.
const turn = (a, b) => Math.abs(((b - a + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) * 180 / Math.PI;

/**
 * The speed of the shot that scored, from the sprite's frames ({ "1": [x, y] } is the puck): { mph (unrounded), confidence } or
 * null. Confidence runs 0 to 100 and starts at 100, less points for what goes with misses in the checked goals: no neighbouring
 * frame at a similar speed and heading, the fast frame well before the line, a tip or deflection, a slow or long-range shot.
 * Of 254 goals held back from tuning, 97% of those scoring 80+ were within 5 mph, against 74% under 60.
 */
export function estimateShot(frames, shotType = null) {
  const goal = lineCrossing(frames);
  if (goal == null) return null;
  const moves = [];
  for (let i = Math.max(1, goal - LOOK_BACK + 1); i <= goal; i++) {
    const a = frames[i - 1]?.['1'], b = frames[i]?.['1'];
    if (a && b) moves.push({ i, a, b, v: MPH(Math.hypot(b[0] - a[0], b[1] - a[1])), h: Math.atan2(b[1] - a[1], b[0] - a[0]) });
  }
  if (!moves.length) return null;
  // Drop everything before the last lull that follows a fast puck (a pass, or a first shot before the rebound).
  let from = 0, slow = 0, wasFast = false;
  moves.forEach(({ v }, i) => {
    if (v < SLOW) { slow++; return; }
    if (slow >= LULL && wasFast && moves.slice(i).some((m) => m.v >= SLOW)) from = i;
    slow = 0;
    if (v >= FAST) wasFast = true;
  });
  const peak = moves.reduce((best, m, i) => (i >= from && (best < 0 || m.v >= moves[best].v) ? i : best), -1);
  const top = moves[peak];
  const alike = (m) => m && turn(top.h, m.h) < 12;
  const support = Math.max(0, ...[moves[peak - 1], moves[peak + 1]].filter(alike).map((m) => m.v / top.v));
  const backed = [moves[peak - 1], moves[peak + 1]].some((m) => alike(m) && m.v > 0.7 * top.v);
  const net = frames[goal]['1'][0] > 1200 ? 2268 : 132;
  const feet = Math.hypot(top.a[0] - net, top.a[1] - 510) / UNITS_PER_FOOT;
  let confidence = 100;
  if (!backed) confidence -= 25;
  if (support < 0.8) confidence -= 25;
  if (goal - top.i >= 4) confidence -= 20;
  if (/tip|deflect|redirect/i.test(shotType ?? '')) confidence -= 45; // EDGE clocks the puck off the stick that tipped it
  if (top.v < 75) confidence -= 15;
  if (feet >= 40) confidence -= 10;
  return { mph: top.v, confidence: Math.max(0, confidence) };
}
