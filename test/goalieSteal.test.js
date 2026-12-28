import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSteals, nightSteals } from '../src/goalieSteal.js';

const game = (id, away, home, awayG, homeG, state = 'final') => ({
  id, status: { state }, away: { abbrev: 'AAA' }, home: { abbrev: 'HHH' },
  linescore: { totals: { away, home } }, players: { away: { goalies: [awayG] }, home: { goalies: [homeG] } },
});

test('only finished games with GSAx of +2 or better', () => {
  assert.deepEqual(gameSteals(game(1, 2, 1, { gsax: 1.99, decision: 'W' }, { gsax: null })), []);
  assert.deepEqual(gameSteals(game(1, 2, 1, { gsax: 3, decision: 'W' }, { gsax: 0 }, 'live')), []);
  assert.equal(gameSteals(game(1, 2, 1, { gsax: 2, decision: 'W' }, { gsax: 0 }))[0].label, 'Stole it');
});

test('a loss reads Stood tall and sorts after winners', () => {
  const list = nightSteals([game(1, 1, 4, { id: 1, gsax: 3.5, decision: 'L' }, {}), game(2, 3, 1, { id: 2, gsax: 2.2, decision: 'W' }, {})]);
  assert.deepEqual(list.map((g) => [g.id, g.label]), [[2, 'Stole it'], [1, 'Stood tall']]);
});
