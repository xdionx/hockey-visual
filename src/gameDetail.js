// Builds one game's box score from the NHL API's game center endpoints
// (boxscore, landing, right-rail, play-by-play). Pure functions, no fetching.
//
// Output feeds the box score page designs and, later, per-player scorecards.
import { gameStatus, periodLabel, periodName, nhlVideoUrl, videoId } from './normalize.js';
import { computeMomentum, onIceAttempts, onPowerPlay, inHomePlate, PLATE_INNER_X, PP_ATTEMPT_MULT, PP_GOAL_MULT, SH_GOAL_AGAINST_EXTRA } from './momentum.js';
import { penaltyKind, SEVERITY_SCORE, PENALTY_TAKEN_SCORE, goaliePenaltyScore } from './penalties.js';
import { strengthOf, penaltyRunning, gameElapsed } from './strength.js';
import { goalieExpected, shooterExpected, finishingPct, shotXg } from './xg.js';
import { goalieExpectedCtx } from './goalieXg.js';
import { ppTimeFromPbp, withPpTime } from './ppTime.js';

const t = (v) => (v && typeof v === 'object' ? v.default : v) ?? '';
const clockTime = (s) => (s ?? '').replace(/^0(?=\d:)/, '');
const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const toSeconds = (mmss) => {
  const [m, s] = String(mmss ?? '0:0').split(':').map(Number);
  return (m || 0) * 60 + (s || 0);
};
const humanize = (key) => String(key ?? '').replace(/-/g, ' ').replace(/\b\w/, (c) => c.toUpperCase());

// Game Score weights (Dom Luszczyszyn's public model). On-ice shot attempts come from
// shift charts, weighted by result; when shifts are missing, on-ice goals use plus/minus.
export const GAME_SCORE_WEIGHTS = {
  goals: 0.75, primaryAssists: 0.7, secondaryAssists: 0.55, shots: 0.075,
  penaltiesDrawn: 0.15, penaltiesTaken: PENALTY_TAKEN_SCORE, faceoffWins: 0.01, faceoffLosses: -0.01, plusMinus: 0.15, onIceAttempts: 0.05,
  // Takeaways and giveaways are scored by hand, differently from rink to rink, so they count only a little.
  takeaways: 0.03, giveaways: -0.03,
  // Blocked shots: the measured goal chance each block takes away, on the goal scale (0.75 per goal). 485 games of 2026-27
  // 5v5 play-by-play (11,930 blocks): a forward's block (mostly point shots) ~0.049 goals, a defenseman's (mostly forwards'
  // shots) ~0.063. Was 0.05 for everyone (public model). Saved box scores are re-rated by refreshBlocks.
  blocksF: 0.037, blocksD: 0.047,
  homePlate: 0.04, // per shot attempt from the home plate area; our addition
  // Penalties: ±0.15 like the public model, the same for every penalty. Whether the power play scores is mostly luck,
  // so the game score charges the expected cost; momentum still charges the player when the power play does score.
  // Goals that matter: one bonus per goal, never two. A goal that ties the game or takes the lead earns the first;
  // the go-ahead goal that turns out to be the game winner earns the second instead of it. Assists get a share.
  // Empty-net goals and assists predict future scoring far less than ordinary ones (3,299 player-seasons 2018-26: an empty-net
  // goal is worth ~0.4 of a goal, an empty-net point ~0.1), so they count EN_GOAL_MULT / EN_ASSIST_MULT in the Scoring part.
  enGoalMult: 0.4, enAssistMult: 0.1,
  // Pulled-goalie play in the On-ice part (2026-27, 485 games): the pulled team scores 1 goal per 1.9 empty-net goals it
  // allows (9.6 vs 18.6 goals per 60) and the extra attacker doubles its attempts, which would out-earn the goal charge, and
  // whether a skater is out there for it does not repeat from game to game (r .03). So no on-ice attempt credit or charge
  // while a goalie is pulled, the pulled team's own goals count in full, an empty-net goal against costs enGoalAgainstMult
  // of a goal, and an empty-net goal for the leading team is worth enGoalMult of a goal.
  enGoalAgainstMult: 0.2,
  keyGoal: 0.25, gameWinner: 0.35, keyGoalAssist1: 0.4, keyGoalAssist2: 0.2,
  momentum: 0.05, // per point of momentum impact (see momentum.js); our addition to the public model
  // Position: every defenseman game adds this, so an average D night rates like an average forward night (both ~7.2).
  // Without it D rated 0.62 lower than forwards with the same on-ice results (2026-27): the model's offense parts and
  // on-ice part (forwards are on for more power-play and extra-attacker attempts) favor forwards. Order among D is unchanged.
  defenseman: 0.37,
};

/** Game score credit per blocked shot for a skater at this position ('D' or a forward position). */
export const blockWeight = (position) => (position === 'D' ? GAME_SCORE_WEIGHTS.blocksD : GAME_SCORE_WEIGHTS.blocksF);
/** The flat block credit every box score saved before 2026-12-08 was rated with (no blockW on the skater). */
const OLD_BLOCK_WEIGHT = 0.05;

/** On-ice part of the game score from a skater's shift-based counts (see the comments at skaterGameScore). */
function onIcePart(oi, w = GAME_SCORE_WEIGHTS) {
  return (oi.cf - (oi.ppCf ?? 0) * (1 - PP_ATTEMPT_MULT) - (oi.pullCf ?? 0) - (oi.ca - (oi.pkCa ?? 0) - (oi.pullCa ?? 0))) * w.onIceAttempts
    + (oi.gf - (oi.ppGf ?? 0) * (1 - PP_GOAL_MULT) - (oi.enGf ?? 0) * (1 - w.enGoalMult) - (oi.ga - (oi.pkGa ?? 0) - (oi.enGa ?? 0) * (1 - w.enGoalAgainstMult)) - (oi.ppGa ?? 0) * SH_GOAL_AGAINST_EXTRA) * w.plusMinus
    + (oi.pkCredit ?? 0);
}

