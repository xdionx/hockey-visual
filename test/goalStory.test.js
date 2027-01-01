import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shotSpot, readSprite, goalSentence } from '../src/goalStory.js';

test('shot spots are named from the shooter’s side', () => {
  assert.equal(shotSpot({ team: 'home', x: 70, y: 0 }), 'the slot');
  assert.equal(shotSpot({ team: 'home', x: 65, y: 22 }), 'the left circle');
  assert.equal(shotSpot({ team: 'away', x: -65, y: 22 }), 'the right circle');
  assert.equal(shotSpot({ team: 'away', x: -30, y: -20 }), 'the left point');
});

// A passer behind the net at the right end feeds the scorer, who shoots into it.
const behindNet = () => {
  const frames = [];
  const scorer = [2000, 510];
  for (let i = 0; i < 10; i++) frames.push({ 1: [2320, 400], a: [2320, 400], b: scorer });
  for (const p of [[2200, 450], [2100, 490], [2000, 510], [2000, 510], [2100, 510], [2200, 510], [2280, 510], [2285, 510]]) frames.push({ 1: p, a: [2320, 400], b: scorer });
  return { players: { a: ['AAA', 1, 11], b: ['AAA', 2, 22] }, frames };
};

test('the sprite shows a feed from behind the net and a quick release', () => {
  const s = readSprite(behindNet(), { scorerId: 22, assistId: 11 });
  assert.equal(s.pass, 'behind');
  assert.equal(s.quick, true);
});

test('a goal is described without tracking too', () => {
  const g = { period: '1', time: '4:00', team: 'AAA', scorer: { id: 22, fullName: 'Sam Scorer' }, assists: [{ id: 11, fullName: 'Pat Passer' }], tags: [], shotType: 'wrist' };
  const game = { id: 1, shots: [{ team: 'home', kind: 'goal', period: '1', time: '4:00', elapsed: 240, shooterId: 22, x: 70, y: 0, shotType: 'wrist' }] };
  const t = goalSentence(game, g, null, { lead: 'opened the scoring', nameOf: () => null });
  assert.match(t, /^Sam Scorer opened the scoring at 4:00\./);
  assert.match(t, /a wrist shot from the slot/);
  assert.match(t, /Passer/);
  assert.doesNotMatch(t, /undefined|null|NaN/);
});
