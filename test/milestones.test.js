import test from 'node:test';
import assert from 'node:assert/strict';
import { slimLanding, closeMarks, reachedMarks, reachedGame, buildMilestones, marksFor } from '../src/milestones.js';

const landing = (pos, career, cur, prev = {}) => ({
  firstName: { default: 'Al' }, lastName: { default: 'Star' }, currentTeamAbbrev: 'AAA', position: pos,
  careerTotals: { regularSeason: career },
  seasonTotals: [
    { season: 20262027, leagueAbbrev: 'NHL', gameTypeId: 2, ...cur },
    { season: 20252026, leagueAbbrev: 'NHL', gameTypeId: 2, ...prev },
    { season: 20262027, leagueAbbrev: 'AHL', gameTypeId: 2, goals: 99 }, // other leagues never count
  ],
});

test('slimLanding keeps career, this season and last season', () => {
  const r = slimLanding(landing('C', { goals: 495, assists: 500, points: 995, gamesPlayed: 900 }, { goals: 10, assists: 10, points: 20, gamesPlayed: 30 }, { goals: 40, points: 90, gamesPlayed: 80 }), 20262027);
  assert.equal(r.n, 'Al Star');
  assert.equal(r.c.goals, 495);
  assert.equal(r.s.goals, 10);
  assert.equal(r.v.points, 90);
});

test('close marks use the pace and the games left', () => {
  const r = slimLanding(landing('C', { goals: 495, assists: 500, points: 995, gamesPlayed: 900 }, { goals: 10, assists: 10, points: 20, gamesPlayed: 20 }), 20262027);
  const m = closeMarks('1', r, { teamGames: 20, left: 62 });
  const g = m.find((x) => x.s === 'goals');
  assert.equal(g.m, 500); assert.equal(g.need, 5); assert.equal(g.eta, 10); // 0.5 goals a game
  assert.equal(m.find((x) => x.s === 'points').m, 1000);
  assert.equal(m.find((x) => x.s === 'gamesPlayed'), undefined); // 100 games away: not due this season
});

test('a mark too far for the games left is not listed', () => {
  const r = slimLanding(landing('C', { goals: 410, points: 800, assists: 390, gamesPlayed: 800 }, { goals: 1, assists: 1, points: 2, gamesPlayed: 20 }), 20262027);
  assert.deepEqual(closeMarks('1', r, { teamGames: 20, left: 62 }).filter((x) => x.s === 'goals'), []);
});

test('a player who sits out games gets a longer ETA', () => {
  const r = slimLanding(landing('C', { goals: 98, assists: 1, points: 99, gamesPlayed: 300 }, { goals: 10, assists: 0, points: 10, gamesPlayed: 10 }), 20262027);
  const g = closeMarks('1', r, { teamGames: 20, left: 62 }).find((x) => x.s === 'goals'); // 1 goal a game, plays half of team games
  assert.equal(g.eta, 4);
});

test('goalies track wins, shutouts and games', () => {
  assert.ok(marksFor('wins', 'G').includes(300));
  assert.deepEqual(marksFor('goals', 'G'), []);
  const r = slimLanding(landing('G', { wins: 298, shutouts: 20, gamesPlayed: 500 }, { wins: 10, shutouts: 1, gamesPlayed: 18 }), 20262027);
  const w = closeMarks('2', r, { teamGames: 20, left: 62 }).find((x) => x.s === 'wins');
  assert.equal(w.m, 300); assert.equal(w.need, 2);
});

test('reached marks: crossed this season only', () => {
  const r = slimLanding(landing('C', { goals: 503, assists: 700, points: 1203, gamesPlayed: 900 }, { goals: 8, assists: 5, points: 13, gamesPlayed: 30 }), 20262027);
  const got = reachedMarks(r).map((x) => `${x.stat}${x.m}`);
  assert.deepEqual(got, ['goals500', 'assists700', 'points1200']);
});

