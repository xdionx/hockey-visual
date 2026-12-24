// Goal finder (public/goals.html): every goal of a season as a small row, and the filters over them.
// Rows are built from the play-by-play and landing feeds by scripts/goals-data.js. Pure: runs in Node and the browser.
import { inHomePlate, PLATE_INNER_X } from './momentum.js';

export const GOALS_VERSION = 1;
export const FIRST_GOALS_SEASON = 20232024; // the NHL's game feed has goal clips from this season on
export const goalsFile = (season) => `${season}-goals.json`;

export const SHOT_TYPES = ['wrist', 'snap', 'slap', 'backhand', 'tip-in', 'deflected', 'wrap-around', 'poke', 'bat', 'between-legs', 'cradle'];
export const STRENGTHS = [['5v5', '5v5'], ['4v4', '4v4'], ['3v3', '3v3'], ['5v4', '5v4 PP'], ['5v3', '5v3 PP'], ['4v3', '4v3 PP'], ['4v5', '4v5 SH'], ['3v5', '3v5 SH'], ['3v4', '3v4 SH'], ['6v5', '6v5'], ['6v4', '6v4'], ['6v3', '6v3'], ['5v6', '5v6'], ['4v6', '4v6'], ['3v6', '3v6']];
export const SITUATIONS = [['PPG', 'Power play'], ['SHG', 'Shorthanded'], ['EN', 'Empty net'], ['PULL', 'Goalie pulled'], ['GW', 'Game winner'], ['OTW', 'OT winner'], ['PS', 'Penalty shot'], ['AW', 'Awarded'], ['OG', 'Own goal'], ['GG', 'Goalie goal']];
export const PERIODS = [['1', '1st'], ['2', '2nd'], ['3', '3rd'], ['OT', 'OT']];
export const GAME_TYPES = [['R', 'Regular season'], ['P', 'Playoffs']];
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
 * with x/y turned so every goal is scored on the net at +x. Also the names and teams they need.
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
  return { info: [pbp.gameDate, A.abbrev, H.abbrev], rows, names, teams };
}

/** A season file ({ games: { id: [date, away, home, rows] } }) as goal objects. */
export function expandGoals(file) {
  const out = [];
  for (const [id, [date, away, home, rows]] of Object.entries(file?.games ?? {})) {
    const gt = id.slice(4, 6) === '03' ? 'P' : 'R';
    for (const [s, a1, a2, k, n, sec, isHome, y, x, v, flags, st, clip] of rows) {
      out.push({ g: Number(id), date, gt, sn: id.slice(0, 4), s, a: [a1, a2].filter(Boolean), k, n, sec, t: isHome ? home : away, o: isHome ? away : home,
        m: `${away} @ ${home}`, y, x, v, f: flags ? flags.split(',') : [], st, h: clip, z: zoneOfGoal(x, v) });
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
  return { sn: season ? [String(season).slice(0, 4)] : [], gt: [], s: 0, a: 0, k: 0, o: '', y: [], st: [], f: [], p: [], z: [], min: '', sec: '', left: true, not: [] };
}
// Does the goal have this one value of a filter?
const HAS = {
  sn: (g, v) => g.sn === v, gt: (g, v) => g.gt === v, s: (g, v) => g.s === v, a: (g, v) => g.a.includes(v), k: (g, v) => g.k === v, o: (g, v) => g.o === v,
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

const NEGATE = /\b(?:not|no|non|except|without)[ -]+$/;
const WORDS = [
  [/\b([3-6]) ?(?:v|on) ?([3-6])\b(?: pp| sh)?/, 'st', null], [/goalie pulled|pulled goalie|extra attacker/, 'f', 'PULL'], [/power ?play|\bpp\b/, 'f', 'PPG'], [/short ?handed/, 'f', 'SHG'],
  [/empty ?net/, 'f', 'EN'], [/ot winner|overtime/, 'f', 'OTW'], [/game ?winner/, 'f', 'GW'], [/penalty shot/, 'f', 'PS'], [/awarded/, 'f', 'AW'], [/own ?goal/, 'f', 'OG'], [/goalie goal/, 'f', 'GG'],
  [/backhand/, 'y', 'backhand'], [/wrist/, 'y', 'wrist'], [/snap/, 'y', 'snap'], [/slap/, 'y', 'slap'], [/\btip(?:-?in)?\b/, 'y', 'tip-in'], [/deflect(?:ed|ion)?/, 'y', 'deflected'], [/wrap(?:-?around)?/, 'y', 'wrap-around'],
  [/cradle|lacrosse|michigan/, 'y', 'cradle'], [/between.?(?:the.?)?legs/, 'y', 'between-legs'], [/\bpoke/, 'y', 'poke'], [/\bbat(?:ted)?\b/, 'y', 'bat'],
  [/home ?plate/, 'z', 'plate'], [/outside(?: the zone)?/, 'z', 'outside'], [/outer(?: plate)?|slot/, 'z', 'outer-plate'], [/net ?front|in tight|crease/, 'z', 'net-front'], [/\bpoint\b/, 'z', 'point'], [/playoffs?/, 'gt', 'P'],
];

/**
 * Typed search ("kucherov power play", "19:59") into filters. Season picks are kept. `players` is
 * [[id, name, goals scored, goals against in net]]; each word picks the busiest player with a name starting with it.
 */
export function parseQuery(query, players, F) {
  const out = { ...emptyFilters(), sn: F.sn, gt: [...F.gt], left: F.left, not: F.not.filter((x) => /^(sn|gt):/.test(x)) };
  let t = plain(query);
  const time = t.match(/(\d{1,2})?:(\d{2})/);
  if (time) {
    t = t.replace(time[0], ' ');
    out.min = time[1] ? String(Number(time[1])) : '';
    out.sec = String(Number(time[2]));
  }
  for (const [re, key, value] of WORDS) {
    let m;
    while ((m = t.match(re))) {
      const v = value ?? `${m[1]}v${m[2]}`;
      if (!Array.isArray(out[key])) out[key] = v; else if (!out[key].includes(v)) out[key].push(v);
      const before = t.slice(0, m.index);
      const no = before.match(NEGATE);
      if (no) out.not.push(`${key}:${v}`);
      t = `${no ? before.slice(0, no.index) : before} ${t.slice(m.index + m[0].length)}`;
    }
  }
  for (const w of t.split(/\s+/).filter((x) => x.length > 2 && !['not', 'except', 'without'].includes(x))) {
    const hits = players.filter(([, name]) => plain(name).split(/[ -]/).some((p) => p.startsWith(w)));
    if (!hits.length) continue;
    const [id, , , against] = hits.sort((a, b) => b[2] + b[3] - (a[2] + a[3]))[0];
    const key = against ? 'k' : 's';
    out[key] = id;
    if (new RegExp(`(?:\\bnot|\\bno|\\bexcept|\\bwithout) +${w.replace(/[^a-z0-9]/g, '')}`).test(plain(query))) out.not.push(`${key}:${id}`);
  }
  return out;
}
