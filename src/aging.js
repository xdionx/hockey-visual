// Aging curves: which of 4 tiers a skater's career follows (Below avg, Average, Above avg, Superstar) and the
// points he is projected to score as he ages. Pure, no fetching.
//
// Built offline (project files research/age-lab) from 17 regular seasons, 2009-10 to 2025-26: each tier's line
// follows the same players from one season to the next (so players who retire don't bend it), in points per game
// as a multiple of the NHL AVG at the position that season (so 2010 and 2025 scoring compare). Tiers = career
// points per game vs NHL AVG: bottom 30%, middle 40%, next 25%, top 5%. Lines are extended past the ages with
// enough players by carrying the last yearly change on.

export const TIERS = ['Below avg', 'Average', 'Above avg', 'Superstar'];
export const FIRST_AGE = 18;
export const LAST_AGE = 42;

// CURVES[F|D][tier][age - 18] = points per game as a multiple of NHL AVG.
export const CURVES = {
  F: [
    [0.58, 0.58, 0.58, 0.58, 0.53, 0.492, 0.458, 0.427, 0.4, 0.384, 0.363, 0.328, 0.285, 0.242, 0.217, 0.189, 0.169, 0.149, 0.129, 0.11, 0.091, 0.073, 0.057, 0.041, 0.027],
    [0.641, 0.67, 0.701, 0.734, 0.782, 0.842, 0.866, 0.858, 0.837, 0.812, 0.776, 0.714, 0.647, 0.563, 0.496, 0.42, 0.354, 0.292, 0.247, 0.205, 0.167, 0.133, 0.102, 0.076, 0.053],
    [0.657, 0.771, 0.903, 1.041, 1.193, 1.309, 1.418, 1.484, 1.507, 1.492, 1.449, 1.391, 1.293, 1.213, 1.125, 1.046, 0.917, 0.788, 0.661, 0.564, 0.483, 0.408, 0.34, 0.278, 0.224],
    [0.978, 1.228, 1.538, 1.83, 2.013, 2.141, 2.211, 2.206, 2.192, 2.176, 2.161, 2.138, 2.103, 2.123, 2.078, 2.015, 1.871, 1.776, 1.686, 1.631, 1.56, 1.478, 1.385, 1.284, 1.178],
  ],
  D: [
    [0.619, 0.619, 0.619, 0.619, 0.619, 0.6, 0.568, 0.515, 0.462, 0.443, 0.415, 0.399, 0.353, 0.318, 0.263, 0.211, 0.165, 0.126, 0.092, 0.064, 0.04, 0.021, 0.02, 0.02, 0.02],
    [0.631, 0.664, 0.698, 0.735, 0.773, 0.792, 0.805, 0.791, 0.771, 0.757, 0.716, 0.681, 0.633, 0.581, 0.527, 0.478, 0.439, 0.402, 0.364, 0.325, 0.287, 0.249, 0.213, 0.179, 0.148],
    [0.732, 0.838, 0.958, 1.095, 1.21, 1.3, 1.345, 1.383, 1.403, 1.426, 1.402, 1.327, 1.242, 1.145, 1.056, 0.919, 0.831, 0.716, 0.634, 0.556, 0.481, 0.411, 0.346, 0.286, 0.233],
    [0.927, 1.082, 1.263, 1.472, 1.714, 1.973, 2.128, 2.228, 2.241, 2.268, 2.26, 2.212, 2.177, 2.131, 2.148, 2.116, 2.052, 1.969, 1.871, 1.759, 1.637, 1.507, 1.373, 1.238, 1.103],
  ],
};

