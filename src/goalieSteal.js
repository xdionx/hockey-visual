// "Goalie stole it": a goalie who saved 2+ goals above expected (GSAx) in one finished game.
// Pure; works on the box score objects (data/games/<id>.json). Used by the Scores cards and Last Night.

export const STEAL_GSAX = 2;

/** The goalies who cleared the bar in one game: winners first, then by GSAx. */
export function gameSteals(game) {
  if (game?.status?.state !== 'final') return [];
  const out = [];
  for (const side of ['away', 'home']) {
    const other = side === 'away' ? 'home' : 'away';
    const totals = game.linescore?.totals;
    for (const g of game.players?.[side]?.goalies ?? []) {
      if (!(g.gsax >= STEAL_GSAX)) continue;
      // "Stole it" needs the win; the same night in a loss reads "Stood tall".
      const won = g.decision ? g.decision === 'W' : !!totals && totals[side] > totals[other];
      out.push({ ...g, side, team: game[side].abbrev, gameId: game.id, won, label: won ? 'Stole it' : 'Stood tall' });
    }
  }
  return out.sort(bySteal);
}

const bySteal = (a, b) => (b.won - a.won) || (b.gsax - a.gsax);

/** Every such goalie across a night's games, the best winner first. */
export const nightSteals = (games) => games.flatMap(gameSteals).sort(bySteal);
