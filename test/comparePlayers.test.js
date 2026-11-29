import test from 'node:test';
import assert from 'node:assert/strict';
import { COLS } from '../src/compare.js';
import { rankOf, overall, bestIndex, summarize, ordinal, rankLabel, columnsFor } from '../src/comparePlayers.js';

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

test('overall: Driving play counts half, the other areas share the rest, faceoffs at half weight, context ignored', () => {
  // mom 1.0; others fin .2, vol .2, pen 1, def 1, fo 0 (half weight): (.2+.2+1+1+0)/4.5 = .5333; overall = .5 + .2667
  const r = mk(1, {}, { fin: 0.2, vol: 0.2, mom: 1, pen: 1, def: 1, fo: 0, rating: 0, puck: 0 });
  assert.equal(overall(r, COLS.skaters), 77);
  // No headline area to lean on: the rest average equally.
  assert.equal(overall(mk(2, {}, { fin: 1, vol: 0.5, rating: 0 }), COLS.skaters), 75);
  // Only the headline area available.
  assert.equal(overall(mk(3, {}, { mom: 0.4 }), COLS.skaters), 40);
  assert.equal(overall(mk(4, {}, {}), COLS.skaters), null);
});

test('a high-impact player is not dragged down by a few weak side areas (Jack Hughes case)', () => {
  const r = mk(1, {}, { fin: 0.14, vol: 0.12, mom: 1, pen: 0.99, fo: 0, def: 0.92 });
  assert.ok(overall(r, COLS.skaters) >= 70);
});

test('goalies lean on Saved vs exp. the same way', () => {
  const g = mk(1, {}, { gsax: 1, sv: 0, out: 0, inn: 0, soft: 0 });
  assert.equal(overall(g, COLS.goalies), 50);
});

test('summary lists strengths, weaknesses, leads and a bottom line', () => {
  const P = [mk(1, { fin: 5, vol: 0.4 }, { fin: 0.9, vol: 0.2 }), mk(2, { fin: 1, vol: 0.5 }, { fin: 0.3, vol: 0.9 })];
  const s = summarize(all, P, 'S', (c, v) => String(v));
  assert.deepEqual(s.players[0].strengths.map((x) => x.label), ['Finishing']);
  assert.deepEqual(s.players[0].weaknesses.map((x) => x.label), ['Shot volume']);
  assert.deepEqual(s.players[1].leads, ['Shot volume']);
  assert.equal(s.bottom.top, 1);
  assert.equal(s.bottom.gapWinner === 0 || s.bottom.gapWinner === 1, true);
});
