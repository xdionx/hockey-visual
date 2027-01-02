// "Comeback": the winner trailed by 2 or more goals. "Comeback of the night" is the biggest deficit, a tie
// going to the one reached latest. Pure; works on the box score objects (data/games/<id>.json). Shootout
// goals do not count toward the deficit. Used by the Scores cards and Last Night.

/** This game's comeback, or null. */
export function comeback(game) {
  if (game?.status?.state !== 'final') return null;
  const t = game.linescore.totals, w = t.away > t.home ? 'away' : 'home', l = w === 'away' ? 'home' : 'away';
  const s = { away: 0, home: 0 }; let def = 0, at = null, win = null;
  for (const g of game.scoring) {
    if (g.period === 'SO') continue;
    const side = g.team === game.away.abbrev ? 'away' : 'home';
    s[side]++;
    if (s[l] - s[w] > def) { def = s[l] - s[w]; at = { w: s[w], l: s[l], time: g.time, period: g.period }; }
    if (side === w && s[w] === t[l] + 1) win = g;
  }
  if (def < 2) return null;
  const so = !!game.linescore.shootout || game.scoring.some((g) => g.period === 'SO');
  const end = so ? 'SO' : win?.period === 'OT' ? 'OT' : '';
  const when = at.period === 'OT' ? 'OT' : ['', '1st', '2nd', '3rd'][at.period];
  return { side: w, team: game[w].abbrev, gameId: game.id, def, at, end,
    head: `Down ${at.w}–${at.l}, won ${t[w]}–${t[l]}${end ? ' in ' + (end === 'SO' ? 'a shootout' : 'OT') : ''}`,
    short: `Fell behind by ${def} at ${at.time} of the ${when}`,
    winner: so || !win ? '' : `${win.scorer.name} won it, ${win.period === 'OT' ? 'OT' : 'P' + win.period} ${win.time}`,
    key: def * 10000 + (Number(at.period) || 4) * 1200 + Number(at.time.split(':')[0]) * 60 + Number(at.time.split(':')[1]) };
}
/** Every comeback across a night's games, the night's best first. */
export const nightComebacks = (games) => games.map(comeback).filter(Boolean).sort((a, b) => b.key - a.key);
