// Aging bands: a career tier and band (Superstar A ... Below avg C) and the stacked strips each band follows by age.
// Pure, no fetching: the card loads public/player/aging-data.json (built offline, research/age-lab/scripts/
// build-card-data.mjs) and passes it in.
//
// Skaters: scorecard rating vs NHL AVG, with the on-ice part swapped for 5v5 adjusted (RAPM) results so linemates
// don't lift a player's tier (2010-11 on). Tier = best 3 seasons' level above the 95th percentile of regulars his age,
// among every skater with 3+ seasons of 20+ GP since 2009-10: bottom 30%, next 40%, next 25%, top 5%, then thirds = C/B/A.
// Goalies: goals saved above expected per 100 shots vs NHL AVG, peak scaled to a starter's workload, top 10% = Superstar.
// Fewer than 3 qualifying seasons = "Potential" (an early read). Strips: 12 bands stacked with no overlap, each centered
// on where players in that band typically sit at each age, edges halfway to the next band; Superstar A is open on top.

export const TIER_NAMES = ['Below avg', 'Average', 'Above avg', 'Superstar'];
export const BANDS = ['C', 'B', 'A'];
const KEYS = [0, 1, 2, 3].flatMap((t) => BANDS.map((b) => `${t}${b}`)); // strip order, low to high

/** { tier, band, potential, idx (strip 0-11), label } from a data code like "3A" or "p2B"; null without one. */
export function parseTier(code) {
  if (!code) return null;
  const potential = code[0] === 'p';
  const c = potential ? code.slice(1) : code;
  const tier = Number(c[0]), band = c[1];
  return { tier, band, potential, idx: KEYS.indexOf(c), label: `${potential ? 'Potential ' : ''}${TIER_NAMES[tier]} ${band}` };
}

/** Centered smoothing: each season blended with the seasons on either side (middle counts double, weighted by w), pulled toward 0 by prior. */
export function smoothLevel(seasons, w, prior) {
  return seasons.map((_, i) => {
    let ws = 0, vs = 0;
    for (let j = i - 1; j <= i + 1; j++) {
      const s = seasons[j];
      if (!s) continue;
      const k = (j === i ? 2 : 1) * w(s);
      ws += k; vs += k * s.x;
    }
    return vs / (ws + prior);
  });
}

/** The 13 strip edges at an age (strips[age - first]), ages clamped to the data. */
export function edgesAt(data, group, age) {
  const [a0, a1] = data.ages;
  return data.strips[group][Math.max(a0, Math.min(a1, Math.round(age))) - a0];
}

/** Middle of a strip at an age (Superstar A, open on top, uses its bottom edge plus half the strip below). */
export function stripMid(data, group, idx, age) {
  const e = edgesAt(data, group, age);
  if (idx < e.length - 1) return (e[idx] + e[idx + 1]) / 2;
  return e[idx] + (e[idx] - e[idx - 1]) / 2;
}

/** Where a level sits against his strip: 'above', 'top', 'middle', 'bottom', 'below'. */
export function placeInBand(data, group, idx, age, level) {
  const e = edgesAt(data, group, age);
  const lo = e[idx], hi = idx < e.length - 1 ? e[idx + 1] : null;
  if (level < lo) return 'below';
  if (hi == null) return level - lo > (lo - e[idx - 1]) ? 'top' : 'middle';
  if (level > hi) return 'above';
  const f = (level - lo) / (hi - lo);
  return f >= 2 / 3 ? 'top' : f >= 1 / 3 ? 'middle' : 'bottom';
}

/**
 * Projection: he keeps his distance from his band's middle, fading 0.8 a season until 25 (young players far ahead
 * keep growing, just not at full speed on top), and follows the band's middle with age.
 */
export function projectBand(data, group, idx, fromAge, level, toAge) {
  const off = level - stripMid(data, group, idx, fromAge);
  const out = [];
  for (let a = fromAge + 1; a <= toAge; a++) {
    const k = 0.8 ** Math.max(0, Math.min(a, 25) - fromAge - 1);
    out.push({ age: a, x: stripMid(data, group, idx, a) + off * k });
  }
  return out;
}

/** Team games in a regular season (2019-20 stopped at 68-71 games; 70 used). */
export const seasonGames = (season) => ({ 20122013: 48, 20192020: 70, 20202021: 56 })[season] ?? 82;
/** A season where he played under 90% of the games (injury or suspension usually); never for the season in progress. */
export const missedGames = (season, gp, current) => season !== current && gp < 0.9 * seasonGames(season);

/** A season of under 25% of the team's games: too small a sample to mean much; never for the season in progress. */
export const lowGames = (season, gp, current) => season !== current && gp < 0.25 * seasonGames(season);

/** Defensemen in the top 10% of NHL D by Defense rating (dimpact file with drt): { id, rank, n, label } or null. */
export function eliteDefender(file, id) {
  const p = file?.players?.[id], n = file?.league?.nDrt, rank = p?.rk?.drt;
  if (!p || !n || !rank || rank > Math.ceil(n * 0.1)) return null;
  const sfx = (k) => (k % 100 >= 11 && k % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[k % 10] ?? 'th');
  return { id, rank, n, label: `${rank}${sfx(rank)} of ${n} NHL D in Defense rating` };
}
