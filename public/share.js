// Share button for player and game cards: draws a card spec (src/shareCards.js) on a canvas, shows it in a lightbox and
// hands it to the phone's share sheet (or downloads a PNG on a computer). No libraries; everything is drawn with the
// canvas 2D API so it never taints (the headshot is only used if its server allows cross-origin images).
import { LIVE_API } from './config.js';
import { CARD_W, SAT_COLORS, initShareCards } from './src/shareCards.js';
import { ratingColor, deepen, teamColors, TEAM_COLORS, GS_PARTS } from './game/core.js';
import { areaOf } from './game/goalieMap.js';

initShareCards({ ratingColor, deepen, teamColors, TEAM_COLORS, GS_PARTS, areaOf });

const S = 2; // pixel ratio: a 540 wide card becomes a 1080 px image
const FONT = 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const LIGHT = { bg: '#ffffff', text: '#0f172a', sub: '#334155', muted: '#64748b', line: '#e2e8f0', tile: '#f8fafc', track: '#e2e8f0', rink: '#eef4fb', boards: '#94a3b8' };
const DARK = { bg: '#0a0e17', text: '#f1f5f9', sub: '#cbd5e1', muted: '#94a3b8', line: '#1f2937', tile: '#111827', track: '#1f2937', rink: '#111827', boards: '#475569' };
const PAD = 24;

const f = (size, weight = 500) => `${weight} ${size}px ${FONT}`;
function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  const k = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + k, y); ctx.arcTo(x + w, y, x + w, y + h, k); ctx.arcTo(x + w, y + h, x, y + h, k); ctx.arcTo(x, y + h, x, y, k); ctx.arcTo(x, y, x + w, y, k); ctx.closePath();
}
function text(ctx, str, x, y, { size = 13, weight = 500, color = '#000', align = 'left', max = 0, base = 'alphabetic' } = {}) {
  ctx.font = f(size, weight); ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = base;
  let s = String(str ?? '');
  if (max && ctx.measureText(s).width > max) { while (s.length > 1 && ctx.measureText(`${s}…`).width > max) s = s.slice(0, -1); s += '…'; }
  ctx.fillText(s, x, y);
}
const upper = (s) => String(s ?? '').toUpperCase();

function tryImage(url) {
  return new Promise((res) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = url;
    setTimeout(() => res(null), 6000);
  });
}

// The NHL image server may not allow cross-origin canvas use, so if the direct load fails the headshot comes through our
// Worker (/mug/..., which adds the CORS header). Only if both fail does the card fall back to initials.
async function loadImage(url) {
  if (!url) return null;
  const direct = await tryImage(url);
  if (direct) return direct;
  const m = LIVE_API && String(url).match(/^https:\/\/assets\.nhle\.com\/mugs\/nhl\/(\d{8})\/([A-Z]{2,3})\/(\d{7,8})\.png$/);
  return m ? tryImage(`${LIVE_API.replace(/\/$/, '')}/mug/${m[1]}/${m[2]}/${m[3]}.png`) : null;
}

// ---- rink drawing (svg-style coordinates: x along the ice, y = -rink y) ---------------------------------------------
function rinkBase(ctx, P, ox, oy, k, vbX, vbW) {
  const X = (x) => ox + (x - vbX) * k, Y = (y) => oy + (y + 43.5) * k;
  ctx.save();
  ctx.beginPath(); ctx.rect(ox, oy, vbW * k, 87 * k); ctx.clip();
  rr(ctx, X(-100), Y(-42.5), 200 * k, 85 * k, 28 * k); ctx.fillStyle = P.rink; ctx.fill();
  ctx.strokeStyle = 'rgba(220,38,38,.5)'; ctx.lineWidth = 1; for (const gx of [-89, 89]) { ctx.beginPath(); ctx.moveTo(X(gx), Y(-40)); ctx.lineTo(X(gx), Y(40)); ctx.stroke(); }
  ctx.strokeStyle = '#2563eb'; ctx.lineWidth = 2.2; for (const bx of [-25, 25]) { ctx.beginPath(); ctx.moveTo(X(bx), Y(-42)); ctx.lineTo(X(bx), Y(42)); ctx.stroke(); }
  ctx.strokeStyle = 'rgba(220,38,38,.35)'; ctx.lineWidth = 1; for (const cx of [-69, 69]) for (const cy of [-22, 22]) { ctx.beginPath(); ctx.arc(X(cx), Y(cy), 15 * k, 0, Math.PI * 2); ctx.stroke(); }
  ctx.restore();
  rr(ctx, X(-100), Y(-42.5), 200 * k, 85 * k, 28 * k);
  ctx.save(); ctx.beginPath(); ctx.rect(ox, oy, vbW * k, 87 * k); ctx.clip();
  rr(ctx, X(-100), Y(-42.5), 200 * k, 85 * k, 28 * k); ctx.strokeStyle = P.boards; ctx.lineWidth = 1.6; ctx.stroke(); ctx.restore();
  return { X, Y };
}
const dot = (ctx, x, y, r, color) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill(); ctx.lineWidth = 1.4; ctx.strokeStyle = '#fff'; ctx.stroke(); };

