// Live data service (Cloudflare Worker) for the hosted site.
//
// GitHub Pages is static and its scheduler runs at most every 5 minutes, so live
// games come from here instead. The Worker answers the same paths as the static
// data/ folder, fetches the NHL API on demand and caches each answer at the edge:
//
//   live game (or a date with a live game) ........ 5 seconds
//   not started yet ................................ 60 seconds
//   finished, from yesterday or today .............. 1 hour (60 seconds while a goal still has no video)
//   finished, 2 or more days old ................... 30 days (never changes)
//
// Routes: /players/<playerId>.json (profile, seasons, last 5 games; 30 minutes), /gamelog/<playerId>/<season>/<2|3>.json (every game of a season; 1 hour), /edge/<playerId>.json (NHL EDGE tracking for skaters; 6 hours), /sat/<gameId>.json (shot attempts per team and which goals have a replay, for the Scores page), /latest.json, /scores/<YYYY-MM-DD>.json, /games/<gameId>.json, /raw/<gameId>.json (the raw
// NHL responses, for the replay simulator), /replay/<gameId>/<eventId>.json (puck and player tracking for one goal, 30 days),
// /share/<gameId>/<eventId> (HTML link-preview page for a shared goal replay, then on to the standalone replay page)
import { normalizeScoreboard } from '../src/normalize.js';
import { normalizeGameDetail } from '../src/gameDetail.js';
import { satSummary } from '../src/sat.js';
import { normalizePlayer } from '../src/player.js';
import { slimSkaterEdge } from '../src/edgeSkater.js';
import { shareMeta, shareHtml } from '../src/replayShare.js';
import { dispatchPublish } from '../src/dispatch.js';
import { slimGameLog } from '../src/gameLog.js';

// Bump this whenever the shape or wording of what src/ produces changes (labels, new fields):
// finished games are cached at the edge for 30 days, so old answers must be left behind.
const CACHE_VERSION = 11;

// The public site, where shared replay links land (GitHub Pages).
const SITE = 'https://xdionx.github.io/hockey-visual/';

const NHL = 'https://api-web.nhle.com/v1';
const SECOND = 1;
const HOUR = 3600;
const DAY = 86400;

/**
 * One goal's tracking sprite (wsr.nhle.com, ~140 frames of every skater, goalie and the puck) in a compact shape:
 * { players: { <key>: [team, sweater, playerId] }, frames: [ { <key>: [x, y] } ] } with x 0..2400 and y 0..1020
 * (12 units per rink foot, origin at the top left corner). The puck's key is "1" and has no player entry.
 */
export function slimTracking(raw) {
  const players = {};
  const frames = (Array.isArray(raw) ? raw : []).map((f) => {
    const out = {};
    for (const [k, v] of Object.entries(f.onIce ?? {})) {
      if (typeof v?.x !== 'number' || typeof v?.y !== 'number') continue;
      out[k] = [Math.round(v.x * 10) / 10, Math.round(v.y * 10) / 10];
      if (v.playerId && !players[k]) players[k] = [v.teamAbbrev, v.sweaterNumber, Number(v.playerId)];
    }
    return out;
  });
  return { players, frames };
}

/** Seconds to cache, from game state and how old the game date is. */
export function ttlFor(state, gameDate, today, settling = false, clipsPending = false) {
  if (state === 'live') return 5 * SECOND;
  // Just ended (NHL state OVER): keep checking each minute until the league marks it FINAL.
  if (state === 'pre' || settling) return 60 * SECOND;
  const ageDays = (Date.parse(`${today}T12:00:00Z`) - Date.parse(`${gameDate}T12:00:00Z`)) / (DAY * 1000);
  if (ageDays >= 2) return 30 * DAY;
  // The NHL posts a goal's video some minutes after the goal, often after a late winner's final horn.
  return clipsPending ? 60 * SECOND : HOUR;
}

/** True while any of these goals is still missing its video. */
const clipsPending = (goals) => (goals ?? []).some((g) => !g.highlightId);

/** Scoreboard TTL: the shortest of its games (an empty date counts as finished). */
export function scoreboardTtl(board, today) {
  const states = board.games.map((g) => g.status.state);
  if (states.includes('live') || board.games.some((g) => g.status.imminent)) return 2 * SECOND; // the scores feed is tiny and shared: keep it as fresh as the NHL's own ~15s updates allow
  if (states.includes('pre') || board.games.some((g) => g.status.settling)) return 60 * SECOND;
  return ttlFor('final', board.date, today, false, board.games.some((g) => clipsPending(g.goals)));
}

