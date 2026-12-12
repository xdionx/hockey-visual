// Which goals has the horn already sounded for? Decided by the goals themselves, never by a count, so a
// stale or out-of-order scores response (fewer goals than the last one) can't make an old goal "new" again.
export const FRESH_MS = 10 * 60_000; // a saved record older than this is a fresh baseline

/** Who scored, as far as the feed says (empty while the scorer isn't filled in yet). */
const who = (x) => String(x.scorer?.id ?? x.scorer?.name ?? '');

/**
 * Stable identity of each goal in a list: period + scorer + which of that scorer's goals in the period it is.
 * The clock time is left out on purpose: the NHL corrects goal times after a review, and a changed time made
 * the same goal look new (a second honk). A goal whose scorer isn't known yet is not announced until it is,
 * or its key would change when the name arrives. Returns [{ goal, key }].
 */
export function goalKeys(goals) {
  const nth = new Map();
  const out = [];
  for (const x of goals) {
    const w = who(x);
    if (!w) continue;
    const base = `${x.period}|${w}`;
    const n = (nth.get(base) ?? 0) + 1;
    nth.set(base, n);
    out.push({ goal: x, key: `${base}|${n}` });
  }
  return out;
}
export const goalKey = (x) => `${x.period}|${who(x)}`;

/** Regulation/overtime goals by one team (shootout goals never sound a horn). */
export const teamGoals = (game, abbrev) => (game.goals ?? game.scoring ?? []).filter((x) => x.period !== 'SO' && x.team === abbrev);

/**
 * Compare a team's goals now with what was saved. Returns { fresh, newCount, record }:
 * newCount = goals not seen before (only when the saved record is fresh); record = what to save
 * (every goal ever seen, so a goal that blinks out of a stale response and back doesn't honk twice).
 */
export function compareGoals(before, goals, now) {
  const keys = goalKeys(goals).map((x) => x.key);
  const fresh = !!before && now - before.t < FRESH_MS;
  const known = new Set(before?.k ?? []);
  let newCount;
  if (!fresh) newCount = 0;
  else if (before.k) newCount = keys.filter((k) => !known.has(k)).length;
  else newCount = Math.max(0, keys.length - before.n); // record saved by the old count-only code
  const newKeys = fresh && before.k ? keys.filter((k) => !known.has(k)) : [];
  return { fresh, newCount, newKeys, record: { n: keys.length, t: now, k: [...new Set([...(fresh ? before.k ?? [] : []), ...keys])] } };
}