const HEAT = (n) => (n == null || Math.abs(n) < 0.05 ? 'rgba(148,163,184,.14)' : n > 0 ? `rgba(74,222,128,${Math.min(0.45, 0.16 + n * 0.12).toFixed(2)})` : `rgba(248,113,113,${Math.min(0.5, 0.2 - n * 0.2).toFixed(2)})`);
const INNER = [[79, -13.5], [89, -8], [89, 8], [79, 13.5]];
const OUTER = [[54, -19], [69, -19], [79, -13.5], [79, 13.5], [69, 19], [54, 19]];

function nudge(goals) {
  const placed = [];
  return goals.map((g) => {
    let x = g.x, y = -g.y;
    for (let i = 0; i < 6; i++) if (placed.some((p) => Math.hypot(p.x - x, p.y - y) < 7.4)) { y += i % 2 === 0 ? -4 : 8; if (i >= 3) x -= 5; }
    placed.push({ x, y });
    return { x, y, n: g.n };
  });
}

// ---- blocks: each has h(b, w, P) and draw(ctx, b, x, y, w, P) -------------------------------------------------------
const LEFT_W = 250;
const heading = (ctx, P, title, sub, x, y) => {
  text(ctx, upper(title), x, y + 10, { size: 11, weight: 800, color: P.muted });
  if (sub) { ctx.font = f(11, 800); const tw = ctx.measureText(upper(title)).width; text(ctx, sub, x + tw + 8, y + 10, { size: 10.5, weight: 600, color: P.muted }); }
};

