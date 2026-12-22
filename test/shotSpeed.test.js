import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateShot, lineCrossing } from '../src/shotSpeed.js';

// A puck moving along the middle of the ice toward the right-hand goal line (x 2268), given each frame's move in mph.
const UNITS = (mph) => mph * 5280 / 3600 * 12 / 10;
const puck = (mphs, lastX = 2270) => {
  let x = lastX;
  const xs = [x];
  for (const v of [...mphs].reverse()) xs.unshift((x -= UNITS(v)));
  return xs.map((px) => ({ 1: [px, 510] }));
};

test('the fastest move into the net is the shot speed', () => {
  const frames = puck([5, 5, 30, 84, 82, 70]);
  assert.equal(lineCrossing(frames), 6);
  assert.ok(Math.abs(estimateShot(frames).mph - 84) < 0.01);
});

test('a hard pass before a soft finish is left out', () => {
  const frames = puck([78, 55, 10, 8, 9, 7, 2, 23]);
  assert.ok(Math.abs(estimateShot(frames).mph - 23) < 0.01);
});

test('a puck that slows in front of the line keeps the shot that got it there', () => {
  assert.ok(Math.abs(estimateShot(puck([10, 79, 84, 36, 18, 13, 5, 5, 5, 5, 5])).mph - 84) < 0.01);
});

test('no goal-line crossing, no estimate', () => {
  assert.equal(estimateShot(puck([80, 80], 2000)), null);
});

test('confidence drops for a tip and for a lone fast frame', () => {
  const clean = puck([5, 5, 30, 84, 82, 80]);
  assert.equal(estimateShot(clean).confidence, 100);
  assert.equal(estimateShot(clean, 'tip-in').confidence, 55);
  assert.equal(estimateShot(puck([5, 5, 5, 90, 20, 20])).confidence, 50);
});
