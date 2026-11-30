// Per-player game logs for the player card, built once per publish run from the saved games.
//
// The player card used to open every game this season one by one (a lines file and then the full box
// score of each game, ~25 requests and over a megabyte on a phone) before it could draw Points by game,
// Running scoring vs average, the shot map, the clips and Last 10 games. A log holds just this player's
// part of each game, so the card needs one small request: data/plog/<playerId>.json
//
//   { v, season, games: [ { id, n, home, opp, date, line, rating, gs, shots: [...], clips: [...] } ],
//     starts: [ <a goalie's mini game: the shots he faced and the goals scored on him, startFromGame's input> ] }

export const PLOG_VERSION = 1;

const clock = (t) => String(t ?? '').trim();

/**
 * Adds one finished regular-season game to the logs (a Map of playerId -> log).
 * lines: the game's saved player lines (data/lines/<id>.json .lines).
 */
export function addGameToLogs(logs, season, game, lines) {
  if (!game?.id || !Array.isArray(lines)) return logs;
  const id = String(game.id);
  const n = Number(id.slice(-4));
  const abbrev = { away: game.away?.abbrev ?? '', home: game.home?.abbrev ?? '' };
  const box = new Map();
  for (const side of ['away', 'home']) for (const k of ['forwards', 'defense', 'goalies']) for (const x of game.players?.[side]?.[k] ?? []) box.set(x.id, x);
  const shotsBy = new Map();
  const facedBy = new Map();
  for (const s of game.shots ?? []) {
    if (s.shooterId != null && s.x != null) {
      if (!shotsBy.has(s.shooterId)) shotsBy.set(s.shooterId, []);
      shotsBy.get(s.shooterId).push({ x: s.x, y: s.y, kind: s.kind, type: s.shotType ?? null, plate: s.homePlate ?? null, period: s.period, time: s.time });
    }
    if (s.goalieId != null && (s.kind === 'sog' || s.kind === 'goal')) {
      const g = Number(s.goalieId);
      if (!facedBy.has(g)) facedBy.set(g, []);
      facedBy.get(g).push({ team: s.team, kind: s.kind, x: s.x, y: s.y, shotType: s.shotType ?? null, period: s.period, time: s.time, goalieId: g });
    }
  }
  const get = (pid) => {
    if (!logs.has(pid)) logs.set(pid, { v: PLOG_VERSION, season, games: [], starts: [] });
    return logs.get(pid);
  };
  for (const l of lines) {
    if (l.pos === 'G') continue;
    const home = l.team === abbrev.home;
    const clips = [];
    for (const s of game.scoring ?? []) {
      const goal = s.scorer?.id === l.id;
      const ai = (s.assists ?? []).findIndex((x) => x.id === l.id);
      if (!goal && ai < 0) continue;
      clips.push({ kind: goal ? 'G' : ai === 0 ? 'A1' : 'A2', period: s.period, time: s.time, tags: s.tags, scorer: s.scorer?.fullName ?? null, hid: s.highlightId ?? null, href: s.highlight ?? null });
    }
    const b = box.get(l.id);
    get(l.id).games.push({ id, n, home, opp: home ? abbrev.away : abbrev.home, date: game.gameDate ?? null, line: l, rating: b?.rating ?? null, gs: b?.gameScore ?? null, shots: shotsBy.get(l.id) ?? [], clips });
  }
  for (const [gid, faced] of facedBy) {
    const goals = new Set(faced.filter((s) => s.kind === 'goal').map((s) => `${s.period}|${clock(s.time)}`));
    const scoring = (game.scoring ?? []).filter((s) => goals.has(`${s.period}|${clock(s.time)}`)).map((s) => ({ period: s.period, time: s.time, scorer: { fullName: s.scorer?.fullName ?? s.scorer?.name ?? null }, highlightId: s.highlightId ?? null, highlight: s.highlight ?? null }));
    get(gid).starts.push({ id: game.id, gameDate: game.gameDate, away: { abbrev: abbrev.away }, home: { abbrev: abbrev.home }, shots: faced, scoring });
  }
  return logs;
}

/** Oldest game first, so the card's charts read left to right. */
export function finishLogs(logs) {
  for (const log of logs.values()) {
    log.games.sort((a, b) => a.n - b.n);
    log.starts.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  }
  return logs;
}
