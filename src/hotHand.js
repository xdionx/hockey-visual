// Hot hand / ice cold: a skater's last 5 game ratings against his games before them. Pure logic (no DOM, no fetching).
// Rule (project files hot-hand/STATUS.md): last-5 average minus the average of the earlier games, +1.0 or more = hot, -1.0 or
// less = cold, 15+ rated games. Backtest on 2026-27 (7,822 player-games): about a third of the gap carries into the next game
// (hot: +0.47 vs his own average, above it 62% of the time; cold: -0.31, 41%), so the badge means "above/below his normal".
import { grp } from './playersPage.js';

export const HOT_WINDOW = 5;
export const HOT_GAP = 1.0;
export const HOT_MIN_GP = 15;

const r1 = (x) => Math.round(x * 10) / 10;

/** Form from the last 5 ratings (oldest first) and the season's rating total and count (which include those 5). null when not enough games. */
export function formFromTotals(last5, rt, rn) {
  if (!Array.isArray(last5) || last5.length < HOT_WINDOW || rn == null || rn < HOT_MIN_GP || rt == null) return null;
  const l5 = last5.slice(-HOT_WINDOW);
  const sum = l5.reduce((a, b) => a + b, 0);
  const early = (rt - sum) / (rn - HOT_WINDOW);
  const l5avg = sum / HOT_WINDOW;
  const dev = r1(l5avg - early);
  return { flag: dev >= HOT_GAP ? 'hot' : dev <= -HOT_GAP ? 'cold' : '', dev, l5, l5avg, early, gp: rn };
}

/** Form from every rated game of the season, oldest first (the player card's game log). */
export function formFromRatings(all) {
  const r = (all ?? []).filter((x) => x != null);
  return formFromTotals(r.slice(-HOT_WINDOW), r.reduce((a, b) => a + b, 0), r.length);
}

/** A player's last `n` game ratings (oldest first) from the recent file (each team's last 10 games, game number n). */
export function recentRatings(recent, id, n = HOT_WINDOW) {
  const out = [];
  for (const list of Object.values(recent?.teams ?? {})) for (const g of list) for (const l of g.l) if (String(l.id) === String(id) && l.rating != null) out.push([g.n, l.rating]);
  return out.sort((a, b) => a[0] - b[0]).slice(-n).map((x) => x[1]);
}

/** Map of skater id -> form, from the season totals and the recent file. Goalies are left out for now. */
export function formsFor(total, recent) {
  const byPlayer = new Map();
  for (const list of Object.values(recent?.teams ?? {})) for (const g of list) for (const l of g.l) {
    if (l.rating == null || l.pos === 'G') continue;
    const k = String(l.id);
    if (!byPlayer.has(k)) byPlayer.set(k, []);
    byPlayer.get(k).push([g.n, l.rating]);
  }
  const out = new Map();
  for (const [id, games] of byPlayer) {
    const p = total?.players?.[id];
    if (!p || grp(p.p) === 'G') continue;
    games.sort((a, b) => a[0] - b[0]);
    const f = formFromTotals(games.slice(-HOT_WINDOW).map((x) => x[1]), p.rt, p.rn);
    if (f) out.set(id, f);
  }
  return out;
}
