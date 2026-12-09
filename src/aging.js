// Aging curves: which of 4 tiers a skater's career follows (Below avg, Average, Above avg, Superstar) and where his
// momentum (MOM/GP), shot attempts (SAT/GP) and scorecard rating are projected to go as he ages. Pure, no fetching.
//
// Built offline (project files research/age-lab) from 17 regular seasons, 2009-10 to 2025-26. Each tier's line follows
// the same players from one season to the next (so players who retire don't bend it), with every season compared with
// that season's NHL AVG at the position (so eras compare). Tiers = career level in that stat: bottom 30%, middle 40%,
// next 25%, top 5%. Lines are carried past the ages with enough players by extending the last yearly change.
// Scorecard ratings are only saved for the current season, so past seasons use seasonRating(): the season's totals run
// through the game score weights (2026-27 check: r = 0.99 against the real average rating, 0.95 for seasons before
// 2020-21, which have plus/minus instead of on-ice shot attempts).
import { GAME_SCORE_WEIGHTS as W, rating } from './gameDetail.js';

export const TIERS = ['Below avg', 'Average', 'Above avg', 'Superstar'];
export const FIRST_AGE = 18;

// CURVES[metric][F|D][tier][age - 18], in the metric's fitting scale (see METRICS[...].to / from).
export const CURVES = {
  mom: {
    F: [
      [-0.2193, -0.2121, -0.2049, -0.1977, -0.1905, -0.1828, -0.1879, -0.1906, -0.215, -0.2391, -0.2822, -0.3268, -0.3902, -0.466, -0.524, -0.5876, -0.6431, -0.718, -0.786, -0.864, -0.952, -1.05, -1.158, -1.276, -1.404],
      [-0.1315, -0.0612, 0.0091, 0.0701, 0.1059, 0.1375, 0.1509, 0.1431, 0.1259, 0.1035, 0.0752, 0.0413, -0.0128, -0.0721, -0.1403, -0.2083, -0.2994, -0.4001, -0.5074, -0.6248, -0.7521, -0.8895, -1.0368, -1.1941, -1.3615],
      [0.0216, 0.1104, 0.1992, 0.2848, 0.3473, 0.4022, 0.4317, 0.4496, 0.4468, 0.4339, 0.4105, 0.3748, 0.3262, 0.2819, 0.2264, 0.1743, 0.1016, 0.0242, -0.063, -0.1481, -0.2432, -0.3483, -0.4634, -0.5885, -0.7236],
      [0.3339, 0.427, 0.52, 0.5913, 0.6423, 0.676, 0.6991, 0.7096, 0.6993, 0.6826, 0.6664, 0.6436, 0.62, 0.5676, 0.5421, 0.4974, 0.48, 0.4481, 0.4416, 0.4116, 0.3716, 0.3216, 0.2616, 0.1916, 0.1116],
    ],
    D: [
      [-0.114, -0.114, -0.114, -0.114, -0.114, -0.1324, -0.1759, -0.2056, -0.225, -0.2158, -0.2234, -0.2715, -0.3448, -0.4027, -0.4398, -0.4535, -0.4835, -0.5235, -0.5735, -0.6335, -0.7035, -0.7835, -0.8735, -0.9735, -1.0835],
      [-0.1128, -0.065, -0.0172, 0.0306, 0.0784, 0.1058, 0.1232, 0.117, 0.102, 0.064, 0.0366, 0.0109, -0.0112, -0.0549, -0.1075, -0.1833, -0.2629, -0.3517, -0.4504, -0.5591, -0.6778, -0.8066, -0.9453, -1.094, -1.2527],
      [0.1583, 0.1974, 0.2366, 0.2757, 0.3152, 0.3526, 0.3788, 0.4003, 0.4055, 0.4007, 0.3781, 0.3551, 0.3244, 0.2695, 0.2031, 0.1267, 0.0577, -0.0257, -0.1103, -0.2049, -0.3096, -0.4242, -0.5488, -0.6834, -0.828],
      [0.0628, 0.2072, 0.3516, 0.4961, 0.592, 0.679, 0.7158, 0.7472, 0.752, 0.7414, 0.7248, 0.6947, 0.6815, 0.6602, 0.6416, 0.593, 0.5496, 0.4963, 0.4329, 0.3595, 0.2761, 0.1827, 0.0793, -0.034, -0.1574],
    ],
  },
  sat: {
    F: [
      [-0.4657, -0.4657, -0.4657, -0.4657, -0.4672, -0.4678, -0.4563, -0.4627, -0.4783, -0.505, -0.5426, -0.5839, -0.6346, -0.7085, -0.7803, -0.8665, -0.9383, -1.0201, -1.1119, -1.2137, -1.3255, -1.4473, -1.5791, -1.7209, -1.8727],
      [-0.4142, -0.3205, -0.2268, -0.1379, -0.0817, -0.0306, -0.0089, -0.0101, -0.0281, -0.0542, -0.0848, -0.1202, -0.1806, -0.2496, -0.3287, -0.3991, -0.4933, -0.6029, -0.7258, -0.8588, -1.0017, -1.1546, -1.3176, -1.4905, -1.6735],
      [-0.1648, -0.0655, 0.0338, 0.1314, 0.2169, 0.2864, 0.3289, 0.357, 0.3637, 0.3594, 0.3401, 0.3021, 0.248, 0.1923, 0.1361, 0.0742, -0.0044, -0.0914, -0.1927, -0.2787, -0.3667, -0.4648, -0.5728, -0.6909, -0.819],
      [0.1991, 0.3134, 0.4278, 0.5269, 0.5874, 0.6424, 0.6771, 0.6991, 0.6864, 0.6742, 0.6647, 0.6629, 0.6369, 0.5993, 0.5706, 0.5201, 0.4732, 0.4043, 0.3254, 0.2366, 0.1377, 0.0288, -0.0901, -0.219, -0.3579],
    ],
    D: [
      [-0.3029, -0.3029, -0.3029, -0.3029, -0.3029, -0.3225, -0.3518, -0.3763, -0.4086, -0.4223, -0.4497, -0.5022, -0.5769, -0.6287, -0.6481, -0.6471, -0.6771, -0.7171, -0.7671, -0.8271, -0.8971, -0.9771, -1.0671, -1.1671, -1.2771],
      [-0.2442, -0.1997, -0.1552, -0.1107, -0.0757, -0.0531, -0.048, -0.0581, -0.064, -0.0853, -0.101, -0.1254, -0.1552, -0.2027, -0.2659, -0.3257, -0.4152, -0.5199, -0.6345, -0.7591, -0.8938, -1.0384, -1.193, -1.3577, -1.5323],
      [-0.0056, 0.0417, 0.0891, 0.1365, 0.1919, 0.2355, 0.2803, 0.307, 0.3117, 0.3056, 0.2867, 0.2668, 0.2337, 0.1889, 0.1275, 0.065, -0.0096, -0.0804, -0.1605, -0.2506, -0.3507, -0.4608, -0.5809, -0.711, -0.8511],
      [-0.0425, 0.0867, 0.216, 0.3452, 0.4744, 0.5903, 0.6378, 0.6467, 0.6293, 0.6231, 0.5998, 0.5873, 0.5759, 0.6005, 0.6162, 0.5862, 0.5462, 0.4962, 0.4362, 0.3662, 0.2862, 0.1962, 0.0962, -0.0138, -0.1338],
    ],
  },
  rtg: {
    F: [
      [-0.4518, -0.4518, -0.4518, -0.4518, -0.4651, -0.4867, -0.5166, -0.5559, -0.6001, -0.6365, -0.6809, -0.7389, -0.8079, -0.8803, -0.9296, -0.9851, -1.0336, -1.092, -1.1605, -1.2389, -1.3273, -1.4258, -1.5342, -1.6527, -1.7811],
      [-0.2519, -0.2107, -0.1696, -0.1284, -0.0809, -0.0398, -0.0257, -0.0416, -0.0695, -0.11, -0.1754, -0.256, -0.3545, -0.4541, -0.567, -0.6848, -0.8204, -0.972, -1.1302, -1.2984, -1.4766, -1.6648, -1.863, -2.0712, -2.2894],
      [-0.3767, -0.1922, -0.0076, 0.1656, 0.3109, 0.4387, 0.5307, 0.598, 0.6026, 0.6, 0.5716, 0.5356, 0.4451, 0.3623, 0.2634, 0.1838, 0.0432, -0.0959, -0.2711, -0.4245, -0.5878, -0.7611, -0.9444, -1.1377, -1.341],
      [-0.1309, 0.1652, 0.4613, 0.7064, 0.8899, 1.0529, 1.1993, 1.2841, 1.3308, 1.3364, 1.3343, 1.306, 1.2812, 1.2983, 1.3333, 1.2759, 1.2018, 1.0725, 0.9333, 0.7841, 0.6249, 0.4557, 0.2765, 0.0872, -0.112],
    ],
    D: [
      [-0.2422, -0.2422, -0.2422, -0.2422, -0.2422, -0.2578, -0.2699, -0.2971, -0.3283, -0.3629, -0.4145, -0.4577, -0.5355, -0.5825, -0.6426, -0.6731, -0.7137, -0.7642, -0.8248, -0.8953, -0.9758, -1.0664, -1.1669, -1.2775, -1.398],
      [0.0299, 0.0299, 0.0299, 0.0299, 0.0197, 0.0054, -0.0202, -0.0484, -0.0912, -0.1257, -0.172, -0.1981, -0.2388, -0.2912, -0.3649, -0.4356, -0.4869, -0.5422, -0.6004, -0.6687, -0.7469, -0.8351, -0.9333, -1.0415, -1.1597],
      [-0.169, -0.0815, 0.0059, 0.0934, 0.1622, 0.2305, 0.2802, 0.3287, 0.3444, 0.3528, 0.3333, 0.2835, 0.2327, 0.1649, 0.1115, 0.0152, -0.0668, -0.1829, -0.2924, -0.4118, -0.5412, -0.6807, -0.8301, -0.9895, -1.159],
      [-0.5037, -0.2362, 0.0312, 0.2987, 0.531, 0.7514, 0.8616, 0.9143, 0.9792, 1.0359, 1.132, 1.1736, 1.2389, 1.2189, 1.1889, 1.1489, 1.0989, 1.0389, 0.9689, 0.8889, 0.7989, 0.6989, 0.5889, 0.4689, 0.3389],
    ],
  },
};

