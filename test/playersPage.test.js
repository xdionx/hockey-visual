import test from 'node:test';
import assert from 'node:assert/strict';
import { seasonLists, recentLists, buildPlayersIndex, searchPlayers } from '../src/playersPage.js';

const sk = (n, t, p, gp, rt, o = {}) => ({ n, t, p, gp, rt: rt * gp, rn: gp, g: 5, a1: 3, a2: 2, sog: 20, ...o });
const total = {
  games: 40,
  players: {
    1: sk('Star One', 'AAA', 'C', 30, 9.5),
    2: sk('Star Two', 'BBB', 'L', 30, 9.0),
    3: sk('Few Games', 'AAA', 'C', 3, 10),
    4: sk('Def One', 'AAA', 'D', 30, 8.8),
    5: sk('Rookie Wing', 'BBB', 'R', 30, 8.0),
  },
};
total.players[6] = { n: 'Goalie One', t: 'AAA', p: 'G', gp: 25, gs: 24, rt: 8.5 * 25, rn: 25, xga: 70, ga: 60, sa: 700, sg: 60, toi: 36000 };

test('season lists rank by average rating and respect minimum games', () => {
  const l = seasonLists(total);
  assert.deepEqual(l.F.map((r) => r.name), ['Star One', 'Star Two', 'Rookie Wing']); // 3 GP player is below the minimum
  assert.equal(l.D.length, 1);
  assert.equal(l.G[0].name, 'Goalie One');
  assert.equal(l.G[0].gaa.toFixed(2), '6.00'); // 60 GA in 600 minutes, per 60
  assert.equal(l.G[0].sv.toFixed(3), '0.914');
  assert.equal(l.G[0].svx.toFixed(2), '1.43'); // 0.9143 vs 0.9000 expected, in points
});

test('team and rookie filters', () => {
  assert.deepEqual(seasonLists(total, { team: 'BBB' }).F.map((r) => r.name), ['Star Two', 'Rookie Wing']);
  assert.deepEqual(seasonLists(total, { rookies: new Set(['5']), rookiesOnly: true }).F.map((r) => r.name), ['Rookie Wing']);
});

test('recent lists use each team\'s last games and show games played', () => {
  const line = (id, rating) => ({ id, pos: 'C', rating });
  const games = (team, n) => Array.from({ length: 8 }, (_, i) => ({ n: n + i, l: [line(team === 'AAA' ? 1 : 2, i < 2 ? 9 : 5)] }));
  const recent = { season: 20262027, names: { 1: 'Cold Now', 2: 'Hot Now' }, teams: { AAA: games('AAA', 1), BBB: games('BBB', 1) } };
  recent.teams.BBB.forEach((g) => { g.l[0].rating = 8; });
  const l = recentLists(recent);
  assert.equal(l.F[0].name, 'Hot Now');
  assert.ok(l.F.every((r) => r.gp <= 6));
});

test('players index and search', () => {
  const idx = buildPlayersIndex({ 20092010: { 7: { n: 'Old Timer', t: 'XXX', p: 'C', gp: 80 } }, 20102011: { 7: { n: 'Old Timer', t: 'YYY', p: 'C', gp: 70 } } });
  assert.deepEqual(idx, [['7', 'Old Timer', 'F', 'YYY', 2009, 2011, 150]]);
  const current = { 1: { n: 'Zdeno Chára', t: 'AAA', p: 'D', gp: 10 } };
  assert.equal(searchPlayers('chara', { current, past: idx }).active.length, 1); // accents ignored
  assert.equal(searchPlayers('old', { current, past: idx }).past.length, 0); // active only by default
  assert.equal(searchPlayers('old tim', { current, past: idx, activeOnly: false }).past[0].team, 'YYY');
  assert.equal(searchPlayers('o', { current, past: idx, activeOnly: false }).active.length, 0); // too short
});

test('recent goalies show the average of their game ratings, not the season-line scale', () => {
  const g = (rating) => ({ id: 9, pos: 'G', rating, xga: 4, ga: 0, sa: 30, sg: 0, st: 1, toi: 3600 });
  const recent = { season: 20262027, names: { 9: 'Hot Goalie' }, teams: { AAA: [1, 2, 3, 4].map((n) => ({ n, l: [g(9.9)] })) } };
  recent.teams.AAA[0].l[0].rating = 5.9;
  const l = recentLists(recent);
  assert.equal(l.G[0].gp, 4);
  assert.equal(l.G[0].rtg.toFixed(2), '8.90'); // (5.9 + 3 x 9.9) / 4; the season-line scale would give 15.3
});