/** Skater game score, split into groups the scorecard can chart. */
export function skaterGameScore(s) {
  const w = GAME_SCORE_WEIGHTS;
  const parts = {
    // Power-play goals and assists count PP_GOAL_MULT (the man advantage does most of the work); the key-goal bonus is unchanged.
    scoring: (s.goals - (s.ppG ?? 0) * (1 - PP_GOAL_MULT) - (s.enG ?? 0) * (1 - w.enGoalMult)) * w.goals + (s.a1 - (s.ppA1 ?? 0) * (1 - PP_GOAL_MULT) - (s.enA1 ?? 0) * (1 - w.enAssistMult)) * w.primaryAssists + (s.a2 - (s.ppA2 ?? 0) * (1 - PP_GOAL_MULT) - (s.enA2 ?? 0) * (1 - w.enAssistMult)) * w.secondaryAssists + (s.keyGoalBonus ?? 0),
    shooting: s.sog * w.shots + (s.homePlate ?? 0) * w.homePlate,
    defense: s.blocks * blockWeight(s.position) + (s.takeaways ?? 0) * w.takeaways + (s.giveaways ?? 0) * w.giveaways,
    discipline: s.penaltiesDrawn * w.penaltiesDrawn + s.penaltiesTaken * w.penaltiesTaken + (s.severity ?? 0),
    faceoffs: s.fow * w.faceoffWins + s.fol * w.faceoffLosses,
    // With shift data: weighted on-ice attempts and goals for minus against. Without: plus/minus.
    // Penalty killing is a role, so shifts shorthanded are never charged: those attempts and goals against come out,
    // and a kill better than the league-average one adds a plus instead (pkCredit, never below 0).
    onIce: s.onIce ? onIcePart(s.onIce, w) : s.plusMinus * w.plusMinus,
    momentum: (s.momentum ?? 0) * w.momentum,
    // Defensemen only (forwards leave the part out, so their breakdowns are unchanged).
    ...(s.position === 'D' ? { position: w.defenseman } : {}),
  };
  const total = Object.values(parts).reduce((a, b) => a + b, 0);
  return { total: round(total), parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, round(v)])) };
}

/** League goals per shot on goal, used when a game has no play-by-play to say how hard the shots were. */
const FALLBACK_GOAL_RATE = 0.1;

/**
 * Goalie game score: goals saved above expected (GSAx). Expected goals come from src/goalieXg.js, which prices each
 * shot by location, shot type, power play, 3v3 and rebound, so a goalie who faced hard shots earns more per save and
 * routine saves earn little. A league-average start scores 0 (rating 7.5, see goalieRating). No flat credit per save.
 */
export function goalieGameScore(g) {
  const gsax = g.gsax ?? FALLBACK_GOAL_RATE * (g.shotsAgainst ?? 0) - (g.goalsAgainst ?? 0);
  // Penalties he took (src/penalties.js goaliePenaltyScore): the same rating cost as a skater's, a major far more than a minor.
  return round(gsax + (g.penaltyScore ?? 0));
}

/**
 * A rating from a game score, like the ratings in soccer apps: 0 game score = 6.0, +1.5 per game score point.
 * Ratings between 4 and 9 follow that line exactly. Past either end each extra point counts 0.4, so a historic night
 * (Fowler's 46-save shutout) reads about 11.5 and a disaster (7 goals against) about 2, with no cap and no floor.
 */
export const RATING_SOFT_SLOPE = 0.4;
export function rating(gameScore) {
  const raw = 6 + 1.5 * gameScore;
  const k = RATING_SOFT_SLOPE;
  return round(raw > 9 ? 9 + k * (raw - 9) : raw < 4 ? 4 + k * (raw - 4) : raw, 1);
}

/**
 * Goalie game rating: 1.2 points per goal saved above expected, centered at 7.0 like skaters, softened (0.4 per point)
 * past 9 and below 4, the same shape as skaters. On 2026-27 starts about 14% of goalie games rate 9+ (skaters 12%).
 * The steeper 7.5 + 2.5 line (2026-12-04) put 40% of starts at 9+ and a 4-goal loss with +0.8 GSAx at 9.5.
 * Goalie season averages use their own line (src/seasonStats.js GOALIE_SEASON_*) so elite seasons still read 8.5+.
 */
export const GOALIE_BASE = 7.0;
export const GOALIE_SLOPE = 1.2;
export const GOALIE_SOFT_AT = 9;
export function goalieRating(gameScore) {
  const raw = GOALIE_BASE + GOALIE_SLOPE * gameScore;
  return round(raw > GOALIE_SOFT_AT ? GOALIE_SOFT_AT + RATING_SOFT_SLOPE * (raw - GOALIE_SOFT_AT) : raw < 4 ? 4 + RATING_SOFT_SLOPE * (raw - 4) : raw, 1);
}

/**
 * Re-rate a saved box score's goalies from the current play-by-play lines (src/seasonStats.js, rebuilt whenever the
 * model changes). Saved box scores are never fetched again once final, so without this their goalie ratings keep
 * whatever formula (and expected goals) was live on game night. Returns true when anything changed.
 */
export function refreshGoalies(detail, lines) {
  const byId = new Map((lines ?? []).filter((l) => l.pos === 'G' && l.xga != null).map((l) => [l.id, l]));
  let changed = false;
  for (const side of ['away', 'home']) {
    for (const g of detail?.players?.[side]?.goalies ?? []) {
      const l = byId.get(g.id);
      if (!l || !(g.played ?? g.toiSeconds > 0)) continue;
      const next = { xga: round(l.xga, 2), gsax: round(l.xga - g.goalsAgainst, 2) };
      if (l.sa) {
        next.expectedSavePct = round(1 - l.xga / l.sa, 3);
        next.savePctAboveExpected = g.shotsAgainst ? round(g.saves / g.shotsAgainst - (1 - l.xga / l.sa), 3) : null;
      }
      // Penalties: the line's charge when it carries one (box scores saved before goalie penalties counted), else the saved one.
      if (l.pc != null) next.penaltyScore = l.pc;
      next.gameScore = goalieGameScore({ ...next, penaltyScore: next.penaltyScore ?? g.penaltyScore });
      next.rating = goalieRating(next.gameScore);
      for (const [k, v] of Object.entries(next)) if (g[k] !== v) { g[k] = v; changed = true; }
    }
  }
  return changed;
}

/**
 * Add the defenseman position part (GAME_SCORE_WEIGHTS.defenseman) to a saved box score's D that were rated before it
 * existed. Only that part is added to the saved game score; the other parts keep their game-night weights.
 * Returns true when anything changed.
 */
export function refreshSkaters(detail) {
  let changed = false;
  for (const side of ['away', 'home']) {
    for (const s of detail?.players?.[side]?.defense ?? []) {
      if (s.position !== 'D' || s.gameScore == null || !s.gameScoreParts || s.gameScoreParts.position != null) continue;
      const add = GAME_SCORE_WEIGHTS.defenseman;
      s.gameScoreParts.position = add;
      s.gameScore = round(s.gameScore + add);
      s.rating = rating(s.gameScore);
      changed = true;
    }
  }
  return changed;
}

/**
 * Re-rate a saved box score's skaters for empty-net goals and assists, from the current player lines (src/seasonStats.js:
 * eg, ea1, ea2 per player). Only the Scoring part moves, so everything else on the card is left as it was. Safe to run
 * every time: it only writes when the empty-net counts on the player differ from the lines. Returns true when changed.
 */