const measureCtx = document.createElement('canvas').getContext('2d');
function wrap(b, w) {
  measureCtx.font = f(b.strong ? 14.5 : 12.5, b.strong ? 700 : 600);
  const lines = []; let cur = '';
  for (const word of String(b.text).split(' ')) {
    const t = cur ? `${cur} ${word}` : word;
    if (cur && measureCtx.measureText(t).width > w) { lines.push(cur); cur = word; } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}

const BLOCKS = {
  cols: {
    h: (b, w, P) => Math.max(BLOCKS[b.left.t].h(b.left, LEFT_W, P), BLOCKS[b.right.t].h(b.right, w - LEFT_W - 16, P)),
    draw: (ctx, b, x, y, w, P) => { BLOCKS[b.left.t].draw(ctx, b.left, x, y, LEFT_W, P); BLOCKS[b.right.t].draw(ctx, b.right, x + LEFT_W + 16, y, w - LEFT_W - 16, P); },
  },
  stack: {
    h: (b, w, P) => b.blocks.reduce((s, c) => s + BLOCKS[c.t].h(c, w, P) + 6, 0) - 6,
    draw: (ctx, b, x, y, w, P) => { let yy = y; for (const c of b.blocks) { BLOCKS[c.t].draw(ctx, c, x, yy, w, P); yy += BLOCKS[c.t].h(c, w, P) + 6; } },
  },
  rink: {
    h: (b) => 22 + 196 + 26 + (b.tiles ? 52 : 0),
    draw: (ctx, b, x, y, w, P) => {
      heading(ctx, P, b.title, b.sub, x, y);
      const k = 2.25, vbX = b.side === 'L' ? -101 : -1;
      const { X, Y } = rinkBase(ctx, P, x, y + 22, k, vbX, 102);
      const order = { block: 0, miss: 1, sog: 2, goal: 3 };
      for (const d of [...b.dots].sort((p, q) => order[p.kind] - order[q.kind])) dot(ctx, X(d.x), Y(-d.y), d.kind === 'goal' ? 5.2 : 4, SAT_COLORS[d.kind] ?? '#94a3b8');
      let lx = x; const ly = y + 22 + 196 + 14;
      for (const [kind, label] of b.legend) { ctx.beginPath(); ctx.arc(lx + 4, ly - 3.5, 3.5, 0, Math.PI * 2); ctx.fillStyle = SAT_COLORS[kind]; ctx.fill(); text(ctx, label, lx + 11, ly, { size: 10.5, weight: 600, color: P.muted }); ctx.font = f(10.5, 600); lx += 22 + ctx.measureText(label).width; }
      if (b.tiles) { const tw = (w - 12) / 3, ty = ly + 10; b.tiles.forEach(([k2, v], i) => { const tx = x + i * (tw + 6); rr(ctx, tx, ty, tw, 40, 8); ctx.fillStyle = P.tile; ctx.fill(); ctx.strokeStyle = P.line; ctx.lineWidth = 1; ctx.stroke(); text(ctx, upper(k2), tx + 8, ty + 14, { size: 9.5, weight: 700, color: P.muted }); text(ctx, v, tx + 8, ty + 33, { size: 16, weight: 800, color: P.text }); }); }
    },
  },
  zones: {
    h: (b) => 22 + 283 + 40,
    draw: (ctx, b, x, y, w, P) => {
      heading(ctx, P, b.title, b.sub, x, y);
      const k = 3.25, vbX = 24;
      const { X, Y } = rinkBase(ctx, P, x, y + 22, k, vbX, 77);
      const poly = (pts, fill) => { ctx.beginPath(); pts.forEach(([px, py], i) => (i ? ctx.lineTo(X(px), Y(py)) : ctx.moveTo(X(px), Y(py)))); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); };
      ctx.save(); ctx.beginPath(); ctx.rect(x, y + 22, 77 * k, 87 * k); ctx.clip();
      rr(ctx, X(-100), Y(-42.5), 200 * k, 85 * k, 28 * k); ctx.fillStyle = HEAT(b.zone.perim.gsax); ctx.fill();
      poly(OUTER, HEAT(b.zone.outer.gsax)); poly(INNER, HEAT(b.zone.inner.gsax));
      ctx.setLineDash([4, 4]); ctx.strokeStyle = 'rgba(100,116,139,.7)'; ctx.lineWidth = 1.2;
      for (const pts of [OUTER, INNER]) { ctx.beginPath(); pts.forEach(([px, py], i) => (i ? ctx.lineTo(X(px), Y(py)) : ctx.moveTo(X(px), Y(py)))); ctx.closePath(); ctx.stroke(); }
      ctx.setLineDash([]); ctx.restore();
      const lab = (cx, cy, name, z, tone) => {
        const col = tone;
        text(ctx, upper(name), X(cx), Y(cy), { size: 9.5, weight: 800, color: col, align: 'center' });
        text(ctx, z.sa ? (z.sv >= 0.9995 ? '1.000' : z.sv.toFixed(3).replace(/^0/, '')) : '—', X(cx), Y(cy) + 19, { size: 20, weight: 900, color: col, align: 'center' });
        text(ctx, z.sa ? `${z.sa - z.ga}/${z.sa}${z.gsax != null ? ` · ${z.gsax > 0.005 ? '+' : z.gsax < -0.005 ? '−' : ''}${Math.abs(z.gsax).toFixed(2)}` : ''}` : 'no shots', X(cx), Y(cy) + 31, { size: 10, weight: 600, color: col, align: 'center' });
      };
      const tone = (z) => ((z.gsax ?? 0) >= 0 ? '#14532d' : '#7f1d1d');
      lab(42, -27, 'Perimeter', b.zone.perim, tone(b.zone.perim));
      lab(46, 24, 'Outer plate', b.zone.outer, tone(b.zone.outer));
      lab(78, 24, 'Net front', b.zone.inner, tone(b.zone.inner));
      ctx.save(); ctx.beginPath(); ctx.rect(x, y + 22, 77 * k, 87 * k); ctx.clip();
      for (const g of nudge(b.goals)) { dot(ctx, X(g.x), Y(g.y), 6.2, '#c8102e'); text(ctx, g.n, X(g.x), Y(g.y) + 3.4, { size: 8.5, weight: 800, color: '#fff', align: 'center' }); }
      ctx.restore();
      ctx.beginPath(); ctx.arc(x + 4, y + 22 + 283 + 12, 3.5, 0, Math.PI * 2); ctx.fillStyle = '#c8102e'; ctx.fill();
      const [l1, l2] = String(b.legend).split(' · ');
      text(ctx, l1, x + 12, y + 22 + 283 + 16, { size: 9.5, weight: 600, color: P.muted, max: LEFT_W - 14 });
      if (l2) text(ctx, l2, x + 12, y + 22 + 283 + 29, { size: 9.5, weight: 600, color: P.muted, max: LEFT_W - 14 });
    },
  },
  bars: {
    h: (b) => 18 + b.rows.length * 22,
    draw: (ctx, b, x, y, w, P) => {
      heading(ctx, P, b.title, '', x, y);
      const lw = w > 300 ? 130 : 100, vw = 44;
      b.rows.forEach((r, i) => {
        const yy = y + 24 + i * 22;
        text(ctx, r.l, x, yy + 9, { size: 12, weight: 500, color: P.sub, max: lw - 6 });
        const bx = x + lw, bw = w - lw - vw;
        rr(ctx, bx, yy + 1, bw, 9, 4.5); ctx.fillStyle = P.track; ctx.fill();
        if (r.w > 0) { rr(ctx, bx, yy + 1, Math.max(5, (bw * r.w) / 100), 9, 4.5); ctx.fillStyle = r.c; ctx.fill(); }
        text(ctx, r.v, x + w, yy + 9.5, { size: 12, weight: 800, color: P.text, align: 'right' });
      });
    },
  },
  donut: {
    h: (b) => 22 + Math.max(150, b.slices.length * 29 + (b.note ? 22 : 0)) + 6,
    draw: (ctx, b, x, y, w, P) => {
      heading(ctx, P, b.title, b.sub, x, y);
      const cx = x + 75, cy = y + 22 + 75, R = 62, T = 26;
      const total = b.slices.reduce((s, q) => s + q.v, 0) || 1;
      ctx.lineWidth = T; ctx.strokeStyle = P.track; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
      let a0 = -Math.PI / 2;
      const gap = b.slices.filter((q) => q.v > 0).length > 1 ? 0.045 : 0;
      for (const q of b.slices) {
        if (!q.v) continue;
        const a1 = a0 + (q.v / total) * Math.PI * 2;
        ctx.beginPath(); ctx.arc(cx, cy, R, a0 + gap / 2, a1 - gap / 2); ctx.lineWidth = T; ctx.strokeStyle = q.c; ctx.stroke();
        const am = (a0 + a1) / 2;
        text(ctx, q.v, cx + R * Math.cos(am), cy + R * Math.sin(am) + 4, { size: 11, weight: 800, color: '#fff', align: 'center' });
        a0 = a1;
      }
      text(ctx, b.total, cx, cy + 6, { size: 30, weight: 900, color: P.text, align: 'center' });
      text(ctx, b.totalLabel, cx, cy + 20, { size: 8, weight: 700, color: P.muted, align: 'center' });
      const lx = x + 168, lw = w - 168;
      b.slices.forEach((q, i) => {
        const yy = y + 22 + 8 + i * 29;
        rr(ctx, lx, yy, 12, 12, 3); ctx.fillStyle = q.c; ctx.fill();
        text(ctx, q.l, lx + 20, yy + 10.5, { size: 13.5, weight: 600, color: P.sub });
        if (q.extra) text(ctx, q.extra, x + w - 34, yy + 10.5, { size: 11.5, weight: 500, color: P.muted, align: 'right' });
        text(ctx, q.v, x + w, yy + 11, { size: 16, weight: 800, color: P.text, align: 'right' });
        ctx.strokeStyle = P.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(lx, yy + 19); ctx.lineTo(x + w, yy + 19); ctx.stroke();
      });
      if (b.note) text(ctx, b.note, lx, y + 22 + 8 + b.slices.length * 29 + 10, { size: 11.5, weight: 500, color: P.sub, max: lw });
    },
  },
  ratio: {
    h: () => 34,
    draw: (ctx, b, x, y, w, P) => {
      text(ctx, b.label, x, y + 11, { size: 12, weight: 500, color: P.sub });
      text(ctx, b.text, x + w, y + 11, { size: 12, weight: 800, color: P.text, align: 'right' });
      const pct = b.a / Math.max(0.01, b.a + b.b);
      rr(ctx, x, y + 19, w, 8, 4); ctx.fillStyle = '#94a3b8'; ctx.fill();
      rr(ctx, x, y + 19, Math.max(6, w * pct), 8, 4); ctx.fillStyle = '#6366f1'; ctx.fill();
    },
  },
  callout: {
    h: () => 74,
    draw: (ctx, b, x, y, w, P) => {
      rr(ctx, x, y, w, 70, 12); ctx.fillStyle = '#eef2ff'; ctx.fill(); ctx.strokeStyle = '#c7d2fe'; ctx.lineWidth = 1; ctx.stroke();
      text(ctx, b.big, x + 56, y + 46, { size: 40, weight: 900, color: '#0f172a', align: 'center' });
      text(ctx, upper(b.label), x + 56, y + 62, { size: 8.5, weight: 800, color: '#4338ca', align: 'center' });
      b.lines.forEach(([k, v], i) => { text(ctx, k, x + 120, y + 28 + i * 20, { size: 12.5, weight: i ? 500 : 600, color: i ? '#64748b' : '#334155' }); if (v) text(ctx, v, x + w - 14, y + 28 + i * 20, { size: 13, weight: 800, color: '#0f172a', align: 'right' }); });
    },
  },
  list: {
    h: (b) => 18 + b.rows.length * 24,
    draw: (ctx, b, x, y, w, P) => {
      heading(ctx, P, b.title, b.sub, x, y);
      b.rows.forEach((r, i) => {
        const yy = y + 22 + i * 24;
        let cx0 = x;
        b.cols.forEach((c, j) => {
          const cw = w * c.w, v = r[j];
          if (c.num) { if (v) { dot(ctx, cx0 + 11, yy + 10, 9, '#c8102e'); text(ctx, v, cx0 + 11, yy + 13.5, { size: 9.5, weight: 800, color: '#fff', align: 'center' }); } }
          else text(ctx, v, cx0, yy + 14, { size: 12, weight: c.bold ? 800 : 500, color: c.strength && v === 'PP' ? '#b45309' : c.muted ? P.muted : c.bold ? P.text : P.sub, max: cw - 6 });
          cx0 += cw;
        });
        ctx.strokeStyle = P.line; ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x, yy + 20); ctx.lineTo(x + w, yy + 20); ctx.stroke(); ctx.setLineDash([]);
      });
    },
  },
  tiles: {
    h: (b) => 22 + 48,
    draw: (ctx, b, x, y, w, P) => {
      heading(ctx, P, b.title, '', x, y);
      const n = b.items.length, tw = (w - (n - 1) * 8) / n;
      b.items.forEach(([v, k], i) => {
        const tx = x + i * (tw + 8), ty = y + 22;
        rr(ctx, tx, ty, tw, 44, 9); ctx.fillStyle = P.tile; ctx.fill(); ctx.strokeStyle = P.line; ctx.lineWidth = 1; ctx.stroke();
        text(ctx, v, tx + tw / 2, ty + 21, { size: 17, weight: 800, color: P.text, align: 'center', max: tw - 8 });
        text(ctx, k, tx + tw / 2, ty + 36, { size: 10, weight: 600, color: P.muted, align: 'center', max: tw - 8 });
      });
    },
  },
  text: {
    h: (b, w) => wrap(b, w).length * (b.strong ? 20 : 18) + 4,
    draw: (ctx, b, x, y, w, P) => wrap(b, w).forEach((ln, i) => text(ctx, ln, x, y + 15 + i * (b.strong ? 20 : 18), b.strong ? { size: 14.5, weight: 700, color: P.sub } : { size: 12.5, weight: 600, color: P.muted })),
  },
  linescore: {
    h: (b) => 20 + b.rows.length * 26 + 4,
    draw: (ctx, b, x, y, w, P) => {
      const n = b.heads.length, c0 = x + 60, cw = (w - 60) / n;
      b.heads.forEach((hd, i) => text(ctx, hd, c0 + cw * (i + 0.5), y + 12, { size: 11, weight: 700, color: P.muted, align: 'center' }));
      b.rows.forEach((r, ri) => {
        const yy = y + 22 + ri * 26;
        text(ctx, r[0], x, yy + 15, { size: 14, weight: 700, color: P.text });
        r.slice(1).forEach((v, i) => text(ctx, v, c0 + cw * (i + 0.5), yy + 15, { size: 14, weight: i === n - 1 ? 900 : 500, color: P.text, align: 'center' }));
        ctx.strokeStyle = P.line; ctx.beginPath(); ctx.moveTo(x, yy + 22); ctx.lineTo(x + w, yy + 22); ctx.stroke();
      });
    },
  },
  stars: {
    h: () => 22 + 88,
    draw: (ctx, b, x, y, w, P) => {
      heading(ctx, P, b.title, '', x, y);
      const tw = (w - 16) / 3;
      b.stars.forEach((s, i) => {
        const tx = x + i * (tw + 8), ty = y + 22;
        rr(ctx, tx, ty, tw, 82, 10); ctx.fillStyle = P.tile; ctx.fill(); ctx.strokeStyle = P.line; ctx.lineWidth = 1; ctx.stroke();
        text(ctx, `★ ${s.star}`, tx + tw / 2, ty + 15, { size: 10.5, weight: 800, color: '#fbbf24', align: 'center' });
        text(ctx, s.name, tx + tw / 2, ty + 32, { size: 13.5, weight: 800, color: P.text, align: 'center', max: tw - 10 });
        text(ctx, s.line, tx + tw / 2, ty + 46, { size: 10, weight: 500, color: P.muted, align: 'center', max: tw - 10 });
        text(ctx, s.rating != null ? s.rating.toFixed(1) : '—', tx + tw / 2, ty + 70, { size: 22, weight: 900, color: '#60a5fa', align: 'center' });
      });
    },
  },
  compare: {
    h: (b) => 22 + b.rows.length * 34,
    draw: (ctx, b, x, y, w, P) => {
      heading(ctx, P, b.title, '', x, y);
      b.rows.forEach((r, i) => {
        const yy = y + 24 + i * 34, mid = x + w / 2, half = w / 2 - 54;
        text(ctx, r.at, x, yy + 11, { size: 13, weight: 800, color: P.text });
        text(ctx, r.bt, x + w, yy + 11, { size: 13, weight: 800, color: P.text, align: 'right' });
        const mx = Math.max(r.a, r.b, 0.0001);
        rr(ctx, mid - 4 - half, yy + 3, half, 9, 4.5); ctx.fillStyle = P.track; ctx.fill();
        rr(ctx, mid + 4, yy + 3, half, 9, 4.5); ctx.fill();
        const aw = Math.max(5, (half * r.a) / mx), bw = Math.max(5, (half * r.b) / mx);
        rr(ctx, mid - 4 - aw, yy + 3, aw, 9, 4.5); ctx.fillStyle = '#e11d48'; ctx.fill();
        rr(ctx, mid + 4, yy + 3, bw, 9, 4.5); ctx.fillStyle = '#38bdf8'; ctx.fill();
        text(ctx, r.l, mid, yy + 26, { size: 10.5, weight: 600, color: P.muted, align: 'center' });
      });
    },
  },
};

