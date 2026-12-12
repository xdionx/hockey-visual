import test from 'node:test';
import assert from 'node:assert/strict';
import { spreadMarks } from '../public/game/markSpread.js';

const minGap = (ps) => {
  let m = Infinity;
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) m = Math.min(m, Math.hypot(ps[i][0] - ps[j][0], ps[i][1] - ps[j][1]));
  return m;
};

test('leaves well-separated marks where they are', () => {
  const out = spreadMarks([{ x: 80, y: 0 }, { x: 60, y: 10 }], 4);
  assert.deepEqual(out, [[80, 0], [60, 10]]);
});

test('pushes overlapping and identical marks apart, staying close', () => {
  const pts = [{ x: 85, y: 1 }, { x: 85.5, y: 1.2 }, { x: 85, y: 1 }, { x: 84, y: -0.5 }];
  const out = spreadMarks(pts, 4);
  assert.ok(minGap(out) >= 3.95, `gap ${minGap(out)}`);
  out.forEach((p, i) => assert.ok(Math.hypot(p[0] - pts[i].x, p[1] - pts[i].y) < 6));
});

test('keeps marks inside the bounds', () => {
  const out = spreadMarks([{ x: 99, y: 0 }, { x: 99, y: 0.5 }], 4, { xMax: 97, yMax: 40 });
  out.forEach(([x, y]) => assert.ok(Math.abs(x) <= 97 && Math.abs(y) <= 40));
  assert.ok(minGap(out) >= 3.95);
});
