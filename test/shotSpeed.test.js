import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateShot, lineCrossing, slimHardestShots, measuredMph, shotReadout } from '../src/shotSpeed.js';
import { periodLabel } from '../src/normalize.js';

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

test('EDGE measured speed is matched by game, period and time', () => {
  const shots = slimHardestShots({ hardestShots: [{ gameCenterLink: '/gamecenter/dal-vs-col/2026/03/18/2025021080', timeInPeriod: '04:39', periodDescriptor: { number: 4, periodType: 'OT', maxRegulationPeriods: 3 }, shotSpeed: { imperial: 106.2 } }] }, periodLabel);
  assert.equal(measuredMph(shots, { game: '2025021080', period: 'OT', time: '4:39' }), 106.2);
  assert.equal(measuredMph(shots, { game: '2025021080', period: '1', time: '4:39' }), null);
});

test('very hard shots wait for EDGE unless the shooter has hit 100 before', () => {
  const goal = { game: '2025021080', period: '1', time: '4:39' };
  const earlier = [{ game: 2024020001, period: '2', time: '1:00', mph: 101.3 }];
  const own = [{ game: 2025021080, period: '1', time: '4:39', mph: 106.4 }];
  const e = (mph, confidence = 100) => ({ mph, confidence });
  assert.deepEqual(shotReadout(e(99.6), [], goal), { mph: 100, measured: false });
  assert.equal(shotReadout(e(90, 55), [], goal), null);
  assert.equal(shotReadout(e(102), [], goal), null);
  assert.deepEqual(shotReadout(e(102), earlier, goal), { mph: 102, measured: false });
  assert.equal(shotReadout(e(102, 40), earlier, goal), null);
  assert.equal(shotReadout(e(107), earlier, goal), null);
  assert.deepEqual(shotReadout(e(107, 0), own, goal), { mph: 106, measured: true });
  assert.equal(shotReadout(e(60), [], goal), null);
});

test('confidence drops for a tip and for a lone fast frame', () => {
  const clean = puck([5, 5, 30, 84, 82, 80]);
  assert.equal(estimateShot(clean).confidence, 100);
  assert.equal(estimateShot(clean, 'tip-in').confidence, 55);
  assert.equal(estimateShot(puck([5, 5, 5, 90, 20, 20])).confidence, 50);
});
