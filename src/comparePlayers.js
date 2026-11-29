// Player comparison (stats.html?view=players): up to three skaters, or three goalies, side by side.
// Pure helpers over compareRows() + withPercentiles() rows (src/compare.js): exact league ranks, the best of the
// picked players in each area, the scorecard score, and the written strengths / weaknesses summary.
import { COLS, CONTEXT } from './compare.js';

export { CONTEXT };

export const MAX_PICKS = 3;
/** Columns for a group. Giveaways are never shown (not a model-validated stat). */
export const columnsFor = (kind) => (kind === 'G' ? COLS.goalies : COLS.skaters.filter((c) => c[0] !== 'give'));
export const modelColumns = (kind) => columnsFor(kind).filter((c) => !CONTEXT.has(c[0]));
export const groupOf = (row) => (row.pos === 'G' ? 'G' : row.pos === 'D' ? 'D' : 'F');

/** Rank (1 = best) within the row's position group, and how many are ranked. Ties share the better rank. */
export function rankOf(all, row, col) {
  const [key, , , , hi] = col;
  const v = row.v[key];
  if (v == null) return null;
  const g = groupOf(row);
  let better = 0;
  let n = 0;
  for (const r of all) {
    if (groupOf(r) !== g || r.v[key] == null) continue;
    n++;
    if (hi > 0 ? r.v[key] > v : r.v[key] < v) better++;
  }
  return { rank: better + 1, of: n, tied: all.some((r) => r !== row && groupOf(r) === g && r.v[key] === v) };
}

/** The scorecard column: the average game rating, the same score the player cards show (season or last 10). */
export const scorecardCol = (kind) => columnsFor(kind).find((c) => c[0] === 'rating');
/** A player's scorecard score, or null without enough rated games. */
export const scorecard = (row) => row.v.rating ?? null;
/** Context columns shown under the areas: everything that is neither a model area nor the scorecard itself. */
export const contextColumns = (kind) => columnsFor(kind).filter((c) => CONTEXT.has(c[0]) && c[0] !== 'rating');

/** Index of the picked player who is best in an area, or -1 when fewer than two have a value or the top is tied. */
export function bestIndex(picked, col) {
  const [key, , , , hi] = col;
  const vals = picked.map((r) => r.v[key]);
  const have = vals.filter((v) => v != null);
  if (have.length < 2) return -1;
  const top = hi > 0 ? Math.max(...have) : Math.min(...have);
  return vals.filter((v) => v === top).length > 1 ? -1 : vals.indexOf(top);
}

/** Ordinal for a rank: 1st, 2nd, 3rd, 11th, 21st. */
export const ordinal = (n) => { const v = n % 100; return n + (['th', 'st', 'nd', 'rd'][(v - 20) % 10] || ['th', 'st', 'nd', 'rd'][v] || 'th'); };
/** "5th NHL" or "T5th NHL" for a tie. */
export const rankLabel = (r) => (r ? `${r.tied ? 'T' : ''}${ordinal(r.rank)} NHL` : '');

/**
 * The written summary. For each picked player: strengths (areas in the top quarter of the league, up to 3),
 * weaknesses (areas below NHL AVG, worst first, up to 3) and the areas where they beat the other picks.
 * Plus a bottom line naming the highest scorecard and the biggest area gap to the runner-up.
 * `fmt(col, value)` formats a value. Skater faceoffs are skipped for non-centers because the value is null.
 */
export function summarize(all, picked, kind, fmt) {
  const cols = modelColumns(kind);
  const ovr = picked.map((r) => scorecard(r));
  const item = (r, c) => ({ label: c[1], value: fmt(c, r.v[c[0]]), rank: rankLabel(rankOf(all, r, c)) });
  const players = picked.map((r, i) => {
    const have = cols.filter((c) => r.pct[c[0]] != null);
    return {
      id: r.id,
      overall: ovr[i],
      strengths: have.filter((c) => r.pct[c[0]] >= 0.75).sort((a, b) => r.pct[b[0]] - r.pct[a[0]]).slice(0, 3).map((c) => item(r, c)),
      weaknesses: have.filter((c) => r.pct[c[0]] < 0.5).sort((a, b) => r.pct[a[0]] - r.pct[b[0]]).slice(0, 3).map((c) => item(r, c)),
      leads: cols.filter((c) => bestIndex(picked, c) === i).map((c) => c[1]),
    };
  });
  let bottom = null;
  if (picked.length > 1) {
    const order = picked.map((_, i) => i).sort((a, b) => (ovr[b] ?? -1) - (ovr[a] ?? -1));
    const [a, b] = order;
    const gaps = cols.filter((c) => picked[a].pct[c[0]] != null && picked[b].pct[c[0]] != null)
      .map((c) => ({ c, d: picked[a].pct[c[0]] - picked[b].pct[c[0]] })).sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
    bottom = { top: a, second: b, third: order[2] ?? null, lead: Math.round(((ovr[a] ?? 0) - (ovr[b] ?? 0)) * 10) / 10, gapLabel: gaps[0]?.c[1] ?? null, gapWinner: gaps[0] ? (gaps[0].d > 0 ? a : b) : null };
  }
  return { players, bottom, overall: ovr };
}