// ---- the whole card -------------------------------------------------------------------------------------------------
const PILL = { gold: ['#fbbf24', '#111827'], silver: ['#e5e7eb', '#111827'], star: ['#ffffff', '#111827'], plain: ['rgba(255,255,255,.88)', '#111827'] };
const HEAD_H = 206, SCORE_H = 134, FOOT_H = 46;

function drawHeader(ctx, spec, img, W) {
  const h = spec.header, th = spec.theme;
  const g = ctx.createLinearGradient(0, 0, W, HEAD_H); g.addColorStop(0, th.c1); g.addColorStop(1, th.c2);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, HEAD_H);
  text(ctx, upper(h.kicker), PAD, 38, { size: 12.5, weight: 600, color: 'rgba(255,255,255,.86)', max: W - 190 });
  text(ctx, h.first, PAD, 76, { size: 30, weight: 500, color: '#fff', max: W - 190 });
  text(ctx, upper(h.last), PAD, 116, { size: 38, weight: 900, color: '#fff', max: W - 170 });
  text(ctx, h.ctx, PAD, 146, { size: 14, weight: 500, color: 'rgba(255,255,255,.94)', max: W - 60 });
  // photo / initials
  const mx = W - PAD - 52, my = 78;
  ctx.save(); ctx.beginPath(); ctx.arc(mx, my, 52, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,.2)'; ctx.fill(); ctx.clip();
  if (img) { const r = Math.max(104 / img.width, 104 / img.height); ctx.drawImage(img, mx - (img.width * r) / 2, my - 52 + 4, img.width * r, img.height * r); }
  ctx.restore();
  if (!img) text(ctx, h.initials, mx, my + 13, { size: 36, weight: 800, color: '#fff', align: 'center' });
  ctx.beginPath(); ctx.arc(mx, my, 52, 0, Math.PI * 2); ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.stroke();
  // tags
  let tx = PAD; const ty = HEAD_H - 40;
  for (const t of spec.tags ?? []) {
    ctx.font = f(12, 800); const tw = ctx.measureText(t.text).width + 22;
    if (tx + tw > W - 130) break;
    const [bg, fg] = PILL[t.kind] ?? PILL.plain;
    rr(ctx, tx, ty, tw, 26, 13); ctx.fillStyle = bg; ctx.fill();
    text(ctx, t.text, tx + 11, ty + 17.5, { size: 12, weight: 800, color: fg });
    tx += tw + 8;
  }
}