// NHL AVG per game for regular forwards and defensemen each season: [[mom, sat, rating] F, [mom, sat, rating] D].
export const LEAGUE_AVG = {
  20092010: [[5.867, 3.218, 7.138], [2.746, 2.739, 7.155]],
  20102011: [[5.557, 3.284, 7.123], [2.571, 2.829, 7.147]],
  20112012: [[5.254, 3.165, 7.068], [2.674, 2.925, 7.16]],
  20122013: [[5.196, 3.086, 7.059], [2.632, 2.935, 7.153]],
  20132014: [[5.296, 3.199, 7.084], [2.748, 3.005, 7.182]],
  20142015: [[5.228, 3.134, 7.061], [2.823, 3.043, 7.194]],
  20152016: [[5.219, 3.09, 7.051], [2.836, 3.077, 7.187]],
  20162017: [[5.264, 3.095, 7.059], [2.926, 3.128, 7.203]],
  20172018: [[5.569, 3.233, 7.133], [3.137, 3.262, 7.246]],
  20182019: [[5.538, 3.175, 7.138], [3.08, 3.218, 7.247]],
  20192020: [[5.509, 3.135, 7.137], [3.132, 3.208, 7.255]],
  20202021: [[5.256, 2.987, 7.171], [2.98, 3.06, 7.156]],
  20212022: [[5.59, 3.177, 7.24], [3.166, 3.081, 7.204]],
  20222023: [[5.585, 3.321, 7.264], [3.121, 3.038, 7.163]],
  20232024: [[5.233, 3.458, 7.222], [2.937, 3.147, 7.122]],
  20242025: [[5.024, 3.333, 7.164], [2.944, 3.275, 7.12]],
  20252026: [[5.024, 3.281, 7.165], [2.891, 3.13, 7.114]],
};

