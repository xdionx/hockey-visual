// Active point and goal streaks (Players page). Pure logic (no DOM, no fetching).
// A streak counts the games the player appeared in (as the NHL does), so a missed game does not break it,
// but a player who has sat out his team's last OUT_GAMES games is not shown.
// The recent file only keeps each team's last RECENT_GAMES games, so a streak that fills that window is
// marked `more`, and the page counts it again from the player's full game log (data/plog/<id>.json).
import { grp } from './playersPage.js';

export const MIN_POINT_STREAK = 5;
export const MIN_GOAL_STREAK = 3;
export const OUT_GAMES = 5;

const goalsOf = (l) => l.g ?? 0;
const pointsOf = (l) => (l.g ?? 0) + (l.a1 ?? 0) + (l.a2 ?? 0);
const HIT = { points: pointsOf, goals: goalsOf };

/** The run at the end of a player's lines (oldest first): { len, g, a }. */
export function tailStreak(lines, kind) {
  const out = { len: 0, g: 0, a: 0 };
  for (let i = lines.length - 1; i >= 0 && HIT[kind](lines[i]) > 0; i--) {
    out.len++;
    out.g += goalsOf(lines[i]);
    out.a += pointsOf(lines[i]) - goalsOf(lines[i]);
  }
  return out;
}

/**
 * { points: [...], goals: [...] }, longest first: { id, name, team, len, g, a, more, rookie }.
 * total: season file (names, teams), recent: seasons/<season>-recent.json.
 */
export function activeStreaks(total, recent, { rookies = new Set() } = {}) {
  const byPlayer = new Map();
  for (const [team, list] of Object.entries(recent?.teams ?? {})) {
    for (const g of list) for (const l of g.l) {
      if (l.pos === 'G') continue;
      const k = String(l.id);
      if (!byPlayer.has(k)) byPlayer.set(k, []);
      byPlayer.get(k).push({ n: g.n, team, l });
    }
  }
  const out = { points: [], goals: [] };
  for (const [id, games] of byPlayer) {
    const p = total?.players?.[id];
    if (!p || grp(p.p) === 'G') continue;
    games.sort((a, b) => a.n - b.n);
    const last = games.at(-1);
    const since = (recent.teams[p.t] ?? []).filter((g) => g.n > last.n).length;
    if (since >= OUT_GAMES) continue;
    const lines = games.map((x) => x.l);
    for (const [kind, min] of [['points', MIN_POINT_STREAK], ['goals', MIN_GOAL_STREAK]]) {
      const s = tailStreak(lines, kind);
      if (s.len < min) continue;
      // Every game we have is part of the run and there are older ones in the season: it may be longer.
      const more = s.len === lines.length && p.gp > lines.length;
      out[kind].push({ id, name: p.n, team: p.t, ...s, more, rookie: rookies.has(id) });
    }
  }
  return sortStreaks(out);
}

export function sortStreaks(streaks) {
  for (const list of Object.values(streaks)) list.sort((a, b) => b.len - a.len || (b.g + b.a) - (a.g + a.a) || a.name.localeCompare(b.name));
  return streaks;
}

/** A `more` row counted again from the player's game log; unchanged (still `more`) when there is no log. */
export function fullStreak(row, log, kind) {
  const lines = [...(log?.games ?? [])].sort((a, b) => a.n - b.n).map((g) => g.line);
  const s = tailStreak(lines, kind);
  return s.len < row.len ? row : { ...row, ...s, more: false };
}
