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
  // Line changes after the goal must not add players: ask for the frame of the goal.
  assert.deepEqual(onIceKeys([{ 1: [0, 0], 2: [0, 0] }, { 1: [0, 0], 2: [0, 0], 3: [0, 0], 5: [0, 0] }], players, 0), ['2']);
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
  assert.match(replayTitleHtml(h), /<b>EDM 3<\/b> - 2 SEA.*L\. Draisaitl \(25\) assisted by E\. Bouchard \(32\), C\. McDavid \(46\)/);
  assert.match(replayTitleHtml(replayHead(game, { ...g, assists: [] })), /unassisted/);
  assert.equal(replayHead(game, { ...g, period: 'OT', time: '1:00' }).remain, 240);
});

test('goal frame, puck drop and clock follow the tracking and the play-by-play', async () => {
  const { goalFrameOf, dropFrameOf, clockModel } = await import('../public/game/replay.js');
  // 3rd period goal at 19:50 (10 s left), faceoff at 19:46 (14 s left) at a dot near (372, 774). The puck appears at frame 65 on the dot and is in the net at frame 97.
  const frames = [];
  for (let i = 0; i < 140; i++) {
    const f = {};
    if (i >= 65) f['1'] = i < 90 ? [396 + (i - 65) * 12, 770] : i < 97 ? [680 - (i - 90) * 80, 535] : [114 + (i - 97) * 3, 541];
    frames.push(f);
  }
  assert.equal(goalFrameOf(frames), 97);
  const drop = { remain: 14, x: 372, y: 774 };
  assert.equal(dropFrameOf(frames, drop), 65); // puck first appears on the dot
  const d2 = dropFrameOf(frames, drop, 97, 4);
  assert.ok(d2 >= 65 && d2 <= 67, 'with the goal frame and the 4 s gap: the last frame the puck is still on the dot');
  assert.equal(dropFrameOf(frames, { remain: 14, x: 1200, y: 510 }), null); // puck first seen away from the dot
  const head = { remain: 10, drop };
  const at = clockModel(head, 97, 65);
  assert.equal(Math.ceil(at(0)), Math.ceil(at(65)), 'clock is stopped before the drop');
  assert.ok(at(65) <= 14 && at(65) > 13, 'starts inside the faceoff second');
  assert.equal(Math.ceil(at(97)), 10, 'shows the goal time at the goal');
  assert.ok(at(80) < at(70), 'runs down');
  // OT goal with no drop in the window: runs down into the goal's second
  const ot = clockModel({ remain: 280, drop: null }, 90, null);
  assert.equal(Math.ceil(ot(90)), 280);
  assert.equal(Math.ceil(ot(0)), 289);
  assert.equal(Math.ceil(ot(120)), 280, 'frozen after the goal');
  // no tracked puck in the net: no goal frame
  assert.equal(goalFrameOf([{ 1: [1200, 510] }, {}]), null);
});

test('the final shot keeps one color unless the puck changes direction', async () => {
  const { shotChanges } = await import('../public/game/replay.js');
  const mk = (pts) => pts.map((p) => ({ 1: p }));
  // Real goal (CHI-WPG): puck winds up, then a clean shot into the left net. Turns stay under 4 degrees until the step into the net.
  const real = mk([[474, 393], [468, 392], [449, 395], [383, 430], [282, 475], [181, 520], [102, 543], [105, 541]]);
  assert.deepEqual(shotChanges(real, 6), { start: 1, changes: [] });
  // Same shot tipped in front: heading turns about 40 degrees; a 5 degree tip counts too and keeps the new heading.
  const tipped = mk([[474, 393], [468, 392], [449, 395], [383, 430], [282, 475], [200, 560], [130, 640], [105, 541]]);
  const t = shotChanges(tipped, 6);
  assert.equal(t.changes.length, 1);
  assert.ok(t.changes[0].deg >= 15);
  const slight = mk([[474, 393], [468, 392], [449, 395], [383, 430], [282, 475], [181, 520], [86, 551], [-9, 582], [-9, 582]]);
  assert.equal(shotChanges(slight, 7).changes.length, 1);
  assert.equal(shotChanges(real, null), null);
});

test('a tip-in starts at the last pass and the puck speed-up counts as part of a normal shot', async () => {
  const { shotChanges, isDeflection } = await import('../public/game/replay.js');
  const mk = (pts) => pts.map((p) => ({ 1: p }));
  assert.ok(isDeflection('tip-in') && isDeflection('deflected') && !isDeflection('wrist') && !isDeflection(null));
  const tip = mk([[900, 500], [888, 500], [876, 500], [864, 500], [852, 500], [841, 506], [830, 512], [819, 518], [808, 524], [105, 541]]);
  const r = shotChanges(tip, 9, { from: 0, minSpeed: 8 });
  assert.equal(r.start, 0);
  assert.equal(r.changes.length, 1);
  // The speed-up into a shot (19 units, then 74) is included: the leg starts before the first fast step.
  const real = mk([[474, 393], [468, 392], [449, 395], [383, 430], [282, 475], [181, 520], [102, 543], [105, 541]]);
  assert.equal(shotChanges(real, 6).start, 1);
});
