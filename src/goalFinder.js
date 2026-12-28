// Goal finder (public/goals.html): every goal of a season as a small row, and the filters over them.
// Rows are built from the play-by-play and landing feeds by scripts/goals-data.js. Pure: runs in Node and the browser.
import { inHomePlate, PLATE_INNER_X } from './momentum.js';

export const GOALS_VERSION = 2;
export const FIRST_GOALS_SEASON = 20232024; // the NHL's game feed has goal clips from this season on
export const goalsFile = (season) => `${season}-goals.json`;

export const SHOT_TYPES = ['wrist', 'snap', 'slap', 'backhand', 'tip-in', 'deflected', 'wrap-around', 'poke', 'bat', 'between-legs', 'cradle'];
export const STRENGTHS = [['5v5', '5v5'], ['4v4', '4v4'], ['3v3', '3v3'], ['5v4', '5v4 PP'], ['5v3', '5v3 PP'], ['4v3', '4v3 PP'], ['4v5', '4v5 SH'], ['3v5', '3v5 SH'], ['3v4', '3v4 SH'], ['6v5', '6v5'], ['6v4', '6v4'], ['6v3', '6v3'], ['5v6', '5v6'], ['4v6', '4v6'], ['3v6', '3v6']];
export const SITUATIONS = [['PPG', 'Power play'], ['SHG', 'Shorthanded'], ['EN', 'Empty net'], ['PULL', 'Goalie pulled'], ['GW', 'Game winner'], ['OTW', 'OT winner'], ['PS', 'Penalty shot'], ['AW', 'Awarded'], ['OG', 'Own goal'], ['GG', 'Goalie goal']];
export const PERIODS = [['1', '1st'], ['2', '2nd'], ['3', '3rd'], ['OT', 'OT']];
export const GAME_TYPES = [['R', 'Regular season'], ['P', 'Playoffs']];
export const BIG_GAMES = [['HT', 'Hat trick'], ['4G', '4+ goals'], ['5P', '5+ points'], ['GH', 'Gordie Howe hat trick']];
export const ZONE_NAMES = { 'net-front': 'Net front', 'outer-plate': 'Outer plate', 'side-left': 'Left side', 'side-right': 'Right side', 'point-left': 'Left point', 'point-right': 'Right point', 'behind-net': 'Behind the net', outside: 'Outside the zone', plate: 'Home plate', point: 'Point' };

/** Zone of a goal scored on the net at +x (y > 0 is the shooter's left). Same zones as the game page's shot map. */
export function zoneOfGoal(x, y) {
  if (x == null || y == null) return '';
  const d = 89 - x;
  const side = y >= 0 ? 'left' : 'right';
  if (d < 0) return 'behind-net';
  if (d > 64) return 'outside';
  if (inHomePlate(x, y)) return x >= PLATE_INNER_X ? 'net-front' : 'outer-plate';
  return d > 35 ? `point-${side}` : `side-${side}`;
}
export const inZone = (zone, want) => (want === 'point' ? zone.startsWith('point') : want === 'plate' ? zone === 'net-front' || zone === 'outer-plate' : zone === want);

/**
 * One finished game's goals (no shootout) as rows:
 * [scorer, assist1, assist2, goalie, period, seconds into it, home?1:0, shot type, x, y, flags, strength, clip id]
 * with x/y turned so every goal is scored on the net at +x. Also the names and teams they need,
 * and who took a fighting major (for the Gordie Howe hat trick).
 */
