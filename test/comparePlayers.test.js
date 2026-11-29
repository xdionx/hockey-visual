import test from 'node:test';
import assert from 'node:assert/strict';
import { COLS, overallOf } from '../src/compare.js';
import { rankOf, scorecard, scorecardCol, contextColumns, modelColumns, bestIndex, summarize, ordinal, rankLabel, columnsFor } from '../src/comparePlayers.js';

const fin = COLS.skaters.find((c) => c[0] === 'fin');
const give = COLS.skaters.find((c) => c[0] === 'give');
const mk = (id, v, pct, pos = 'C') => ({ id, name: `P${id}`, team: 'AAA', pos, v, pct });
const all = [mk(1, { fin: 5 }, { fin: 1 }), mk(2, { fin: 3 }, { fin: 0.66 }), mk(3, { fin: 3 }, { fin: 0.66 }), mk(4, { fin: -2 }, { fin: 0 }), mk(5, { fin: 9 }, { fin: 1 }, 'D')];

test('ranks are within the position group, ties are flagged', () => {
  assert.deepEqual(rankOf(all, all[0], fin), { rank: 1, of: 4, tied: false });
  assert.deepEqual(rankOf(all, all[1], fin), { rank: 2, of: 4, tied: true });
  assert.equal(rankLabel(rankOf(all, all[1], fin)), 'T2nd NHL');
  assert.equal(rankOf(all, mk(9, { fin: null }, {}), fin), null);
  assert.equal(ordinal(11), '11th'); assert.equal(ordinal(21), '21st'); assert.equal(ordinal(103), '103rd');
});

test('lower-is-better columns rank ascending', () => {
  const rows = [mk(1, { give: 1 }, {}), mk(2, { give: 3 }, {})];
  assert.equal(rankOf(rows, rows[0], give).rank, 1);
});

test('best of the picked, none on a tie or a single value', () => {
  assert.equal(bestIndex([all[0], all[1], all[3]], fin), 0);
  assert.equal(bestIndex([all[1], all[2]], fin), -1);
  assert.equal(bestIndex([all[0], mk(8, { fin: null }, {})], fin), -1);
});

test('giveaways are never a comparison column', () => {
  assert.ok(!columnsFor('S').some((c) => c[0] === 'give'));
  assert.ok(columnsFor('G').some((c) => c[0] === 'gsax'));
});

test('the scorecard is the average game rating, shown as its own row and not as a context or model area', () => {
  assert.equal(scorecardCol('S')[0], 'rating');
  assert.equal(scorecardCol('G')[0], 'rating');
  assert.ok(!modelColumns('S').some((c) => c[0] === 'rating'));
  assert.ok(!contextColumns('S').some((c) => c[0] === 'rating'));
  assert.deepEqual(contextColumns('S').map((c) => c[0]), ['puck']);
  assert.equal(scorecard(mk(1, { rating: 9.4 }, {})), 9.4);
  assert.equal(scorecard(mk(2, { rating: null }, {})), null);
});

test('the bottom line ranks by scorecard, lead in rating points', () => {
  const P = [mk(1, { rating: 8.6, fin: 1 }, { fin: 0.9 }), mk(2, { rating: 9.4, fin: 2 }, { fin: 0.3 })];
  const s = summarize(all, P, 'S', (c, v) => String(v));
  assert.equal(s.bottom.top, 1);
  assert.equal(s.bottom.lead, 0.8);
  assert.deepEqual(s.overall, [8.6, 9.4]);
});

test('Compare tab Overall is the scorecard percentile, falling back to the area blend', () => {
  assert.equal(overallOf({ rating: 0.99, fin: 0.14, vol: 0.12, mom: 1, pen: 0.99, fo: 0, def: 0.92 }, COLS.skaters), 0.99);
  // No scorecard yet: Driving play half, the rest share the other half, faceoffs at half weight.
  const blend = overallOf({ fin: 0.2, vol: 0.2, mom: 1, pen: 1, def: 1, fo: 0 }, COLS.skaters);
  assert.ok(Math.abs(blend - (0.5 + 0.5 * (2.4 / 4.5))) < 1e-9);
  assert.equal(overallOf({}, COLS.skaters), null);
});
