// Goal replay: redraws NHL puck and player tracking for one goal on the home team's ice, in the box score lightbox.
// Data comes from the Worker (/replay/<gameId>/<eventId>.json, see slimTracking in worker/index.js). If it can't load,
// the lightbox says so and offers NHL.com's own visualizer instead.
import { LIVE_API } from '../config.js';

export const TRACK_W = 2400, TRACK_H = 1020; // tracking units (12 per foot), top left origin
export const FPS = 10;                          // the NHL samples about ten times a second

const cr = (p0, p1, p2, p3, t) => {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
};

/** Position of one tracked thing at fractional frame f: Catmull-Rom between samples so movement is smooth, null when it is off the ice. */
export function positionAt(frames, key, f, smooth = true) {
  const n = frames.length;
  const i = Math.max(0, Math.min(n - 1, Math.floor(f)));
  const t = f - i;
  const a = frames[i][key];
  if (!a) return null;
  const b = frames[Math.min(n - 1, i + 1)][key];
  if (!b || t === 0) return { x: a[0], y: a[1], a: b || t === 0 ? 1 : 1 - t };
  if (!smooth) return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, a: 1 };
  const p0 = frames[Math.max(0, i - 1)][key] ?? a;
  const p3 = frames[Math.min(n - 1, i + 2)][key] ?? b;
  return { x: cr(p0[0], a[0], b[0], p3[0], t), y: cr(p0[1], a[1], b[1], p3[1], t), a: 1 };
}

/** The key of one player's track (by NHL player id), or null. */
export function keyOfPlayer(players, id) {
  return Object.keys(players).find((k) => players[k][2] === Number(id)) ?? null;
}

const apiUrl = (path) => `${LIVE_API.replace(/\/$/, '')}/${path}`;
const cache = new Map();
export function loadReplay(id) {
  if (!LIVE_API) return Promise.reject(new Error('no live API'));
  if (!cache.has(id)) {
    cache.set(id, fetch(apiUrl(`replay/${id}.json`)).then((r) => { if (!r.ok) throw new Error(`replay ${r.status}`); return r.json(); }).catch((e) => { cache.delete(id); throw e; }));
  }
  return cache.get(id);
}

/** Draws the replay into `host` and returns a stop() function. opts: { ice, scorerId, colors: {ABBREV: color}, trail, puckTrail } */
export function mountReplay(host, data, opts) {
  const { frames, players } = data;
  const W = 1800, H = 769, sx = W / TRACK_W, sy = H / TRACK_H;
  host.innerHTML = `<canvas class="rp-canvas" width="${W}" height="${H}"></canvas>
    <div class="rp-bar"><button type="button" class="rp-play" aria-label="Pause">&#10074;&#10074;</button>
    <input class="rp-scrub" type="range" min="0" max="${frames.length - 1}" step="0.01" value="0" aria-label="Replay position">
    <select class="rp-speed" aria-label="Speed"><option value=".5">0.5x</option><option value="1" selected>1x</option><option value="2">2x</option></select>
    <label><input type="checkbox" class="rp-trail" checked> Trail</label></div>`;
  const q = (s) => host.querySelector(s);
  const canvas = q('.rp-canvas'), ctx = canvas.getContext('2d');
  const scrub = q('.rp-scrub'), play = q('.rp-play'), speed = q('.rp-speed'), trailBox = q('.rp-trail');
  const img = new Image();
  if (opts.ice) img.src = `centerice/${opts.ice}.jpg`;
  const scorer = keyOfPlayer(players, opts.scorerId);
  let pos = 0, playing = true, prev = performance.now(), raf = 0, dead = false;

  const trail = (key, f, len, color, w) => {
    const pts = [];
    for (let s = Math.max(0, f - len); s <= f; s += 0.25) {
      const p = positionAt(frames, key, s);
      if (p) pts.push([p.x * sx, p.y * sy, (s - (f - len)) / len]);
    }
    ctx.lineCap = 'round';
    for (let i = 1; i < pts.length; i++) {
      ctx.strokeStyle = color; ctx.globalAlpha = Math.max(0, pts[i][2]) * 0.9; ctx.lineWidth = w * (0.3 + 0.7 * pts[i][2]);
      ctx.beginPath(); ctx.moveTo(pts[i - 1][0], pts[i - 1][1]); ctx.lineTo(pts[i][0], pts[i][1]); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  };

  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#e8f0f6'; ctx.fillRect(0, 0, W, H);
    if (img.complete && img.naturalWidth) ctx.drawImage(img, 0, 0, W, H);
    const fi = Math.min(frames.length - 1, Math.floor(pos));
    if (trailBox.checked) { if (scorer) trail(scorer, pos, 70, '#ffd23f', 9); trail('1', pos, 14, '#111', 5); }
    for (const key of Object.keys(frames[fi])) {
      const info = players[key];
      if (!info) continue;
      const p = positionAt(frames, key, pos);
      if (!p) continue;
      const X = p.x * sx, Y = p.y * sy;
      ctx.globalAlpha = p.a;
      if (key === scorer) { ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(X, Y, 25, 0, 7); ctx.stroke(); }
      ctx.fillStyle = opts.colors?.[info[0]] ?? '#555'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(X, Y, 20, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 20px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(info[1] ?? ''), X, Y + 1);
      ctx.globalAlpha = 1;
    }
    const puck = positionAt(frames, '1', pos);
    if (puck) { ctx.fillStyle = '#111'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(puck.x * sx, puck.y * sy, 10, 0, 7); ctx.fill(); ctx.stroke(); }
    scrub.value = pos;
  }
  function loop(now) {
    if (dead) return;
    const dt = (now - prev) / 1000; prev = now;
    if (playing) {
      pos += dt * FPS * Number(speed.value);
      if (pos >= frames.length - 1) { pos = frames.length - 1; playing = false; play.innerHTML = '&#8635;'; play.setAttribute('aria-label', 'Replay'); }
    }
    draw();
    raf = requestAnimationFrame(loop);
  }
  scrub.addEventListener('input', () => { pos = Number(scrub.value); playing = false; play.innerHTML = '&#9654;'; play.setAttribute('aria-label', 'Play'); });
  play.addEventListener('click', () => {
    if (pos >= frames.length - 1) pos = 0;
    playing = !playing;
    play.innerHTML = playing ? '&#10074;&#10074;' : '&#9654;'; play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    prev = performance.now();
  });
  raf = requestAnimationFrame((t) => { prev = t; loop(t); });
  return () => { dead = true; cancelAnimationFrame(raf); };
}
