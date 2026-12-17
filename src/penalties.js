// What kind of penalty a play-by-play (or landing) penalty entry is.
//   fight            matched fighting majors: a momentum spark, not a mistake
//   major            5 minutes, the penalized team plays short for the full time even if scored on
//   match            match penalty: a major plus ejection
//   game-misconduct  ejection (10 minutes); the team is short only with a separate penalty
//   misconduct       10 minutes in the box, no skater lost
//   bench            bench minor served by another player
//   penalty-shot     awarded penalty shot, no time
//   minor            everything else (2 and 4 minutes)
export function penaltyKind(d = {}) {
  const code = String(d.typeCode ?? d.type ?? '').toUpperCase();
  const key = String(d.descKey ?? '').toLowerCase();
  if (key === 'fighting') return 'fight';
  if (code === 'MAT' || key.includes('match-penalty')) return 'match';
  if (code === 'GAM' || code === 'GMIS' || key.includes('game-misconduct')) return 'game-misconduct';
  if (code === 'MIS' || key === 'misconduct') return 'misconduct';
  if (code === 'MAJ' || (Number(d.duration) === 5 && code !== 'BEN')) return 'major';
  if (code === 'BEN') return 'bench';
  if (code === 'PS' || key.startsWith('ps-')) return 'penalty-shot';
  return 'minor';
}

/** Short label for badges. */
export const PENALTY_BADGE = { fight: 'Fight', major: 'Major', match: 'Match', 'game-misconduct': 'Game misconduct', misconduct: 'Misconduct', bench: 'Bench', 'penalty-shot': 'Penalty shot', minor: '' };

/** Extra Game Score points for the severe ones, on top of the usual penalty taken. */
export const SEVERITY_SCORE = { major: -0.75, match: -1.5, 'game-misconduct': -0.75, misconduct: -0.1 };

/** Game Score charge for each penalty taken (GAME_SCORE_WEIGHTS.penaltiesTaken in src/gameDetail.js). */
export const PENALTY_TAKEN_SCORE = -0.15;

/**
 * A skater's game score charge for one penalty he committed: the flat charge for a penalty taken plus the extra for
 * the severe ones. Fights, misconducts and game misconducts are not a "taken" penalty of their own (no flat charge),
 * a match penalty adds a game misconduct's charge (the ejection), and bench minors belong to no player.
 */
export function penaltyScore(kind) {
  if (kind === 'bench') return 0;
  const plain = !['fight', 'misconduct', 'game-misconduct'].includes(kind);
  return (plain ? PENALTY_TAKEN_SCORE : 0) + (SEVERITY_SCORE[kind] ?? 0) + (kind === 'match' ? SEVERITY_SCORE['game-misconduct'] : 0);
}

/**
 * Goalie penalties. A goalie's game score is in goals saved above expected and his rating moves 1.2 per goal
 * (GOALIE_SLOPE) against a skater's 1.5 per game score point, so his charge is the skater charge x 1.5 / 1.2: the same
 * penalty costs a goalie the same rating it costs a skater. A minor is -0.19 (-0.2 rating), a major -1.12 (-1.35),
 * a major plus game misconduct -2.06 (-2.5). Nothing else in his score sees it: the power-play shots that follow are
 * priced higher by expected goals, so they never cost him.
 */
export const GOALIE_PENALTY_SCALE = 1.5 / 1.2;
export const goaliePenaltyScore = (kind) => Math.round(penaltyScore(kind) * GOALIE_PENALTY_SCALE * 100) / 100;
