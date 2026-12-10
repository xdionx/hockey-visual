// Time each team spent on the power play, rebuilt from the penalties and goals.
//
// Rules followed (NHL rule book, sections 15-20):
// - Minor and bench minor: 2:00. Double minor: two 2:00 halves back to back. Major, match and unmatched
//   fighting majors: 5:00. Misconducts, game misconducts and penalty shots take no skater off the ice.
// - Coincidental penalties (both teams at the same moment) cancel one for one, majors against majors and
//   2:00 minor units against minor units, so a double minor against a minor still leaves a 2:00 power play.
//   A minor against a major does not cancel: both are served, 4 on 4 first and then the power play.
// - At most two penalties per team run at once; a third waits until one ends (delayed penalty).
// - A goal by the team with more skaters ends the shorthanded team's running minor closest to expiring
//   (only the current half of a double minor). Majors are served in full.
// - Penalties carry over period breaks and stop when the game ends (or at `end` for a live game).

const MINOR = 120;
const MAJOR = 300;

/** Penalty kind (see src/penalties.js penaltyKind) and minutes -> the box time segments, in seconds. */
export function segmentsOf(kind, minutes) {
  switch (kind) {
    case 'minor':
    case 'bench':
      return Number(minutes) >= 4 ? [MINOR, MINOR] : [MINOR];
    case 'major':
    case 'match':
    case 'fight':
      return [MAJOR];
    default:
      return [];
  }
}

/**
 * events: [{ t, side: 'away'|'home', type: 'penalty', kind, minutes, player? } | { t, side, type: 'goal' }], t in game seconds.
 * end: game seconds when the game ended (or the live clock now).
 * Returns { away, home } seconds on the power play.
 */
export function powerPlaySeconds(events, end) {
  const pp = { away: 0, home: 0 };
  if (!Number.isFinite(end)) return pp;
  const box = { away: [], home: [] }; // slots: { segs: [sec...], expires } ; expires null = waiting
  const other = (s) => (s === 'away' ? 'home' : 'away');
  const running = (s) => box[s].filter((x) => x.expires != null);
  let now = 0;

  const start = (s, t) => {
    for (const slot of box[s]) {
      if (running(s).length >= 2) break;
      if (slot.expires == null) slot.expires = t + slot.segs[0];
    }
  };
  const finish = (s, slot, t) => {
    slot.segs.shift();
    if (slot.segs.length) slot.expires = t + slot.segs[0];
    else box[s].splice(box[s].indexOf(slot), 1);
    start(s, t);
  };
  const accrue = (to) => {
    if (to <= now) return;
    const a = running('away').length;
    const h = running('home').length;
    if (h > a) pp.away += to - now;
    else if (a > h) pp.home += to - now;
    now = to;
  };
  const advance = (to) => {
    for (;;) {
      let next = null;
      for (const s of ['away', 'home']) for (const slot of running(s)) if (slot.expires <= to && (!next || slot.expires < next.slot.expires)) next = { s, slot };
      if (!next) break;
      accrue(next.slot.expires);
      finish(next.s, next.slot, next.slot.expires);
    }
    accrue(to);
  };

  const list = (events ?? []).filter((e) => Number.isFinite(e.t) && e.t <= end).sort((a, b) => a.t - b.t || (a.type === 'goal' ? -1 : 0) - (b.type === 'goal' ? -1 : 0));
  for (let i = 0; i < list.length;) {
    const t = list[i].t;
    advance(t);
    const pens = { away: [], home: [] };
    for (; i < list.length && list[i].t === t; i++) {
      const e = list[i];
      if (e.type === 'goal') {
        const short = other(e.side);
        if (running(e.side).length >= running(short).length) continue;
        const minors = running(short).filter((x) => x.segs[0] === MINOR && !x.major);
        if (!minors.length) continue;
        const first = minors.reduce((m, x) => (x.expires < m.expires ? x : m));
        finish(short, first, t);
      } else if (e.type === 'penalty') {
        const segs = segmentsOf(e.kind, e.minutes);
        if (!segs.length) continue;
        // Two minors to one player at once are served back to back, like a double minor.
        const same = e.player != null && pens[e.side].find((p) => p.player === e.player && !p.major && segs[0] === MINOR);
        if (same) same.segs.push(...segs);
        else pens[e.side].push({ segs, major: segs[0] === MAJOR, player: e.player ?? null });
      }
    }
    // Coincidental: majors cancel majors, then 2:00 minor units cancel each other.
    for (const isMajor of [true, false]) {
      const units = (s) => pens[s].filter((p) => p.major === isMajor).reduce((n, p) => n + p.segs.length, 0);
      const cancel = Math.min(units('away'), units('home'));
      for (const s of ['away', 'home']) {
        let left = cancel;
        for (const p of pens[s].filter((x) => x.major === isMajor)) {
          while (left > 0 && p.segs.length) { p.segs.pop(); left--; }
        }
      }
    }
    for (const s of ['away', 'home']) {
      for (const p of pens[s]) if (p.segs.length) box[s].push({ segs: p.segs, major: p.major, expires: null });
      start(s, t);
    }
  }
  advance(end);
  return pp;
}