export function refreshEmptyNet(detail, lines) {
  const byId = new Map((lines ?? []).filter((l) => l.pos !== 'G' && l.sat != null).map((l) => [l.id, l]));
  const w = GAME_SCORE_WEIGHTS;
  let changed = false;
  for (const side of ['away', 'home']) {
    for (const s of [...(detail?.players?.[side]?.forwards ?? []), ...(detail?.players?.[side]?.defense ?? [])]) {
      const l = byId.get(s.id);
      if (!l || s.gameScoreParts?.scoring == null) continue;
      const en = { enG: l.eg ?? 0, enA1: l.ea1 ?? 0, enA2: l.ea2 ?? 0 };
      if ((s.enG ?? 0) === en.enG && (s.enA1 ?? 0) === en.enA1 && (s.enA2 ?? 0) === en.enA2 && s.enG != null) continue;
      const cut = (g, a1, a2) => g * (1 - w.enGoalMult) * w.goals + a1 * (1 - w.enAssistMult) * w.primaryAssists + a2 * (1 - w.enAssistMult) * w.secondaryAssists;
      const delta = cut(s.enG ?? 0, s.enA1 ?? 0, s.enA2 ?? 0) - cut(en.enG, en.enA1, en.enA2); // positive: gives back what was cut before
      Object.assign(s, en);
      s.gameScoreParts = { ...s.gameScoreParts, scoring: round(s.gameScoreParts.scoring + delta) };
      s.gameScore = round(s.gameScore + delta);
      s.rating = rating(s.gameScore);
      changed = true;
    }
  }
  return changed;
}

/**
 * Re-rate a saved box score's skaters for the current block credit (blockWeight). Each skater keeps the weight it was
 * rated with in blockW (missing = the old flat 0.05); only the Defense part moves by blocks x the difference. Safe to run
 * every time: skaters already on the current weight are skipped. Returns true when changed.
 */
export function refreshBlocks(detail) {
  let changed = false;
  for (const side of ['away', 'home']) {
    for (const s of [...(detail?.players?.[side]?.forwards ?? []), ...(detail?.players?.[side]?.defense ?? [])]) {
      if (s.gameScore == null || s.gameScoreParts?.defense == null) continue;
      const w = blockWeight(s.position);
      if (s.blockW === w) continue;
      const delta = (s.blocks ?? 0) * (w - (s.blockW ?? OLD_BLOCK_WEIGHT));
      s.blockW = w;
      if (delta) {
        s.gameScoreParts = { ...s.gameScoreParts, defense: round(s.gameScoreParts.defense + delta) };
        s.gameScore = round(s.gameScore + delta);
        s.rating = rating(s.gameScore);
      }
      changed = true;
    }
  }
  return changed;
}

/**
 * Re-rate a saved box score's skaters for pulled-goalie play in the On-ice part (GAME_SCORE_WEIGHTS.enGoalAgainstMult).
 * `onIce` is onIceAttempts() for that game (needs the play-by-play and shift charts); box scores saved before the change
 * lack the pull fields (pullCf, pullCa, enGf, enGa). Only the On-ice part moves, the rest stays as saved. Safe to run
 * again: players whose on-ice counts already carry the fields are skipped. Returns true when anything changed.
 */
export function refreshPulledGoalie(detail, onIce) {
  if (!onIce) return false;
  let changed = false;
  for (const side of ['away', 'home']) {
    for (const s of [...(detail?.players?.[side]?.forwards ?? []), ...(detail?.players?.[side]?.defense ?? [])]) {
      if (!s.onIce || s.onIce.pullCf != null || s.gameScoreParts?.onIce == null) continue;
      const fresh = onIce.get(s.id);
      if (!fresh) continue;
      const before = onIcePart(s.onIce);
      s.onIce = { ...s.onIce, pullCf: fresh.pullCf ?? 0, pullCa: fresh.pullCa ?? 0, enGf: fresh.enGf ?? 0, enGa: fresh.enGa ?? 0 };
      const delta = onIcePart(s.onIce) - before;
      s.gameScoreParts = { ...s.gameScoreParts, onIce: round(s.gameScoreParts.onIce + delta) };
      s.gameScore = round(s.gameScore + delta);
      s.rating = rating(s.gameScore);
      changed = true;
    }
  }
  return changed;
}

const TEAM_STAT_LABELS = {
  sog: 'Shots on goal', faceoffWinningPctg: 'Faceoff %', powerPlay: 'Power play', pim: 'Penalty minutes',
  hits: 'Hits', blockedShots: 'Blocked shots', giveaways: 'Giveaways', takeaways: 'Takeaways',
};

/** Momentum as team stats: how much each team pushed, and how long each was in control. */
function momentumStats(momentum) {
  if (!momentum?.series?.length) return [];
  const ctl = (momentum.periods ?? []).reduce((a, p) => ({ away: a.away + (p.control?.away ?? 0), home: a.home + (p.control?.home ?? 0) }), { away: 0, home: 0 });
  const mins = (sec) => Math.round(sec / 60);
  return [
    { key: 'momentum', label: 'Momentum', away: momentum.totals.away.toFixed(1), home: momentum.totals.home.toFixed(1), awayNum: momentum.totals.away, homeNum: momentum.totals.home },
    { key: 'momentumControl', label: 'Momentum control', away: `${mins(ctl.away)} min`, home: `${mins(ctl.home)} min`, awayNum: ctl.away, homeNum: ctl.home },
  ];
}

/** Team expected goals and finishing % (goals on a goalie per expected goal), from our own xG. */
function finishingStats(shots, pbp) {
  if (!pbp || !shots?.length) return [];
  const t = { away: { g: 0, xg: 0 }, home: { g: 0, xg: 0 } };
  for (const s of shots) {
    if ((s.kind !== 'sog' && s.kind !== 'goal') || !s.goalieId) continue;
    const p = shotXg(s);
    if (p == null) continue;
    t[s.team].xg += p;
    if (s.kind === 'goal') t[s.team].g++;
  }
  const fa = finishingPct(t.away.g, t.away.xg);
  const fh = finishingPct(t.home.g, t.home.xg);
  return [
    { key: 'xg', label: 'Expected goals', away: t.away.xg.toFixed(1), home: t.home.xg.toFixed(1), awayNum: round(t.away.xg, 2), homeNum: round(t.home.xg, 2) },
    { key: 'finPct', label: 'Finishing %', away: fa == null ? '-' : `${fa}%`, home: fh == null ? '-' : `${fh}%`, awayNum: fa ?? 0, homeNum: fh ?? 0 },
  ];
}

/**
 * Team stats split by period (regulation and OT, no shootout), from play-by-play: shots, attempts, xG, faceoffs,
 * hits, blocks, giveaways, takeaways and penalty minutes. Each period is { label, away: {...}, home: {...} }.
 */
