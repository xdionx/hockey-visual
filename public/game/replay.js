// Goal replay: redraws NHL puck and player tracking for one goal on the home team's ice, in the box score lightbox.
// Data comes from the Worker (/replay/<gameId>/<eventId>.json, see slimTracking in worker/index.js). If it can't load,
// the lightbox says so and offers NHL.com's own visualizer instead.
import { LIVE_API } from '../config.js';
import { getData } from '../data.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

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

/** Frames where the puck is within `near` units (about 7.5 ft) of a player's track, for working out who passed to whom. */
const NEAR = 90;
function puckNear(frames, key, i) {
  const a = frames[i]?.[key], b = frames[i]?.['1'];
  return !!(a && b) && Math.hypot(a[0] - b[0], a[1] - b[1]) <= NEAR;
}

/**
 * Pass legs for the assists on a goal. chain = track keys in order from the first passer to the scorer (e.g. [A2, A1, scorer]).
 * Tracking has no pass events, so each leg is found from the puck: walk back from the shot, skip the time the puck stays with a
 * player, then find the last frame it was with the previous one. Returns [{ from, to, f0, f1 }] (frame numbers, from/to are track keys);
 * a leg is dropped when the puck never gets near the passer.
 */
export function passLegs(frames, chain) {
  const legs = [];
  let i = frames.length - 1;
  for (let c = chain.length - 1; c > 0; c--) {
    const to = chain[c], from = chain[c - 1];
    while (i > 0 && !puckNear(frames, to, i)) i--;   // when the puck reached the receiver, at the latest
    while (i > 0 && puckNear(frames, to, i)) i--;    // back out of the receiver's possession
    while (i > 0 && !puckNear(frames, from, i)) i--; // last time the passer had it
    if (!puckNear(frames, from, i)) break;
    let k = i;
    while (k < frames.length - 1 && puckNear(frames, from, k)) k++; // the passer lets go
    let r = k;
    while (r < frames.length - 1 && !puckNear(frames, to, r)) r++;  // the receiver picks it up
    if (!puckNear(frames, to, r) || r <= i) break;
    legs.unshift({ from, to, f0: k - 1, f1: r });
  }
  return legs;
}

/** Track keys of the players on the ice in the last frame (the puck, key "1", is not one). */
export function onIceKeys(frames, players, at = frames.length - 1) {
  const f = frames[Math.max(0, Math.min(at, frames.length - 1))] ?? {};
  return Object.keys(f).filter((k) => k !== '1' && players[k]);
}

/** Which team's players are on the left half of the picture: the one with the lower average x in the first frame. */
export function leftTeam(frames, players) {
  const sum = {};
  for (const [k, v] of Object.entries(frames[0] ?? {})) {
    const t = players[k]?.[0];
    if (!t) continue;
    (sum[t] ??= []).push(v[0]);
  }
  const avg = Object.entries(sum).map(([t, xs]) => [t, xs.reduce((a, b) => a + b, 0) / xs.length]).sort((a, b) => a[1] - b[1]);
  return avg[0]?.[0] ?? null;
}

