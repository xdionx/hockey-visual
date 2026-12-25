import test from 'node:test';
import assert from 'node:assert/strict';
import { gameInfo, candidates, priorTotals, pointsBefore, firstMarks } from '../src/firsts.js';

const goal = (id, n, assists = [], period = '1') => ({ period, scorer: { id, goalsToDate: n }, assists: assists.map(([a, x]) => ({ id: a, assistsToDate: x })) });
const info = { season: 20262027, type: 2 };
const row = (season, goals, points) => ({ season, goals, points });

test('gameInfo skips preseason', () => {
  assert.deepEqual(gameInfo(2026020512), info);
  assert.equal(gameInfo(2026010012), null);
});

test('prior totals count earlier seasons and playoffs, not this season', () => {
  const p = { nhl: [row(20242025, 0, 2), row(20262027, 3, 3)], playoffs: [row(20252026, 1, 1)], other: [] };
  assert.deepEqual(priorTotals(p, info), { goals: 1, points: 3 });
  assert.deepEqual(priorTotals(p, { ...info, type: 3 }), { goals: 4, points: 6 });
  assert.equal(priorTotals({ nhl: [], playoffs: [], other: [] }, info), null);
  assert.equal(priorTotals({ goalie: true, other: [{}] }, info), null);
});

test('points before the game date', () => {
  assert.equal(pointsBefore({ games: [{ date: '2026-12-20', p: 1 }, { date: '2026-12-23', p: 2 }] }, '2026-12-23'), 1);
  assert.equal(pointsBefore(null, '2026-12-23'), null);
});

test('marks the first goal and first point, once', () => {
  const goals = [goal(9, 5, [[1, 1]]), goal(1, 1, [[2, 1]]), goal(1, 2, [[3, 1]])];
  const clean = { goals: 0, points: 0, season: 0 };
  const marks = firstMarks(goals, new Map([[1, clean], [2, clean], [3, { goals: 4, points: 9, season: null }]]));
  assert.deepEqual([...marks], [['0:1', 'point'], ['1:1', 'goal'], ['1:2', 'point']]);
  assert.deepEqual(candidates(goals).sort(), [1, 2, 3]);
});

test('goal and point together; unknown history or shootout marks nothing', () => {
  assert.deepEqual([...firstMarks([goal(1, 1)], new Map([[1, { goals: 0, points: 0, season: 0 }]]))], [['0:1', 'both']]);
  assert.equal(firstMarks([goal(1, 1)], new Map()).size, 0);
  assert.equal(firstMarks([goal(1, 1, [], 'SO')], new Map([[1, { goals: 0, points: 0, season: 0 }]])).size, 0);
  // Earlier assist this season: first goal, not first point.
  assert.deepEqual([...firstMarks([goal(1, 1)], new Map([[1, { goals: 0, points: 0, season: 1 }]]))], [['0:1', 'goal']]);
});