export function periodStats(pbp, shots, roster = rosterMap(pbp)) {
  if (!pbp?.plays?.length) return null;
  const awayId = pbp.awayTeam?.id;
  const blank = () => ({ sog: 0, sat: 0, xg: 0, fow: 0, hits: 0, blocks: 0, give: 0, take: 0, pim: 0 });
  const by = new Map();
  const get = (label) => {
    if (!by.has(label)) by.set(label, { label, away: blank(), home: blank() });
    return by.get(label);
  };
  for (const s of shots ?? []) {
    const p = get(s.period);
    p[s.team].sat++;
    if (s.kind === 'sog' || s.kind === 'goal') {
      p[s.team].sog++;
      if (s.goalieId) p[s.team].xg += shotXg(s) ?? 0;
    }
  }
  const KEY = { faceoff: 'fow', hit: 'hits', 'blocked-shot': 'blocks', giveaway: 'give', takeaway: 'take' };
  for (const e of pbp.plays) {
    if (e.periodDescriptor?.periodType === 'SO') continue;
    const k = KEY[e.typeDescKey];
    const d = e.details ?? {};
    // A blocked shot belongs to the blocker's team; the play's owner team is the shooter's.
    const team = e.typeDescKey === 'blocked-shot' ? roster.get(d.blockingPlayerId)?.teamId : d.eventOwnerTeamId;
    if (team == null) continue;
    const side = team === awayId ? 'away' : 'home';
    if (k) get(periodLabel(e.periodDescriptor))[side][k]++;
    if (e.typeDescKey === 'penalty') get(periodLabel(e.periodDescriptor))[side].pim += d.duration ?? 0;
  }
  const order = (l) => (l === 'OT' ? 4 : /OT$/.test(l) ? 3 + Number.parseInt(l, 10) : Number(l));
  return [...by.values()].filter((p) => p.label !== 'SO').sort((a, b) => order(a.label) - order(b.label)).map((p) => {
    for (const side of ['away', 'home']) p[side].xg = round(p[side].xg, 2);
    return p;
  });
}

function teamStats(rightRail) {
  const out = [];
  for (const s of rightRail?.teamGameStats ?? []) {
    if (!TEAM_STAT_LABELS[s.category]) continue;
    let { awayValue: away, homeValue: home } = s;
    let awayNum = Number(away);
    let homeNum = Number(home);
    if (s.category === 'faceoffWinningPctg') {
      awayNum = round(away * 100, 1);
      homeNum = round(home * 100, 1);
      away = `${awayNum.toFixed(1)}%`;
      home = `${homeNum.toFixed(1)}%`;
    } else if (s.category === 'powerPlay') {
      const [ag, ao] = String(away).split('/').map(Number);
      const [hg, ho] = String(home).split('/').map(Number);
      awayNum = ag || 0;
      homeNum = hg || 0;
      away = `${ag}/${ao}`;
      home = `${hg}/${ho}`;
    }
    out.push({ key: s.category, label: TEAM_STAT_LABELS[s.category], away: String(away), home: String(home), awayNum, homeNum });
  }
  return out;
}

function linescore(box, rightRail) {
  const shots = new Map((rightRail?.shotsByPeriod ?? []).map((p) => [periodLabel(p.periodDescriptor), p]));
  const by = rightRail?.linescore?.byPeriod ?? [];
  const periods = by.map((p) => {
    const label = periodLabel(p.periodDescriptor);
    const s = shots.get(label);
    return { label, away: p.away, home: p.home, shotsAway: s?.away ?? null, shotsHome: s?.home ?? null };
  });
  // Before puck drop the right rail has no periods yet; show the regulation columns empty.
  if (!periods.length) for (let n = 1; n <= (box.regPeriods ?? 3); n++) periods.push({ label: String(n), away: null, home: null, shotsAway: null, shotsHome: null });
  const so = rightRail?.linescore?.shootout;
  return {
    periods,
    totals: { away: box.awayTeam.score ?? 0, home: box.homeTeam.score ?? 0 },
    shots: { away: box.awayTeam.sog ?? null, home: box.homeTeam.sog ?? null },
    shootout: so ? { away: `${so.awayConversions}/${so.awayAttempts}`, home: `${so.homeConversions}/${so.homeAttempts}` } : null,
  };
}

/**
 * Which goals matter most: 'tie' (ties the game), 'lead' (moves the team into the lead) or 'winner' (the go-ahead
 * goal the winning team never gave back; it takes the place of 'lead'). Keyed by the play's id. Shootouts don't count.
 */
export function classifyGoals(pbp) {
  const goals = (pbp?.plays ?? []).filter((e) => e.typeDescKey === 'goal' && e.periodDescriptor?.periodType !== 'SO');
  const tally = { [pbp?.awayTeam?.id]: 0, [pbp?.homeTeam?.id]: 0 };
  const kinds = [];
  for (const e of goals) {
    const team = e.details?.eventOwnerTeamId;
    if (team == null || !(team in tally)) continue;
    const opp = team === pbp.awayTeam.id ? pbp.homeTeam.id : pbp.awayTeam.id;
    const before = tally[team] - tally[opp];
    tally[team]++;
    const after = tally[team] - tally[opp];
    kinds.push({ e, team, kind: after === 0 ? 'tie' : after > 0 && before <= 0 ? 'lead' : null });
  }
  const away = tally[pbp?.awayTeam?.id]; const home = tally[pbp?.homeTeam?.id];
  if (away !== home && kinds.length) {
    const winner = away > home ? pbp.awayTeam.id : pbp.homeTeam.id;
    const need = Math.min(away, home) + 1; // the winner's goal number (loser's total + 1) is the game winner
    let n = 0;
    for (const k of kinds) if (k.team === winner && ++n === need) k.kind = 'winner';
  }
  return new Map(kinds.filter((k) => k.kind).map((k) => [k.e.eventId ?? k.e.sortOrder, k.kind]));
}

