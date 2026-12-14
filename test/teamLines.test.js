import test from 'node:test';
import assert from 'node:assert/strict';
import { teamLines, lineShares, rankOf, MIN_SECONDS } from '../src/teamLines.js';
import { stintData } from '../src/stints.js';

// Home: forwards 1,2,3 / 4,5,6, D 11,12 / 13,14. Away: forwards 21,22,23, D 31,32 (always the same five).
const pos = { 1: 'F', 2: 'F', 3: 'F', 4: 'F', 5: 'F', 6: 'F', 11: 'D', 12: 'D', 13: 'D', 14: 'D', 21: 'F', 22: 'F', 23: 'F', 31: 'D', 32: 'D' };
const A = [21, 22, 23, 31, 32];
const game = (id, home = 'HOM') => ({
  id, date: `2026-10-${String(id).padStart(2, '0')}`, home, away: 'AWY', hg: 3, ag: 1, pos,
  rows: [[MIN_SECONDS / 2, [1, 2, 3, 11, 12], A, 10, 5], [600, [4, 5, 6, 13, 14], A, 2, 4], [30, [1, 2, 4, 11, 12], A, 0, 0]],
  goals: [[[1, 2, 3, 11, 12], A, 1], [[4, 5, 6, 13, 14], A, 0]],
});
const players = { 1: { n: 'One', p: 'C' }, 2: { n: 'Two', p: 'L' }, 3: { n: 'Three', p: 'R' }, 11: { n: 'Eleven', p: 'D' }, 12: { n: 'Twelve', p: 'D' } };

test('teamLines adds minutes, attempts and goals per trio and pair', () => {
  const L = teamLines([game(1), game(2)], players);
  const t = L.teams.HOM;
  assert.equal(L.games, 2);
  assert.equal(t.sec, 2 * (MIN_SECONDS / 2 + 630));
  assert.deepEqual([t.cf, t.ca, t.gf, t.ga], [24, 18, 2, 2]);
  // Only the units with 60+ minutes together are listed.
  assert.equal(t.trios.length, 1);
  assert.deepEqual(t.trios[0], { ids: [1, 2, 3], sec: MIN_SECONDS, cf: 20, ca: 10, gf: 2, ga: 0, gp: 2 });
  assert.deepEqual(t.pairs[0].ids, [11, 12]);
  assert.equal(t.pairs[0].sec, MIN_SECONDS + 60);
  assert.deepEqual(L.names[1], ['One', 'C']);
  // The away side sees the same goals the other way round.
  assert.deepEqual([L.teams.AWY.gf, L.teams.AWY.ga], [2, 2]);
});

test('teamLines last 10 keeps listed units only, newest last, with the score from that team', () => {
  const L = teamLines(Array.from({ length: 12 }, (_, i) => game(i + 1)), players);
  const last = L.teams.HOM.last;
  assert.equal(last.length, 10);
  assert.equal(last.at(-1).id, 12);
  assert.deepEqual(Object.keys(last[0].u).sort(), ['1-2-3', '11-12', '13-14', '4-5-6']); // 1-2-4 (30 s a game) never reaches 60 min
  assert.equal(last[0].u['1-2-3'], MIN_SECONDS / 2);
  const away = L.teams.AWY.last.at(-1);
  assert.deepEqual([away.opp, away.home, away.gf, away.ga], ['HOM', false, 1, 3]);
});

test('lineShares and rankOf', () => {
  const s = lineShares({ sec: 1000, trios: [{ sec: 200 }, { sec: 100 }, { sec: 100 }, { sec: 50 }, { sec: 50 }], pairs: [{ sec: 300 }] });
  assert.deepEqual(s, { top: 0.2, top4: 0.45, pair: 0.3 });
  assert.deepEqual(rankOf(0.2, [0.1, 0.2, 0.3]), { r: 2, t: false });
  assert.deepEqual(rankOf(0.2, [0.2, 0.2, 0.3]), { r: 2, t: true });
});

test('stintData lists 5v5 goals with the skaters on the ice', () => {
  const roster = [...[1, 2, 3, 11, 12, 4].map((id) => ({ playerId: id, teamId: 10, positionCode: id > 10 ? 'D' : 'C' })),
    ...A.map((id) => ({ playerId: id, teamId: 20, positionCode: id > 30 ? 'D' : 'C' }))];
  const pbp = { homeTeam: { id: 10 }, awayTeam: { id: 20 }, rosterSpots: roster, plays: [
    { periodDescriptor: { number: 1 }, typeDescKey: 'goal', timeInPeriod: '01:00', details: { eventOwnerTeamId: 10, xCoord: 80 } },
    { periodDescriptor: { number: 1 }, typeDescKey: 'goal', timeInPeriod: '01:30', details: { eventOwnerTeamId: 20, xCoord: -80 } },
  ] };
  const shift = (playerId, teamId, s, e) => ({ playerId, teamId, period: 1, startTime: s, endTime: e, typeCode: 517 });
  // Player 3 goes off on the first goal (counts) and 4 comes on at that second (doesn't), so the second goal has 4, not 3.
  const data = [...[1, 2, 11, 12].map((id) => shift(id, 10, '00:00', '02:00')), shift(3, 10, '00:00', '01:00'), shift(4, 10, '01:00', '02:00'),
    ...A.map((id) => shift(id, 20, '00:00', '02:00'))];
  const { goals } = stintData(pbp, { data });
  assert.deepEqual(goals, [[[1, 2, 3, 11, 12], A, 1], [[1, 2, 4, 11, 12], A, 0]]);
});