export function goalsFromGame(pbp, landing) {
  const H = pbp.homeTeam;
  const A = pbp.awayTeam;
  const roster = new Map((pbp.rosterSpots ?? []).map((r) => [r.playerId, r]));
  const extra = new Map((landing?.summary?.scoring ?? []).flatMap((p) => p.goals ?? []).map((g) => [g.eventId, g]));
  const teams = Object.fromEntries([A, H].map((t) => [t.abbrev, `${t.placeName?.default ?? ''} ${t.commonName?.default ?? ''}`.trim()]));
  const names = {};
  const rows = [];
  let as = 0;
  let hs = 0;
  for (const e of pbp.plays ?? []) {
    if (e.typeDescKey !== 'goal' || e.periodDescriptor?.periodType === 'SO') continue;
    const d = e.details ?? {};
    const x = extra.get(e.eventId) ?? {};
    const home = d.eventOwnerTeamId === H.id;
    if (home) hs++; else as++;
    const n = e.periodDescriptor.number;
    const side = e.homeTeamDefendingSide;
    const flip = side ? ((side === 'left') === home ? 1 : -1) : (d.xCoord < 0 ? -1 : 1);
    const mod = x.goalModifier ?? '';
    const flags = [];
    if (x.strength === 'pp') flags.push('PPG');
    if (x.strength === 'sh') flags.push('SHG');
    if (mod.includes('empty-net')) flags.push('EN');
    let strength = '';
    if (e.situationCode) {
      const [ag, ask, hsk, hg] = [...e.situationCode].map(Number);
      if (ask + hsk !== 1) { // one skater in all is a penalty shot
        if (!(home ? hg : ag)) flags.push('PULL');
        strength = `${home ? hsk : ask}v${home ? ask : hsk}`;
      }
    }
    const us = home ? H : A;
    const them = home ? A : H;
    if (us.score > them.score && (home ? hs : as) === them.score + 1) { flags.push('GW'); if (n > 3) flags.push('OTW'); }
    if (mod.includes('penalty-shot')) flags.push('PS');
    if (mod.includes('awarded')) flags.push('AW');
    if (mod.includes('own-goal')) flags.push('OG');
    if (roster.get(d.scoringPlayerId)?.positionCode === 'G') flags.push('GG');
    for (const id of [d.scoringPlayerId, d.assist1PlayerId, d.assist2PlayerId, d.goalieInNetId]) {
      const r = roster.get(id);
      if (r) names[id] = `${r.firstName?.default ?? ''} ${r.lastName?.default ?? ''}`.trim();
    }
    const [m, s] = String(e.timeInPeriod).split(':').map(Number);
    const clip = d.highlightClip ?? x.highlightClip;
    rows.push([d.scoringPlayerId, d.assist1PlayerId ?? 0, d.assist2PlayerId ?? 0, d.goalieInNetId ?? 0, n, m * 60 + s, home ? 1 : 0,
      d.shotType ?? '', d.xCoord == null ? null : d.xCoord * flip, d.yCoord == null ? null : d.yCoord * flip, flags.join(','), strength, clip ? String(clip) : '']);
  }
  const fights = [...new Set((pbp.plays ?? []).filter((e) => e.typeDescKey === 'penalty' && e.details?.descKey === 'fighting').map((e) => e.details.committedByPlayerId).filter(Boolean))];
  return { info: [pbp.gameDate, A.abbrev, H.abbrev], rows, names, teams, fights };
}

// ── First NHL goals and points (public/goals/firsts.json and seasons/goal-firsts.json) ──
// { season: { playerId: [first goal's game id, first point's game id] } }; 0 = not in this season, null = not known yet.
export const FIRSTS = [['goal', 'First goal'], ['point', 'First point']];

/** Two firsts files into one; a known value wins over an unknown one, `b` over `a`. */
export function mergeFirsts(a, b) {
  const out = {};
  for (const src of [a, b]) {
    for (const [season, players] of Object.entries(src ?? {})) {
      out[season] ??= {};
      for (const [id, [g, p]] of Object.entries(players)) {
        const have = out[season][id] ?? [null, null];
        out[season][id] = [g ?? have[0], p ?? have[1]];
      }
    }
  }
  return out;
}

/** Players in a goals file whose firsts aren't known yet: scorers for the goal, anyone on a goal for the point. */
export function unknownFirsts(file, known = {}) {
  const ids = new Set();
  for (const [, , , rows] of Object.values(file?.games ?? {})) {
    for (const [s, a1, a2] of rows) {
      if (s && known[s]?.[0] == null) ids.add(s);
      for (const id of [s, a1, a2]) if (id && known[id]?.[1] == null) ids.add(id);
    }
  }
  return [...ids];
}