function drawBadge(ctx, spec, W) {
  const b = spec.badge, bx = W - PAD - 96, by = HEAD_H - 48;
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.28)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 5;
  rr(ctx, bx, by, 96, 96, 20); ctx.fillStyle = b.color; ctx.fill(); ctx.restore();
  rr(ctx, bx, by, 96, 96, 20); ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.stroke();
  text(ctx, b.value, bx + 48, by + 58, { size: 42, weight: 900, color: '#fff', align: 'center' });
  text(ctx, upper(b.label), bx + 48, by + 78, { size: 10.5, weight: 700, color: '#fff', align: 'center' });
}

function drawStatLine(ctx, line, x, y, P) {
  const n = line.length, cw = 66, w = n * cw;
  rr(ctx, x, y, w, 52, 12); ctx.fillStyle = P.bg; ctx.fill(); ctx.strokeStyle = P.line; ctx.lineWidth = 1; ctx.stroke();
  line.forEach(([k, v], i) => {
    const cx = x + i * cw + cw / 2;
    if (i) { ctx.beginPath(); ctx.moveTo(x + i * cw, y); ctx.lineTo(x + i * cw, y + 52); ctx.stroke(); }
    text(ctx, k, cx, y + 17, { size: 10.5, weight: 600, color: P.muted, align: 'center' });
    text(ctx, v, cx, y + 40, { size: String(v).length > 5 ? 15 : 19, weight: 800, color: P.text, align: 'center' });
  });
}