/** Per-player event counts from play-by-play that the boxscore doesn't carry. */
function eventCounts(pbp) {
  const counts = new Map();
  const get = (id) => {
    if (!counts.has(id)) counts.set(id, { a1: 0, a2: 0, fow: 0, fol: 0, penaltiesDrawn: 0, penaltiesTaken: 0, severity: 0, goaliePen: 0, discipline: [], missed: 0, blockedAgainst: 0, homePlate: 0, netFront: 0, keyGoalBonus: 0, ppG: 0, ppA1: 0, ppA2: 0, enG: 0, enA1: 0, enA2: 0 });
    return counts.get(id);
  };
  const keyGoals = classifyGoals(pbp);
  for (const e of pbp?.plays ?? []) {
    if (e.periodDescriptor?.periodType === 'SO') continue;
    const d = e.details ?? {};
    const kg = e.typeDescKey === 'goal' ? keyGoals.get(e.eventId ?? e.sortOrder) : null;
    if (kg) {
      const W = GAME_SCORE_WEIGHTS;
      const bonus = kg === 'winner' ? W.gameWinner : W.keyGoal;
      if (d.scoringPlayerId) get(d.scoringPlayerId).keyGoalBonus += bonus;
      if (d.assist1PlayerId) get(d.assist1PlayerId).keyGoalBonus += bonus * W.keyGoalAssist1;
      if (d.assist2PlayerId) get(d.assist2PlayerId).keyGoalBonus += bonus * W.keyGoalAssist2;
    }
    const shooter = d.shootingPlayerId ?? d.scoringPlayerId;
    if (shooter && ['goal', 'shot-on-goal', 'missed-shot', 'blocked-shot'].includes(e.typeDescKey) && inHomePlate(d.xCoord, d.yCoord)) {
      get(shooter).homePlate++;
      if (Math.abs(d.xCoord) >= PLATE_INNER_X) get(shooter).netFront++;
    }
    switch (e.typeDescKey) {
      case 'goal': {
        if (d.assist1PlayerId) get(d.assist1PlayerId).a1++;
        if (d.assist2PlayerId) get(d.assist2PlayerId).a2++;
        // Power-play goals (his team had more skaters, both goalies in) are priced lower in the Scoring part.
        const own = d.eventOwnerTeamId;
        if (own != null && onPowerPlay(e.situationCode, own === pbp.awayTeam?.id ? 'away' : 'home')) {
          if (d.scoringPlayerId) get(d.scoringPlayerId).ppG++;
          if (d.assist1PlayerId) get(d.assist1PlayerId).ppA1++;
          if (d.assist2PlayerId) get(d.assist2PlayerId).ppA2++;
        }
        // Empty-net goals (no goalie in net) are priced lower too; a shootout never gets here.
        if (!d.goalieInNetId) {
          if (d.scoringPlayerId) get(d.scoringPlayerId).enG++;
          if (d.assist1PlayerId) get(d.assist1PlayerId).enA1++;
          if (d.assist2PlayerId) get(d.assist2PlayerId).enA2++;
        }
        break;
      }
      case 'faceoff':
        if (d.winningPlayerId) get(d.winningPlayerId).fow++;
        if (d.losingPlayerId) get(d.losingPlayerId).fol++;
        break;
      case 'penalty':
        {
          const kind = penaltyKind(d);
          // Fights are not a penalty taken or drawn, bench minors belong to no player, and a game misconduct
          // or misconduct is not a "taken" penalty of its own: it counts through its severity.
          const plain = !['fight', 'bench', 'misconduct', 'game-misconduct'].includes(kind);
          if (d.committedByPlayerId && plain) get(d.committedByPlayerId).penaltiesTaken++;
          if (d.drawnByPlayerId && kind !== 'fight') get(d.drawnByPlayerId).penaltiesDrawn++;
          if (d.committedByPlayerId && kind !== 'bench') {
            const c = get(d.committedByPlayerId);
            c.severity += SEVERITY_SCORE[kind] ?? 0;
            c.goaliePen += goaliePenaltyScore(kind); // used only when the player is a goalie
            if (kind !== 'minor' && kind !== 'penalty-shot') c.discipline.push({ kind, infraction: humanize(d.descKey), minutes: d.duration ?? null, period: periodLabel(e.periodDescriptor), time: clockTime(e.timeInPeriod) });
          }
          if (kind === 'match' && d.committedByPlayerId) get(d.committedByPlayerId).severity += SEVERITY_SCORE['game-misconduct'] ?? 0;
        }
        break;
      case 'missed-shot':
        if (d.shootingPlayerId) get(d.shootingPlayerId).missed++;
        break;
      case 'blocked-shot':
        if (d.shootingPlayerId) get(d.shootingPlayerId).blockedAgainst++;
        break;
      default:
    }
  }
  return counts;
}

/**
 * Offensive-zone area a shot came from, measured from the net the shooter attacks.
 * dx = feet out from the goal line, lateral = feet left (+) or right (-) of center from the shooter's view.
 */
export function shotZone(team, x, y) {
  const dx = team === 'home' ? 89 - x : x + 89;
  const lateral = team === 'home' ? y : -y;
  const side = lateral >= 0 ? 'left' : 'right';
  if (dx < 0) return 'behind-net';
  if (dx > 64) return 'outside';
  // Home plate (posts to faceoff dots to top of the circles), one zone on each side of it,
  // and the area from the top of the circles to the blue line split into left and right.
  if (inHomePlate(89 - dx, y)) return dx <= 89 - PLATE_INNER_X ? 'net-front' : 'outer-plate';
  if (dx > 35) return `point-${side}`;
  return `side-${side}`;
}

const SHOT_TYPES = { goal: 'goal', 'shot-on-goal': 'sog', 'missed-shot': 'miss', 'blocked-shot': 'block' };

/**
 * Every unblocked and blocked shot attempt, with rink coordinates turned so the
 * away team always shoots at the left net and the home team at the right net.
 * x is -100..100 feet, y is -42.5..42.5 feet.
 */
export function shotList(pbp, awayId, roster) {
  const out = [];
  for (const e of pbp?.plays ?? []) {
    const kind = SHOT_TYPES[e.typeDescKey];
    if (!kind || e.periodDescriptor?.periodType === 'SO') continue;
    const d = e.details ?? {};
    if (d.xCoord == null || d.yCoord == null) continue;
    // Use the shooter's roster team: a blocked shot's owner team isn't always the shooter's.
    const shooterId = d.shootingPlayerId ?? d.scoringPlayerId ?? null;
    const teamId = roster.get(shooterId)?.teamId ?? d.eventOwnerTeamId;
    const shooterTeam = teamId === awayId ? 'away' : 'home';
    const flip = e.homeTeamDefendingSide === 'right' ? -1 : 1;
    let x = d.xCoord * flip;
    let y = d.yCoord * flip;
    // Keep each team's shots in its attacking half view even on odd coordinates (e.g. long dump-ins).
    if (kind !== 'block' && d.zoneCode === 'O' && (shooterTeam === 'away') === (x > 0)) { x = -x; y = -y; }
    out.push({
      team: shooterTeam,
      kind,
      x,
      y,
      period: periodLabel(e.periodDescriptor),
      time: clockTime(e.timeInPeriod),
      elapsed: (e.periodDescriptor.number - 1) * 1200 + toSeconds(e.timeInPeriod),
      shooterId,
      ...(kind === 'goal' ? { assistIds: [d.assist1PlayerId, d.assist2PlayerId].filter(Boolean), goalieId: d.goalieInNetId ?? null } : {}),
      ...(kind === 'sog' ? { goalieId: d.goalieInNetId ?? null } : {}),
      shotType: d.shotType ?? null,
      zone: shotZone(shooterTeam, x, y),
      homePlate: inHomePlate(x, y),
      netFront: inHomePlate(x, y) && Math.abs(x) >= PLATE_INNER_X,
      sit: e.situationCode ?? null, // away goalie, away skaters, home skaters, home goalie: '1551' = 5v5
    });
  }
  return out;
}

export function rosterMap(pbp) {
  return new Map((pbp?.rosterSpots ?? []).map((r) => [r.playerId, {
    firstName: t(r.firstName), lastName: t(r.lastName), headshot: r.headshot ?? null, teamId: r.teamId,
  }]));
}

