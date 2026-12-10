import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { powerPlaySeconds, ppTimeFromPbp, ppTimeFromSummary, withPpTime, mmss, periodStart } from '../src/ppTime.js';
import { penaltyKind } from '../src/penalties.js';
import { normalizeGameDetail } from '../src/gameDetail.js';

const load = (k) => JSON.parse(readFileSync(new URL(`./fixtures/game-2026020312/${k}.json`, import.meta.url)));
const pen = (t, side, kind = 'minor', minutes = 2, player = null) => ({ t, side, type: 'penalty', kind, minutes, player });
const goal = (t, side) => ({ t, side, type: 'goal' });

test('a minor is a 2:00 power play, ended early by a power play goal', () => {
  assert.deepEqual(powerPlaySeconds([pen(100, 'home')], 3600), { away: 120, home: 0 });
  assert.deepEqual(powerPlaySeconds([pen(100, 'home'), goal(145, 'away')], 3600), { away: 45, home: 0 });
});

test('a shorthanded goal or an even strength goal ends nothing', () => {
  assert.deepEqual(powerPlaySeconds([pen(100, 'home'), goal(130, 'home')], 3600), { away: 120, home: 0 });
});

test('a major is served in full despite goals', () => {
  assert.deepEqual(powerPlaySeconds([pen(0, 'away', 'major', 5), goal(10, 'home'), goal(20, 'home')], 3600), { away: 0, home: 300 });
});

test('a double minor: a goal ends only the current half', () => {
  assert.deepEqual(powerPlaySeconds([pen(0, 'away', 'minor', 4)], 3600), { away: 0, home: 240 });
  // Goal 30 s in: the first half ends, a fresh 2:00 starts.
  assert.deepEqual(powerPlaySeconds([pen(0, 'away', 'minor', 4), goal(30, 'home')], 3600), { away: 0, home: 150 });
  // Goal in the second half ends it.
  assert.deepEqual(powerPlaySeconds([pen(0, 'away', 'minor', 4), goal(150, 'home')], 3600), { away: 0, home: 150 });
});

test('two minors to the same player at once are served back to back', () => {
  assert.deepEqual(powerPlaySeconds([pen(0, 'away', 'minor', 2, 7), pen(0, 'away', 'minor', 2, 7)], 3600), { away: 0, home: 240 });
  // Two players: a 5-on-3 for 2:00.
  assert.deepEqual(powerPlaySeconds([pen(0, 'away', 'minor', 2, 7), pen(0, 'away', 'minor', 2, 8)], 3600), { away: 0, home: 120 });
});

test('coincidental penalties cancel, the rest is a power play', () => {
  assert.deepEqual(powerPlaySeconds([pen(0, 'away'), pen(0, 'home')], 3600), { away: 0, home: 0 });
  assert.deepEqual(powerPlaySeconds([pen(0, 'away', 'fight', 5), pen(0, 'home', 'fight', 5)], 3600), { away: 0, home: 0 });
  // Double minor against a minor leaves 2:00.
  assert.deepEqual(powerPlaySeconds([pen(0, 'away', 'minor', 4), pen(0, 'home')], 3600), { away: 0, home: 120 });
  // Minor against a major: both served, 4 on 4 for 2:00 then a 3:00 power play.
  assert.deepEqual(powerPlaySeconds([pen(0, 'away', 'major', 5), pen(0, 'home')], 3600), { away: 0, home: 180 });
});

test('overlapping penalties: 5 on 3, and a third penalty waits for a spot', () => {
  // 0-60 5v4, 60-120 5v3, 120-180 5v4.
  assert.deepEqual(powerPlaySeconds([pen(0, 'away', 'minor', 2, 1), pen(60, 'away', 'minor', 2, 2)], 3600), { away: 0, home: 180 });
  // Third penalty at 30 starts when the first ends at 120 and runs to 240.
  assert.deepEqual(powerPlaySeconds([pen(0, 'away', 'minor', 2, 1), pen(10, 'away', 'minor', 2, 2), pen(30, 'away', 'minor', 2, 3)], 3600), { away: 0, home: 240 });
  // Each team down one: no power play while both run.
  assert.deepEqual(powerPlaySeconds([pen(0, 'away'), pen(60, 'home')], 3600), { away: 60, home: 60 });
});

test('misconducts and penalty shots take no time; penalties stop at the end or the live clock', () => {
  assert.deepEqual(powerPlaySeconds([pen(0, 'away', 'misconduct', 10), pen(0, 'away', 'penalty-shot', 0)], 3600), { away: 0, home: 0 });
  assert.deepEqual(powerPlaySeconds([pen(3550, 'away')], 3600), { away: 0, home: 50 });
  assert.deepEqual(powerPlaySeconds([pen(100, 'away')], 130), { away: 0, home: 30 });
});

test('matches NHL power play time for CHI-WPG 2026020312 (WPG 4:35, CHI 2:20)', () => {
  const pbp = load('pbp');
  assert.deepEqual(ppTimeFromPbp(pbp, penaltyKind), { away: 275, home: 140 });
  const game = normalizeGameDetail({ box: load('box'), landing: load('landing'), rightRail: load('rightRail'), pbp });
  const keys = game.teamStats.map((s) => s.key);
  assert.equal(keys.indexOf('ppTime'), keys.indexOf('powerPlay') + 1);
  const row = game.teamStats.find((s) => s.key === 'ppTime');
  assert.equal(row.label, 'Power play time');
  assert.equal(row.away, '4:35');
  assert.equal(row.home, '2:20');
  // Saved games without the row get the same numbers from the summaries.
  assert.deepEqual(ppTimeFromSummary(game), { away: 275, home: 140 });
});

test('helpers', () => {
  assert.equal(mmss(0), '0:00');
  assert.equal(mmss(125), '2:05');
  assert.equal(periodStart('1'), 0);
  assert.equal(periodStart('3'), 2400);
  assert.equal(periodStart('OT'), 3600);
  assert.equal(periodStart('2OT'), 4800);
  const stats = [{ key: 'sog' }, { key: 'powerPlay' }, { key: 'pim' }];
  assert.deepEqual(withPpTime(stats, { away: 60, home: 0 }).map((s) => s.key), ['sog', 'powerPlay', 'ppTime', 'pim']);
  assert.equal(withPpTime(stats, null), stats);
});