function drawScoreboard(ctx, spec, W) {
  const s = spec.scoreboard, th = spec.theme;
  const g = ctx.createLinearGradient(0, 0, W, 0); g.addColorStop(0, th.c1); g.addColorStop(0.5, '#0a0e17'); g.addColorStop(1, th.c2);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, SCORE_H);
  const team = (t, left) => {
    const cx = left ? PAD + 28 : W - PAD - 28;
    ctx.beginPath(); ctx.arc(cx, 62, 28, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,.2)'; ctx.fill();
    text(ctx, t.abbrev, cx, 67, { size: 15, weight: 900, color: '#fff', align: 'center' });
    const tx = left ? cx + 38 : cx - 38;
    text(ctx, t.name, tx, 60, { size: 17, weight: 800, color: '#fff', align: left ? 'left' : 'right', max: 120 });
    text(ctx, t.sub, tx, 78, { size: 12, weight: 500, color: 'rgba(255,255,255,.75)', align: left ? 'left' : 'right' });
  };
  team(s.away, true); team(s.home, false);
  text(ctx, upper(s.status), W / 2, 32, { size: 12, weight: 700, color: '#cbd5e1', align: 'center' });
  text(ctx, `${s.away.score} – ${s.home.score}`, W / 2, 78, { size: 44, weight: 900, color: '#fff', align: 'center' });
  text(ctx, s.date, W / 2, 110, { size: 11.5, weight: 500, color: '#cbd5e1', align: 'center', max: W - 2 * PAD });
}

