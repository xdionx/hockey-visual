import test from 'node:test';
import assert from 'node:assert/strict';
import { ratingColor, deepen, teamColors, TEAM_COLORS, GS_PARTS } from '../public/game/core.js';
import { areaOf } from '../public/game/goalieMap.js';
import { fileName, initShareCards, skaterSeasonCard, goalieSeasonCard, skaterGameCard, goalieGameCard, gameCard, shotStrength, attemptSplit, ord, cardDate, gameLine } from '../src/shareCards.js';

initShareCards({ ratingColor, deepen, teamColors, TEAM_COLORS, GS_PARTS, areaOf });

const skater = { id: 1, side: 'away', team: 'WSH', number: 22, position: 'C', fullName: 'Boone Jenner', lastName: 'Jenner', goals: 2, assists: 1, sog: 4, momentum: 8.5, toi: '14:31', rating: 10.6, xg: 0.5, shifts: 17, blocks: 2,
  gameScoreParts: { scoring: 2.65, momentum: 0.43, shooting: 0.38, onIce: 1.07, defense: 0.07, discipline: 0, faceoffs: 0.01 }, onIce: { cf: 16.8, ca: 5 } };
const goalie = { id: 9, side: 'home', team: 'NYR', number: 70, position: 'G', fullName: 'Joonas Korpisalo', lastName: 'Korpisalo', saves: 23, shotsAgainst: 30, goalsAgainst: 7, savePct: 0.7667, gsax: -3.07, xga: 3.93, expectedSavePct: 0.869, toi: '40:00', toiSeconds: 2400, rating: 3.7,
  areas: { inner: { sa: 10, ga: 4, xga: 1.96 }, outer: { sa: 9, ga: 3, xga: 1.44 }, perim: { sa: 11, ga: 0, xga: 0.54 } } };
const game = {
  id: 2026020509, gameDate: '2026-12-10', status: { state: 'final', label: 'Final' }, linescore: { totals: { away: 6, home: 3 }, periods: [{ label: '1', away: 1, home: 1 }] },
  away: { abbrev: 'WSH', name: 'Washington Capitals', commonName: 'Capitals' }, home: { abbrev: 'NYR', name: 'New York Rangers', commonName: 'Rangers' },
  threeStars: [{ star: 1, id: 7, name: 'C. Hutson', team: 'WSH', position: 'D', line: '2 G, 0 A' }, { star: 2, id: 1, name: 'B. Jenner', team: 'WSH', position: 'C', line: '2 G, 1 A' }],
  shots: [
    { shooterId: 1, kind: 'goal', x: -80, y: 2, team: 'away' }, { shooterId: 1, kind: 'goal', x: -60, y: 5, team: 'away' }, { shooterId: 1, kind: 'sog', x: -30, y: 1, team: 'away' }, { shooterId: 1, kind: 'block', x: -50, y: 9, team: 'away' },
    { shooterId: 5, goalieId: 9, kind: 'goal', x: -85, y: 0, team: 'away', period: '1', time: '16:12', shotType: 'wrist', sit: '1551' },
    { shooterId: 5, goalieId: 9, kind: 'sog', x: -50, y: 10, team: 'away', period: '2', time: '1:00', sit: '1431' },
  ],
  scoring: [{ period: '1', time: '2:17', team: 'WSH', scorer: { id: 1, name: 'B. Jenner' }, assists: [{ id: 7, name: 'C. Hutson' }], score: { away: 1, home: 0 } }],
  teamStats: [{ label: 'Shots on goal', away: '37', home: '12', awayNum: 37, homeNum: 12 }],
  players: { away: { forwards: [skater], defense: [] }, home: { forwards: [{ id: 5, number: 13, fullName: 'Nico Hischier' }], defense: [] } },
};

test('helpers', () => {
  assert.equal(ord(1), '1st'); assert.equal(ord(2), '2nd'); assert.equal(ord(11), '11th'); assert.equal(ord(23), '23rd');
  assert.equal(cardDate('2026-12-10'), 'Dec 10, 2026');
  assert.equal(gameLine(game), 'WSH 6 @ NYR 3 · Final · Dec 10, 2026');
});

test('shotStrength reads the situation code from the shooter side', () => {
  assert.equal(shotStrength({ sit: '1551', team: 'away' }), 'EV');
  assert.equal(shotStrength({ sit: '1431', team: 'away' }), 'PP'); // away 4 skaters vs home 3
  assert.equal(shotStrength({ sit: '1431', team: 'home' }), 'SH');
  assert.equal(shotStrength({ team: 'home' }), 'EV');
});

test('attemptSplit counts goals, saved, missed and blocked', () => {
  const s = attemptSplit(game, skater);
  assert.deepEqual({ goal: s.goal, sog: s.sog, miss: s.miss, block: s.block, total: s.total }, { goal: 2, sog: 1, miss: 0, block: 1, total: 4 });
});

