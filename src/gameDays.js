// Gaps in the schedule (holiday break, All-Star week, off-season), from a scoreboard's own prevDate / nextDate:
// the NHL score feed gives the game days on either side of a date, skipping the empty ones.

const addDays = (iso, days) => new Date(Date.parse(`${iso}T12:00:00Z`) + days * 864e5).toISOString().slice(0, 10);

/** The date to open instead of an empty one: the last day that had games, else the date itself. */
export function lastGameDate(board, date) {
  return board && !board.games?.length && board.prevDate && board.prevDate < date ? board.prevDate : date;
}

/**
 * What the Scores page says about the days after a date, or null for nothing.
 * An empty date always gets a note. A date with games gets one only when the next day has none and the
 * schedule hasn't moved past the gap yet (past dates stay clean).
 * next: the next game day, or null when none is scheduled. from..to: the empty days after a game day.
 */
export function gapNote(board, today) {
  if (!board?.date || !board.games) return null;
  const next = board.nextDate && board.nextDate > board.date ? board.nextDate : null;
  if (!board.games.length) return { empty: true, next, from: null, to: null };
  if (next === addDays(board.date, 1) || (next && next < today)) return null;
  // With nothing scheduled, only the latest game day says so.
  return { empty: false, next, from: next ? addDays(board.date, 1) : null, to: next ? addDays(next, -1) : null };
}
