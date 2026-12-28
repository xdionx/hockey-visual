import test from 'node:test';
import assert from 'node:assert/strict';
import { activeStreaks, fullStreak, tailStreak } from '../src/streaks.js';

const line = (id, g, a = 0, pos = 'C') => ({ id, pos, g, a1: a, a2: 0 });
const games = (rows) => rows.map((l, i) => ({ n: i + 1, l }));
const player = (n, gp = 6) => ({ n, t: 'AAA', p: 'C', gp });

test('a run ends at the first blank game', () => {
  assert.deepEqual(tailStreak([line(1, 2), line(1, 0), line(1, 1, 1), line(1, 0, 2)], 'points'), { len: 2, g: 1, a: 3 });
  assert.equal(tailStreak([line(1, 1), line(1, 0, 1)], 'goals').len, 0);
});

test('point and goal streaks, minimums, missed games and players who are out', () => {
  const total = { players: { 1: player('Hot'), 2: player('Out'), 3: player('Short') } };
  const recent = { teams: { AAA: games([
    [line(1, 1), line(2, 1), line(3, 0)],
    [line(1, 1), line(2, 1), line(3, 0)],
    [line(2, 1), line(3, 1)],
    [line(1, 1), line(2, 1), line(3, 1)],
    [line(1, 0, 1), line(2, 1), line(3, 1)],
    [line(1, 1), line(3, 1)], [line(1, 0, 1)], [line(1, 0, 1)], [line(1, 0, 1)], [line(1, 0, 1)],
  ]) } };
  total.players[1].gp = 9;
  const s = activeStreaks(total, recent);
  assert.deepEqual(s.points.map((r) => [r.name, r.len, r.more]), [['Hot', 9, false]]); // Out sat 5 games; Short's run is 4, under the point minimum
  assert.deepEqual(s.goals.map((r) => [r.name, r.len]), [['Short', 4]]); // sat 4 games, still shown
});

test('a run that fills the window is recounted from the game log', () => {
  const total = { players: { 1: player('Long', 14) } };
  const recent = { teams: { AAA: games(Array.from({ length: 10 }, () => [line(1, 1)])) } };
  const [row] = activeStreaks(total, recent).points;
  assert.equal(row.more, true);
  const log = { games: Array.from({ length: 14 }, (_, i) => ({ n: i + 1, line: line(1, i < 2 ? 0 : 1) })) };
  assert.deepEqual([fullStreak(row, log, 'points').len, fullStreak(row, log, 'points').more], [12, false]);
  assert.equal(fullStreak(row, null, 'points').more, true);
});