function skater(raw, counts, roster, momentum, onIce, finish) {
  const c = counts.get(raw.playerId) ?? { a1: 0, a2: 0, fow: 0, fol: 0, penaltiesDrawn: 0, penaltiesTaken: 0, severity: 0, goaliePen: 0, discipline: [], missed: 0, blockedAgainst: 0, homePlate: 0, netFront: 0, keyGoalBonus: 0, ppG: 0, ppA1: 0, ppA2: 0, enG: 0, enA1: 0, enA2: 0 };
  const r = roster.get(raw.playerId);
  const s = {
    id: raw.playerId,
    number: raw.sweaterNumber ?? null,
    name: t(raw.name),
    fullName: r ? `${r.firstName} ${r.lastName}` : t(raw.name),
    lastName: r?.lastName ?? t(raw.name).replace(/^.*?\.\s*/, ''),
    headshot: r?.headshot ?? null,
    position: raw.position,
    goals: raw.goals ?? 0,
    assists: raw.assists ?? 0,
    points: raw.points ?? 0,
    plusMinus: raw.plusMinus ?? 0,
    pim: raw.pim ?? 0,
    hits: raw.hits ?? 0,
    ppg: raw.powerPlayGoals ?? 0,
    sog: raw.sog ?? 0,
    blocks: raw.blockedShots ?? 0,
    giveaways: raw.giveaways ?? 0,
    takeaways: raw.takeaways ?? 0,
    shifts: raw.shifts ?? 0,
    toi: raw.toi ?? '0:00',
    toiSeconds: toSeconds(raw.toi),
    a1: c.a1,
    a2: c.a2,
    ppG: c.ppG,
    ppA1: c.ppA1,
    ppA2: c.ppA2,
    enG: c.enG,
    enA1: c.enA1,
    enA2: c.enA2,
    keyGoalBonus: round(c.keyGoalBonus),
    fow: c.fow,
    fol: c.fol,
    foPct: c.fow + c.fol ? round((100 * c.fow) / (c.fow + c.fol), 1) : null,
    attempts: (raw.sog ?? 0) + c.missed + c.blockedAgainst,
    homePlate: c.homePlate,
    netFront: c.netFront,
    outerPlate: c.homePlate - c.netFront,
    penaltiesDrawn: c.penaltiesDrawn,
    penaltiesTaken: c.penaltiesTaken,
    severity: c.severity,
    discipline: c.discipline,
  };
  // Finishing: goals on a goalie against the expected goals from the player's shots (our xG).
  const f = finish?.get(raw.playerId);
  if (finish) {
    s.xg = round(f?.xg ?? 0, 2);
    s.xgGoals = f?.goals ?? 0;
    s.finPct = finishingPct(s.xgGoals, f?.xg ?? 0);
  }
  const mom = momentum?.players?.[raw.playerId] ?? { impact: 0, swingPlays: 0 };
  s.momentum = mom.impact;
  s.momentumParts = { pos: mom.pos ?? Math.max(0, mom.impact), neg: mom.neg ?? Math.min(0, mom.impact), kinds: mom.kinds ?? {} };
  s.onIce = onIce?.get(raw.playerId) ?? null;
  s.swingPlays = mom.swingPlays;
  const gs = skaterGameScore(s);
  s.blockW = blockWeight(s.position);
  s.gameScore = gs.total;
  s.gameScoreParts = gs.parts;
  s.rating = rating(gs.total);
  return s;
}

function goalie(raw, roster, expected, counts) {
  const r = roster.get(raw.playerId);
  const c = counts?.get(raw.playerId);
  const g = {
    id: raw.playerId,
    number: raw.sweaterNumber ?? null,
    name: t(raw.name),
    fullName: r ? `${r.firstName} ${r.lastName}` : t(raw.name),
    lastName: r?.lastName ?? t(raw.name).replace(/^.*?\.\s*/, ''),
    headshot: r?.headshot ?? null,
    position: 'G',
    starter: !!raw.starter,
    decision: raw.decision ?? null,
    shotsAgainst: raw.shotsAgainst ?? 0,
    saves: raw.saves ?? 0,
    goalsAgainst: raw.goalsAgainst ?? 0,
    savePct: raw.savePctg ?? null,
    evenStrength: raw.evenStrengthShotsAgainst ?? null,
    powerPlay: raw.powerPlayShotsAgainst ?? null,
    shorthanded: raw.shorthandedShotsAgainst ?? null,
    pim: raw.pim ?? 0,
    toi: raw.toi ?? '0:00',
    toiSeconds: toSeconds(raw.toi),
  };
  g.played = g.toiSeconds > 0;
  // Penalties he took cost his game score (goaliePenaltyScore). Kept only when he took one.
  if (c?.penaltiesTaken || c?.discipline?.length) {
    g.penaltiesTaken = c.penaltiesTaken;
    g.penaltyScore = round(c.goaliePen);
    g.discipline = c.discipline;
  }
  // Expected goals against from the shots this goalie faced, and how they did against it.
  const e = expected?.get(raw.playerId);
  if (e && e.shots) {
    g.xga = round(e.xga, 2);
    g.gsax = round(e.xga - g.goalsAgainst, 2);
    g.expectedSavePct = round(1 - e.xga / e.shots, 3);
    g.savePctAboveExpected = g.shotsAgainst ? round(g.saves / g.shotsAgainst - (1 - e.xga / e.shots), 3) : null;
    // Where the shots came from: net front, outer plate, perimeter (shots on goal, goals, expected goals).
    if (e.areas) g.areas = Object.fromEntries(Object.entries(e.areas).map(([k, a]) => [k, { sa: a.shots, ga: a.goals, xga: round(a.xga, 2) }]));
  }
  g.gameScore = goalieGameScore(g);
  g.rating = goalieRating(g.gameScore);
  return g;
}

function teamPlayers(stats, counts, roster, momentum, onIce, expected, finish) {
  if (!stats) return { forwards: [], defense: [], goalies: [] };
  return {
    forwards: (stats.forwards ?? []).map((p) => skater(p, counts, roster, momentum, onIce, finish)),
    defense: (stats.defense ?? []).map((p) => skater(p, counts, roster, momentum, onIce, finish)),
    goalies: (stats.goalies ?? []).map((p) => goalie(p, roster, expected, counts)),
  };
}

function strengthTags(goal) {
  const tags = [];
  const strength = (goal.strength ?? 'ev').toUpperCase();
  if (strength === 'PP') tags.push('PPG');
  if (strength === 'SH') tags.push('SHG');
  if (goal.goalModifier === 'empty-net') tags.push('EN');
  if (goal.goalModifier === 'penalty-shot') tags.push('PS');
  if (goal.goalModifier === 'own-goal') tags.push('OG');
  return tags;
}

/** ".../sprites/20262027/2026020312/ev76.json" -> "2026020312/76", the Worker's /replay/<gameId>/<eventId>.json */
export function replayId(gameId, ppt) {
  const m = /\/ev(\d+)\.json/.exec(ppt ?? '');
  return m && gameId ? `${gameId}/${m[1]}` : null;
}

/** ".../sprites/20262027/2026020312/ev76.json" -> "https://www.nhl.com/ppt-replay/goal/2026020312/76" */
function visualizerUrl(gameId, ppt) {
  const m = /\/ev(\d+)\.json/.exec(ppt ?? '');
  return m && gameId ? `https://www.nhl.com/ppt-replay/goal/${gameId}/${m[1]}` : null;
}

