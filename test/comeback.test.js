import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comeback, nightComebacks } from '../src/comeback.js';

const game = (id, goals, totals, extra = {}) => ({
  id,
  status: { state: 'final' },
  away: { abbrev: 'AAA' },
  home: { abbrev: 'HHH' },
  linescore: { totals, shootout: null },
  scoring: goals.map(([team, period, time]) => ({ team, period, time, scorer: { name: `${team} ${time}` } })),
  ...extra,
});
const A = 'AAA';
const H = 'HHH';

test('winner trailing by two is a comeback, with the deciding goal', () => {
  const c = comeback(game(1, [[A, '1', '1:00'], [A, '1', '2:00'], [H, '2', '1:00'], [H, '3', '1:00'], [H, 'OT', '0:30']], { away: 2, home: 3 }));
  assert.equal(c.team, H);
  assert.equal(c.head, 'Down 0–2, won 3–2 in OT');
  assert.equal(c.short, 'Fell behind by 2 at 2:00 of the 1st');
  assert.equal(c.winner, 'HHH 0:30 won it, OT 0:30');
});

test('a one-goal deficit or an unfinished game is not', () => {
  const g = game(2, [[A, '1', '1:00'], [H, '2', '1:00'], [H, '3', '1:00']], { away: 1, home: 2 });
  assert.equal(comeback(g), null);
  assert.equal(comeback({ ...g, status: { state: 'live' } }), null);
});

test('shootout wins name no scorer', () => {
  const c = comeback(game(3, [[A, '1', '1:00'], [A, '1', '2:00'], [H, '2', '1:00'], [H, '3', '1:00'], [H, 'SO', '0:00']], { away: 2, home: 3 }));
  assert.equal(c.head, 'Down 0–2, won 3–2 in a shootout');
  assert.equal(c.winner, '');
});

test('night order: biggest deficit, then reached latest', () => {
  const two = (id, period) => game(id, [[A, period, '1:00'], [A, period, '2:00'], [H, '3', '3:00'], [H, '3', '4:00'], [H, '3', '5:00']], { away: 2, home: 3 });
  const three = game(6, [[A, '1', '1:00'], [A, '1', '2:00'], [A, '1', '3:00'], [H, '2', '1:00'], [H, '2', '2:00'], [H, '3', '1:00'], [H, '3', '2:00']], { away: 3, home: 4 });
  assert.deepEqual(nightComebacks([two(4, '1'), two(5, '2'), three]).map((c) => c.gameId), [6, 5, 4]);
});