const toSec = (mmss) => {
  const [m, s] = String(mmss ?? '0:00').split(':').map(Number);
  return (m || 0) * 60 + (s || 0);
};

/** Power play seconds from play-by-play. `end` defaults to the last play (live games pass the clock instead). */
export function ppTimeFromPbp(pbp, penaltyKind, end = null) {
  const plays = (pbp?.plays ?? []).filter((p) => p.periodDescriptor?.periodType !== 'SO');
  if (!plays.length) return null;
  const awayId = pbp.awayTeam?.id;
  const at = (p) => ((p.periodDescriptor?.number ?? 1) - 1) * 1200 + toSec(p.timeInPeriod);
  const events = [];
  for (const p of plays) {
    const d = p.details ?? {};
    if (d.eventOwnerTeamId == null) continue;
    const side = d.eventOwnerTeamId === awayId ? 'away' : 'home';
    // A penalty shot goal (situation 1010 / 0101) does not end a power play.
    if (p.typeDescKey === 'goal' && !/^\d[01][01]\d$/.test(String(p.situationCode ?? ''))) events.push({ t: at(p), side, type: 'goal' });
    else if (p.typeDescKey === 'penalty') events.push({ t: at(p), side, type: 'penalty', kind: penaltyKind(d), minutes: d.duration, player: d.committedByPlayerId ?? d.servedByPlayerId ?? null });
  }
  return powerPlaySeconds(events, end ?? at(plays.at(-1)));
}

/** Game seconds at the start of a period label ('1', '2', '3', 'OT', '2OT', ...). */
export function periodStart(label) {
  if (label === 'OT') return 3600;
  const ot = /^(\d+)OT$/.exec(label ?? '');
  if (ot) return (2 + Number(ot[1])) * 1200;
  return (Number(label) - 1) * 1200 || 0;
}

/**
 * Power play seconds for a saved final game that has no `ppTime` stat yet: from its penalty and scoring
 * summaries (game.penalties, game.scoring). Returns null when there is nothing to go on.
 */
export function ppTimeFromSummary(game) {
  if (!game?.away || !game?.home || !Array.isArray(game.penalties)) return null;
  const side = (abbrev) => (abbrev === game.away.abbrev ? 'away' : abbrev === game.home.abbrev ? 'home' : null);
  const at = (x) => periodStart(x.period) + toSec(x.time);
  const events = [];
  for (const g of game.scoring ?? []) if (side(g.team) && g.period !== 'SO' && !g.tags?.includes('PS')) events.push({ t: at(g), side: side(g.team), type: 'goal' });
  for (const p of game.penalties) if (side(p.team)) events.push({ t: at(p), side: side(p.team), type: 'penalty', kind: p.kind, minutes: p.minutes, player: p.type === 'BEN' ? null : `${p.number ?? ''} ${p.player ?? ''}` });
  const periods = (game.linescore?.periods ?? []).filter((p) => p.label !== 'SO');
  const last = periods.at(-1)?.label ?? '3';
  const otLen = game.gameType === 3 ? 1200 : 300;
  let end = periodStart(last) + (/OT$/.test(last) ? otLen : 1200);
  // Overtime ended by a goal: the game stops there.
  const otGoal = (game.scoring ?? []).filter((g) => g.period === last && /OT$/.test(last)).at(-1);
  if (otGoal && !game.shootout?.length) end = at(otGoal);
  return powerPlaySeconds(events, end);
}

/** 125 -> "2:05". */
export function mmss(sec) {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The Team stats row for power play time. */
export function ppTimeStat(pp) {
  if (!pp) return null;
  return { key: 'ppTime', label: 'Power play time', away: mmss(pp.away), home: mmss(pp.home), awayNum: pp.away, homeNum: pp.home };
}

/** Adds the power play time row right after the power play goals row ("1/4"). */
export function withPpTime(stats, pp) {
  const row = ppTimeStat(pp);
  if (!row || stats.some((s) => s.key === 'ppTime')) return stats;
  const i = stats.findIndex((s) => s.key === 'powerPlay');
  return i < 0 ? [...stats, row] : [...stats.slice(0, i + 1), row, ...stats.slice(i + 1)];
}