/** NHL goals and points (regular season and playoffs) before a season, from the raw player landing. null = no data. */
export function beforeSeason(landing, season) {
  if (!landing?.seasonTotals?.length) return null;
  return landing.seasonTotals.filter((r) => r.leagueAbbrev === 'NHL' && r.season < season && (r.gameTypeId === 2 || r.gameTypeId === 3))
    .reduce((t, r) => ({ goals: t.goals + (r.goals ?? 0), points: t.points + (r.points ?? (r.goals ?? 0) + (r.assists ?? 0)) }), { goals: 0, points: 0 });
}

/** [first goal game, first point game] of one season. logs = that season's slimmed game logs, regular season and playoffs. */
export function firstsOf(before, logs) {
  if (!before) return [null, null];
  const games = logs.flatMap((l) => [...(l?.games ?? [])].sort((a, b) => a.date.localeCompare(b.date)));
  const first = (had, count) => (had ? 0 : games.find((x) => count(x) > 0)?.id ?? null);
  return [first(before.goals, (x) => x.g ?? 0), first(before.points, (x) => x.p ?? (x.g ?? 0) + (x.a ?? 0))];
}

/** Who on each goal had a big game: the scorer for 3+ or 4+ goals, anyone for 5+ points or a goal, an assist and a fight. */
function bigGames(rows, fights) {
  const goals = new Map();
  const assists = new Map();
  for (const [s, a1, a2] of rows) { goals.set(s, (goals.get(s) ?? 0) + 1); for (const a of [a1, a2]) if (a) assists.set(a, (assists.get(a) ?? 0) + 1); }
  const points = (p) => (goals.get(p) ?? 0) + (assists.get(p) ?? 0);
  const howe = new Set(fights.filter((p) => goals.has(p) && assists.has(p)));
  return (s, a1, a2) => ({ HT: goals.get(s) >= 3 ? [s] : [], '4G': goals.get(s) >= 4 ? [s] : [], '5P': [s, a1, a2].filter((p) => p && points(p) >= 5), GH: [s, a1, a2].filter((p) => howe.has(p)) });
}

/** A season file ({ games: { id: [date, away, home, rows, fights] } }) as goal objects. */
export function expandGoals(file, firsts = {}) {
  const out = [];
  for (const [id, [date, away, home, rows, fights = []]] of Object.entries(file?.games ?? {})) {
    const big = bigGames(rows, fights);
    const gt = id.slice(4, 6) === '03' ? 'P' : 'R';
    const known = firsts[file.season] ?? {};
    const scored = new Set();
    const pointed = new Set();
    for (const [s, a1, a2, k, n, sec, isHome, y, x, v, flags, st, clip] of rows) {
      out.push({ g: Number(id), date, gt, sn: id.slice(0, 4), s, a: [a1, a2].filter(Boolean), k, n, sec, t: isHome ? home : away, o: isHome ? away : home,
        m: `${away} @ ${home}`, y, x, v, f: flags ? flags.split(',') : [], st, h: clip, z: zoneOfGoal(x, v), bg: big(s, a1, a2),
        // The first row in his first game is the first goal / point itself.
        fg: known[s]?.[0] === Number(id) && !scored.has(s), fp: [s, a1, a2].filter((p) => p && known[p]?.[1] === Number(id) && !pointed.has(p)) });
      scored.add(s);
      for (const p of [s, a1, a2]) pointed.add(p);
    }
  }
  return out;
}
export const sortGoals = (goals) => goals.sort((a, b) => b.date.localeCompare(a.date) || b.g - a.g || a.n - b.n || a.sec - b.sec);

export const periodKey = (g) => (g.n <= 3 ? String(g.n) : 'OT');
export const periodName = (g) => (g.n <= 3 ? PERIODS[g.n - 1][1] : g.n === 4 ? 'OT' : `${g.n - 3}OT`);
/** [minutes, seconds] of the goal: what was left on the game clock, or (left = false) the time into the period. */
export function goalClock(g, left = true) {
  const length = g.n > 3 && g.gt === 'R' ? 300 : 1200;
  const t = left ? length - g.sec : g.sec;
  return [Math.floor(t / 60), t % 60];
}

