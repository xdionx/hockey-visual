import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSteals, nightSteals } from '../src/goalieSteal.js';

const goalie = (more) => ({ id: 1, decision: 'W', shotsAgainst: 30, savePctAboveExpected: 0.07, ...more });
const game = ({ g = goalie(), share = [49, 51], time = [500, 600], state = 'final' } = {}) => ({
  id: 1, status: { state }, away: { abbrev: 'AAA' }, home: { abbrev: 'HHH' },
  momentum: { totalsNoGoals: { away: share[0], home: share[1] }, periods: [{ control: { away: time[0], home: time[1] } }] },
  players: { away: { goalies: [g] }, home: { goalies: [] } },
});

test('a winning goalie whose team was second best in momentum and control', () => {
  const [s] = gameSteals(game());
  assert.equal(s.team, 'AAA');
  assert.equal(s.momentumShare, 0.49);
});

test('every part of the rule is required', () => {
  for (const off of [{ g: goalie({ decision: 'L' }) }, { g: goalie({ shotsAgainst: 29 }) }, { g: goalie({ savePctAboveExpected: 0.069 }) },
    { share: [51, 49] }, { time: [600, 500] }, { state: 'live' }]) assert.deepEqual(gameSteals(game(off)), []);
  assert.deepEqual(gameSteals({ ...game(), momentum: null }), []);
});

test('a night is ordered by save % above expected', () => {
  const list = nightSteals([game(), game({ g: goalie({ id: 2, savePctAboveExpected: 0.1 }) })]);
  assert.deepEqual(list.map((g) => g.id), [2, 1]);
});
