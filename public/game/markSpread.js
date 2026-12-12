// Nudges overlapping map markers apart so each stays readable and close to its true spot.
// Pure: takes [{x, y}] points, returns new [x, y] positions in the same order.

/**
 * @param {{x:number,y:number}[]} pts true positions
 * @param {number} minDist centre-to-centre distance two markers need to not overlap
 * @param {{xMax?:number, yMax?:number, iters?:number}} [opt] keep markers inside |x| <= xMax, |y| <= yMax
 */
export function spreadMarks(pts, minDist, { xMax = Infinity, yMax = Infinity, iters = 60 } = {}) {
  const out = pts.map((p) => [p.x, p.y]);
  const clamp = (p) => {
    p[0] = Math.max(-xMax, Math.min(xMax, p[0]));
    p[1] = Math.max(-yMax, Math.min(yMax, p[1]));
  };
  out.forEach(clamp);
  for (let it = 0; it < iters; it++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i];
        const b = out[j];
        let dx = b[0] - a[0];
        let dy = b[1] - a[1];
        let d = Math.hypot(dx, dy);
        if (d >= minDist - 1e-6) continue;
        if (d < 1e-6) {
          // Same spot: split them sideways, in a fixed direction per pair so the result is stable.
          const ang = ((i * 7 + j * 13) % 12) * (Math.PI / 6);
          dx = Math.cos(ang);
          dy = Math.sin(ang);
          d = 1;
        }
        const push = (minDist - Math.min(d, minDist)) / 2 + 1e-3;
        const ux = dx / d;
        const uy = dy / d;
        a[0] -= ux * push; a[1] -= uy * push;
        b[0] += ux * push; b[1] += uy * push;
        clamp(a); clamp(b);
        moved = true;
      }
    }
    if (!moved) break;
  }
  return out;
}
