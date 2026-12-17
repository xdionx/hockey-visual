// Shareable cards: the data behind the picture a "Share" button makes. Each builder turns a game (and a player) into a
// plain spec (header, rating badge, stat line, blocks), and public/share.js draws that spec on a canvas.
// Pure functions, no DOM (tests in test/shareCards.test.js). Mockups: project files players/share-cards/.

import { rankAmong } from './goalieCard.js';

// The page helpers this module needs (rating colors, team colors, goalie areas) live in public/game/, which src/ must not
// import (the site serves src/ on its own). public/share.js and the tests hand them in once with initShareCards().
let D = {};
export function initShareCards(deps) { D = deps; }
const ratingColor = (r) => D.ratingColor(r);
const deepen = (c, m) => D.deepen(c, m);
const teamColors = (g) => D.teamColors(g);
const areaOf = (x, y) => D.areaOf(x, y);
const TEAM = () => D.TEAM_COLORS;
const PARTS = () => D.GS_PARTS;

export const CARD_W = 540;
export const PART_COLORS = { scoring: '#6366f1', momentum: '#22c55e', shooting: '#0ea5e9', onIce: '#14b8a6', defense: '#a3a3a3', discipline: '#f59e0b', faceoffs: '#ec4899', position: '#e76624' };
export const SAT_COLORS = { goal: '#c8102e', sog: '#0ea5e9', miss: '#f59e0b', block: '#94a3b8' };
const POSITION = { C: 'Center', L: 'Left wing', R: 'Right wing', D: 'Defenseman', G: 'Goalie' };

