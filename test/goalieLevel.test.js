import test from 'node:test';
import assert from 'node:assert/strict';
import { goalieLevel, levelFrom, seasonAge, shotGoalRate } from '../src/goalieLevel.js';

const G = (t, gs, sa, sv) => ({ n: 'G', t, p: 'G', gs, gp: gs, sa, sg: Math.round(sa * (1 - sv)) });
// 40 team games each for AAA and BBB; the big "rest" goalie keeps the NHL AVG at .900.
const file = (season, players, games = 40) => ({ season, complete: true, g: Array.from({ length: games }, (_, i) => [i + 1, 'AAA', 'BBB']), players: { 99: G('BBB', 40, 100000, 0.9), 50: { n: 'S', p: 'C', sa: 5, t: 'AAA' }, ...players } });
const past = (sv, gs = 30) => [20252026, 20242025, 20232024].map((s) => file(s, { 1: G('AAA', gs, 1000, sv), 2: G('AAA', 10, 1000, 0.9) }));

test('level is above average for a goalie who always is, but pulled toward the NHL AVG', () => {
  const l = goalieLevel({ id: 1, file: file(20262027, { 1: G('AAA', 30, 1000, 0.92), 2: G('AAA', 10, 300, 0.9) }), past: past(0.92) });
  assert.ok(l.level > 0.909 && l.level < 0.913, String(l.level));
  assert.deepEqual([l.rank.rank, l.tier, l.status], [1, 'top', 'level']);
  assert.ok(l.outlook > l.level && l.outlook < 0.92);
  assert.deepEqual(l.seasons.map((s) => s.season), [20232024, 20242025, 20252026]);
});

test('recent seasons count more', () => {
  const r = (rel) => ({ rel, sa: 1000 });
  assert.ok(levelFrom([r(0.02), r(0), r(0)]) > levelFrom([r(0), r(0), r(0.02)]));
  assert.equal(levelFrom([r(0.02), null, null]), null); // under 1,500 shots
});

test('hot and cold only when he is outside the range for his shots', () => {
  const at = (sa, sv) => goalieLevel({ id: 1, file: file(20262027, { 1: G('AAA', 20, sa, sv) }), past: past(0.9) }).status;
  assert.equal(at(800, 0.93), 'hot');
  assert.equal(at(800, 0.86), 'cold');
  assert.equal(at(800, 0.905), 'level');
  assert.equal(at(200, 0.92), 'level'); // same kind of gap on few shots is noise
  assert.equal(at(100, 0.8), null);
});

test('no level with too little history, but the shot count is there', () => {
  const l = goalieLevel({ id: 7, file: file(20262027, { 7: G('AAA', 20, 600, 0.91) }), past: [file(20252026, { 7: G('AAA', 15, 448, 0.9) }), null, null] });
  assert.deepEqual([l.level, l.outlook, l.shots3], [null, null, 448]);
  assert.equal(goalieLevel({ id: 8, file: file(20262027, {}), past: [] }), null);
});

test('workload flag needs age 33+, a real drop and enough team games', () => {
  const run = (birthDate, gs, games = 40) => goalieLevel({ id: 1, birthDate, file: file(20262027, { 1: G('AAA', gs, 500, 0.9) }, games), past: past(0.9) }).flag;
  assert.deepEqual(run('1990-05-01', 12), { was: 0.75, now: 0.3 });
  assert.equal(run('1999-05-01', 12), null);
  assert.equal(run('1990-05-01', 28), null);
  assert.equal(run('1990-05-01', 3, 10), null);
  const backup = goalieLevel({ id: 1, birthDate: '1990-05-01', file: file(20262027, { 1: G('AAA', 2, 60, 0.9) }), past: past(0.9, 12) });
  assert.deepEqual([backup.flag, backup.rank], [null, null]); // a backup has no job to lose; too few starts to rank
});

test('age is on February 1 and the NHL rate skips skaters', () => {
  assert.equal(seasonAge('1993-07-11', 20262027), 33);
  assert.equal(seasonAge('1994-02-01', 20262027), 33);
  assert.equal(seasonAge('1994-02-02', 20262027), 32);
  assert.ok(Math.abs(shotGoalRate(file(20262027, {})) - 0.1) < 1e-9);
});
