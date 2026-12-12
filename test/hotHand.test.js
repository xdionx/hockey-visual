import test from 'node:test';
import assert from 'node:assert/strict';
import { formFromTotals, formFromRatings, recentRatings, formsFor } from '../src/hotHand.js';

const mk = (early, n, last5) => [...Array(n - 5).fill(early), ...last5];

test('hot when the last 5 are 1.0 or more above the games before', () => {
  const f = formFromRatings(mk(7, 20, [8.5, 8.5, 8.5, 8.5, 8.5]));
  assert.equal(f.flag, 'hot');
  assert.equal(f.dev, 1.5);
  assert.equal(f.early, 7);
});
test('cold at -1.0 or less, neutral in between', () => {
  assert.equal(formFromRatings(mk(8, 20, [7, 7, 7, 7, 7])).flag, 'cold');
  assert.equal(formFromRatings(mk(7, 20, [7.5, 7.5, 7.5, 7.5, 7.5])).flag, '');
});
test('needs 15 rated games and 5 in the window', () => {
  assert.equal(formFromRatings(mk(7, 14, [9, 9, 9, 9, 9])), null);
  assert.equal(formFromTotals([9, 9, 9], 200, 30), null);
});
test('totals version matches: earlier average excludes the last 5', () => {
  const f = formFromTotals([9, 9, 9, 9, 9], 7 * 15 + 45, 20);
  assert.equal(f.early, 7);
  assert.equal(f.flag, 'hot');
});
test('recentRatings and formsFor read the recent file, skaters only, newest 5 by game number', () => {
  const g = (n, id, rating, pos = 'C') => ({ n, l: [{ id, pos, rating }] });
  const recent = { teams: { AAA: [1, 2, 3, 4, 5, 6, 7].map((n) => g(n, 1, n >= 3 ? 9 : 7)), BBB: [g(1, 9, 9, 'G')] } };
  assert.deepEqual(recentRatings(recent, 1), [9, 9, 9, 9, 9]);
  const total = { players: { 1: { p: 'C', rt: 7 * 15 + 45, rn: 20 }, 9: { p: 'G', rt: 200, rn: 20 } } };
  const m = formsFor(total, recent);
  assert.equal(m.get('1').flag, 'hot');
  assert.equal(m.has('9'), false);
});

test('goalie form: wider gaps, 10+ starts', async () => {
  const { formFromTotals } = await import('../src/hotHand.js');
  const hot = formFromTotals([10, 10, 10, 10, 10], 8 * 7 + 50, 13, true);
  assert.equal(hot.flag, 'hot');
  const mid = formFromTotals([9, 9, 9, 9, 9], 8 * 7 + 45, 13, true); // +2 vs 7 -> hot edge
  assert.equal(mid.flag, 'hot');
  const warm = formFromTotals([8.5, 8.5, 8.5, 8.5, 8.5], 8 * 7 + 42.5, 13, true);
  assert.equal(warm.flag, '');
  const cold = formFromTotals([3, 3, 3, 3, 3], 8 * 7 + 15, 13, true);
  assert.equal(cold.flag, 'cold');
  const mild = formFromTotals([5, 5, 5, 5, 5], 8 * 7 + 25, 13, true); // -2: not cold for a goalie
  assert.equal(mild.flag, '');
  assert.equal(formFromTotals([10, 10, 10, 10, 10], 100, 9, true), null);
});
