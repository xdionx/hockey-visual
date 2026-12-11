// A player's game-by-game NHL log for any season (regular season or playoffs), for the Games tab's game log.
//
// The NHL's /player/<id>/game-log/<season>/<2|3> lists every game with the box score line. The Worker (and the local
// server) slim it to what the table shows; our own numbers (SAT, MOM, rating, GSAx) are added on the page from the
// player's plog file (this regular season) or that game's box score (older seasons and playoffs).
//
//   { season, type, games: [ { id, date, home, opp, team, g, a, p, pm, ppg, sog, toi, pim } ] }   newest first
//   goalies' games: { id, date, home, opp, team, gs, dec, sa, ga, sv, so, toi }

export const LOG_PAGE = 10;

const num = (x) => (x == null ? null : Number(x));

/** The NHL game-log answer, slimmed. Goalie rows are told apart by shotsAgainst. */
export function slimGameLog(json, season, type) {
  const games = (json?.gameLog ?? []).map((g) => {
    const base = { id: g.gameId, date: g.gameDate ?? null, home: g.homeRoadFlag === 'H', opp: g.opponentAbbrev ?? '', team: g.teamAbbrev ?? '', toi: g.toi ?? null };
    if (g.shotsAgainst != null || g.decision != null || g.gamesStarted != null) {
      return { ...base, gs: g.gamesStarted ? 1 : 0, dec: g.decision ?? null, sa: num(g.shotsAgainst), ga: num(g.goalsAgainst), sv: num(g.savePctg), so: g.shutouts ? 1 : 0 };
    }
    return { ...base, g: g.goals ?? 0, a: g.assists ?? 0, p: g.points ?? 0, pm: g.plusMinus ?? 0, ppg: g.powerPlayGoals ?? 0, sog: g.shots ?? 0, pim: g.pim ?? 0 };
  });
  games.sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.id - a.id);
  return { season: Number(season), type: Number(type), games };
}

const mmss = (s) => (s == null ? null : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`);

/**
 * The same rows from the player's plog file, for when the NHL log can't be reached (no live data service).
 * Skaters only have it for this regular season; goalies get their starts (startFromGame rows).
 */
export function logFromPlog(plog, starts) {
  if (starts?.length) {
    return starts.map((s) => ({ id: Number(s.id), date: s.date, home: s.home, opp: s.opp, team: '', gs: 1, dec: null, sa: s.sa, ga: s.ga, sv: s.sa ? 1 - s.ga / s.sa : null, so: s.ga === 0 ? 1 : 0, toi: null }))
      .sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.id - a.id);
  }
  return (plog?.games ?? []).map((x) => {
    const l = x.line ?? {};
    const a = (l.a1 ?? 0) + (l.a2 ?? 0);
    return { id: Number(x.id), date: x.date, home: x.home, opp: x.opp, team: l.team ?? '', g: l.g ?? 0, a, p: (l.g ?? 0) + a, pm: null, ppg: null, sog: l.sog ?? 0, pim: null, toi: mmss(l.toi) };
  }).sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.id - a.id);
}

/** Seasons that have a log for this game type, newest first (p from src/player.js normalizePlayer). */
export function logSeasons(p, type) {
  const rows = Number(type) === 3 ? p?.playoffs : p?.nhl;
  return [...new Set((rows ?? []).map((r) => Number(r.season)))].sort((a, b) => b - a);
}

/** Our numbers for one game, from the box score we build (src/gameDetail.js). Null when he isn't in it. */
export function oursFromBox(game, id) {
  for (const side of ['away', 'home']) {
    const pl = game?.players?.[side] ?? {};
    const goalie = (pl.goalies ?? []).find((x) => x.id === id);
    if (goalie) return { rating: goalie.rating ?? null, gsax: goalie.gsax ?? null };
    const s = [...(pl.forwards ?? []), ...(pl.defense ?? [])].find((x) => x.id === id);
    if (s) return { sat: s.attempts ?? null, mom: s.momentum ?? null, rating: s.rating ?? null };
  }
  return null;
}