async function nhl(path) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${NHL}/${path}`, { headers: { accept: 'application/json', 'user-agent': 'hockey-visual-live/1.0' } });
    if (res.status === 429 && attempt < 2) {
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
      continue;
    }
    if (!res.ok) throw Object.assign(new Error(`NHL API ${res.status} for /${path}`), { status: res.status });
    return res.json();
  }
}

// "Today" in the NHL's sense (it follows North American evenings). Cached briefly.
async function nhlToday() {
  const board = await nhl('score/now');
  return { today: board.currentDate, board };
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, OPTIONS' };

function html(body, ttl) {
  return new Response(body, { headers: { ...CORS, 'content-type': 'text/html; charset=utf-8', 'cache-control': ttl <= 5 ? 'no-store' : `public, max-age=${Math.min(ttl, 300)}` } });
}

function json(body, ttl) {
  return new Response(JSON.stringify(body), {
    headers: {
      ...CORS,
      'content-type': 'application/json; charset=utf-8',
      // Browsers re-ask every time for live data; the edge cache below does the heavy lifting.
      'cache-control': ttl <= 5 ? 'no-store' : `public, max-age=${Math.min(ttl, 300)}`,
      'x-edge-ttl': String(ttl),
    },
  });
}

async function build(path) {
  if (path === '/latest.json') {
    const { today } = await nhlToday();
    return { body: { date: today }, ttl: 60 };
  }
  let m = path.match(/^\/scores\/(\d{4}-\d{2}-\d{2})\.json$/);
  if (m) {
    const { today, board: now } = await nhlToday();
    const raw = m[1] === today ? now : await nhl(`score/${m[1]}`);
    const board = normalizeScoreboard(raw);
    return { body: board, ttl: scoreboardTtl(board, today) };
  }
  m = path.match(/^\/players\/(\d{7,8})\.json$/);
  if (m) return { body: normalizePlayer(await nhl(`player/${m[1]}/landing`)), ttl: 30 * 60 };
  m = path.match(/^\/edge\/(\d{7,8})\.json$/);
  if (m) {
    // NHL EDGE tracking for the player card's Athletic profile. EDGE only updates daily, so cache for hours. 404 when EDGE has nothing (goalies, new players).
    const id = m[1];
    const get = (name) => nhl(`edge/${name}/${id}/now`).catch((err) => (err.status === 404 ? null : Promise.reject(err)));
    const [detail, speed, shot, dist] = await Promise.all(['skater-detail', 'skater-skating-speed-detail', 'skater-shot-speed-detail', 'skater-skating-distance-detail'].map(get));
    const body = slimSkaterEdge(detail, speed, shot, dist);
    if (!body) throw Object.assign(new Error('No EDGE data'), { status: 404 });
    return { body, ttl: 6 * HOUR };
  }
  m = path.match(/^\/log\/(\d{7,8})\/(\d{8})\/([23])\.json$/);
  if (m) {
    // The games a player scored or assisted in that season, for the player card's past-season clips.
    const j = await nhl(`player/${m[1]}/game-log/${m[2]}/${m[3]}`);
    const games = (j.gameLog ?? []).filter((g) => g.goals || g.assists).map((g) => ({ id: g.gameId, date: g.gameDate, home: g.homeRoadFlag === 'H', opp: g.opponentAbbrev, g: g.goals, a: g.assists }));
    return { body: { games }, ttl: 60 * 60 };
  }
  m = path.match(/^\/gamelog\/(\d{7,8})\/(\d{8})\/([23])\.json$/);
  if (m) {
    // Every game of one season (regular season or playoffs) with the NHL box score line, for the player card's game log.
    const j = await nhl(`player/${m[1]}/game-log/${m[2]}/${m[3]}`);
    return { body: slimGameLog(j, m[2], m[3]), ttl: 60 * 60 };
  }
  m = path.match(/^\/share\/(\d{10})\/(\d{1,10})$/);
  if (m) {
    // The page a shared replay link opens: preview tags for chat apps, then on to the standalone page.
    const out = await build(`/games/${m[1]}.json`);
    const meta = out && shareMeta(out.body, `${m[1]}/${m[2]}`);
    if (!meta) return null;
    return { html: shareHtml(meta, { target: `${SITE}replay.html?game=${m[1]}&goal=${m[2]}`, image: `${SITE}icons/apple-touch-icon.png` }), ttl: out.ttl };
  }
  m = path.match(/^\/replay\/(\d{10})\/(\d{1,10})\.json$/);
  if (m) {
    // NHL.com's tracking host only answers requests that look like they come from nhl.com (Dion approved sending that Referer, 2026-11-29).
    const year = Number(m[1].slice(0, 4));
    const res = await fetch(`https://wsr.nhle.com/sprites/${year}${year + 1}/${m[1]}/ev${m[2]}.json`, {
      headers: { accept: 'application/json', referer: 'https://www.nhl.com/', origin: 'https://www.nhl.com', 'user-agent': 'Mozilla/5.0 (compatible; hockey-visual-live/1.0)' },
    });
    if (!res.ok) throw Object.assign(new Error(`Tracking ${res.status}`), { status: res.status === 404 || res.status === 403 ? 404 : 502 });
    const body = slimTracking(await res.json());
    if (body.frames.length < 2) throw Object.assign(new Error('No tracking frames'), { status: 404 });
    return { body, ttl: 30 * DAY };
  }
  m = path.match(/^\/sat\/(\d{10})\.json$/);
  if (m) {
    const pbp = await nhl(`gamecenter/${m[1]}/play-by-play`);
    const state = ['LIVE', 'CRIT', 'OVER'].includes(pbp.gameState) ? 'live' : ['FINAL', 'OFF'].includes(pbp.gameState) ? 'final' : 'pre';
    const today = new Date(Date.now() - 10 * HOUR * 1000).toISOString().slice(0, 10);
    return { body: satSummary(pbp), ttl: ttlFor(state, pbp.gameDate, today) };
  }
  m = path.match(/^\/(games|raw)\/(\d{10})\.json$/);
  if (m) {
    const id = m[2];
    const [box, landing, rightRail, pbp, shifts] = await Promise.all([
      nhl(`gamecenter/${id}/boxscore`), nhl(`gamecenter/${id}/landing`), nhl(`gamecenter/${id}/right-rail`), nhl(`gamecenter/${id}/play-by-play`),
      // Shifts (for on-ice shot attempts) live on the stats API; the box score works without them.
      // A replay never uses them, so it doesn't wait on that slower API.
      m[1] === 'raw' ? null : fetch(`https://api.nhle.com/stats/rest/en/shiftcharts?cayenneExp=gameId=${id}`, { headers: { accept: 'application/json', 'user-agent': 'hockey-visual-live/1.0' } })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    if (m[1] === 'raw') {
      // Only finished games can be replayed; they never change, so they cache for a long time.
      if (!['OFF', 'FINAL'].includes(box.gameState)) throw Object.assign(new Error('Game not finished'), { status: 404 });
      return { body: { box, landing, rightRail, pbp }, ttl: 30 * DAY };
    }
    const game = normalizeGameDetail({ box, landing, rightRail, pbp, shifts });
    const today = new Date(Date.now() - 10 * HOUR * 1000).toISOString().slice(0, 10); // close enough to the NHL day for ageing
    return { body: game, ttl: ttlFor(game.status.imminent ? 'live' : game.status.state, game.gameDate, today, game.status.settling, clipsPending(game.scoring)) };
  }
  return null;
}

export default {
  // Cron (wrangler.toml): every 10 minutes in game hours, start the GitHub publish job,
  // which GitHub's own scheduler runs only a few times a day. See src/dispatch.js.
  async scheduled(event, env, ctx) {
    const out = await dispatchPublish(env.GH_DISPATCH_TOKEN);
    console.log('publish dispatch', JSON.stringify(out));
  },

  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: CORS });
    const url = new URL(request.url);
    // Player headshots for the share image canvas: the NHL image server's own response can't be drawn onto a canvas we
    // export, so pass it through with a CORS header. Only the mugs folder, only .png.
    const mug = url.pathname.match(/^\/mug\/(\d{8})\/([A-Z]{2,3})\/(\d{7,8})\.png$/);
    if (mug) {
      try {
        const up = await fetch(`https://assets.nhle.com/mugs/nhl/${mug[1]}/${mug[2]}/${mug[3]}.png`, { cf: { cacheTtl: 86400, cacheEverything: true } });
        if (!up.ok) return new Response('not found', { status: up.status === 404 ? 404 : 502, headers: CORS });
        return new Response(up.body, { headers: { ...CORS, 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' } });
      } catch (err) {
        return new Response('bad gateway', { status: 502, headers: CORS });
      }
    }
    const cacheKey = new Request(`${url.origin}${url.pathname}?cv=${CACHE_VERSION}`, { method: 'GET' });
    const cache = globalThis.caches?.default;

    const hit = cache && (await cache.match(cacheKey));
    if (hit) return hit;

    try {
      const out = await build(url.pathname);
      if (!out) return new Response(JSON.stringify({ error: 'not found' }), { status: 404, headers: { ...CORS, 'content-type': 'application/json' } });
      const res = out.html ? html(out.html, out.ttl) : json(out.body, out.ttl);
      if (cache) {
        // The edge copy lives for the full TTL even when browsers are told not to store it.
        const edge = new Response(res.clone().body, res);
        edge.headers.set('cache-control', `public, max-age=${out.ttl}`);
        ctx?.waitUntil?.(cache.put(cacheKey, edge));
      }
      return res;
    } catch (err) {
      const status = err.status === 404 ? 404 : 502;
      return new Response(JSON.stringify({ error: err.message }), { status, headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' } });
    }
  },
};