/** The faceoff that started the play ending in this goal (last faceoff before it, same period): its clock time and spot in tracking units, so the replay can start the game clock at the puck drop. */
function dropBefore(pbp, replay) {
  const id = Number(/\/(\d+)$/.exec(replay ?? '')?.[1]);
  const plays = pbp?.plays ?? [];
  const goal = plays.find((e) => e.eventId === id && e.typeDescKey === 'goal');
  if (!goal) return null;
  const face = plays.filter((e) => e.typeDescKey === 'faceoff' && e.periodDescriptor?.number === goal.periodDescriptor?.number && e.sortOrder < goal.sortOrder).at(-1);
  const d = face?.details;
  if (!face || typeof d?.xCoord !== 'number' || typeof d?.yCoord !== 'number') return null;
  return { time: clockTime(face.timeInPeriod), x: Math.round((100 + d.xCoord) * 12), y: Math.round((42.5 - d.yCoord) * 12) };
}

/** Who the play-by-play and shift charts say was on the ice when this goal went in: [{ id, team, num, pos }] for both teams, goalies included (a pulled goalie has no shift). Null when the shifts are missing or look incomplete. */
export function goalOnIce(pbp, shifts, replay) {
  const id = Number(/\/(\d+)$/.exec(replay ?? '')?.[1]);
  const goal = (pbp?.plays ?? []).find((e) => e.eventId === id && e.typeDescKey === 'goal');
  const rows = shifts?.data;
  if (!goal || !Array.isArray(rows)) return null;
  const sec = (m) => { const x = /^(\d+):(\d\d)$/.exec(m ?? ''); return x ? Number(x[1]) * 60 + Number(x[2]) : null; };
  const t = sec(goal.timeInPeriod);
  if (t == null) return null;
  const spots = new Map((pbp.rosterSpots ?? []).map((r) => [r.playerId, r]));
  const abbrev = new Map([[pbp.awayTeam?.id, pbp.awayTeam?.abbrev], [pbp.homeTeam?.id, pbp.homeTeam?.abbrev]]);
  const seen = new Set(), out = [];
  for (const r of rows) {
    if ((r.typeCode != null && r.typeCode !== 517) || r.eventDescription || r.period !== goal.periodDescriptor?.number) continue;
    const a = sec(r.startTime), b = sec(r.endTime);
    if (a == null || b == null || !((a < t && t <= b) || (t === 0 && a === 0)) || seen.has(r.playerId)) continue;
    const spot = spots.get(r.playerId), team = abbrev.get(r.teamId);
    if (!spot || !team) continue;
    seen.add(r.playerId);
    out.push({ id: r.playerId, team, num: spot.sweaterNumber ?? null, pos: spot.positionCode ?? '' });
  }
  const per = (tm) => out.filter((x) => x.team === tm && x.pos !== 'G').length;
  if ([...abbrev.values()].some((tm) => per(tm) < 3 || per(tm) > 6)) return null;
  return out;
}

function scoring(landing, pbp = null, shifts = null) {
  const out = [];
  for (const p of landing?.summary?.scoring ?? []) {
    for (const g of p.goals ?? []) {
      out.push({
        period: periodLabel(p.periodDescriptor),
        periodName: periodName(p.periodDescriptor),
        time: clockTime(g.timeInPeriod),
        team: t(g.teamAbbrev),
        scorer: { id: g.playerId, name: t(g.name), fullName: `${t(g.firstName)} ${t(g.lastName)}`, headshot: g.headshot ?? null, goalsToDate: g.goalsToDate ?? null },
        assists: (g.assists ?? []).map((a) => ({ id: a.playerId, name: t(a.name), fullName: `${t(a.firstName)} ${t(a.lastName)}`, assistsToDate: a.assistsToDate ?? null })),
        tags: strengthTags(g),
        shotType: g.shotType ?? null,
        score: { away: g.awayScore, home: g.homeScore },
        highlight: nhlVideoUrl(g.highlightClipSharingUrl),
        highlightId: videoId(g.highlightClip, g.highlightClipSharingUrl),
        // NHL.com's goal visualizer (puck and player tracking replay), when tracking exists.
        visualizer: visualizerUrl(landing.id, g.pptReplayUrl),
        replay: replayId(landing.id, g.pptReplayUrl),
        drop: dropBefore(pbp, replayId(landing.id, g.pptReplayUrl)),
        onIce: goalOnIce(pbp, shifts, replayId(landing.id, g.pptReplayUrl)),
      });
    }
  }
  return out;
}

function shootout(landing) {
  const events = landing?.summary?.shootout?.events ?? landing?.summary?.shootout ?? [];
  if (!Array.isArray(events)) return [];
  return events.map((e) => ({
    sequence: e.sequence,
    team: t(e.teamAbbrev),
    shooter: `${t(e.firstName)} ${t(e.lastName)}`.trim(),
    headshot: e.headshot ?? null,
    result: e.result,
    shotType: e.shotType ?? null,
    gameWinner: !!e.gameWinner,
  }));
}

function penalties(landing) {
  const out = [];
  for (const p of landing?.summary?.penalties ?? []) {
    for (const pen of p.penalties ?? []) {
      const who = pen.committedByPlayer;
      out.push({
        period: periodLabel(p.periodDescriptor),
        periodName: periodName(p.periodDescriptor),
        time: clockTime(pen.timeInPeriod),
        team: t(pen.teamAbbrev),
        player: who ? (typeof who === 'string' ? who : `${t(who.firstName)} ${t(who.lastName)}`.trim()) : (pen.type === 'BEN' ? 'Bench' : 'Team'),
        number: who?.sweaterNumber ?? null,
        infraction: humanize(pen.descKey),
        kind: penaltyKind({ typeCode: pen.type, descKey: pen.descKey, duration: pen.duration }),
        minutes: pen.duration ?? null,
        type: pen.type ?? null,
        drawnBy: pen.drawnBy ? `${t(pen.drawnBy.firstName)} ${t(pen.drawnBy.lastName)}`.trim() : null,
        servedBy: pen.servedBy ? t(pen.servedBy) : null,
      });
    }
  }
  return out;
}

function threeStars(landing) {
  return (landing?.summary?.threeStars ?? []).map((s) => ({
    star: s.star,
    id: s.playerId,
    name: t(s.name),
    team: s.teamAbbrev,
    number: s.sweaterNo ?? null,
    position: s.position,
    headshot: s.headshot ?? null,
    line: s.position === 'G'
      ? `${s.savePctg != null ? s.savePctg.toFixed(3).replace(/^0/, '') : '-'} SV%`
      : `${s.goals ?? 0} G, ${s.assists ?? 0} A`,
  }));
}

