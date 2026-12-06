import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dImpact } from '../src/dImpact.js';

// Two teams; home D 1 is on the ice for every stint with forwards 11-13 rotating; home D 2/3 share the rest.
function games(n, goodD = 1) {
  const pos = { 1: 'D', 2: 'D', 3: 'D', 4: 'D', 11: 'F', 12: 'F', 13: 'F', 14: 'F', 21: 'D', 22: 'D', 31: 'F', 32: 'F', 33: 'F' };
  const out = [];
  for (let g = 0; g < n; g++) {
    const rows = [];
    for (let k = 0; k < 40; k++) {
      const withGood = k % 2 === 0;
      const hs = withGood ? [goodD, 2, 11, 12, 13] : [3, 4, 11, 12, 14];
      const as = [21, 22, 31, 32, 33];
      // with the good D: more attempts for, fewer against
      rows.push([30, hs, as, withGood ? 2 : 1, withGood ? 0 : 1]);
    }
    out.push({ home: 'AAA', away: 'BBB', rows, pos });
  }
  return out;
}

test('dImpact: the D on ice for the better stints creates more and holds opponents down', () => {
  const r = dImpact(games(20));
  const good = r.players[1], other = r.players[3];
  assert.ok(good.hd > 0 && other.hd < 0, `held ${good.hd} vs ${other.hd}`);
  assert.ok(good.cr > other.cr, `creates ${good.cr} vs ${other.cr}`);
  assert.equal(good.tm, 'AAA');
  assert.equal(good.gp, 20);
  assert.equal(r.players[11], undefined, 'forwards are not rated');
});

test('dImpact: zone starts take credit away from a D with more offensive-zone starts', () => {
  const a = dImpact(games(20), { 1: 60, 2: 50, 3: 40, 4: 50 });
  const b = dImpact(games(20));
  assert.ok(a.players[1].cr < b.players[1].cr);
  assert.ok(a.players[1].hd < b.players[1].hd);
  assert.ok(a.players[1].ozRel > 0 && a.players[3].ozRel < 0);
});

test('dImpact: shift-time curves and break-even exist, empty input is safe', () => {
  const r = dImpact(games(5));
  assert.equal(r.league.curve.length, 4);
  assert.equal(r.players[1].net.length, 10);
  assert.ok(Number.isFinite(r.players[1].be));
  assert.deepEqual(dImpact([]).players, {});
});

test('defenseRatings: average D is 7.0, better suppression rates higher', async () => {
  const { defenseRatings } = await import('../src/dImpact.js');
  const players = {}, def = { players: {} };
  for (let i = 0; i < 40; i++) {
    players[i] = { t: 20000, min5: 18, hdG: (i - 20) / 10, end: 0 };
    def.players[i] = { d: (20 - i) / 5 };
  }
  const r = defenseRatings([{ di: { players }, def }]);
  const vals = Object.values(r);
  assert.ok(Math.abs(vals.reduce((a, b) => a + b, 0) / vals.length - 7) < 0.05);
  assert.ok(r[39] > r[0]);
});