/** Draws the card and returns { canvas, width, height } (pixel size, 2x). */
export async function renderCard(spec) {
  const P = spec.dark ? DARK : LIGHT;
  const W = CARD_W;
  const img = spec.header?.photo ? await loadImage(spec.header.photo) : null;
  if (document.fonts?.load) await Promise.race([Promise.all([document.fonts.load(f(14, 500)), document.fonts.load(f(14, 800)), document.fonts.load(f(14, 900))]), new Promise((r) => setTimeout(r, 1500))]).catch(() => {});
  const probe = document.createElement('canvas').getContext('2d');
  const top = spec.scoreboard ? SCORE_H : HEAD_H;
  const lineH = spec.line ? 52 + 20 : 0;
  let y = top + (spec.scoreboard ? 18 : 16) + lineH;
  const inner = W - PAD * 2;
  const placed = spec.blocks.map((b) => { const h = BLOCKS[b.t].h(b, inner, P); const at = y; y += h + 14; return { b, h, at }; });
  const H = y + 6 + FOOT_H;
  const canvas = document.createElement('canvas');
  canvas.width = W * S; canvas.height = H * S;
  const ctx = canvas.getContext('2d');
  ctx.scale(S, S);
  ctx.fillStyle = P.bg; ctx.fillRect(0, 0, W, H);
  if (spec.scoreboard) drawScoreboard(ctx, spec, W); else drawHeader(ctx, spec, img, W);
  if (spec.badge) drawBadge(ctx, spec, W);
  if (spec.line) drawStatLine(ctx, spec.line, PAD, top + 16, P);
  for (const { b, at } of placed) BLOCKS[b.t].draw(ctx, b, PAD, at, inner, P);
  // footer
  ctx.strokeStyle = P.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, H - FOOT_H + 0.5); ctx.lineTo(W, H - FOOT_H + 0.5); ctx.stroke();
  text(ctx, 'NHL Scorecards', PAD, H - 18, { size: 12.5, weight: 800, color: P.sub });
  text(ctx, 'xdionx.github.io/hockey-visual', W - PAD, H - 18, { size: 12, weight: 500, color: P.muted, align: 'right' });
  void probe;
  return { canvas, width: W * S, height: H * S };
}