const IDX = { mom: 0, sat: 1, rtg: 2 };
/**
 * Metrics: the value shown is at today's level (vs is the latest NHL AVG). Ratios (MOM, SAT) are fitted in log space,
 * the rating as a plain difference from NHL AVG.
 */
export const METRICS = {
  mom: { label: 'MOM/GP', name: 'Momentum per game', ratio: true, e: 0.2, d: 1 },
  sat: { label: 'SAT/GP', name: 'Shot attempts per game', ratio: true, e: 0.05, d: 1 },
  rtg: { label: 'Rating', name: 'Scorecard rating', ratio: false, e: 0, d: 1 },
};
const SEASONS = Object.keys(LEAGUE_AVG).map(Number).sort((a, b) => a - b);
const grp = (pos) => (pos === 'D' ? 'D' : 'F');
const to = (m, v) => (METRICS[m].ratio ? Math.log(Math.max(v, -0.15) + METRICS[m].e) : v);
const from = (m, u) => (METRICS[m].ratio ? Math.exp(u) - METRICS[m].e : u);

/** NHL AVG per game for regular forwards or defensemen in a season (latest known for newer seasons). */
export function leagueAvg(metric, season, pos) {
  const s = LEAGUE_AVG[season] ? Number(season) : SEASONS.filter((x) => x <= Number(season)).at(-1) ?? SEASONS[0];
  return LEAGUE_AVG[s][grp(pos) === 'D' ? 1 : 0][IDX[metric]];
}
/** A season's value relative to NHL AVG (ratio or difference), and back to today's level. */
export const relative = (metric, v, season, pos) => (METRICS[metric].ratio ? v / leagueAvg(metric, season, pos) : v - leagueAvg(metric, season, pos));
export const today = (metric, x, pos) => (METRICS[metric].ratio ? x * leagueAvg(metric, SEASONS.at(-1), pos) : x + leagueAvg(metric, SEASONS.at(-1), pos));

