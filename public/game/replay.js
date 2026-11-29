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

/** Light temporal low-pass on every track (weights w, 1-2w, w; the puck gets a lighter touch) so tracking jitter doesn't show as shimmer. Ends and gaps stay put. */
export function smoothFrames(frames, w = 0.25) {
  const n = frames.length;
  return frames.map((f, i) => {
    const out = {};
    for (const [k, v] of Object.entries(f)) {
      const a = frames[i - 1]?.[k], b = frames[i + 1]?.[k];
      const wk = k === '1' ? w / 2 : w;
      out[k] = a && b && i > 0 && i < n - 1 ? [v[0] + wk * (a[0] + b[0] - 2 * v[0]), v[1] + wk * (a[1] + b[1] - 2 * v[1])] : v;
    }
    return out;
  });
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

/** Draws the replay into `host` and returns a stop() function. opts: { ice, scorerId, colors: {ABBREV: color}, names: [[playerId, label]], goalText } */
export function mountReplay(host, data, opts) {
  const { players } = data;
  const raw = data.frames;
  const smoothed = smoothFrames(raw);
  let frames = smoothed;
  // The rink picture sits inside a margin so lines, labels and players near the boards aren't squished against the canvas edge.
  const PAD = 56, W = 1400, IW = W - 2 * PAD, IH = Math.round(IW * 598 / 1400), H = IH + 2 * PAD, sx = IW / TRACK_W, sy = IH / TRACK_H;
  const px = (x) => PAD + x * sx, py = (y) => PAD + y * sy;
  host.innerHTML = `<canvas class="rp-canvas" width="${W}" height="${H}"></canvas>
    <div class="rp-bar"><button type="button" class="rp-play" aria-label="Pause">&#10074;&#10074;</button>
    <input class="rp-scrub" type="range" min="0" max="${frames.length - 1}" step="0.01" value="0" aria-label="Replay position">
    <select class="rp-speed" aria-label="Speed"><option value=".25">0.25x</option><option value=".5">0.5x</option><option value="1" selected>1x</option><option value="2">2x</option></select>
    <label><input type="checkbox" class="rp-trail" checked> Trail</label><label><input type="checkbox" class="rp-smooth" checked> Smooth</label></div>`;
  const q = (s) => host.querySelector(s);
  const canvas = q('.rp-canvas'), ctx = canvas.getContext('2d');
  const scrub = q('.rp-scrub'), play = q('.rp-play'), speed = q('.rp-speed'), trailBox = q('.rp-trail'), smoothBox = q('.rp-smooth');
  smoothBox.addEventListener('change', () => { frames = smoothBox.checked ? smoothed : raw; });
  const img = new Image();
  if (opts.ice) img.src = `centerice/${opts.ice}.jpg`;
  const labels = opts.names ?? []; // [[playerId, label]] scorer first, then assists
  const scorer = keyOfPlayer(players, opts.scorerId);
  let pos = 0, playing = true, prev = performance.now(), raf = 0, dead = false;

  // Smoothed positions at 1/DENSE frame steps, built once per track and per smoothing choice, so drawing is lookups, not spline math.
  const DENSE = 6;
  const dense = { on: new Map(), off: new Map() };
  const track = (key) => {
    const cache = smoothBox.checked ? dense.on : dense.off;
    if (!cache.has(key)) {
      const pts = [];
      for (let i = 0; i <= (frames.length - 1) * DENSE; i++) pts.push(positionAt(frames, key, i / DENSE));
      cache.set(key, pts);
    }
    return cache.get(key);
  };
  const at = (key, f) => {
    const pts = track(key), i = Math.min(pts.length - 1, Math.max(0, Math.floor(f * DENSE)));
    const a = pts[i], b = pts[Math.min(pts.length - 1, i + 1)];
    if (!a) return null;
    if (!b) return a;
    const t = f * DENSE - i;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, a: a.a + (b.a - a.a) * t };
  };

  // A trail is drawn as a few fading strokes (not hundreds of tiny ones) so phones keep up.
  const BUCKETS = 14;
  const trail = (key, f, len, color, w) => {
    const pts = track(key), end = Math.floor(f * DENSE), start = Math.max(0, end - len * DENSE);
    if (end - start < 2) return;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = color;
    const per = Math.ceil((end - start) / BUCKETS);
    for (let b = 0, i0 = start; i0 < end; b++, i0 += per) {
      const i1 = Math.min(end, i0 + per), k = (i0 - start) / (end - start);
      ctx.globalAlpha = 0.15 + 0.75 * k; ctx.lineWidth = w * (0.3 + 0.7 * k);
      ctx.beginPath();
      let moved = false;
      for (let i = i0; i <= i1; i++) { const p = pts[i]; if (!p) { moved = false; continue; } if (moved) ctx.lineTo(px(p.x), py(p.y)); else { ctx.moveTo(px(p.x), py(p.y)); moved = true; } }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  };

  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#dbe6ee'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#e8f0f6'; ctx.fillRect(PAD, PAD, IW, IH);
    if (img.complete && img.naturalWidth) ctx.drawImage(img, PAD, PAD, IW, IH);
    const fi = Math.min(frames.length - 1, Math.floor(pos));
    if (trailBox.checked) { if (scorer) trail(scorer, pos, 70, '#ffd23f', 9); trail('1', pos, 14, '#111', 5); }
    for (const key of Object.keys(frames[fi])) {
      const info = players[key];
      if (!info) continue;
      const p = at(key, pos);
      if (!p) continue;
      const X = px(p.x), Y = py(p.y);
      ctx.globalAlpha = p.a;
      if (key === scorer) { ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(X, Y, 25, 0, 7); ctx.stroke(); }
      ctx.fillStyle = opts.colors?.[info[0]] ?? '#555'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(X, Y, 20, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 20px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(info[1] ?? ''), X, Y + 1);
      const li = labels.findIndex((l) => Number(l[0]) === info[2]);
      if (li >= 0) {
        const nm = labels[li][1], dy = li === 0 ? -33 : 38 + (li - 1) * 24;
        ctx.font = 'bold 19px system-ui, sans-serif'; ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.fillStyle = '#111';
        ctx.strokeText(nm, X, Y + dy); ctx.fillText(nm, X, Y + dy);
      }
      ctx.globalAlpha = 1;
    }
    const puck = at('1', pos);
    if (puck) { ctx.fillStyle = '#111'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(px(puck.x), py(puck.y), 10, 0, 7); ctx.fill(); ctx.stroke(); }
    if (pos > frames.length - 1 - FPS * 1.2 && opts.goalText) {
      const k = Math.min(1, (pos - (frames.length - 1 - FPS * 1.2)) / 3);
      ctx.globalAlpha = k; ctx.font = 'bold 64px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(0,0,0,.65)'; ctx.fillStyle = '#ffd23f';
      ctx.strokeText(opts.goalText, W / 2, 70); ctx.fillText(opts.goalText, W / 2, 70); ctx.globalAlpha = 1;
    }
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