test('skater game card: badges, stat line, donut and night', () => {
  const ranked = [skater];
  const c = skaterGameCard(game, skater, { ranked });
  assert.equal(c.badge.value, '10.6');
  assert.deepEqual(c.tags.map((t) => t.text), ['★ Top performer of the game', '★ 2nd star']);
  assert.deepEqual(c.line.map((x) => x[0]), ['G', 'A', 'SOG', 'MOM', 'TOI']);
  const donut = c.blocks.find((b) => b.t === 'donut');
  assert.equal(donut.total, 4);
  assert.deepEqual(donut.slices.map((s) => s.v), [2, 1, 0, 1]);
  const night = c.blocks.find((b) => b.t === 'list');
  assert.equal(night.rows[0][0], 'P1 2:17');
  assert.match(night.rows[0][1], /^Goal, 1-0/);
  assert.match(c.header.kicker, /#22 · Center · Washington Capitals/);
});

test('goalie game card: zones, goals against, situations, out-after tag', () => {
  const c = goalieGameCard(game, goalie, { ranked: [skater, goalie] });
  assert.equal(c.badge.color, '#dc2626');
  assert.ok(c.tags.some((t) => /Out after 2 periods · 7 GA/.test(t.text)));
  const cols = c.blocks.find((b) => b.t === 'cols');
  assert.equal(cols.left.t, 'zones');
  assert.equal(cols.left.zone.inner.sv, 0.6);
  const goals = c.blocks.find((b) => b.t === 'list');
  assert.equal(goals.rows.length, 1);
  assert.deepEqual(goals.rows[0].slice(0, 3), ['P1 16:12', '13', 'Nico Hischier']);
  const donut = c.blocks.find((b) => b.t === 'donut');
  assert.equal(donut.total, 2);
  assert.deepEqual(donut.slices.map((s) => s.v), [1, 1, 0]); // one 5v5 shot, one against a 4-on-3 power play
  const per = c.blocks.find((b) => b.t === 'tiles');
  assert.deepEqual(per.items.map((x) => x[0]), ['0/1', '1/1', 'out']);
});

test('game card: scoreboard, stars with our ratings, compare rows', () => {
  const c = gameCard(game, { ranked: [skater] });
  assert.equal(c.scoreboard.away.score, 6);
  const stars = c.blocks.find((b) => b.t === 'stars');
  assert.equal(stars.stars[1].rating, 10.6);
  assert.equal(stars.stars[0].rating, undefined);
  assert.equal(c.blocks.find((b) => b.t === 'compare').rows[0].a, 37);
});

test('season cards: defenseman leads with Defense rating, goalie shows NHL ranks', () => {
  const prof = { fullName: 'Lane Hutson', lastName: 'Hutson', number: 48, position: 'D', team: 'MTL', teamName: 'Montreal Canadiens' };
  const card = { gp: 33, m: { rating: { value: 8.6, rank: { rank: 20 } } }, summary: { headline: 'Two-way player', offTier: 'strong', defTier: 'elite' },
    defBars: [{ key: 'def', label: 'Defending', pct: 98 }], spider: [], pg: { scoringVsAvg: 11.44, satPerGame: 5.5, momPerGame: 5.7 } };
  const d = skaterSeasonCard({ p: prof, v: { season: '20262027', now: { gp: 33, goals: 6, assists: 23, points: 29 } }, card, dimp: { drt: 9.1, rk: { drt: 2 } }, nDrt: 235 });
  assert.equal(d.blocks.find((b) => b.t === 'callout').big, '9.1');
  assert.ok(d.tags.some((t) => /2nd best Defense rating/.test(t.text)));
  assert.equal(d.badge.value, '8.6');
  const lg = { rows: [{ id: 1, rating: 8.8, sv: 0.93, gsax: 14.7, qsPct: 0.85, inSv: 0.866, outSv: 0.978 }, { id: 2, rating: 7, sv: 0.9, gsax: 0, qsPct: 0.5, inSv: 0.8, outSv: 0.95 }] };
  const g = goalieSeasonCard({ p: { fullName: 'Linus Ullmark', lastName: 'Ullmark', position: 'G', team: 'OTT' }, v: { season: '20262027', now: { savePct: 0.93 } }, ours: { starts: 20, ga: 33, gsax: 14.7, qs: 17, qsStarts: 20, qsPct: 0.85 }, lg, id: 1 });
  assert.equal(g.badge.value, '8.8');
  assert.ok(g.tags[0].text.startsWith('★ 1st NHL'));
  assert.ok(g.blocks.some((b) => b.t === 'bars'));
});

test('image file names are readable and safe', () => {
  assert.equal(skaterGameCard(game, skater, { ranked: [skater] }).file, 'Boone Jenner - WSH at NYR - Dec 10 2026');
  assert.equal(goalieGameCard(game, goalie, { ranked: [goalie] }).file, 'Joonas Korpisalo - WSH at NYR - Dec 10 2026');
  assert.equal(gameCard(game, { ranked: [] }).file, 'WSH at NYR - Dec 10 2026');
  assert.equal(fileName('A/B: "C"?', '', 'x'), 'A B C - x');
  assert.equal(fileName('', null), 'card');
});