test('reachedGame finds the game that crossed the mark', () => {
  const log = { gameLog: [{ gameDate: '2026-12-10', opponentAbbrev: 'BBB', homeRoadFlag: 'H', gameId: 3, goals: 1 }, { gameDate: '2026-12-08', opponentAbbrev: 'CCC', homeRoadFlag: 'R', gameId: 2, goals: 2 }, { gameDate: '2026-12-06', opponentAbbrev: 'DDD', homeRoadFlag: 'H', gameId: 1, goals: 0 }] };
  const h = reachedGame(log, 'goals', 500, 497);
  assert.equal(h.d, '2026-12-10'); assert.equal(h.o, 'BBB'); assert.equal(h.ha, 'H');
  assert.equal(reachedGame(log, 'goals', 499, 497).d, '2026-12-08'); // two goals on Dec 8
});

test('buildMilestones sorts close by ETA and recent by date', () => {
  const players = { 1: slimLanding(landing('C', { goals: 98, assists: 1, points: 99, gamesPlayed: 300 }, { goals: 10, assists: 0, points: 10, gamesPlayed: 20 }), 20262027), 2: slimLanding(landing('C', { goals: 99, assists: 1, points: 100, gamesPlayed: 300 }, { goals: 20, assists: 0, points: 20, gamesPlayed: 20 }), 20262027) };
  const out = buildMilestones({ players, teamGames: { AAA: 20 }, reached: [{ id: '1', d: '2026-12-01', m: 100 }, { id: '2', d: '2026-12-05', m: 100 }], asof: '2026-12-14', season: 20262027 });
  assert.equal(out.close[0].id, '2'); // 1 to go at 1 a game
  assert.deepEqual(out.done.map((x) => x.id), ['2', '1']);
});

import { recordChase, recordLeaders } from '../src/milestones.js';

test('record chase: an active player projected to pass the all-time leader', () => {
  const records = { nhl: {}, fr: { TBL: { 'skater:points': [[1, 'Old Leader', 1000], [2, 'Chaser', 980], [3, 'Third', 900]] } } };
  const players = { 2: slimLanding(landing('C', { points: 980, goals: 1, assists: 1, gamesPlayed: 700 }, { goals: 0, assists: 20, points: 20, gamesPlayed: 20 }), 20262027) };
  players[2].t = 'TBL';
  const rows = recordChase(records, players, { TBL: 20 });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].m, 1001); assert.equal(rows[0].need, 21); assert.equal(rows[0].eta, 21); // 1 point a game, a tie is not the record
  assert.deepEqual(rows[0].rec, { sc: 'TBL', nm: 'Old Leader', v: 1000 });
  // too far for the games left, or on another team: nothing
  assert.deepEqual(recordChase(records, players, { TBL: 70 }), []);
  players[2].t = 'AAA';
  assert.deepEqual(recordChase(records, players, { TBL: 20, AAA: 20 }), []);
});

test('record leaders: took the lead this season, not before', () => {
  const records = { nhl: { 'skater:goals': [[1, 'New Leader', 900], [2, 'Old Leader', 890]] }, fr: {} };
  const mk = (cur) => { const r = slimLanding(landing('L', { goals: 900, assists: 1, points: 1, gamesPlayed: 800 }, { goals: cur, assists: 0, points: cur, gamesPlayed: 30 }), 20262027); return r; };
  assert.equal(recordLeaders(records, { 1: mk(15) }).length, 1); // started the season at 885, below 890
  assert.equal(recordLeaders(records, { 1: mk(5) }).length, 0); // already ahead before the season
  assert.equal(recordLeaders({ nhl: { 'skater:goals': [[1, 'A', 900], [2, 'B', 900]] }, fr: {} }, { 1: mk(15) }).length, 0); // a tie is not a lead
  assert.equal(recordLeaders(records, { 1: mk(15) })[0].passed.v, 890);
});

test('reachedGame counts only games for one team when asked', () => {
  const log = { gameLog: [{ gameDate: '2026-12-10', teamAbbrev: 'AAA', goals: 1, gameId: 3, opponentAbbrev: 'X', homeRoadFlag: 'H' }, { gameDate: '2026-12-08', teamAbbrev: 'BBB', goals: 5, gameId: 2, opponentAbbrev: 'Y', homeRoadFlag: 'R' }] };
  assert.equal(reachedGame(log, 'goals', 11, 10, 'AAA').d, '2026-12-10');
  assert.equal(reachedGame(log, 'goals', 11, 10, null).d, '2026-12-08');
});

