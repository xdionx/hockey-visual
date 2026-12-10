import test from 'node:test';
import assert from 'node:assert/strict';
import { teamStatRows } from '../public/game/d2-broadcast.js';

const row = (key) => ({ key, label: key, away: '1', home: '1', awayNum: 1, homeNum: 1 });

test('Team stats order: SOG, SAT, momentum, momentum control, xG, then the rest; no Avg shooter %', () => {
  const game = {
    teamStats: ['sog', 'faceoffWinningPctg', 'powerPlay', 'ppTime', 'pim', 'hits', 'xg', 'shPct', 'xShPct', 'momentum', 'momentumControl'].map(row),
    shots: [{ team: 'away' }, { team: 'away' }, { team: 'home' }],
  };
  const rows = teamStatRows(game);
  assert.deepEqual(rows.map((r) => r.key), ['sog', 'sat', 'momentum', 'momentumControl', 'xg', 'faceoffWinningPctg', 'ppTime', 'pim', 'hits', 'shPct']);
  const sat = rows.find((r) => r.key === 'sat');
  assert.equal(sat.away, '2');
  assert.equal(sat.home, '1');
});

test('Team stats keep the power play goals row when there is no time row, and skip SAT without shots', () => {
  const rows = teamStatRows({ teamStats: ['sog', 'powerPlay'].map(row) });
  assert.deepEqual(rows.map((r) => r.key), ['sog', 'powerPlay']);
});