/** Age on Feb 1 of the season (hockey's usual season age). */
export function seasonAge(birthDate, season) {
  if (!birthDate) return null;
  const [y, m, d] = birthDate.split('-').map(Number);
  return Number(String(season).slice(4, 8)) - y - (m > 2 || (m === 2 && d > 1) ? 1 : 0);
}

/**
 * Season average scorecard rating rebuilt from a season-file row (seasonStats.js) and the NHL plus/minus (used when
 * the row has no on-ice shot attempts). Blocks, power-play and empty-net splits and key-goal bonuses are not in the
 * totals and are left out; the comparison with NHL AVG is made the same way, so they mostly cancel.
 */
export function seasonRating(row, plusMinus = 0) {
  if (!row?.gp) return null;
  const onIce = row.ocf != null ? (row.ocf - row.oca) * W.onIceAttempts + ((row.ogf ?? 0) - (row.oga ?? 0)) * W.plusMinus : (plusMinus ?? 0) * W.plusMinus;
  const gs = (row.g ?? 0) * W.goals + (row.a1 ?? 0) * W.primaryAssists + (row.a2 ?? 0) * W.secondaryAssists + (row.sog ?? 0) * W.shots
    + (row.tk ?? 0) * W.takeaways + (row.gv ?? 0) * W.giveaways + (row.pd ?? 0) * W.penaltiesDrawn + (row.pen ?? 0) * W.penaltiesTaken
    + (row.fw ?? 0) * W.faceoffWins + (row.fl ?? 0) * W.faceoffLosses + onIce + (row.mom ?? 0) * W.momentum + (row.p === 'D' ? W.defenseman * row.gp : 0);
  return rating(gs / row.gp);
}

/** A tier's line at an age, in fitting scale (clamped to the curve's ends). */
export function curveAt(metric, pos, tier, age) {
  const c = CURVES[metric][grp(pos)][tier];
  return c[Math.max(0, Math.min(c.length - 1, Math.round(age) - FIRST_AGE))];
}
/** A tier's line at an age, relative to NHL AVG. */
export const lineAt = (metric, pos, tier, age) => from(metric, curveAt(metric, pos, tier, age));

/**
 * Seasons for one metric, oldest first: {season, age, gp, v (as played), x (vs NHL AVG that season)}.
 * rows: [{season, gp, row (season-file row), plusMinus}]; seasons without a row are skipped.
 */
