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