/** Filters: the multi-pick groups are arrays (any of them), everything set must match. */
export function emptyFilters(season) {
  return { sn: season ? [String(season).slice(0, 4)] : [], gt: [], s: 0, a: 0, pt: 0, k: 0, t: '', o: '', y: [], st: [], f: [], p: [], z: [], fs: [], bg: [], min: '', sec: '', left: true, not: [] };
}
const pickedPlayers = (F) => ['s', 'a', 'pt'].filter((k) => F[k] && !isNot(F, k, F[k])).map((k) => F[k]);
/** The players on this goal whose big game the filters asked for (only the picked ones, if any are picked). */
export function bigPlayers(g, F) {
  const ids = F.bg.filter((v) => !isNot(F, 'bg', v)).flatMap((v) => g.bg?.[v] ?? []);
  const picked = pickedPlayers(F);
  return new Set(picked.length ? ids.filter((id) => picked.includes(id)) : ids);
}
// With a player picked (goal, assist or point), a first or a big game has to be that player's own.
function theirs(ids, F) {
  const picked = pickedPlayers(F);
  return ids.length > 0 && (!picked.length || picked.some((id) => ids.includes(id)));
}
// Does the goal have this one value of a filter?
const HAS = {
  fs: (g, v, F) => theirs(v === 'goal' ? (g.fg ? [g.s] : []) : g.fp ?? [], F),
  bg: (g, v, F) => theirs(g.bg?.[v] ?? [], F),
  sn: (g, v) => g.sn === v, gt: (g, v) => g.gt === v, s: (g, v) => g.s === v, a: (g, v) => g.a.includes(v), pt: (g, v) => g.s === v || g.a.includes(v), k: (g, v) => g.k === v, t: (g, v) => g.t === v, o: (g, v) => g.o === v,
  y: (g, v) => g.y === v, st: (g, v) => g.st === v, f: (g, v) => g.f.includes(v), p: (g, v) => periodKey(g) === v, z: (g, v) => inZone(g.z, v),
  min: (g, v, F) => goalClock(g, F.left)[0] === Number(v), sec: (g, v, F) => goalClock(g, F.left)[1] === Number(v),
};
/** A pick can be turned into NOT: it stays in its group and is listed in F.not as "group:value". */
export const isNot = (F, key, v) => F.not.includes(`${key}:${v}`);
export function matchGoal(g, F, skip = '') {
  return Object.entries(HAS).every(([key, has]) => {
    if (key === skip) return true;
    const picks = Array.isArray(F[key]) ? F[key] : F[key] ? [F[key]] : [];
    const wanted = picks.filter((v) => !isNot(F, key, v));
    return (!wanted.length || wanted.some((v) => has(g, v, F))) && !picks.some((v) => isNot(F, key, v) && has(g, v, F));
  });
}

export const plain = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Other words people type for a filter.
const ALSO = {
  'bg:HT': 'hattrick three goals', 'bg:4G': 'four goals', 'bg:5P': 'five point night', 'bg:GH': 'goode fight',
  'fs:goal': '1st nhl career debut', 'fs:point': '1st nhl career debut',
  'f:PPG': 'pp ppg', 'f:SHG': 'sh shg', 'f:EN': 'en', 'f:PULL': 'pulled goalie extra attacker', 'f:OTW': 'overtime winner', 'f:GW': 'gwg', 'f:OG': 'own goal',
  'y:cradle': 'lacrosse michigan', 'y:tip-in': 'tipped', 'y:deflected': 'deflection', 'z:net-front': 'in tight crease', 'z:outer-plate': 'slot', 'z:plate': 'slot',
  'p:1': 'first period', 'p:2': 'second period', 'p:3': 'third period', 'p:OT': 'overtime period', 'gt:P': 'playoffs', 'gt:R': 'regular season',
};
const wordsOf = (s) => plain(s).split(/[ -]+/).filter(Boolean);
const entry = (key, value, label, kind, weight = 0) => ({ key, value, label, kind, weight, words: wordsOf(`${label} ${ALSO[`${key}:${value}`] ?? ''}`) });