export function agingSeasons(rows, birthDate, pos, metric) {
  return (rows ?? [])
    .filter((r) => r.row?.gp > 0)
    .map((r) => {
      const v = metric === 'rtg' ? (r.row.rn ? r.row.rt / r.row.rn : seasonRating(r.row, r.plusMinus)) : r.row[metric] / r.row.gp;
      return { season: r.season, age: seasonAge(birthDate, r.season), gp: r.row.gp, v, x: relative(metric, v, r.season, pos) };
    })
    .filter((s) => s.age != null && s.v != null && Number.isFinite(s.x))
    .sort((a, b) => a.season - b.season);
}

// Fit settings, chosen by the backtest (research/age-lab): each older season counts half as much, a player's distance
// from his tier's line is shrunk toward it by priorGp games of "exactly on the line", and a young player's distance fades
// 0.8 a season until 25 (players far ahead at 19 keep improving, just not at the line's full rate on top of that).
export const FIT = { decay: 0.5, priorGp: 30, minGp: 10, fade: 0.8, fadeUntil: 25 };
const yr = (s) => Number(String(s).slice(0, 4));

/** Which tier's line his seasons sit closest to and how far off it he runs, or null without a season of minGp games. */
export function fitTier(seasons, pos, metric, fit = FIT) {
  const use = seasons.filter((s) => s.gp >= fit.minGp);
  if (!use.length) return null;
  const last = yr(use.at(-1).season);
  const w = use.map((s) => s.gp * fit.decay ** (last - yr(s.season)));
  const sum = w.reduce((a, b) => a + b, 0);
  const fits = TIERS.map((_, t) => use.reduce((a, s, i) => a + w[i] * (to(metric, s.x) - curveAt(metric, pos, t, s.age)), 0) / sum);
  let tier = 0;
  fits.forEach((f, t) => { if (Math.abs(f) < Math.abs(fits[tier])) tier = t; });
  return { metric, tier, name: TIERS[tier], off: (fits[tier] * sum) / (sum + fit.priorGp), age: use.at(-1).age, fit };
}

/** Projected value vs NHL AVG at an age, from a fitTier() result. */
export function projectX(f, pos, age) {
  const k = f.fit.fade ** Math.max(0, Math.min(age, f.fit.fadeUntil) - f.age - 1);
  return from(f.metric, curveAt(f.metric, pos, f.tier, age) + f.off * k);
}

/**
 * Everything the card's aging chart needs for one metric. current: the season in progress (fitted once it has minGp
 * games, never scored); ahead starts next season. past[i] = the projection made before season i from the seasons before it.
 */
export function agingCard(seasons, pos, metric, { current = null, upTo = 38, fit = FIT } = {}) {
  if (!seasons.length) return null;
  const f = fitTier(seasons, pos, metric, fit);
  if (!f) return null;
  const start = seasons.at(-1).age + 1;
  const ahead = [];
  for (let a = start; a <= Math.max(upTo, start); a++) ahead.push({ age: a, x: projectX(f, pos, a) });
  const past = seasons.map((s, i) => {
    const pf = fitTier(seasons.slice(0, i), pos, metric, fit);
    return pf ? { season: s.season, age: s.age, x: projectX(pf, pos, s.age), tier: pf.tier } : null;
  });
  const hits = seasons.map((s, i) => ({ s, p: past[i] })).filter(({ s, p }) => p && s.gp >= fit.minGp && s.season !== current);
  const miss = hits.map(({ s, p }) => Math.abs(today(metric, s.x, pos) - today(metric, p.x, pos)));
  return { ...f, seasons, ahead, past, record: hits.length ? { n: hits.length, mae: miss.reduce((a, b) => a + b, 0) / hits.length } : null };
}

/** Peak age of a tier's line. */
export function peakAge(metric, pos, tier) {
  const c = CURVES[metric][grp(pos)][tier];
  return FIRST_AGE + c.indexOf(Math.max(...c));
}

// Backtest over every skater-season since 2011-12 (40+ GP), mean miss at today's level, 1 season ahead:
// model vs "same as last season". Shown on the card.
export const BACKTEST = { mom: [0.82, 0.9], sat: [0.51, 0.54], rtg: [0.23, 0.25] };
