// Hot hand / ice cold: a skater's last 5 game ratings against his games before them. Pure logic (no DOM, no fetching).
// Rule (project files hot-hand/STATUS.md): last-5 average minus the average of the earlier games, +1.0 or more = hot, -1.0 or
// less = cold, 15+ rated games. Backtest on 2026-27 (7,822 player-games): about a third of the gap carries into the next game
// (hot: +0.47 vs his own average, above it 62% of the time; cold: -0.31, 41%), so the badge means "above/below his normal".
import { grp } from './playersPage.js';
import { goalieSeasonPoints } from './seasonStats.js';

export const HOT_WINDOW = 5;
export const HOT_GAP = 1.0;
export const HOT_MIN_GP = 15;

// Goalies (last 5 STARTS, points per start on the goalie season-line scale, 7.3 + 2.0 per goal saved above expected). A start swings
// about 3 points (skater game: 1.3), and the swing is lopsided: bad nights run deeper than good ones. So the gaps are wider and
// not symmetric: +2.0 or more = hot, -3.0 or less = cold, each about 7-8% of start windows. 10+ starts. Backtest: hot goalies did not carry
// into the next start (43% above his own average), cold ones did (67% below it).
export const GOALIE_HOT = 2.0;
export const GOALIE_COLD = -3.0;
export const GOALIE_MIN_STARTS = 10;

const r1 = (x) => Math.round(x * 10) / 10;

/** Form from the last 5 ratings (oldest first) and the season's rating total and count (which include those 5). null when not enough games. */
export function formFromTotals(last5, rt, rn, goalie = false) {
  if (!Array.isArray(last5) || last5.length < HOT_WINDOW || rn == null || rn < (goalie ? GOALIE_MIN_STARTS : HOT_MIN_GP) || rt == null) return null;
  const l5 = last5.slice(-HOT_WINDOW);
  const sum = l5.reduce((a, b) => a + b, 0);
  const early = (rt - sum) / (rn - HOT_WINDOW);
  const l5avg = sum / HOT_WINDOW;
  const dev = r1(l5avg - early);
  const flag = goalie ? (dev >= GOALIE_HOT ? 'hot' : dev <= GOALIE_COLD ? 'cold' : '') : (dev >= HOT_GAP ? 'hot' : dev <= -HOT_GAP ? 'cold' : '');
  return { flag, dev, l5, l5avg, early, gp: rn, goalie };
}

/** Form from every rated game of the season, oldest first (the player card's game log). */
export function formFromRatings(all, goalie = false) {
  const r = (all ?? []).filter((x) => x != null);
  return formFromTotals(r.slice(-HOT_WINDOW), r.reduce((a, b) => a + b, 0), r.length, goalie);
}

/** A player's last `n` game ratings (oldest first) from the recent file (each team's last 10 games, game number n). */
export function recentRatings(recent, id, n = HOT_WINDOW) {
  const out = [];
  for (const list of Object.values(recent?.teams ?? {})) for (const g of list) for (const l of g.l) if (String(l.id) === String(id) && l.rating != null) out.push([g.n, l.rating]);
  return out.sort((a, b) => a[0] - b[0]).slice(-n).map((x) => x[1]);
}

/** Map of player id -> form (skaters by game rating, goalies by start points), from the season totals and the recent file. */
export function formsFor(total, recent) {
  const byPlayer = new Map();
  for (const list of Object.values(recent?.teams ?? {})) for (const g of list) for (const l of g.l) {
    const goalie = l.pos === 'G';
    const v = goalie ? (l.st && l.xga != null ? goalieSeasonPoints(l) : null) : l.rating;
    if (v == null) continue;
    const k = String(l.id);
    if (!byPlayer.has(k)) byPlayer.set(k, []);
    byPlayer.get(k).push([g.n, v]);
  }
  const out = new Map();
  for (const [id, games] of byPlayer) {
    const p = total?.players?.[id];
    if (!p) continue;
    const goalie = grp(p.p) === 'G';
    games.sort((a, b) => a[0] - b[0]);
    const f = formFromTotals(games.slice(-HOT_WINDOW).map((x) => x[1]), p.rt, goalie ? (p.gs ?? p.rn) : p.rn, goalie);
    if (f) out.set(id, f);
  }
  return out;
}
