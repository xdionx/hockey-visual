import test from 'node:test';
import assert from 'node:assert/strict';
import { gameDefense, attachGameDefense } from '../src/defenseGame.js';

// 600 s of 5v5: home D 1 faces 6 attempts, away D 2 faces 2 (league rate is 4 per player-pair here).
const st = { pos: { 1: 'D', 2: 'D', 3: 'F', 4: 'F' }, rows: [[600, [1, 3], [2, 4], 2, 6]] };
test('gameDefense: fewer attempts against than the league rate rates above 7.0', () => {
  const r = gameDefense(st);
  assert.deepEqual(Object.keys(r).sort(), ['1', '2']);
  assert.equal(r[1].att, 6);
  assert.equal(r[2].att, 2);
  assert.ok(r[2].drt > 7 && r[1].drt < 7);
  assert.equal(r[1].exp, 4);
});
test('gameDefense: ignores short stretches and empty stints', () => {
  assert.deepEqual(gameDefense({ pos: { 1: 'D' }, rows: [[120, [1], [2], 1, 1]] }), {});
  assert.deepEqual(gameDefense(null), {});
});
test('attachGameDefense stamps rank and is stable on re-run', () => {
  const g = { players: { home: { defense: [{ id: 1 }] }, away: { defense: [{ id: 2 }] } } };
  assert.equal(attachGameDefense(g, st), true);
  assert.equal(g.players.away.defense[0].defRt.rank, 1);
  assert.equal(g.players.home.defense[0].defRt.of, 2);
  assert.equal(attachGameDefense(g, st), false);
});
