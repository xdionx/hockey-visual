// "Last Night" page: who had the best and worst games of the night, by our scorecard rating,
// across every final game on a date. Pure; works on the same gameDetail-shaped game objects the
// box score page loads (data/games/<id>.json), already final.

export const ROUGH_RATING = 4.5;
export const BIG_MIN_RATING = 6.0; // "an average night" (house scale); keeps a short slate from padding big nights with mediocre ones
export const ROUGH_TOI_SECONDS = 12 * 60; // skaters only; goalies just need to have played
export const BIG_PER_POSITION = 4;
export const ROUGH_PER_POSITION = 3;
export const ICE_TIME_LEADERS = 4;

const FORWARD_POSITIONS = ['C', 'L', 'R'];
const groupOf = (p) => (p.position === 'D' ? 'D' : p.position === 'G' ? 'G' : 'F');

const label = (game) => `${game.away.abbrev} ${game.linescore.totals.away}–${game.linescore.totals.home} ${game.home.abbrev}${game.status.label && /OT|SO/i.test(game.status.label) ? ` (${/SO/i.test(game.status.label) ? 'SO' : 'OT'})` : ''}`;

/** Every skater and goalie across the night's games, tagged with its game and a shared `gameLabel`. */
function allPlayers(games) {
  const out = [];
  for (const game of games) {
    const gameLabel = label(game);
    for (const side of ['away', 'home']) {
      for (const p of [...game.players[side].forwards, ...game.players[side].defense]) {
        out.push({ ...p, side, team: game[side].abbrev, gameId: game.id, gameLabel, pos: groupOf(p) });
      }
      for (const g of game.players[side].goalies) {
        if (!g.played) continue;
        out.push({ ...g, side, team: game[side].abbrev, gameId: game.id, gameLabel, pos: 'G' });
      }
    }
  }
  return out;
}

const isRough = (p) => p.rating < ROUGH_RATING && (p.pos === 'G' ? p.played !== false : (p.toiSeconds ?? 0) >= ROUGH_TOI_SECONDS);

/** Top 3 league-wide that night, skaters and goalies mixed. */
export function top3(games) {
  return allPlayers(games).sort((a, b) => b.rating - a.rating).slice(0, 3);
}

/** Every player at a position that night, rating descending (no cap) — the "see all" list. */
export function allByPosition(games) {
  const players = allPlayers(games);
  const out = {};
  for (const pos of ['F', 'D', 'G']) out[pos] = players.filter((p) => p.pos === pos).sort((a, b) => b.rating - a.rating);
  return out;
}

/** { F: { big, rough }, D: { big, rough }, G: { big, rough } }, each a rated, labeled player list. */
export function byPosition(games) {
  const all = allByPosition(games);
  const out = {};
  for (const pos of ['F', 'D', 'G']) {
    const mine = all[pos];
    const rough = [...mine].filter(isRough).sort((a, b) => a.rating - b.rating).slice(0, ROUGH_PER_POSITION);
    const roughIds = new Set(rough.map((p) => p.id + ':' + p.gameId));
    const big = mine.filter((p) => p.rating >= BIG_MIN_RATING && !roughIds.has(p.id + ':' + p.gameId)).slice(0, BIG_PER_POSITION);
    out[pos] = { big, rough };
  }
  return out;
}

/** Top skaters by minutes played, split by forward/defense (independent of rating). */
export function iceTimeLeaders(games) {
  const players = allPlayers(games).filter((p) => p.pos !== 'G');
  const by = (pos) => players.filter((p) => p.pos === pos).sort((a, b) => (b.toiSeconds ?? 0) - (a.toiSeconds ?? 0)).slice(0, ICE_TIME_LEADERS);
  return { F: by('F'), D: by('D') };
}

/** The goal that put the winning team ahead for good (first goal after which the loser's final score can no longer catch up). Null for a tie (shouldn't happen) or games with no scoring. */
function gwgIndex(game, goals) {
  const { away, home } = game.linescore.totals;
  if (away === home) return -1;
  const winSide = away > home ? 'away' : 'home';
  const loseFinal = winSide === 'away' ? home : away;
  let winScore = 0;
  for (let i = 0; i < goals.length; i++) {
    if (goals[i].side === winSide) {
      winScore++;
      if (winScore > loseFinal) return i;
    }
  }
  return -1;
}

/** Every goal across the night's games, in game order within each game, tagged with game context, a gwg flag, and the running score right after it. */
export function allGoals(games) {
  const out = [];
  for (const game of games) {
    const gameLabel = label(game);
    const goals = (game.scoring ?? []).map((g) => ({ ...g, side: g.team === game.away.abbrev ? 'away' : 'home' }));
    const gwg = gwgIndex(game, goals);
    let away = 0, home = 0;
    goals.forEach((g, i) => {
      if (g.side === 'away') away++; else home++;
      out.push({ ...g, gameId: game.id, gameLabel, gwg: i === gwg, scoreAfter: { away: { abbrev: game.away.abbrev, score: away }, home: { abbrev: game.home.abbrev, score: home } } });
    });
  }
  return out;
}

/** Small context strip for the night: games played, huge (9+) ratings, whether a goalie topped the night, and how often our pick lines up with the NHL's own stars. */
export function nightStats(games) {
  const players = allPlayers(games);
  const nineplus = players.filter((p) => p.rating >= 9).length;
  const top = top3(games)[0];
  let starMatches = 0, starChecked = 0;
  for (const game of games) {
    if (!game.threeStars?.length) continue;
    const topOfGame = allPlayers([game]).sort((a, b) => b.rating - a.rating)[0];
    if (!topOfGame) continue;
    starChecked++;
    if (game.threeStars.some((s) => s.star === 1 && s.id === topOfGame.id)) starMatches++;
  }
  return {
    gamesPlayed: games.length,
    nineplus,
    goalieOnTop: top?.pos === 'G',
    starMatches, starChecked,
  };
}

/** Everything the page needs for one night, built once from that night's final games. */
export function buildLastNight(games) {
  const final = games.filter((g) => g.status?.state === 'final');
  return {
    games: final,
    top3: top3(final),
    positions: byPosition(final),
    allPositions: allByPosition(final),
    iceTime: iceTimeLeaders(final),
    goals: allGoals(final),
    stats: nightStats(final),
  };
}
