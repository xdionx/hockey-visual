import { test } from 'node:test';
import assert from 'node:assert/strict';
import { positionAt, keyOfPlayer } from '../public/game/replay.js';

const frames = [{ a: [0, 0] }, { a: [10, 10] }, { a: [20, 20], b: [5, 5] }, { a: [30, 30] }];

test('positions are exact on a sample and curve between samples', () => {
  assert.deepEqual(positionAt(frames, 'a', 1), { x: 10, y: 10, a: 1 });
  const mid = positionAt(frames, 'a', 1.5);
  assert.ok(Math.abs(mid.x - 15) < 0.01 && mid.a === 1);
  assert.deepEqual(positionAt(frames, 'a', 0.5, false), { x: 5, y: 5, a: 1 });
});

test('a skater who leaves the ice fades out instead of jumping', () => {
  assert.equal(positionAt(frames, 'b', 0), null);
  assert.equal(positionAt(frames, 'b', 2.5).a, 0.5);
});

test('finds a player track by NHL id', () => {
  assert.equal(keyOfPlayer({ 12: ['CHI', 59, 8477479] }, '8477479'), '12');
  assert.equal(keyOfPlayer({}, 1), null);
});

test('smoothing evens out jitter but keeps the ends and gaps where they are', async () => {
  const { smoothFrames } = await import('../public/game/replay.js');
  const f = [{ a: [0, 0] }, { a: [10, 10] }, { a: [8, 8] }, { a: [30, 30], b: [1, 1] }];
  const s = smoothFrames(f, 0.25);
  assert.deepEqual(s[0].a, [0, 0]);
  assert.deepEqual(s[3].a, [30, 30]);
  assert.ok(Math.abs(s[1].a[0] - 8.5) < 1e-9 || s[1].a[0] < 10);
  assert.deepEqual(s[3].b, [1, 1]);
});
