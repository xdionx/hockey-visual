import { test } from 'node:test';
import assert from 'node:assert/strict';
import { penaltyOutcomes, timelineRows, periodName } from '../public/game/d4-timeline.js';

const pen = (period, time, team, player, infraction, extra = {}) => ({ period, time, team, player, infraction, kind: 'minor', minutes: 2, ...extra });
const goal = (period, time, team, away, home, tags = []) => ({ period, time, team, tags, score: { away, home }, scorer: { name: 'X', fullName: 'X' }, assists: [] });
const game = (penalties, scoring, state = 'final') => ({ away: { abbrev: 'VAN' }, home: { abbrev: 'PHI' }, status: { state }, penalties, scoring, shots: [] });

const outcome = (g) => penaltyOutcomes(g).penalties.map((p) => p.outcome);

test('a minor scored on is a PPG and its power play ends at the goal', () => {
  const g = game([pen('1', '3:09', 'VAN', 'A', 'Hooking')], [goal('1', '4:55', 'PHI', 0, 1, ['PPG'])]);
  const r = penaltyOutcomes(g);
  assert.equal(r.penalties[0].outcome, 'ppg');
  assert.equal(r.penalties[0].goal.time, '4:55');
  assert.deepEqual(r.windows, [{ side: 'home', a: 189, b: 295 }]);
});

test('no goal means killed; an even-strength goal during it does not count', () => {
  assert.deepEqual(outcome(game([pen('1', '9:02', 'PHI', 'B', 'Interference')], [goal('1', '10:00', 'VAN', 1, 0)])), ['killed']);
});

test('coincidental minors offset, the extra one is a power play', () => {
  const g = game([
    pen('3', '5:49', 'VAN', 'O', 'Roughing'), pen('3', '5:49', 'PHI', 'N', 'Roughing'), pen('3', '5:49', 'VAN', 'O', 'Boarding'),
  ], [goal('3', '6:02', 'PHI', 2, 4, ['PPG'])]);
  assert.deepEqual(outcome(g), ['offset', 'offset', 'ppg']);
});

test('shorthanded goal by the penalized team', () => {
  const g = game([pen('1', '12:31', 'VAN', 'S', 'Holding')], [goal('1', '12:47', 'VAN', 2, 0, ['SHG'])]);
  assert.deepEqual(outcome(g), ['shg']);
});

test('fights and misconducts give no power play', () => {
  const g = game([
    pen('2', '12:02', 'VAN', 'F', 'Fighting', { kind: 'fight', minutes: 5 }), pen('2', '12:02', 'PHI', 'G', 'Fighting', { kind: 'fight', minutes: 5 }),
    pen('3', '19:21', 'PHI', 'M', 'Misconduct', { kind: 'misconduct', minutes: 10 }),
  ], []);
  assert.deepEqual(outcome(g), [null, null, null]);
  assert.deepEqual(penaltyOutcomes(g).windows, []);
});

test('a penalty still running in a live game is active', () => {
  const g = game([pen('2', '10:00', 'PHI', 'B', 'Tripping')], [], 'live');
  g.shots = [{ elapsed: 1850 }];
  assert.deepEqual(outcome(g), ['active']);
});

test('one power-play goal ends only one of two overlapping minors', () => {
  const g = game([pen('1', '5:00', 'VAN', 'A', 'Hooking'), pen('1', '5:30', 'VAN', 'B', 'Tripping')], [goal('1', '6:00', 'PHI', 0, 1, ['PPG'])]);
  assert.deepEqual(outcome(g), ['ppg', 'killed']);
});

test('rows: time order by period, same-moment penalties share a row, power play marked', () => {
  const g = game([pen('1', '3:09', 'VAN', 'A', 'Hooking'), pen('2', '1:00', 'VAN', 'C', 'Slashing'), pen('2', '1:00', 'PHI', 'D', 'Slashing')],
    [goal('1', '4:55', 'PHI', 0, 1, ['PPG']), goal('1', '1:00', 'VAN', 1, 0), goal('SO', '0:00', 'PHI', 1, 2)]);
  const { periods } = timelineRows(g);
  assert.deepEqual(periods.map((p) => p.period), ['1', '2', 'SO']);
  assert.deepEqual(periods[0].rows.map((r) => `${r.type} ${r.time} ${r.pp}`), ['goal 1:00 null', 'pen 3:09 null', 'goal 4:55 home']);
  assert.equal(periods[1].rows.length, 1);
  assert.equal(periods[1].rows[0].pens.length, 2);
  assert.equal(periods[2].rows[0].time, 'SO');
});

test('period names', () => {
  assert.equal(periodName('1'), '1st period');
  assert.equal(periodName('3'), '3rd period');
  assert.equal(periodName('OT'), 'Overtime');
  assert.equal(periodName('2OT'), 'Overtime 2');
  assert.equal(periodName('SO'), 'Shootout');
});