const ordinal = (p) => ({ 1: '1st', 2: '2nd', 3: '3rd' })[p] ?? p;
const toSec = (t) => { const m = /^(\d+):(\d\d)$/.exec(t ?? ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

/** What the replay title and clock need for one goal (g is an entry of game.scoring). */
export function replayHead(game, g) {
  const scoringSide = game.away.abbrev === g.team ? 'away' : 'home', otherSide = scoringSide === 'away' ? 'home' : 'away';
  const withTotal = (name, n) => (n != null ? `${name} (${n})` : name);
  const elapsed = toSec(g.time), len = /OT/.test(g.period) && game.gameType !== 3 ? 300 : 1200;
  return {
    team: g.team, goals: g.score?.[scoringSide], other: game[otherSide].abbrev, otherGoals: g.score?.[otherSide],
    scorer: withTotal(g.scorer.name, g.scorer.goalsToDate),
    assists: g.assists.map((a) => withTotal(a.name, a.assistsToDate)),
    period: ordinal(g.period), remain: elapsed == null ? null : Math.max(0, len - elapsed),
    onIce: g.onIce ?? null,
    shotType: g.shotType ?? null,
    goalKey: g.replay ? { game: g.replay.split('/')[0], period: g.period, time: g.time } : null,
    drop: g.drop && toSec(g.drop.time) != null ? { remain: Math.max(0, len - toSec(g.drop.time)), x: g.drop.x, y: g.drop.y } : null,
  };
}

/** Title as two lines of HTML: the scoring team and its goals in bold, then who scored and who assisted. */
export function replayTitleHtml(h) {
  const line2 = `${esc(h.scorer)} ${h.assists.length ? `assisted by ${esc(h.assists.join(', '))}` : 'unassisted'}`;
  return `<span class="rp-t1"><b>${esc(h.team)} ${esc(h.goals)}</b> - ${esc(h.otherGoals)} ${esc(h.other)}</span><span class="rp-t2">${line2}</span>`;
}

const puckOf = (frames, i) => frames[i]?.['1'] ?? null;

/** True when a puck position is inside the net: between the goal line and the back of the net at either end (a puck behind the net is further out), within its width. */
const inNet = (p) => !!p && ((p[0] >= 2240 && p[0] <= 2322) || (p[0] >= 78 && p[0] <= 160)) && Math.abs(p[1] - 510) <= 50;

/** The frame where the puck goes into the net (null if the tracking never shows it): the first frame of three in a row with the puck in the net. */
export function goalFrameOf(frames) {
  for (let i = 0; i + 2 < frames.length; i++) {
    if (inNet(puckOf(frames, i)) && inNet(puckOf(frames, i + 1)) && inNet(puckOf(frames, i + 2))) return i;
  }
  return null;
}

/** Colors for the puck line on the final shot: the shot itself, then one per change of direction (none is yellow or black), repeating after four. */
export const DEFLECT_COLORS = ['#2f6fed', '#d6336c', '#0ca678', '#7048e8'];
const RAMP_MIN = 8; // speed (units per frame) below which the puck is just being handled, not shot
const DEFLECT_DEG = 4, SHOT_SPEED = 30; // minimum turn (a clean leg wobbles under 1 degree; the one real shot checked turns 3.5 as it speeds up) and minimum puck speed (units per frame) of a shot leg

/**
 * The final shot leg and where the puck changes direction on it. The leg runs from the last slow frame before the goal to the goal frame;
 * a change is a turn of DEFLECT_DEG or more that the puck keeps for the next step too (one noisy sample is not a change). The last step, into the net, is ignored.
 * Returns { start, changes: [{ f, deg }] } (frame numbers; f is the frame the puck turns at), or null when there is no clear shot.
 */
export function shotChanges(frames, goalFrame, { from = null, minSpeed = SHOT_SPEED } = {}) {
  if (goalFrame == null) return null;
  const step = (i) => { const a = puckOf(frames, i - 1), b = puckOf(frames, i); return a && b ? { d: Math.hypot(b[0] - a[0], b[1] - a[1]), h: Math.atan2(b[1] - a[1], b[0] - a[0]) } : null; };
  let start = from;
  if (start == null) {
    start = goalFrame;
    while (start > 1 && (step(start)?.d ?? 0) >= SHOT_SPEED) start--;
    // The speed-up into the shot belongs to it: keep walking back while the puck is still gaining speed from a standstill-ish start.
    while (start > 1 && (step(start)?.d ?? 0) >= RAMP_MIN && step(start)?.d > (step(start - 1)?.d ?? 0)) start--;
    if (start >= goalFrame - 1) return null;
  }
  const turn = (a, b) => Math.abs(((b - a + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) * 180 / Math.PI;
  const changes = [];
  let first = start + 1;
  if (from == null) while (first < goalFrame && (step(first)?.d ?? 0) < SHOT_SPEED) first++; // the shot's own direction starts where it is really moving; the wind-up turn is not a change
  let ref = step(first)?.h;
  for (let i = first + 1; i < goalFrame; i++) {
    const s = step(i), nx = step(i + 1);
    if (!s || ref == null || s.d < minSpeed) continue;
    const deg = turn(ref, s.h);
    if (deg >= DEFLECT_DEG && (i === goalFrame - 1 || !nx || nx.d < minSpeed || turn(s.h, nx.h) < DEFLECT_DEG)) { changes.push({ f: i - 1, deg: Math.round(deg) }); ref = s.h; }
  }
  return { start, changes };
}

/** Goals whose shot type says the puck was redirected: the line then starts at the last assist's pass instead of the shooter. */
export const isDeflection = (shotType) => /tip|deflect|redirect/i.test(shotType ?? '');

/**
 * The frame of the faceoff puck drop, or null when it isn't in the replay. The play-by-play says the drop came `delta` seconds (give or take
 * a second) before the goal, so look that far back from the goal frame for the puck sitting on the faceoff dot and take the last frame
 * it is still there. If the puck is not tracked until the drop, its first frame on the dot is the drop.
 */
export function dropFrameOf(frames, drop, goalFrame = null, delta = null) {
  if (!drop) return null;
  const onDot = (i) => { const p = puckOf(frames, i); return !!p && Math.hypot(p[0] - drop.x, p[1] - drop.y) <= 45; };
  if (goalFrame != null && delta != null) {
    const E = Math.round(goalFrame - delta * FPS);
    let last = null;
    for (let i = Math.max(0, E - 15); i <= Math.min(frames.length - 1, E + 15); i++) if (onDot(i)) last = i;
    if (last != null) return last;
  }
  const first = frames.findIndex((f) => f['1']);
  const p = first > 0 ? frames[first]['1'] : null;
  return p && Math.hypot(p[0] - drop.x, p[1] - drop.y) <= 90 ? first : null;
}

/**
 * Game clock for the replay as a function of frame: seconds remaining in the period. The play-by-play gives the goal's clock and the
 * clock of the faceoff before it, both in whole seconds (the clock shows the ceiling of the true time left). The tracking gives the
 * frames of the puck drop and of the goal, 10 per second. With both frames, the true time at the drop must satisfy both whole-second
 * windows, so take the middle of what fits; with only the goal, centre the goal's second. Before the drop the clock is stopped.
 */
export function clockModel(head, goalFrame, dropFrame) {
  const R1 = head.remain;
  if (dropFrame != null && head.drop && goalFrame != null && goalFrame > dropFrame) {
    const dt = (goalFrame - dropFrame) / FPS, R0 = head.drop.remain;
    const lo = Math.max(R0 - 1, R1 - 1 + dt), hi = Math.min(R0, R1 + dt);
    const r0 = lo < hi ? (lo + hi) / 2 : R0 - 0.5;
    return (pos) => (pos <= dropFrame ? r0 : Math.max(R1 - 1, r0 - (pos - dropFrame) / FPS));
  }
  const g = goalFrame ?? 0;
  return (pos) => (pos >= g ? R1 - 0.5 : R1 - 0.5 + (g - pos) / FPS);
}

/** { game, goal } from a replay page's query string ("?game=2026020427&goal=1078"), or null. */
export function parseReplayParams(search) {
  const q = new URLSearchParams(search), game = q.get('game'), goal = q.get('goal');
  return /^\d{10}$/.test(game ?? '') && /^\d{1,4}$/.test(goal ?? '') ? { game, goal } : null;
}

/** The title as plain text, for link previews and the share sheet. */
export function replayTitleText(h) {
  return `${h.team} ${h.goals} - ${h.otherGoals} ${h.other} \u2014 ${h.scorer}${h.assists.length ? ` assisted by ${h.assists.join(', ')}` : ' (unassisted)'}`;
}

/** The standalone page for one goal ("<gameId>/<eventId>"), relative to the current site. */
export function replayPageUrl(replayId) {
  const [game, goal] = String(replayId).split('/');
  return new URL(`replay.html?game=${game}&goal=${goal}`, location.href).href;
}

/** The link people share: the Worker's /share page (it carries the goal's title for chat previews, then lands on the standalone page). Without a Worker, the page itself. */
export function replayShareUrl(replayId) {
  return LIVE_API ? `${LIVE_API.replace(/\/$/, '')}/share/${replayId}` : replayPageUrl(replayId);
}

function toast(text) {
  const el = document.createElement('div');
  el.className = 'hv-toast'; el.setAttribute('role', 'status'); el.textContent = text;
  // A modal <dialog> sits in the top layer above everything else on the page, so a toast on <body> would hide behind it.
  (document.querySelector('dialog[open]') ?? document.body).appendChild(el);
  requestAnimationFrame(() => el.classList.add('on'));
  setTimeout(() => { el.classList.remove('on'); setTimeout(() => el.remove(), 300); }, 1800);
}

/** Share the replay: the phone's share sheet where there is one, else copy the link. */
export async function shareReplay(replayId, head) {
  const url = replayShareUrl(replayId), title = head ? replayTitleText(head) : 'Goal replay';
  if (navigator.share) {
    try { await navigator.share({ title, url }); return; } catch (e) { if (e?.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(url); toast('Link copied. Paste it in a message or post.'); }
  catch { window.prompt('Copy this link', url); }
}

const clockText = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

const apiUrl = (path) => `${LIVE_API.replace(/\/$/, '')}/${path}`;
const cache = new Map();
export function loadReplay(id) {
  if (!LIVE_API) return Promise.reject(new Error('no live API'));
  if (!cache.has(id)) {
    cache.set(id, fetch(apiUrl(`replay/${id}.json`)).then((r) => { if (!r.ok) throw new Error(`replay ${r.status}`); return r.json(); }).catch((e) => { cache.delete(id); throw e; }));
  }
  return cache.get(id);
}

const shotCache = new Map();
/** The player's NHL EDGE hardest shots, regular season and playoffs, from season `from` through the goal's (empty when it can't load). */
function loadHardestShots(playerId, goal, from) {
  if (!LIVE_API || !playerId || !goal) return Promise.resolve([]);
  const paths = [];
  for (let y = from; y <= Number(goal.game.slice(0, 4)); y++) for (const type of [2, 3]) paths.push(`shots/${playerId}/${y}${y + 1}/${type}.json`);
  return Promise.all(paths.map((path) => {
    if (!shotCache.has(path)) shotCache.set(path, fetch(apiUrl(path)).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((j) => { if (!j) shotCache.delete(path); return j?.shots ?? []; }));
    return shotCache.get(path);
  })).then((lists) => lists.flat());
}

/** Draws the replay into `host` and returns a stop() function. opts: { ice, scorerId, colors: {ABBREV: color}, names: [[playerId, label]], roster: [[playerId, name, position]], head: replayHead() } */
export function mountReplay(host, data, opts) {
  const { players } = data;
  const raw = data.frames;
  const smoothed = smoothFrames(raw);
  let frames = smoothed;
  // The rink picture sits inside a margin so lines, labels and players near the boards aren't squished against the canvas edge.
  const PAD = 56, W = 1400, IW = W - 2 * PAD, IH = Math.round(IW * 598 / 1400), H = IH + 2 * PAD, sx = IW / TRACK_W, sy = IH / TRACK_H;
  const px = (x) => PAD + x * sx, py = (y) => PAD + y * sy;
  const labels = opts.names ?? []; // [[playerId, label]] scorer first, then assists (first assist = primary)
  const scorer = keyOfPlayer(players, opts.scorerId);
  const roster = new Map((opts.roster ?? []).map((r) => [Number(r[0]), r]));
  // The rink and the panels are light, with white numbers on the dots and white header text: a pale team color
  // (Utah white, light blue) is darkened until white reads on it.
  const darkenForWhite = (c) => {
    const m = /^#([0-9a-f]{6})$/i.exec(String(c ?? ''));
    if (!m) return c ?? '#555';
    let v = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
    const lum = (a) => a.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }).reduce((t, x, i) => t + x * [0.2126, 0.7152, 0.0722][i], 0);
    for (let i = 0; i < 40 && 1.05 / (lum(v) + 0.05) < 3.5; i++) v = v.map((x) => x * 0.93);
    return `#${v.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;
  };
  const colorOf = (team) => darkenForWhite(opts.colors?.[team] ?? '#555');
  // On-ice lists: both teams as they stood when the goal went in, the team on the left of the rink at the left.
  const assistKeys = labels.slice(1).map((l) => keyOfPlayer(players, l[0]));
  const role = new Map([[scorer, 'G'], ...assistKeys.map((k, i) => [k, 'A' + (i + 1)])]);
  const roleOf = (r) => (role.get(r.k) ?? ((opts.scorerId != null && r.id === opts.scorerId) ? 'G' : labels.slice(1).findIndex((l) => l[0] === r.id) >= 0 ? 'A' + (labels.slice(1).findIndex((l) => l[0] === r.id) + 1) : undefined));
  const teams = [...new Set(Object.values(players).map((v) => v[0]))];
  const left = leftTeam(raw, players) ?? teams[0];
  // The sprite runs several seconds past the goal and line changes happen then, so read the lists at the goal itself.
  const listFrame = goalFrameOf(raw) ?? Math.max(0, raw.length - 1 - FPS * 4);
  const panelHtml = (team) => {
    if (!team || !roster.size) return '';
    // The play-by-play's on-ice list (head.onIce) wins; without it, whoever the tracking shows at the goal.
    const fromPbp = opts.head?.onIce;
    const trackRows = onIceKeys(raw, players, listFrame).filter((k) => players[k][0] === team).map((k) => ({ k, num: players[k][1], id: players[k][2], pos: roster.get(players[k][2])?.[2] ?? '' }));
    const rows = (fromPbp ? fromPbp.filter((x) => x.team === team).map((x) => ({ k: x.id, num: x.num ?? '', id: x.id, pos: roster.get(x.id)?.[2] || x.pos })) : trackRows).map((x) => {
      const r = roster.get(x.id), pos = x.pos;
      return { k: x.k, num: x.num, name: r?.[1] ?? `#${x.num}`, pos, g: pos === 'G', img: r?.[3] ?? null };
    }).sort((a, b) => ('CLRD'.indexOf(a.pos[0]) === -1 ? 9 : 'CLRD'.indexOf(a.pos[0])) - ('CLRD'.indexOf(b.pos[0]) === -1 ? 9 : 'CLRD'.indexOf(b.pos[0])) || a.num - b.num).sort((a, b) => a.g - b.g);
    const cls = (r) => roleOf(r) === 'G' ? ' rp-scorer' : roleOf(r) ? ' rp-assist' : '';
    const tag = (r) => roleOf(r) === 'G' ? `${r.pos} · goal` : roleOf(r) ? `${r.pos} · assist ${roleOf(r)[1]}` : r.pos;
    return `<div class="rp-panel"><div class="rp-ph" style="background:${esc(colorOf(team))}">${esc(team)} on ice</div>${rows.map((r) =>
      `<div class="rp-row${cls(r)}"><span class="rp-av${r.g ? ' g' : ''}${roleOf(r) === 'G' ? ' sc' : ''}${r.img ? '' : ' np'}" style="--tc:${esc(colorOf(team))}">${r.img ? `<span class="rp-face"><img src="${esc(r.img)}" alt="" loading="lazy" onerror="this.parentNode.parentNode.classList.add('np');this.parentNode.remove()"></span>` : ''}<b>${esc(r.num)}</b></span><span class="rp-nm"><b>${esc(r.name)}</b><i>${esc(tag(r))}</i></span></div>`).join('')}</div>`;
  };
  const other = teams.find((t) => t !== left);
  const lists = roster.size ? [panelHtml(left), panelHtml(other)] : ['', ''];
  const clockHead = opts.head && opts.head.remain != null ? opts.head : null;
  host.innerHTML = `<div class="rp-clock-row">${clockHead ? '<span class="rp-clock"></span>' : ''}<span class="rp-mph"></span></div><div class="rp-stage">${lists[0]}<canvas class="rp-canvas" width="${W}" height="${H}"></canvas>${lists[1]}</div>
    <div class="rp-bar"><button type="button" class="rp-play" aria-label="Pause">&#10074;&#10074;</button>
    <input class="rp-scrub" type="range" min="0" max="${frames.length - 1}" step="0.01" value="0" aria-label="Replay position">
    <select class="rp-speed" aria-label="Speed"><option value=".25">0.25x</option><option value=".5">0.5x</option><option value="1" selected>1x</option><option value="2">2x</option></select>
    <label><input type="checkbox" class="rp-trail" checked> Trail</label><label><input type="checkbox" class="rp-smooth" checked> Smooth</label>${assistKeys.some(Boolean) ? '<label><input type="checkbox" class="rp-pass" checked> Passes</label>' : ''}</div>`;
  const q = (s) => host.querySelector(s);
  const clockEl = q('.rp-clock');
  // Shot speed, estimated from the puck's frames; very hard shots wait for NHL EDGE (see shotReadout).
  const mphEl = q('.rp-mph');
  let crossFrame = null;
  // Loaded here, not at the top: the deployed site has src/ one level up from game/, the repo two (Node tests import this file).
  import('../src/shotSpeed.js').then(async ({ estimateShot, lineCrossing, shotReadout, SHOT_MPH_MILESTONE, EDGE_FIRST_SEASON }) => {
    const estimate = estimateShot(raw, opts.head?.shotType), goal = opts.head?.goalKey;
    crossFrame = lineCrossing(raw);
    const shots = Math.round(estimate?.mph ?? 0) > SHOT_MPH_MILESTONE ? await loadHardestShots(opts.scorerId, goal, EDGE_FIRST_SEASON) : [];
    const out = shotReadout(estimate, shots, goal);
    if (estimate) mphEl.dataset.confidence = estimate.confidence; // not displayed; for checking
    if (out) mphEl.innerHTML = out.measured ? `<b>Shot ${out.mph} mph</b><i>measured by NHL EDGE</i>` : `<b>Shot \u2248 ${out.mph} mph</b><i>approximate, from ~10 frames a second</i>`;
  }).catch(() => {});
  const goalFrame = goalFrameOf(raw) ?? Math.max(0, raw.length - 1 - FPS * 4); // the puck crossing the goal line (if the tracking lost the puck, about where goals sit in the sprite)
  const dropFrame = clockHead?.drop ? dropFrameOf(raw, clockHead.drop, goalFrame, clockHead.drop.remain - clockHead.remain) : null;
  const clockAt = clockHead ? clockModel(clockHead, goalFrame, dropFrame) : null;
  const canvas = q('.rp-canvas'), ctx = canvas.getContext('2d');
  const scrub = q('.rp-scrub'), play = q('.rp-play'), speed = q('.rp-speed'), trailBox = q('.rp-trail'), smoothBox = q('.rp-smooth'), passBox = q('.rp-pass');
  const legs = passLegs(raw, [...assistKeys.slice().reverse(), scorer].filter(Boolean));
  smoothBox.addEventListener('change', () => { frames = smoothBox.checked ? smoothed : raw; });
  const img = new Image();
  if (opts.ice) img.src = `centerice/${opts.ice}.jpg`;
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

  // The puck line on the final shot changes color where the puck changes direction (a deflection, tip or redirect).
  const gf = goalFrameOf(raw);
  const deflected = isDeflection(opts.head?.shotType);
  const lastLeg = legs.length && legs[legs.length - 1].to === scorer ? legs[legs.length - 1] : null;
  const shot = deflected && lastLeg ? shotChanges(raw, gf, { from: lastLeg.f0, minSpeed: 8 }) : shotChanges(raw, gf);
  const puckColorAt = (f) => {
    if (!shot || f < shot.start) return null;
    return DEFLECT_COLORS[shot.changes.filter((c) => f >= c.f).length % DEFLECT_COLORS.length];
  };

  // A trail is drawn as a few fading strokes (not hundreds of tiny ones) so phones keep up.
  const BUCKETS = 14;
  const trail = (key, f, len, color, w, colorAt) => {
    const pts = track(key), end = Math.floor(f * DENSE), start = Math.max(0, end - len * DENSE);
    if (end - start < 2) return;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const per = Math.ceil((end - start) / BUCKETS);
    for (let b = 0, i0 = start; i0 < end; b++, i0 += per) {
      const i1 = Math.min(end, i0 + per), k = (i0 - start) / (end - start);
      ctx.strokeStyle = colorAt?.((i0 + Math.min(end, i0 + per)) / 2 / DENSE) ?? color;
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
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff'; ctx.fillRect(PAD, PAD, IW, IH);
    if (img.complete && img.naturalWidth) ctx.drawImage(img, PAD, PAD, IW, IH);
    const fi = Math.min(frames.length - 1, Math.floor(pos));
    if (trailBox.checked) { if (scorer) trail(scorer, pos, 70, '#ffd23f', 9); trail('1', pos, deflected && shot ? Math.max(14, pos - shot.start + 1) : 14, '#111', 5, puckColorAt); }
    if (passBox?.checked) for (const l of legs) {
      if (pos < l.f0 || (deflected && shot && l === lastLeg)) continue; // a tip's last pass is drawn as the colored shot line
      const fade = pos > l.f1 ? Math.max(0, 1 - (pos - l.f1) / (FPS * 1.5)) : 1;
      if (fade <= 0) continue;
      // The dashes follow the puck itself from the pass until the next player has it, then stop.
      const pts = track('1'), i0 = Math.floor(l.f0 * DENSE), i1 = Math.floor(Math.min(pos, l.f1) * DENSE);
      ctx.save(); ctx.globalAlpha = 0.9 * fade; ctx.setLineDash([14, 10]); ctx.lineDashOffset = -pos * 6; ctx.strokeStyle = '#e8a600'; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath();
      let moved = false, last = null, prev = null;
      const add = (q) => { if (!q) return; if (moved) ctx.lineTo(px(q.x), py(q.y)); else { ctx.moveTo(px(q.x), py(q.y)); moved = true; } prev = last; last = q; };
      add(at(l.from, l.f0)); // the line starts on the passer and ends on the receiver, with the puck's own path in between
      for (let i = i0; i <= i1; i++) add(pts[i]);
      if (pos >= l.f1) add(at(l.to, l.f1));
      ctx.stroke(); ctx.setLineDash([]);
      if (pos >= l.f1 && prev && last) {
        const X1 = px(last.x), Y1 = py(last.y), ang = Math.atan2(py(last.y) - py(prev.y), px(last.x) - px(prev.x));
        ctx.fillStyle = '#e8a600'; ctx.beginPath(); ctx.moveTo(X1, Y1); ctx.lineTo(X1 - 18 * Math.cos(ang - .45), Y1 - 18 * Math.sin(ang - .45)); ctx.lineTo(X1 - 18 * Math.cos(ang + .45), Y1 - 18 * Math.sin(ang + .45)); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
    for (const key of Object.keys(frames[fi])) {
      const info = players[key];
      if (!info) continue;
      const p = at(key, pos);
      if (!p) continue;
      const X = px(p.x), Y = py(p.y);
      ctx.globalAlpha = p.a;
      if (key === scorer) { ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(X, Y, 25, 0, 7); ctx.stroke(); }
      ctx.fillStyle = colorOf(info[0]); ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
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
    if (trailBox.checked && shot) shot.changes.forEach((c, n) => { // a ring where the puck changes direction, while its trail still shows
      const age = pos - c.f, p = at('1', c.f);
      if (!p || age < 0 || age > 14) return;
      ctx.globalAlpha = 0.25 + 0.75 * (1 - age / 14); ctx.fillStyle = '#fff'; ctx.strokeStyle = DEFLECT_COLORS[(n + 1) % DEFLECT_COLORS.length]; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(px(p.x), py(p.y), 9, 0, 7); ctx.fill(); ctx.stroke(); ctx.globalAlpha = 1;
    });
    const puck = at('1', pos);
    if (puck) { ctx.fillStyle = '#111'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(px(puck.x), py(puck.y), 10, 0, 7); ctx.fill(); ctx.stroke(); }
    if (clockEl) {
      const left = Math.max(0, Math.ceil(clockAt(Math.min(pos, goalFrame)) - 1e-9)); // the clock shows the ceiling of the time left; it stops when the puck crosses the line
      const t = `${clockHead.period}  ${clockText(left)}`;
      if (clockEl.textContent !== t) clockEl.textContent = t;
      clockEl.classList.toggle('done', pos >= goalFrame);
    }
    mphEl.classList.toggle('on', crossFrame != null && pos >= crossFrame); // appears once the puck is in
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
  const stop = () => { dead = true; cancelAnimationFrame(raf); };
  // Handle for the video overlay (see initVideo): drive the sprite from outside, in frames.
  const setPlaying = (on) => { playing = on; play.innerHTML = on ? '&#10074;&#10074;' : '&#9654;'; play.setAttribute('aria-label', on ? 'Pause' : 'Play'); prev = performance.now(); };
  return Object.assign(stop, {
    seek: (f) => { pos = Math.max(0, Math.min(frames.length - 1, f)); prev = performance.now(); },
    setPlaying, isPlaying: () => playing, position: () => pos, goalFrame,
  });
}

/**
 * The goal's sprite small in the top-left corner of a video lightbox (clear of the score bug), with a bar under the video.
 * The sprite follows the clock of the clip in `frame` (frame.hvClip, see videoPlayer.js): it waits out ads and pauses with the video. Each clip starts
 * at a different point in the play, so the nudge buttons line the two up by eye.
 * `lb` is the <dialog>, `frame` the element holding the video. Returns a function that removes the overlay.
 */
export function mountVideoOverlay(lb, frame, data, opts) {
  frame.classList.add('has-ov');
  const box = document.createElement('div'); box.className = 'lb-ov rp-ov'; frame.appendChild(box);
  const ctl = mountReplay(box, data, { ...opts, head: null });
  ctl.setPlaying(false); // the video's clock drives it, frame by frame
  const clip = frame.hvClip;
  box.hidden = true;
  const bar = document.createElement('div'); bar.className = 'lb-ov-bar';
  const k = (key) => `<kbd>${key}</kbd>`;
  bar.innerHTML = `<span>Sprite</span><button type="button" data-n="-5">&minus;0.5s ${k('-')}</button><button type="button" data-n="5">+0.5s ${k('+')}</button><output class="lb-ov-off"></output><button type="button" data-a="both"><span class="t">Pause both</span> ${k('[')}</button><button type="button" data-a="hold" title="Freeze the sprite while the video plays on, to line them up"><span class="t">Pause sprite</span> ${k(']')}</button><button type="button" data-a="restart">Restart both ${k('R')}</button><button type="button" data-a="corner" title="Move the sprite: 1 upper left, 2 upper right, 3 lower left, 4 lower right, backtick cycles">Corner ${k('1-4 \u0060')}</button><button type="button" data-a="show">Hide</button>`;
  lb.appendChild(bar); lb.classList.add('has-ovbar'); // the dialog is sized to leave room for the bar, so it is always in view
  const offOut = bar.querySelector('.lb-ov-off'), bothBtn = bar.querySelector('[data-a=both]'), holdLabel = bar.querySelector('[data-a=hold] .t');
  // The offset (in frames) of the sprite from the video's clock, saved per clip (by its replay id).
  const KEY = 'hv-ov-offsets2';
  const saved = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
  let offset = Number(saved()[opts.clipKey]) || 0, held = null, hide = false, raf = 0;
  const showOffset = () => { offOut.textContent = offset ? `${offset > 0 ? '+' : '\u2212'}${(Math.abs(offset) / FPS).toFixed(1)}s` : ''; };
  const setOffset = (n) => { offset = Math.round(n); localStorage.setItem(KEY, JSON.stringify({ ...saved(), [opts.clipKey]: offset })); showOffset(); };
  showOffset();
  const follow = () => {
    const t = clip.time(); // null while loading or during an ad: no sprite then
    box.hidden = hide || t == null;
    if (t != null) ctl.seek(held ?? t * FPS + offset);
    bothBtn.hidden = !clip.controllable;
    const label = clip.paused() ? 'Play both' : 'Pause both';
    if (bothBtn.firstChild.textContent !== label) bothBtn.firstChild.textContent = label;
    raf = requestAnimationFrame(follow);
  };
  // Which corner the sprite sits in (1 upper left, 2 upper right, 3 lower left, 4 lower right); kept for next time.
  const CORNER = 'hv-ov-corner';
  const setCorner = (n) => { box.dataset.corner = n; localStorage.setItem(CORNER, String(n)); };
  setCorner(Number(localStorage.getItem(CORNER)) >= 1 && Number(localStorage.getItem(CORNER)) <= 4 ? Number(localStorage.getItem(CORNER)) : 1);
  const act = {
    corner: () => setCorner(Number(box.dataset.corner) % 4 + 1),
    nudge: (n) => { setOffset(offset + n); if (held != null) held += n; },
    both: () => { if (clip.controllable) clip[clip.paused() ? 'play' : 'pause'](); },
    hold: () => { // letting go keeps the shift, so holding the sprite until the video catches up lines the two up
      const t = clip.time();
      if (t == null) return;
      if (held == null) held = ctl.position(); else { setOffset(held - t * FPS); held = null; }
      holdLabel.textContent = held == null ? 'Pause sprite' : 'Resume sprite';
    },
    show: () => { hide = !hide; showBtn.textContent = hide ? 'Show' : 'Hide'; },
    restart: () => { held = null; holdLabel.textContent = 'Pause sprite'; clip.restart(); },
  };
  const showBtn = bar.querySelector('[data-a=show]');
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.n) act.nudge(Number(b.dataset.n)); else act[b.dataset.a]?.();
  });
  // Hotkeys work while the page has focus, the in-page player included (not the fallback iframe).
  const keys = { '+': () => act.nudge(5), '=': () => act.nudge(5), '-': () => act.nudge(-5), r: act.restart, '[': act.both, ']': act.hold, 1: () => setCorner(1), 2: () => setCorner(2), 3: () => setCorner(3), 4: () => setCorner(4), '`': act.corner };
  const onKey = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.target.closest?.('input, select, textarea')) return;
    const fn = keys[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (fn) { e.preventDefault(); fn(); }
  };
  document.addEventListener('keydown', onKey);
  follow();
  return () => { document.removeEventListener('keydown', onKey); cancelAnimationFrame(raf); ctl(); bar.remove(); lb.classList.remove('has-ovbar'); box.remove(); frame.classList.remove('has-ov'); };
}

/**
 * The video lightbox's title for one goal, as HTML (g is an entry of game.scoring): the scoring team's logo, the scorer and team in bold caps,
 * then the score with the scoring team bold, the period and time, and the assists.
 */
export function goalLabelHtml(game, g) {
  const side = game.away.abbrev === g.team ? 'away' : 'home', score = g.score ?? {};
  const withTotal = (name, n) => (n != null ? `${name} (${n})` : name);
  const sc = (s) => `${s === side ? '<b>' : ''}${esc(game[s].abbrev)} ${esc(score[s])}${s === side ? '</b>' : ''}`;
  const per = g.period === 'SO' ? 'SO' : g.period === 'OT' ? 'OT' : /^\d+$/.test(String(g.period)) ? `P${g.period}` : esc(g.period ?? '');
  const darkSrc = game[side].darkLogo ?? game[side].logo?.replace('_light.', '_dark.'); // the lightbox title is on black
  const logo = darkSrc ? `<img class="gl-logo" src="${esc(darkSrc)}" alt="" onerror="this.remove()">` : '';
  const ast = g.assists?.length ? g.assists.map((a) => esc(withTotal(a.name, a.assistsToDate))).join(', ') : 'Unassisted';
  return `<span class="gl-t1">${logo}<b>${esc(withTotal(g.scorer.name, g.scorer.goalsToDate))} \u2014 ${esc(g.team)}</b></span><span class="gl-t2">${sc('away')} \u2013 ${sc('home')} \u00b7 ${per}${g.period === 'SO' ? '' : `, ${esc(g.time)}`} \u00b7 ${ast}</span>`;
}

/**
 * The sprite overlay for a video link that carries data-ov-replay="<gameId>/<eventId>" (and, as a fallback to find the goal, data-goal-time/team/period).
 * Loads the game and the tracking, then calls mountVideoOverlay. Resolves to its remove function, or null when the overlay isn't available (the video plays as before).
 * `isCurrent()` says whether this video is still the one showing, so a slow load doesn't draw over the next goal.
 */
export async function addGoalOverlay(lb, frame, link, isCurrent) {
  const d = link.dataset, gameId = d.ovGame || d.ovReplay?.split('/')[0];
  if (!gameId) return null;
  try {
    const game = await getData(`games/${gameId}.json`);
    if (!isCurrent() || !lb.open) return null;
    const goals = game?.scoring ?? [];
    const clock = (t) => String(t ?? '').replace(/^0/, '');
    const g = (d.ovReplay && goals.find((x) => x.replay === d.ovReplay)) || goals.find((x) => clock(x.time) === clock(d.goalTime) && String(x.period) === String(d.goalPeriod) && (!d.goalTeam || x.team === d.goalTeam));
    if (!g) return null;
    if (!d.videoLabel) { // a clip button that came without a label (player cards): the title is built from the game itself
      const ttl = lb.querySelector('#lightbox-title');
      if (ttl) { ttl.innerHTML = goalLabelHtml(game, g); ttl.classList.add('gl-title'); }
    }
    const replayId = d.ovReplay || g.replay;
    if (!replayId) return null;
    const data = await loadReplay(replayId);
    if (!isCurrent() || !lb.open || !frame.hvClip) return null;
    const c = (await import('./core.js')).teamColors(game, { dark: true }), { iceKey } = await import('./rink.js');
    return mountVideoOverlay(lb, frame, data, { clipKey: replayId, ice: iceKey(game), scorerId: g.scorer.id, colors: { [game.away.abbrev]: c.away, [game.home.abbrev]: c.home }, names: [[g.scorer.id, g.scorer.name], ...g.assists.map((a) => [a.id, `${a.name} (A)`])] });
  } catch { return null; }
}