/** Everything the search box can offer that isn't a player or team. */
export const filterEntries = () => [
  ...Object.entries(ZONE_NAMES).map(([v, l]) => entry('z', v, l, 'Zone')),
  ...SHOT_TYPES.map((v) => entry('y', v, v, 'Shot type')),
  ...STRENGTHS.map(([v, l]) => entry('st', v, l, 'Strength')),
  ...SITUATIONS.map(([v, l]) => entry('f', v, l, 'Situation')),
  ...FIRSTS.map(([v, l]) => entry('fs', v, l, 'NHL first')),
  ...BIG_GAMES.map(([v, l]) => entry('bg', v, l, 'Big game')),
  ...PERIODS.map(([v, l]) => entry('p', v, v === 'OT' ? 'OT' : `${l} period`, 'Period')),
  ...GAME_TYPES.map(([v, l]) => entry('gt', v, l, 'Games')),
];
/** Players (as scorer, assist or goalie) and teams found in these goals. */
export function nameEntries(goals, names, teams) {
  const count = { s: new Map(), a: new Map(), k: new Map(), t: new Map(), o: new Map() };
  const add = (key, v) => { if (v) count[key].set(v, (count[key].get(v) ?? 0) + 1); };
  for (const g of goals) { add('s', g.s); for (const id of g.a) add('a', id); add('k', g.k); add('t', g.t); add('o', g.o); }
  const kinds = { s: 'Scorer', a: 'Assist', k: 'Goalie', t: 'Team', o: 'Against' };
  return Object.entries(count).flatMap(([key, m]) => [...m].map(([v, n]) => {
    const isTeam = key === 't' || key === 'o';
    const label = isTeam ? teams[v] || v : names[v] || '';
    const e = entry(key, v, label, kinds[key], n);
    if (isTeam) e.words.push(plain(v));
    return e;
  }));
}

const NEGATE = ['not', 'no', 'non', 'except', 'without'];
/**
 * Suggestions for the typed text; nothing applies until one is picked. The longest run of words at the end that
 * matches something is used, so "kucherov power" offers Power play and leaves "kucherov" in `rest`.
 * A "not" before it makes the pick an exclusion.
 */
export function suggest(query, entries, limit = 8) {
  const typed = String(query).trim().split(/\s+/).filter(Boolean);
  for (let i = 0; i < typed.length; i++) {
    let from = i;
    const not = NEGATE.includes(plain(typed[from]));
    if (not) from++;
    const tail = typed.slice(from).join(' ');
    if (!tail) break;
    const rest = typed.slice(0, i).join(' ');
    const time = tail.match(/^(\d{1,2})?:(\d{2})$/);
    if (time) return { rest, hits: [{ key: 'time', value: [time[1] ? String(Number(time[1])) : '', String(Number(time[2]))], label: tail, kind: 'Goal time', not: false }] };
    const words = wordsOf(tail);
    const full = plain(tail);
    const score = (e) => (plain(e.label).startsWith(full) ? 0 : 1);
    const hits = words.length ? entries.filter((e) => words.every((w) => e.words.some((x) => x.startsWith(w)))) : [];
    if (hits.length) {
      // Filters first; then the busiest player or team, each listed as scorer, goalie, then assist (a team as Team, then Against).
      const total = new Map();
      for (const e of hits) total.set(e.label, (total.get(e.label) ?? 0) + e.weight);
      const role = (e) => ['s', 'k', 'a', 't', 'o'].indexOf(e.key);
      hits.sort((a, b) => score(a) - score(b) || (a.weight > 0) - (b.weight > 0) || total.get(b.label) - total.get(a.label) || a.label.localeCompare(b.label) || role(a) - role(b));
      // One row per player: their scorer and assist entries sit together in `roles`.
      const rows = [];
      const player = new Map();
      for (const e of hits) {
        const isPlayer = e.key === 's' || e.key === 'a';
        const row = isPlayer && player.get(e.value);
        if (row) row.roles.push({ ...e, not });
        else {
          rows.push({ ...e, not, roles: [{ ...e, not }] });
          if (isPlayer) player.set(e.value, rows.at(-1));
        }
      }
      return { rest, hits: rows.slice(0, limit) };
    }
  }
  return { rest: '', hits: [] };
}