export const LEAGUE_PPG = {
  19791980: [0.6356, 0.3716],
  19801981: [0.6803, 0.4112],
  19811982: [0.7239, 0.4206],
  19821983: [0.6485, 0.3915],
  19831984: [0.6708, 0.4084],
  19841985: [0.6671, 0.4003],
  19851986: [0.6877, 0.398],
  19861987: [0.6265, 0.3756],
  19871988: [0.6286, 0.4039],
  19881989: [0.6422, 0.3901],
  19891990: [0.6292, 0.378],
  19901991: [0.5676, 0.3749],
  19911992: [0.5916, 0.3664],
  19921993: [0.6161, 0.3967],
  19931994: [0.5444, 0.3553],
  19941995: [0.5004, 0.3227],
  19951996: [0.5411, 0.3165],
  19961997: [0.5002, 0.2869],
  19971998: [0.4451, 0.2744],
  19981999: [0.4625, 0.2608],
  19992000: [0.4803, 0.283],
  20002001: [0.4778, 0.2804],
  20012002: [0.4508, 0.257],
  20022003: [0.4636, 0.2621],
  20032004: [0.4415, 0.2688],
  20052006: [0.5259, 0.3269],
  20062007: [0.5059, 0.3086],
  20072008: [0.4712, 0.288],
  20082009: [0.4883, 0.3101],
  20092010: [0.4693, 0.3015],
  20102011: [0.478, 0.2931],
  20112012: [0.4517, 0.2929],
  20122013: [0.4519, 0.2946],
  20132014: [0.4599, 0.3041],
  20142015: [0.4485, 0.3088],
  20152016: [0.4444, 0.3005],
  20162017: [0.4481, 0.3045],
  20172018: [0.4874, 0.3197],
  20182019: [0.4997, 0.3271],
  20192020: [0.4986, 0.3293],
  20202021: [0.4865, 0.3231],
  20212022: [0.5289, 0.345],
  20222023: [0.5271, 0.3488],
  20232024: [0.5138, 0.3369],
  20242025: [0.5123, 0.3298],
  20252026: [0.5159, 0.3463],
};

const SEASONS = Object.keys(LEAGUE_PPG).map(Number).sort((a, b) => a - b);
const grp = (pos) => (pos === 'D' ? 'D' : 'F');

/** NHL AVG points per game for regular forwards or defensemen in a season (latest known for newer seasons). */
export function leaguePpg(season, pos) {
  const s = LEAGUE_PPG[season] ? Number(season) : SEASONS.filter((x) => x <= Number(season)).at(-1) ?? SEASONS[0];
  return LEAGUE_PPG[s][grp(pos) === 'D' ? 1 : 0];
}

/** Age on Feb 1 of the season (hockey's usual season age). */
export function seasonAge(birthDate, season) {
  if (!birthDate) return null;
  const [y, m, d] = birthDate.split('-').map(Number);
  const end = Number(String(season).slice(4, 8));
  return end - y - (m > 2 || (m === 2 && d > 1) ? 1 : 0);
}

/** A tier's curve value at an age (clamped to the curve's ends). */
export function curveAt(pos, tier, age) {
  const c = CURVES[grp(pos)][tier];
  return c[Math.max(0, Math.min(c.length - 1, Math.round(age) - FIRST_AGE))];
}

/** NHL regular seasons (player.js nhl rows) into {season, age, gp, points, x = P/GP vs NHL AVG}, oldest first. */
export function agingSeasons(rows, birthDate, pos) {
  return (rows ?? [])
    .filter((r) => r.gp > 0 && r.points != null)
    .map((r) => ({ season: r.season, age: seasonAge(birthDate, r.season), gp: r.gp, points: r.points, x: r.points / r.gp / leaguePpg(r.season, pos) }))
    .filter((r) => r.age != null)
    .sort((a, b) => a.season - b.season);
}

// Fit settings, chosen by the backtest in test/aging.test.js and research/age-lab: recent seasons count more
// (each older season half as much), and a player's distance from his tier's line is shrunk toward the line by
// PRIOR_GP games' worth of "exactly on the line".
export const FIT = { decay: 0.5, priorGp: 30, minGp: 10, fade: 0.8, fadeUntil: 25 };
const E = 0.05; // keeps log() finite for a season with no points
const ln = (v) => Math.log(Math.max(0, v) + E);

/**
 * Which tier's line his seasons sit closest to, and how far above or below it he runs (level, a multiplier).
 * Returns null without a season of minGp games.
 */