function team(boxTeam, info) {
  return {
    id: boxTeam.id,
    abbrev: boxTeam.abbrev,
    name: `${t(boxTeam.placeName)} ${t(boxTeam.commonName)}`.trim(),
    placeName: t(boxTeam.placeName),
    commonName: t(boxTeam.commonName),
    logo: boxTeam.logo ?? null,
    darkLogo: boxTeam.darkLogo ?? null,
    score: boxTeam.score ?? null,
    sog: boxTeam.sog ?? null,
    coach: t(info?.headCoach) || null,
    scratches: (info?.scratches ?? []).map((s) => `${t(s.firstName)} ${t(s.lastName)}`.trim()),
    scratchIds: (info?.scratches ?? []).map((s) => s.id).filter((id) => id != null),
  };
}

/** Before puck drop: each team's record, league special-teams numbers with ranks, and last 10 (newest first). */
function preview(landing, rightRail) {
  const ts = rightRail?.teamSeasonStats;
  const l10 = rightRail?.last10Record;
  const side = (k) => {
    const s = ts?.[k] ?? {};
    const l = l10?.[k];
    return {
      record: landing?.[k]?.record ?? null,
      pp: s.ppPctg ?? null, ppRank: s.ppPctgRank ?? null,
      pk: s.pkPctg ?? null, pkRank: s.pkPctgRank ?? null,
      fo: s.faceoffWinningPctg ?? null, foRank: s.faceoffWinningPctgRank ?? null,
      gf: s.goalsForPerGamePlayed ?? null, gfRank: s.goalsForPerGamePlayedRank ?? null,
      ga: s.goalsAgainstPerGamePlayed ?? null, gaRank: s.goalsAgainstPerGamePlayedRank ?? null,
      last10: l?.record ?? null,
      streak: l?.streakType ? `${l.streakType}${l.streak}` : null,
      results: (l?.pastGameResults ?? []).map((r) => r.gameResult),
    };
  };
  return { away: side('awayTeam'), home: side('homeTeam') };
}

/**
 * A timeout going on right now: the last play is a stoppage for a timeout and the clock hasn't restarted.
 * Returns { team: 'BUF' } for a team timeout, { team: null, tv: true } for a TV timeout, else null.
 */
export function timeoutNow(lastPlay, box) {
  if (!lastPlay || lastPlay.typeDescKey !== 'stoppage' || box?.clock?.running || box?.clock?.inIntermission) return null;
  const why = [lastPlay.details?.reason, lastPlay.details?.secondaryReason];
  if (why.includes('home-timeout')) return { team: box.homeTeam?.abbrev ?? null };
  if (why.includes('visitor-timeout')) return { team: box.awayTeam?.abbrev ?? null };
  if (why.includes('tv-timeout')) return { team: null, tv: true };
  return null;
}

/** One game's box score from the raw endpoint responses. Any of landing/rightRail/pbp may be missing. */
export function normalizeGameDetail({ box, landing = null, rightRail = null, pbp = null, shifts = null }) {
  const counts = eventCounts(pbp);
  const roster = rosterMap(pbp);
  const momentum = pbp ? computeMomentum(pbp, box.awayTeam.id) : null;
  const goalieIds = new Set(['awayTeam', 'homeTeam'].flatMap((k) => (box.playerByGameStats?.[k]?.goalies ?? []).map((g) => g.playerId)));
  const onIce = onIceAttempts(pbp, shifts, goalieIds);
  const nameOf = (id) => (roster.get(id) ? `${roster.get(id).firstName} ${roster.get(id).lastName}` : null);
  const info = rightRail?.gameInfo ?? {};
  const video = rightRail?.gameVideo ?? {};
  const series = rightRail?.seasonSeriesWins;
  const status = gameStatus(box);
  const shots = shotList(pbp, box.awayTeam.id, roster);
  const expected = pbp ? goalieExpectedCtx(pbp) : goalieExpected(shots);
  const finish = pbp ? shooterExpected(shots) : null;
  const lastPlay = (pbp?.plays ?? []).at(-1);
  const strength = status.state === 'live'
    ? strengthOf({
      situation: landing?.situation ?? pbp?.situation ?? box.situation,
      code: lastPlay?.situationCode,
      period: periodLabel(box.periodDescriptor),
      gameType: box.gameType,
      intermission: box.clock?.inIntermission,
      penaltyActive: box.clock?.timeRemaining
        ? penaltyRunning(pbp?.plays, gameElapsed(box.periodDescriptor?.number, box.clock.timeRemaining, box.gameType))
        : undefined,
    })
    : null;
  // Live games count power play time up to the game clock; finished ones to the last play.
  const clockNow = status.state === 'live' && box.clock?.timeRemaining ? gameElapsed(box.periodDescriptor?.number, box.clock.timeRemaining, box.gameType) : null;
  const ppTime = pbp && status.state !== 'pre' ? ppTimeFromPbp(pbp, penaltyKind, clockNow) : null;
  return {
    id: box.id,
    timeout: status.state === 'live' ? timeoutNow(lastPlay, box) : null,
    season: box.season,
    gameType: box.gameType,
    gameDate: box.gameDate,
    startTimeUTC: box.startTimeUTC,
    venue: t(box.venue),
    venueLocation: t(box.venueLocation),
    broadcasts: (box.tvBroadcasts ?? []).map((b) => `${b.network}${b.countryCode ? ` (${b.countryCode})` : ''}`),
    status,
    outcome: box.gameOutcome?.lastPeriodType ?? null,
    strength,
    preview: status.state === 'pre' ? preview(landing, rightRail) : null,
    away: team(box.awayTeam, info.awayTeam),
    home: team(box.homeTeam, info.homeTeam),
    linescore: linescore(box, rightRail),
    teamStats: [...withPpTime(teamStats(rightRail), ppTime), ...finishingStats(shots, pbp), ...momentumStats(momentum)],
    periodStats: periodStats(pbp, shots, roster),
    scoring: scoring(landing, pbp, shifts),
    shootout: shootout(landing),
    penalties: penalties(landing),
    threeStars: threeStars(landing),
    players: {
      away: teamPlayers(box.playerByGameStats?.awayTeam, counts, roster, momentum, onIce, expected, finish),
      home: teamPlayers(box.playerByGameStats?.homeTeam, counts, roster, momentum, onIce, expected, finish),
    },
    hasShifts: Boolean(onIce),
    shots,
    momentum: momentum && {
      series: momentum.series,
      max: momentum.max,
      totals: momentum.totals,
      totalsNoGoals: momentum.totalsNoGoals,
      periods: momentum.periods,
      powerPlays: momentum.powerPlays,
      swings: momentum.swings.map((sw) => ({ ...sw, cause: sw.cause && { ...sw.cause, player: nameOf(sw.cause.playerId) } })),
    },
    officials: {
      referees: (info.referees ?? []).map((r) => t(r.fullName ?? r)),
      linesmen: (info.linesmen ?? []).map((r) => t(r.fullName ?? r)),
    },
    seasonSeries: series ? { away: series.awayTeamWins, home: series.homeTeamWins } : null,
    video: {
      recapId: video.threeMinRecap ? String(video.threeMinRecap) : null,
      condensedId: video.condensedGame ? String(video.condensedGame) : null,
    },
  };
}