const sgn = (v, d = 2) => `${v > 0.0049 ? '+' : v < -0.0049 ? '−' : ''}${Math.abs(v).toFixed(d)}`;
export const ord = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`; };
const svFmt = (v) => (v == null ? '-' : v >= 0.9995 ? '1.000' : v.toFixed(3).replace(/^0/, ''));
const initials = (n) => String(n ?? '').split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();

/** "Dec 10, 2026" from a game date, without time zone drift. */
export function cardDate(iso) {
  const d = new Date(`${String(iso).slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

/** A readable, file-system-safe image name: "Logan Cooley - STL at UTA - Dec 10 2026". Parts that are empty are dropped. */
export function fileName(...parts) {
  const clean = (x) => String(x ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return parts.map(clean).filter(Boolean).join(' - ').replace(/^\.+/, '').slice(0, 120).trim() || 'card';
}
const matchup = (game) => `${game.away.abbrev} at ${game.home.abbrev}`;
const fileDate = (game) => cardDate(game.gameDate).replace(',', '');

/** "WSH 6 @ SEA 3 · Final · Dec 10, 2026" */
export function gameLine(game) {
  const t = game.linescore?.totals ?? {};
  const st = game.status?.state === 'final' ? (game.status.label ?? 'Final') : game.status?.state === 'live' ? 'Live' : '';
  return [`${game.away.abbrev} ${t.away ?? 0} @ ${game.home.abbrev} ${t.home ?? 0}`, st, cardDate(game.gameDate)].filter(Boolean).join(' · ');
}

function teamTheme(game, side) {
  const abbrev = game[side].abbrev;
  const first = teamColors(game)[side] ?? '#334155';
  const second = (TEAM()[abbrev] ?? [])[1] ?? first;
  return { c1: deepen(first, 4.5), c2: deepen(second, 3.5) };
}

/** The game's players ordered by rating (best first), the way the Top performers row ranks them. */
export function rankPlayers(players, byRating) {
  return [...players].filter((p) => p.rating != null).sort(byRating);
}

function badges(game, p, ranked) {
  const out = [];
  const i = ranked.findIndex((x) => x.id === p.id);
  if (i === 0) out.push({ text: '★ Top performer of the game', kind: 'gold' });
  else if (i === 1 || i === 2) out.push({ text: `★ Top performer #${i + 1}`, kind: 'silver' });
  const star = (game.threeStars ?? []).find((s) => s.id === p.id);
  if (star) out.push({ text: `★ ${ord(star.star)} star`, kind: 'star' });
  return { list: out, rank: i < 0 ? null : i + 1, of: ranked.length };
}

function header(game, p, extra = {}) {
  const side = p.side ?? (game.home.abbrev === p.team ? 'home' : 'away');
  const th = teamTheme(game, side);
  const last = p.lastName ?? String(p.fullName).split(' ').slice(-1)[0];
  const first = String(p.fullName).slice(0, Math.max(0, String(p.fullName).length - last.length)).trim();
  return {
    theme: th,
    header: { kicker: `${p.number != null ? `#${p.number} · ` : ''}${POSITION[p.position] ?? p.position} · ${game[side].name}`, first, last, ctx: gameLine(game), photo: p.headshot ?? null, initials: initials(p.fullName), ...extra },
  };
}

// ---- Skater game card ---------------------------------------------------------------------------

/** The player's shot attempts split into goals, saved, missed and blocked. */
export function attemptSplit(game, p) {
  const mine = (game.shots ?? []).filter((s) => s.shooterId === p.id);
  const n = (k) => mine.filter((s) => s.kind === k).length;
  return { shots: mine, goal: n('goal'), sog: n('sog'), miss: n('miss'), block: n('block'), total: mine.length };
}

function nightRows(game, p) {
  const side = p.side ?? (game.home.abbrev === p.team ? 'home' : 'away');
  const rows = [];
  for (const g of game.scoring ?? []) {
    const score = side === 'home' ? `${g.score.home}-${g.score.away}` : `${g.score.away}-${g.score.home}`;
    const when = `P${g.period === 'OT' ? 'OT' : g.period} ${g.time}`;
    if (g.scorer?.id === p.id) {
      const a = (g.assists ?? []).map((x) => x.name).join(', ');
      rows.push([when, `Goal, ${score}${a ? ` (assists ${a})` : ' (unassisted)'}`]);
    } else if ((g.assists ?? []).some((x) => x.id === p.id)) {
      rows.push([when, `Assist on ${g.scorer.name} goal (${score})`]);
    }
  }
  return rows;
}

/** Everything for one skater's game card (forward or defenseman). opts: { ranked }; defensemen get p.defRt (per-game Defense rating, src/defenseGame.js). */
export function skaterGameCard(game, p, opts = {}) {
  const ranked = opts.ranked ?? [];
  const b = badges(game, p, ranked);
  const split = attemptSplit(game, p);
  const side = p.side ?? (game.home.abbrev === p.team ? 'home' : 'away');
  const parts = PARTS().filter(([k]) => p.gameScoreParts?.[k] != null && (Math.abs(p.gameScoreParts[k]) >= 0.005 || ['scoring', 'onIce', 'momentum', 'shooting', 'defense'].includes(k)))
    .map(([k, label]) => ({ l: label, v: sgn(p.gameScoreParts[k]), n: p.gameScoreParts[k], c: PART_COLORS[k] }));
  const scale = Math.max(1.5, ...parts.map((x) => Math.abs(x.n)));
  const blocks = [
    { t: 'cols', left: { t: 'rink', title: 'Shot map', sub: `${split.total} attempt${split.total === 1 ? '' : 's'}`, side: side === 'away' ? 'L' : 'R', dots: split.shots.map((s) => ({ x: s.x, y: s.y, kind: s.kind })),
      legend: [['goal', 'Goal'], ['sog', 'Saved'], ['miss', 'Missed'], ['block', 'Blocked']], tiles: [['xG', (p.xg ?? 0).toFixed(1)], ['Shifts', p.shifts ?? '-'], ['Blocks', p.blocks ?? 0]] },
    right: { t: 'bars', title: 'What drove the rating', rows: parts.map((x) => ({ l: x.l, v: x.v, w: Math.min(100, (Math.abs(x.n) / scale) * 100), c: x.n < 0 ? '#f43f5e' : x.c })) } },
  ];
  if (split.total) {
    blocks.push({ t: 'donut', title: 'Shot attempts (SAT)', total: split.total, totalLabel: 'ATTEMPTS',
      slices: [['Goals', split.goal, SAT_COLORS.goal], ['Saved', split.sog, SAT_COLORS.sog], ['Missed', split.miss, SAT_COLORS.miss], ['Blocked', split.block, SAT_COLORS.block]].map(([l, v, c]) => ({ l, v, c })),
      note: `${split.goal + split.sog} of ${split.total} reached the net · ${split.goal} goal${split.goal === 1 ? '' : 's'}` });
  }
  if (p.onIce && (p.onIce.cf || p.onIce.ca)) {
    const cf = p.onIce.cf, ca = p.onIce.ca;
    blocks.push({ t: 'ratio', label: 'On ice, team attempts', text: `${Math.round(cf)} for / ${Math.round(ca)} against (${Math.round((cf / Math.max(0.01, cf + ca)) * 100)}%)`, a: cf, b: ca });
  }
  if (p.defRt?.drt != null) {
    const d = p.defRt;
    blocks.push({ t: 'callout', big: d.drt.toFixed(1), label: 'Defense this game', lines: [['Rank among D this game', `${ord(d.rank)} of ${d.of}`], ['5v5 attempts against', `${d.att} vs ${d.exp.toFixed(1)} expected`], ['7.0 is an average defenseman', '']] });
  }
  const night = nightRows(game, p);
  if (night.length) blocks.push({ t: 'list', title: 'His night', sub: b.rank ? `${ord(b.rank)} of ${b.of} players${(game.threeStars ?? []).some((s) => s.id === p.id) ? '' : ''}` : '', cols: [{ w: 0.2, bold: true }, { w: 0.8 }], rows: night });
  return {
    kind: 'skater-game', file: fileName(p.fullName, matchup(game), fileDate(game)),
    ...header(game, p), tags: b.list,
    badge: { value: p.rating.toFixed(1), label: 'Game rating', color: ratingColor(p.rating) },
    line: [['G', p.goals ?? 0], ['A', p.assists ?? 0], ['SOG', p.sog ?? 0], ['MOM', sgn(p.momentum ?? 0, 1)], ['TOI', p.toi ?? '-']],
    blocks,
  };
}

// ---- Goalie game card ---------------------------------------------------------------------------

const ZONES = [['inner', 'Net front'], ['outer', 'Outer plate'], ['perim', 'Perimeter']];

/** 'EV' | 'PP' | 'SH' for a shot, from the situation code (away goalie, away skaters, home skaters, home goalie). */
export function shotStrength(s) {
  const code = String(s.sit ?? '');
  if (code.length < 4) return 'EV';
  const a = Number(code[1]), h = Number(code[2]);
  const mine = s.team === 'away' ? a : h, theirs = s.team === 'away' ? h : a;
  return mine === theirs ? 'EV' : mine > theirs ? 'PP' : 'SH';
}

const strengthText = (s) => {
  const code = String(s.sit ?? '');
  if (code.length < 4) return '';
  const a = Number(code[1]), h = Number(code[2]);
  if (code[3] === '0' || code[0] === '0') return 'EN';
  if (a === h) return `${a}v${h}`;
  return (s.team === 'away' ? a > h : h > a) ? 'PP' : 'SH';
};

function periodsOut(toiSeconds) {
  const per = 1200;
  const n = Math.floor(toiSeconds / per);
  const rem = toiSeconds - n * per;
  if (rem < 90 && n >= 1) return `Out after ${n} period${n === 1 ? '' : 's'}`;
  return `Out in the ${ord(n + 1)} period`;
}

/** The goalie's game card: shots faced shaded by area, goals against with scorers, SAT by situation. opts: { ranked } */
export function goalieGameCard(game, g, opts = {}) {
  const ranked = opts.ranked ?? [];
  const b = badges(game, g, ranked);
  const side = g.side ?? (game.home.abbrev === g.team ? 'home' : 'away');
  const faced = (game.shots ?? []).filter((s) => (s.kind === 'sog' || s.kind === 'goal') && s.goalieId === g.id).map((s) => (s.team === 'away' ? { ...s, x: -s.x, y: -s.y } : { ...s }));
  const areas = g.areas;
  const zone = Object.fromEntries(ZONES.map(([k, name]) => {
    const a = areas?.[k] ?? { sa: 0, ga: 0, xga: null };
    return [k, { name, sa: a.sa, ga: a.ga, sv: a.sa ? 1 - a.ga / a.sa : null, gsax: a.xga != null ? a.xga - a.ga : null }];
  }));
  const hasZones = !!areas && faced.length > 0;
  const goalsAll = faced.filter((s) => s.kind === 'goal');
  const num = (id) => { for (const sd of ['away', 'home']) for (const k of ['forwards', 'defense']) { const q = game.players?.[sd]?.[k]?.find((x) => x.id === id); if (q) return { n: q.number ?? '', name: q.fullName ?? q.name ?? '' }; } return { n: '', name: '' }; };
  const goals = goalsAll.map((s) => ({ ...s, who: num(s.shooterId) }));
  const blocks = [];
  if (hasZones) {
    const gs = ZONES.map(([k]) => zone[k]);
    const scale = Math.max(1, ...gs.map((z) => Math.abs(z.gsax ?? 0)));
    blocks.push({ t: 'cols', left: { t: 'zones', title: 'Shots faced by zone', sub: `${faced.length}${goals.length ? ` · ${goals.length} goal${goals.length === 1 ? '' : 's'} against` : ''}`, zone, goals: goals.map((s) => ({ x: s.x, y: s.y, n: s.who.n })), legend: 'goal against (scorer #) · green saved more than expected, red fewer' },
      right: { t: 'stack', blocks: [
        { t: 'bars', title: `Where the ${sgn(g.gsax ?? 0)} came from`, rows: ZONES.map(([k, name]) => ({ l: name, v: sgn(zone[k].gsax ?? 0), w: Math.min(100, (Math.abs(zone[k].gsax ?? 0) / scale) * 100), c: (zone[k].gsax ?? 0) >= 0 ? '#22c55e' : '#f43f5e' })) },
        { t: 'bars', title: 'What drove the rating', rows: [
          { l: 'Saved vs expected', v: sgn(g.gsax ?? 0), w: Math.min(100, (Math.abs(g.gsax ?? 0) / Math.max(1, g.xga ?? 1, g.goalsAgainst)) * 100), c: (g.gsax ?? 0) >= 0 ? '#6366f1' : '#f43f5e' },
          { l: 'Expected GA', v: (g.xga ?? 0).toFixed(2), w: Math.min(100, ((g.xga ?? 0) / Math.max(1, g.xga ?? 1, g.goalsAgainst)) * 100), c: '#a3a3a3' },
          { l: 'Actual GA', v: String(g.goalsAgainst), w: Math.min(100, (g.goalsAgainst / Math.max(1, g.xga ?? 1, g.goalsAgainst)) * 100), c: '#f43f5e' },
          ...(g.penaltyScore ? [{ l: 'Penalties', v: sgn(g.penaltyScore), w: Math.min(100, (Math.abs(g.penaltyScore) / Math.max(1, g.xga ?? 1, g.goalsAgainst)) * 100), c: PART_COLORS.discipline }] : [])] }] } });
  }
  if (goals.length) {
    blocks.push({ t: 'list', title: 'Goals against', sub: `${goals.length} · numbers match the map`, marker: true,
      cols: [{ w: 0.17, bold: true }, { w: 0.08, num: true }, { w: 0.33, bold: true }, { w: 0.12, muted: true }, { w: 0.18, muted: true }, { w: 0.12, strength: true }],
      rows: goals.map((s) => [`P${s.period === 'OT' ? 'OT' : s.period} ${s.time}`, String(s.who.n), s.who.name, s.shotType ?? '', areaOf(s.x, s.y) === 'inner' ? 'net front' : areaOf(s.x, s.y) === 'outer' ? 'outer plate' : 'perimeter', strengthText(s)]) });
  }
  // Shots by game situation, then by period
  if (faced.length) {
    const sit = { EV: [0, 0], PP: [0, 0], SH: [0, 0] };
    for (const s of faced) { const k = shotStrength(s); sit[k][0]++; if (s.kind === 'goal') sit[k][1]++; }
    const rows = [['Even strength', 'EV', '#6366f1'], ['Power play', 'PP', '#f59e0b'], ['Short-handed', 'SH', '#14b8a6']];
    blocks.push({ t: 'donut', title: 'Shot breakdown', sub: 'by game situation · saves/shots · SV%', total: faced.length, totalLabel: 'SHOTS FACED',
      slices: rows.map(([l, k, c]) => ({ l, v: sit[k][0], c, extra: sit[k][0] ? `${sit[k][0] - sit[k][1]}/${sit[k][0]} · ${svFmt(1 - sit[k][1] / sit[k][0])}` : '0/0' })) });
    const per = [1, 2, 3].map((n) => {
      const mine = faced.filter((s) => Number(s.period) === n);
      if (!mine.length && (g.toiSeconds ?? 3600) <= (n - 1) * 1200 + 90) return [ord(n), 'out'];
      return [ord(n), `${mine.length - mine.filter((s) => s.kind === 'goal').length}/${mine.length}`];
    });
    const ot = faced.filter((s) => String(s.period) === 'OT' || Number(s.period) > 3);
    if (ot.length) per.push(['OT', `${ot.length - ot.filter((s) => s.kind === 'goal').length}/${ot.length}`]);
    blocks.push({ t: 'tiles', title: 'By period (saves / shots)', items: per.map(([k, v]) => [v, k]) });
  }
  const tags = b.list.slice();
  if ((g.toiSeconds ?? 3600) < 3500 && (g.toiSeconds ?? 0) > 0) tags.push({ text: `${periodsOut(g.toiSeconds)} · ${g.goalsAgainst} GA`, kind: 'plain' });
  if (b.rank) blocks.push({ t: 'text', text: `Rated ${ord(b.rank)} of ${b.of} players in the game${b.rank === b.of && b.of > 1 ? ' (lowest)' : ''}` });
  return {
    kind: 'goalie-game', file: fileName(g.fullName, matchup(game), fileDate(game)),
    ...header(game, g), tags,
    badge: { value: g.rating.toFixed(1), label: 'Game rating', color: ratingColor(g.rating) },
    line: [['SV', `${g.saves}/${g.shotsAgainst}`], ['SV%', svFmt(g.savePct)], ['GSAx', g.gsax != null ? sgn(g.gsax) : '-'], ['xSV%', svFmt(g.expectedSavePct)], ['TOI', g.toi ?? '-']],
    blocks,
  };
}

// ---- Whole-game card ----------------------------------------------------------------------------

const cmpRow = (game, label, fmt = (v) => String(v)) => {
  const r = (game.teamStats ?? []).find((t) => t.label === label);
  return r && r.awayNum != null ? { l: label, a: r.awayNum, b: r.homeNum, at: r.away ?? fmt(r.awayNum), bt: r.home ?? fmt(r.homeNum) } : null;
};

/** The game card: score, goals by period, the NHL's three stars with our ratings, team numbers, goal list. opts: { ranked } */
export function gameCard(game, opts = {}) {
  const t = game.linescore?.totals ?? {};
  const ranked = opts.ranked ?? [];
  const ratingOf = (id) => ranked.find((x) => x.id === id)?.rating;
  const periods = game.linescore?.periods ?? [];
  const blocks = [];
  blocks.push({ t: 'linescore', rows: [[game.away.abbrev, ...periods.map((p) => p.away), t.away], [game.home.abbrev, ...periods.map((p) => p.home), t.home]], heads: [...periods.map((p) => p.label), 'T'] });
  const stars = (game.threeStars ?? []).slice(0, 3).map((s) => ({ star: s.star, name: s.name, line: `${s.team} ${s.position} · ${s.line}`, rating: ratingOf(s.id) }));
  if (stars.length) blocks.push({ t: 'stars', title: 'Three stars', stars });
  const best = ranked.slice(0, 3);
  if (best.length) blocks.push({ t: 'tiles', title: 'Top performers by our game score', items: best.map((p) => [p.rating.toFixed(1), `${p.name ?? p.fullName} · ${p.team}`]) });
  const rows = ['Shots on goal', 'Expected goals', 'Momentum', 'Faceoff %', 'Blocked shots'].map((l) => cmpRow(game, l)).filter(Boolean);
  if (rows.length) blocks.push({ t: 'compare', title: 'The game in numbers', rows });
  const goalRows = (game.scoring ?? []).map((g) => [`P${g.period === 'OT' ? 'OT' : g.period} ${g.time}`, g.team, g.scorer.name, (g.assists ?? []).map((x) => x.name).join(', ') || 'unassisted', `${g.score.away}-${g.score.home}`]);
  if (goalRows.length) blocks.push({ t: 'list', title: 'Goals', sub: '', cols: [{ w: 0.17, bold: true }, { w: 0.1, bold: true }, { w: 0.25, bold: true }, { w: 0.38, muted: true }, { w: 0.1 }], rows: goalRows });
  return {
    kind: 'game', file: fileName(matchup(game), fileDate(game)),
    theme: { c1: teamTheme(game, 'away').c1, c2: teamTheme(game, 'home').c1 }, dark: true,
    scoreboard: { away: { abbrev: game.away.abbrev, name: game.away.commonName ?? game.away.name, score: t.away ?? 0, sub: 'Away' }, home: { abbrev: game.home.abbrev, name: game.home.commonName ?? game.home.name, score: t.home ?? 0, sub: 'Home' },
      status: game.status?.state === 'final' ? (game.status.label ?? 'Final') : game.status?.state === 'live' ? 'Live' : '', date: `${cardDate(game.gameDate)}${game.venue ? ` · ${game.venue}` : ''}` },
    blocks,
  };
}

// ---- Season cards (player page) -----------------------------------------------------------------------

const seasonLabel = (s) => `${String(s).slice(0, 4)}-${String(s).slice(6, 8)}`;
const pctRank = (rank, of) => Math.round(Math.max(0, Math.min(1, 1 - (rank - 1) / Math.max(1, of - 1))) * 100);

function seasonHeader(p, ctx, abbrev) {
  const last = p.lastName ?? String(p.fullName).split(' ').slice(-1)[0];
  const first = String(p.fullName).slice(0, String(p.fullName).length - last.length).trim();
  const th = D.TEAM_COLORS?.[abbrev] ?? ['#334155', '#64748b'];
  return { theme: { c1: deepen(th[0], 4.5), c2: deepen(th[1] ?? th[0], 3.5) }, header: { kicker: `${p.number != null ? `#${p.number} · ` : ''}${POSITION[p.position] ?? p.position}${p.teamName ? ` · ${p.teamName}` : ''}`, first, last, ctx, photo: p.headshot ?? null, initials: initials(p.fullName) } };
}

/**
 * A skater's season card. in: { p (profile), v ({ now, season, playoffs }), card (skaterCard result), dimp (his dimpact row, defensemen), nDrt }
 * Forwards get percentile bars; defensemen lead with the Defense rating.
 */
export function skaterSeasonCard({ p, v, card, dimp = null, nDrt = null }) {
  const isD = p.position === 'D';
  const n = v.now ?? {};
  const r = card.m.rating;
  const bars = (items) => items.map((x) => ({ l: x.label, v: x.text ?? String(x.pct), w: x.pct, c: '#' + (isD ? '1e3a8a' : '1e3a8a') }));
  const blocks = [];
  const tags = [];
  const verdict = `${card.summary.headline}. ${card.summary.offTier ? `${card.summary.offTier[0].toUpperCase()}${card.summary.offTier.slice(1)} offense` : ''}${card.summary.defTier ? `, ${card.summary.defTier} defense` : ''}.`.replace(/^(.*?)\. \./, '$1.');
  blocks.push({ t: 'text', text: verdict, strong: true });
  if (isD && dimp?.drt != null) {
    const rk = dimp.rk?.drt;
    if (rk && rk <= 10) tags.push({ text: rk === 1 ? '★ Best Defense rating in the NHL' : `★ ${ord(rk)} best Defense rating in the NHL`, kind: 'gold' });
    blocks.push({ t: 'callout', big: dimp.drt.toFixed(1), label: 'Defense rating', lines: [['NHL defensemen', rk && nDrt ? `${ord(rk)} of ${nDrt}` : ''], ['Avg game rating', r ? r.value.toFixed(1) : '-'], ['7.0 is an average defenseman', '']] });
    const rows = [...card.defBars.map((x) => ({ l: x.label, v: String(x.pct), w: x.pct, c: '#1e3a8a' }))];
    for (const [key, label] of [['min5', '5v5 minutes'], ['end', 'Endurance'], ['hd', 'Holds opponents down']]) {
      const k = dimp.rk?.[key];
      if (k && nDrt) rows.push({ l: label, v: ord(k), w: pctRank(k, nDrt), c: '#1e3a8a' });
    }
    blocks.push({ t: 'bars', title: 'Percentile vs NHL defensemen, 100 = best', rows });
    blocks.push({ t: 'tiles', title: 'Defense rating is built from', items: [['60%', 'Attempts against'], ['17%', '5v5 minutes'], ['15%', 'Holds opponents down'], ['8%', 'Endurance']] });
  } else {
    const rows = [...card.spider.map((x) => ({ l: x.label, v: String(x.pct), w: x.pct, c: '#1e3a8a' })), ...card.defBars.filter((x) => x.key === 'def').map((x) => ({ l: x.label, v: String(x.pct), w: x.pct, c: '#1e3a8a' }))];
    blocks.push({ t: 'bars', title: 'Percentile vs NHL forwards, 100 = best', rows });
  }
  blocks.push({ t: 'tiles', title: 'Per game', items: [[card.pg?.scoringVsAvg != null ? sgn(card.pg.scoringVsAvg, 2) : '-', 'Scoring vs avg'], [card.pg?.satPerGame != null ? card.pg.satPerGame.toFixed(1) : '-', 'SAT/GP'], [card.pg?.momPerGame != null ? sgn(card.pg.momPerGame, 1) : '-', 'MOM/GP']] });
  return {
    kind: 'skater-season', file: fileName(p.fullName, `${seasonLabel(v.season)} ${v.playoffs ? 'playoffs' : 'season'}`),
    ...seasonHeader(p, `${seasonLabel(v.season)} ${v.playoffs ? 'playoffs' : 'season'} · ${card.gp ?? n.gp} games`, p.team), tags,
    badge: { value: r ? r.value.toFixed(1) : '-', label: r ? `${ord(r.rank.rank)} NHL` : 'Avg rating', color: r ? ratingColor(r.value) : '#64748b' },
    line: [['GP', n.gp ?? card.gp ?? '-'], ['G', n.goals ?? card.row?.g ?? '-'], ['A', n.assists ?? '-'], ['P', n.points ?? '-'], ['MOM/GP', card.pg?.momPerGame != null ? sgn(card.pg.momPerGame, 1) : '-']],
    blocks,
  };
}

/** A goalie's season card. in: { p, v, ours (our season numbers), lg (leagueGoalies result), id } */
export function goalieSeasonCard({ p, v, ours, lg, id }) {
  const me = lg?.rows?.find((g) => g.id === id);
  const rows = lg?.rows ?? [];
  const rk = (key, hi = true) => (me && me[key] != null ? rankAmong(rows.map((g) => g[key]), me[key], hi) : null);
  const ranks = { rating: rk('rating'), sv: rk('sv'), gsax: rk('gsax'), qs: rk('qsPct'), inSv: rk('inSv'), outSv: rk('outSv') };
  const of = rows.length;
  const pct = (x) => (x ? pctRank(x.rank, x.of) : 0);
  const n = v.now ?? {};
  const barRows = [['Game rating', ranks.rating], ['SV%', ranks.sv], ['Goals saved above exp.', ranks.gsax], ['Quality starts', ranks.qs], ['Home-plate SV%', ranks.inSv], ['Outside-plate SV%', ranks.outSv]]
    .filter(([, x]) => x).map(([l, x]) => ({ l, v: ord(x.rank), w: pct(x), c: '#1e3a8a' }));
  const blocks = [];
  blocks.push({ t: 'callout', big: me?.rating != null ? me.rating.toFixed(1) : '-', label: 'Avg game rating', lines: [['NHL goalies', ranks.rating ? `${ord(ranks.rating.rank)} of ${of}` : ''], ['Goals saved above expected', ours?.gsax != null ? sgn(ours.gsax, 1) : '-'], ['Expected vs allowed', ours?.xgaAvg != null ? `${ours.xgaAvg.toFixed(1)} vs ${ours.ga}` : '-']] });
  if (barRows.length) blocks.push({ t: 'bars', title: `NHL rank among goalies (${of} qualified)`, rows: barRows });
  const tiles = [];
  if (me?.inSv != null) tiles.push([svFmt(me.inSv), 'Home plate SV%']);
  if (me?.outSv != null) tiles.push([svFmt(me.outSv), 'Outside plate SV%']);
  if (ours?.qs != null) tiles.push([`${ours.qs}/${ours.qsStarts ?? ours.starts}`, 'Quality starts']);
  if (tiles.length) blocks.push({ t: 'tiles', title: 'Where he stops it', items: tiles });
  const tags = [];
  const best = Object.entries({ 'SV%': ranks.sv, 'GSAx': ranks.gsax, 'game rating': ranks.rating }).filter(([, x]) => x && x.rank <= 3).sort((a, b) => a[1].rank - b[1].rank)[0];
  if (best) tags.push({ text: `★ ${best[1].rank === 1 ? '1st' : ord(best[1].rank)} NHL in ${best[0]}`, kind: 'gold' });
  return {
    kind: 'goalie-season', file: fileName(p.fullName, `${seasonLabel(v.season)} ${v.playoffs ? 'playoffs' : 'season'}`),
    ...seasonHeader(p, `${seasonLabel(v.season)} ${v.playoffs ? 'playoffs' : 'season'} · ${ours?.starts ?? n.gamesStarted ?? n.gp} starts`, p.team), tags,
    badge: { value: me?.rating != null ? me.rating.toFixed(1) : '-', label: ranks.rating ? `${ord(ranks.rating.rank)} NHL` : 'Avg rating', color: me?.rating != null ? ratingColor(me.rating) : '#64748b' },
    line: [['GS', ours?.starts ?? n.gamesStarted ?? '-'], ['SV%', svFmt(n.savePct)], ['GA', ours?.ga ?? n.goalsAgainst ?? '-'], ['GSAx', ours?.gsax != null ? sgn(ours.gsax, 1) : '-'], ['QS%', ours?.qsPct != null ? `${Math.round(ours.qsPct * 100)}%` : '-']],
    blocks,
  };
}