export function fitTier(seasons, pos, fit = FIT) {
  const use = seasons.filter((s) => s.gp >= fit.minGp);
  if (!use.length) return null;
  const last = use.at(-1).season;
  const yearsAgo = (s) => Math.round((Number(String(last).slice(0, 4)) - Number(String(s.season).slice(0, 4))));
  const w = use.map((s) => s.gp * fit.decay ** yearsAgo(s));
  const W = w.reduce((a, b) => a + b, 0);
  const fits = TIERS.map((_, t) => use.reduce((a, s, i) => a + w[i] * (ln(s.x) - ln(curveAt(pos, t, s.age))), 0) / W);
  let tier = 0;
  fits.forEach((f, t) => { if (Math.abs(f) < Math.abs(fits[tier])) tier = t; });
  // Shrink toward the line: few games = trust the tier more than his own numbers.
  const off = (fits[tier] * W) / (W + fit.priorGp);
  return { tier, name: TIERS[tier], off, age: use.at(-1).age, fade: fit.fade, fadeUntil: fit.fadeUntil, games: use.reduce((a, s) => a + s.gp, 0) };
}

/**
 * Projected P/GP vs NHL AVG at an age, from a fitTier() result. A young player's distance from the line fades
 * each season he is projected before 25: teenagers far ahead of the line keep improving, but not at the line's
 * full rate on top of their head start (the backtest over-projected them by ~18 points per 82 three years out).
 */
export function projectX(f, pos, age) {
  const k = f.fade ** Math.max(0, Math.min(age, f.fadeUntil) - f.age - 1);
  return Math.max(0, Math.exp(ln(curveAt(pos, f.tier, age)) + f.off * k) - E);
}

/**
 * Everything the card's aging chart needs. seasons: agingSeasons(); current: the season in progress (counted
 * once it has minGp games); upTo: last age to project. ahead starts with next season.
 * past[i] = what the model said before season i, from the seasons before it (null for his first season).
 */
export function agingCard(seasons, pos, { current = null, upTo = 38, fit = FIT } = {}) {
  if (!seasons.length) return null;
  // The season in progress is shown but not fitted until it has minGp games.
  const done = seasons.filter((s) => s.season !== current || s.gp >= fit.minGp);
  const f = fitTier(done, pos, fit);
  if (!f) return null;
  const startAge = seasons.at(-1).age + 1;
  const ahead = [];
  for (let a = startAge; a <= Math.max(upTo, startAge); a++) ahead.push({ age: a, x: projectX(f, pos, a) });
  const past = seasons.map((s, i) => {
    const before = seasons.slice(0, i);
    const pf = fitTier(before, pos, fit);
    return pf ? { season: s.season, age: s.age, x: projectX(pf, pos, s.age), tier: pf.tier } : null;
  });
  return { ...f, seasons, ahead, past, line: TIERS.map((_, t) => ({ tier: t, pts: Array.from({ length: LAST_AGE - FIRST_AGE + 1 }, (_, i) => [FIRST_AGE + i, curveAt(pos, t, FIRST_AGE + i)]) })) };
}

/**
 * How close past projections came, over the seasons with minGp games: mean absolute miss in points per 82
 * (at that season's scoring) and the share within 10 points. Skips seasons without a prior projection and the
 * season in progress.
 */
export function trackRecord(card, pos, { current = null, fit = FIT } = {}) {
  const hits = card.seasons.map((s, i) => ({ s, p: card.past[i] })).filter(({ s, p }) => p && s.gp >= fit.minGp && s.season !== current);
  if (!hits.length) return null;
  const miss = hits.map(({ s, p }) => Math.abs(s.x - p.x) * leaguePpg(s.season, pos) * 82);
  return { n: hits.length, mae: miss.reduce((a, b) => a + b, 0) / hits.length, within10: miss.filter((m) => m <= 10).length / hits.length };
}

/** Points per 82 games at a season's scoring (default: the latest season). */
export const per82 = (x, pos, season = SEASONS.at(-1)) => x * leaguePpg(season, pos) * 82;
