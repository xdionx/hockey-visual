// "Goalie stole it": the goalie won a game his team was second best in. All of:
// the win, 30+ shots faced, save % 7+ points above expected, and his team with less of the momentum
// (goals left out) and in control of it for less time. Pure; works on the box score objects
// (data/games/<id>.json). Used by the Scores cards and Last Night.

export const STEAL_SHOTS = 30;
export const STEAL_ABOVE = 0.07; // save % minus expected save %

/** The side's share of momentum (goals left out) if it was second best on both counts, else null. */
function secondBest(momentum, side) {
  const other = side === 'away' ? 'home' : 'away';
  const t = momentum?.totalsNoGoals;
  if (!t || !(t[side] < t[other])) return null;
  const time = (s) => (momentum.periods ?? []).reduce((n, p) => n + (p.control?.[s] ?? 0), 0);
  if (!(time(side) < time(other))) return null;
  return t[side] / (t.away + t.home);
}

/** The goalie who stole this game (a list of none or one). */
export function gameSteals(game) {
  if (game?.status?.state !== 'final') return [];
  const out = [];
  for (const side of ['away', 'home']) {
    const share = secondBest(game.momentum, side);
    if (share == null) continue;
    for (const g of game.players?.[side]?.goalies ?? []) {
      if (g.decision !== 'W' || !(g.shotsAgainst >= STEAL_SHOTS) || !(g.savePctAboveExpected >= STEAL_ABOVE)) continue;
      out.push({ ...g, side, team: game[side].abbrev, gameId: game.id, momentumShare: share });
    }
  }
  return out;
}

/** Every such goalie across a night's games, the furthest above expected first. */
export const nightSteals = (games) => games.flatMap(gameSteals).sort((a, b) => b.savePctAboveExpected - a.savePctAboveExpected);
