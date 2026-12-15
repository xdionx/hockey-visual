import test from 'node:test';
import assert from 'node:assert/strict';
import { teamStatRows, sat5v5 } from '../public/game/d2-broadcast.js';

const row = (key) => ({ key, label: key, away: '1', home: '1', awayNum: 1, homeNum: 1 });

test('Team stats order and rows Dion set', () => {
  const game = {
    teamStats: ['sog', 'faceoffWinningPctg', 'powerPlay', 'ppTime', 'pim', 'hits', 'blockedShots', 'giveaways', 'takeaways', 'xg', 'shPct', 'xShPct', 'momentum', 'momentumControl'].map(row),
    shots: [{ team: 'away', sit: '1551', homePlate: true }, { team: 'away', sit: '1451' }, { team: 'home', sit: '1551' }, { team: 'away', sit: '1551' }],
  };
  const rows = teamStatRows(game);
  assert.deepEqual(rows.map((r) => r.key), ['sog', 'sat', 'momentumControl', 'sat5', 'net', 'outer', 'xg', 'faceoffWinningPctg', 'ppTime', 'pim', 'blockedShots', 'shPct']);
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  assert.deepEqual([by.sat.away, by.sat.home], ['3', '1']);
  assert.deepEqual([by.sat5.away, by.sat5.home], ['66.7%', '33.3%']);
  assert.equal(by.net.label, 'Net front attempts');
  assert.equal(Number(by.net.away) + Number(by.outer.away), 1);
  assert.deepEqual([by.ppTime.away, by.ppTime.home], ['1 (1)', '1 (1)']);
});

test('5v5 SAT on older saved shots leaves out power play stretches', () => {
  const game = { shots: [{ team: 'away', elapsed: 10 }, { team: 'away', elapsed: 130 }, { team: 'home', elapsed: 200 }], momentum: { powerPlays: [{ team: 'away', start: 100, end: 220 }] } };
  assert.deepEqual(sat5v5(game), { away: 1, home: 0 });
});

test('Team stats keep the power play goals row as is when there is no time row, and skip shot rows without shots', () => {
  const rows = teamStatRows({ teamStats: ['sog', 'powerPlay'].map(row) });
  assert.deepEqual(rows.map((r) => [r.key, r.label]), [['sog', 'sog'], ['powerPlay', 'powerPlay']]);
});
