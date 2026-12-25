// "1st NHL goal" / "1st NHL point" callouts. Pure logic (no DOM, no fetching).
// A player is only marked when his whole NHL history says so: nothing in any earlier season (regular season or
// playoffs, from the player landing, so call-ups are covered), and for a first point, nothing in this season's
// game log before this game. Anything missing or unreadable means no mark.

/** { season, type } from a game id (2026020512 -> 20262027, 2). null for preseason and special games. */
export function gameInfo(gameId) {
  const id = String(gameId ?? '');
  const type = Number(id.slice(4, 6));
  if (!/^\d{10}$/.test(id) || (type !== 2 && type !== 3)) return null;
  const y = Number(id.slice(0, 4));
  return { season: y * 10000 + y + 1, type };
}

const isSO = (g) => g.period === 'SO';

/** Players who could be getting a first: their goal or assist on the play is their first of this season. */
export function candidates(goals) {
  const ids = new Set();
  for (const g of goals ?? []) {
    if (isSO(g)) continue;
    if (g.scorer?.goalsToDate === 1) ids.add(g.scorer.id);
    for (const a of g.assists ?? []) if (a.assistsToDate === 1) ids.add(a.id);
  }
  return [...ids].filter(Boolean);
}

/**
 * Goals and points before this season's games of this type, from a normalizePlayer() answer.
 * null = can't tell (no data, or a goalie: the data has no goalie points).
 */
export function priorTotals(player, { season, type }) {
  if (!player || player.goalie) return null;
  const rows = [...(player.nhl ?? []), ...(player.playoffs ?? []), ...(player.other ?? [])];
  if (!rows.length) return null;
  const before = [
    ...(player.nhl ?? []).filter((r) => r.season < season || (type === 3 && r.season === season)),
    ...(player.playoffs ?? []).filter((r) => r.season < season),
  ];
  return before.reduce((t, r) => ({ goals: t.goals + (r.goals ?? 0), points: t.points + (r.points ?? 0) }), { goals: 0, points: 0 });
}

/** Points in this season's log (src/gameLog.js slimGameLog) before the game's date. null = can't tell. */
export function pointsBefore(log, date) {
  if (!log?.games || !date) return null;
  return log.games.filter((x) => x.date && x.date < date).reduce((t, x) => t + (x.p ?? (x.g ?? 0) + (x.a ?? 0)), 0);
}

/**
 * Marks for one game's goals (in game order). history: Map(playerId -> { goals, points, season: points earlier
 * this season or null }). Returns Map("goalIndex:playerId" -> 'goal' | 'point' | 'both').
 */
export function firstMarks(goals, history) {
  const out = new Map();
  const scored = new Set();
  const pointed = new Set();
  (goals ?? []).forEach((g, i) => {
    if (isSO(g)) return;
    for (const [p, isGoal] of [[g.scorer, true], ...(g.assists ?? []).map((a) => [a, false])]) {
      const id = p?.id;
      const h = history.get(id);
      const firstGoal = isGoal && !scored.has(id) && p?.goalsToDate === 1 && h?.goals === 0;
      // This season's first goal or first assist, nothing earlier this season or before, first time in this game.
      const toDate = isGoal ? p?.goalsToDate : p?.assistsToDate;
      const firstPoint = !pointed.has(id) && toDate === 1 && h?.points === 0 && h?.season === 0;
      if (firstGoal || firstPoint) out.set(`${i}:${id}`, firstGoal && firstPoint ? 'both' : firstGoal ? 'goal' : 'point');
      pointed.add(id);
      if (isGoal) scored.add(id);
    }
  });
  return out;
}

export const FIRST_LABEL = { goal: '1st NHL goal', point: '1st NHL point', both: '1st NHL goal & point' };
