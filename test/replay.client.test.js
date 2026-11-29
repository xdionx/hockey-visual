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

test('pass legs follow the puck from the first assist to the scorer', async () => {
  const { passLegs, leftTeam, onIceKeys } = await import('../public/game/replay.js');
  // players: 2 = A2 at x 100, 3 = A1 at x 500, 4 = scorer at x 900; the puck goes 2 -> 3 -> 4 then into the net
  const frames = [];
  for (let i = 0; i < 40; i++) {
    const px = i < 8 ? 100 : i < 14 ? 100 + (i - 7) * 400 / 6 : i < 20 ? 500 : i < 26 ? 500 + (i - 19) * 400 / 6 : i < 32 ? 900 : 2400;
    frames.push({ 1: [px, 500], 2: [100, 500], 3: [500, 500], 4: [900, 500] });
  }
  const legs = passLegs(frames, ['2', '3', '4']);
  assert.deepEqual(legs.map((l) => [l.from, l.to]), [['2', '3'], ['3', '4']]);
  assert.ok(legs[0].f0 < legs[0].f1 && legs[0].f1 <= legs[1].f0 + 1);
  assert.deepEqual(passLegs(frames, ['9', '4']), []);
  const players = { 2: ['CHI', 12, 1], 3: ['CHI', 8, 2], 5: ['MIN', 9, 3] };
  assert.deepEqual(onIceKeys([{ 1: [0, 0], 2: [0, 0], 3: [0, 0], 5: [0, 0] }], players), ['2', '3', '5']);
  assert.equal(leftTeam([{ 2: [300, 0], 3: [400, 0], 5: [1800, 0] }], players), 'CHI');
});

test('replay title and clock head for a goal', async () => {
  const { replayHead, replayTitleHtml } = await import('../public/game/replay.js');
  const game = { away: { abbrev: 'SEA' }, home: { abbrev: 'EDM' } };
  const g = { team: 'EDM', period: '1', time: '12:41', score: { away: 2, home: 3 }, scorer: { name: 'L. Draisaitl', fullName: 'Leon Draisaitl', goalsToDate: 25 }, assists: [{ name: 'E. Bouchard', fullName: 'Evan Bouchard', assistsToDate: 32 }, { name: 'C. McDavid', fullName: 'Connor McDavid', assistsToDate: 46 }] };
  const h = replayHead(game, g);
  assert.equal(h.remain, 439);
  assert.equal(h.period, '1st');
  assert.deepEqual([h.team, h.goals, h.other, h.otherGoals], ['EDM', 3, 'SEA', 2]);
  assert.match(replayTitleHtml(h), /<b>EDM 3<\/b> - 2 SEA.*Leon Draisaitl \(25\) assisted by Evan Bouchard \(32\), Connor McDavid \(46\)/);
  assert.match(replayTitleHtml(replayHead(game, { ...g, assists: [] })), /unassisted/);
  assert.equal(replayHead(game, { ...g, period: 'OT', time: '1:00' }).remain, 240);
});
