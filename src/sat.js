// Shot attempts (SAT) per team: shots on goal, goals, misses and blocks, from the play-by-play.
// The scoreboard feed doesn't carry them, so the Scores page asks for this small summary per game.
import { shotList, rosterMap, replayId } from './gameDetail.js';

/** { away, home } shot attempts so far (a shootout doesn't count). */
export function shotAttempts(pbp) {
  const awayId = pbp?.awayTeam?.id;
  const out = { away: 0, home: 0 };
  for (const s of shotList(pbp, awayId, rosterMap(pbp))) out[s.team]++;
  return out;
}

/**
 * Goals whose puck and player tracking (the goal replay) is out, from the play-by-play:
 * [{ period: 1, time: '4:21', replay: '2026020496/123' }]. The scoreboard feed doesn't say,
 * and the tracking often comes out before the highlight video.
 */
export function goalReplays(pbp) {
  const out = [];
  for (const p of pbp?.plays ?? []) {
    if (p.typeDescKey !== 'goal' || p.periodDescriptor?.periodType === 'SO') continue;
    const replay = replayId(pbp.id, p.pptReplayUrl ?? p.details?.pptReplayUrl);
    if (replay) out.push({ period: p.periodDescriptor?.number ?? null, time: String(p.timeInPeriod ?? '').replace(/^0(?=\d:)/, ''), replay });
  }
  return out;
}

/** What the Scores page asks for per game: shot attempts plus the goals that have a replay. */
export function satSummary(pbp) {
  return { ...shotAttempts(pbp), goals: goalReplays(pbp) };
}