// ---- lightbox + share sheet -----------------------------------------------------------------------------------------
const CSS = `dialog.sh-dlg{background:#0a0e17;color:#f1f5f9;border:1px solid #1f2937;border-radius:16px;padding:14px;width:min(560px,calc(100vw - 20px));font-family:${FONT}}
dialog.sh-dlg::backdrop{background:rgba(2,6,14,.75)}
.sh-img{display:block;width:100%;max-height:calc(100dvh - 150px);object-fit:contain;border-radius:10px;background:#111827;min-height:120px}
.sh-bar{display:flex;gap:10px;margin-top:12px}.sh-bar button{flex:1;padding:12px;border-radius:12px;border:1px solid #334155;background:#111827;color:#f1f5f9;font:700 15px ${FONT};cursor:pointer}
.sh-bar button.go{background:#2563eb;border-color:#2563eb;color:#fff}.sh-msg{font-size:13px;color:#94a3b8;margin-top:8px;min-height:18px}`;

let dlg;
function ensureDialog() {
  if (dlg) return dlg;
  const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
  dlg = document.createElement('dialog'); dlg.className = 'sh-dlg'; dlg.setAttribute('aria-label', 'Share card');
  dlg.innerHTML = '<img class="sh-img" alt="Share card preview"><p class="sh-msg" role="status"></p><div class="sh-bar"><button type="button" class="go" data-sh="share">Share…</button><button type="button" data-sh="save">Save image</button><button type="button" data-sh="close">Close</button></div>';
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  document.body.append(dlg);
  return dlg;
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/** Opens the share lightbox for a card spec: renders it, then Share (phone share sheet) or Save image. */
export async function shareCard(spec) {
  const d = ensureDialog();
  const img = d.querySelector('.sh-img'), msg = d.querySelector('.sh-msg'), go = d.querySelector('[data-sh=share]');
  img.removeAttribute('src'); msg.textContent = 'Making your card…'; go.disabled = true;
  if (!d.open) d.showModal();
  let blob;
  try {
    const { canvas } = await renderCard(spec);
    blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('no image'))), 'image/png'));
  } catch (err) { msg.textContent = `Could not make the card (${err.message}).`; return; }
  const file = new File([blob], `${spec.file || 'card'}.png`, { type: 'image/png' });
  img.src = URL.createObjectURL(blob);
  const canShare = !!navigator.canShare?.({ files: [file] });
  go.disabled = false; go.hidden = !canShare;
  msg.textContent = canShare ? '' : 'Tap Save image, then post or text it.';
  d.onclick = async (e) => {
    const k = e.target.closest?.('[data-sh]')?.dataset.sh;
    if (k === 'close') d.close();
    else if (k === 'save') download(blob, file.name);
    else if (k === 'share') { try { await navigator.share({ files: [file], title: spec.header ? `${spec.header.first} ${spec.header.last}` : 'NHL Scorecards' }); } catch (err) { if (err?.name !== 'AbortError') msg.textContent = 'Sharing did not work here, use Save image.'; } }
    else if (e.target === d) d.close();
  };
}