import { leadGame } from '../src/milestones.js';
test('leadGame: the game he passed a rival who kept adding', () => {
  const g = (d, goals, o = {}) => ({ gameDate: d, goals, teamAbbrev: 'AAA', gameId: d, opponentAbbrev: 'X', homeRoadFlag: 'H', ...o });
  const mine = { gameLog: [g('2026-12-05', 1), g('2026-12-03', 1), g('2026-12-01', 0)] }; // newest first
  const his = { gameLog: [g('2026-12-04', 1), g('2026-12-02', 1)] };
  // me: 98 -> 98 (12-01) -> 99 (12-03) -> 100 (12-05); him: 98 -> 99 (12-02) -> 100 (12-04): level on 12-03 and 12-05, never ahead
  assert.equal(leadGame(mine, 'goals', 98, 'AAA', { log: his, start: 98, team: 'AAA' }), null);
  const slow = { gameLog: [g('2026-12-02', 1)] }; // he stops at 99
  assert.equal(leadGame(mine, 'goals', 98, 'AAA', { log: slow, start: 98, team: 'AAA' }).d, '2026-12-05');
  // against a fixed total of 99 he leads on 12-05 with 100
  assert.equal(leadGame(mine, 'goals', 98, 'AAA', { v: 99 }).d, '2026-12-05');
  assert.equal(leadGame(mine, 'goals', 98, 'AAA', { v: 100 }), null);
  assert.equal(leadGame(mine, 'goals', 98, 'AAA', { v: 97 }), null); // he led before the season started
});

import { recentDone } from '../src/milestones.js';
test('recentDone keeps records longer than other marks', () => {
  const done = [{ d: '2026-12-20' }, { d: '2026-11-20' }, { d: '2026-11-20', rec: { sc: 'NHL' } }, { d: '2026-09-01', rec: { sc: 'NHL' } }];
  assert.equal(recentDone(done, '2026-12-24').length, 2);
});

test('games played marks: 500, 1000 and every 100 after 1000', () => {
  assert.deepEqual(marksFor('gamesPlayed', 'C').slice(0, 4), [500, 1000, 1100, 1200]);
  assert.deepEqual(marksFor('gamesPlayed', 'G').slice(0, 3), [500, 1000, 1100]);
  assert.ok(!marksFor('gamesPlayed', 'C').includes(600));
});

test('active teammates trading a lead wait for the end of the season; active players on other teams do not', () => {
  const mk = (t, cur) => { const r = slimLanding(landing('C', { points: 0, goals: 0, assists: 0, gamesPlayed: 800 }, { goals: 0, assists: 0, points: cur, gamesPlayed: 30 }), 20262027); r.t = t; r.ts = r.s; return r; };
  const records = { nhl: {}, fr: { VGK: { 'skater:points': [[1, 'Stone', 427], [2, 'Karlsson', 423]] }, TBL: { 'skater:points': [[3, 'Kucherov', 1163], [4, 'Stamkos', 1137]] } } };
  // both on VGK: held
  const vgk = { 1: Object.assign(mk('VGK', 20), { c: { points: 427 } }), 2: Object.assign(mk('VGK', 20), { c: { points: 423 } }) };
  assert.equal(recordLeaders({ nhl: {}, fr: { VGK: records.fr.VGK } }, vgk).length, 0);
  assert.equal(recordLeaders({ nhl: {}, fr: { VGK: records.fr.VGK } }, vgk, { seasonOver: true }).length, 1);
  // Stamkos now plays for another team: his TBL total is frozen, so Kucherov's record counts
  const tbl = { 3: Object.assign(mk('TBL', 40), { c: { points: 1163 } }), 4: Object.assign(mk('NSH', 40), { c: { points: 1296 } }) };
  assert.equal(recordLeaders({ nhl: {}, fr: { TBL: records.fr.TBL } }, tbl).length, 1);
  // build: a stored record row whose rival is still live is hidden until the season is over
  const row = { id: '1', d: '2026-11-01', m: 424, rec: { sc: 'VGK', nm: 'Karlsson', v: 423, pid: '2' } };
  const run = (teamGames) => buildMilestones({ players: vgk, teamGames, reached: [row], asof: '2026-12-14', season: 20262027 }).done.length;
  assert.equal(run({ VGK: 40 }), 0);
  assert.equal(run({ VGK: 82 }), 1);
});
