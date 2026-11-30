// The page a shared goal-replay link opens first (Worker route /share/<gameId>/<eventId>): a tiny HTML page whose title and
// description describe the goal, so a chat app shows "EDM 3 - 2 SEA — L. Draisaitl (25) ..." as the link preview, then sends the
// reader on to the standalone replay page. Pure functions (tests in test/replayShare.test.js).
import { replayHead, replayTitleText } from '../public/game/replay.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Title and description for one goal of a game detail (src/gameDetail.js shape), or null when the game has no such replay. */
export function shareMeta(game, replayId) {
  const g = (game?.scoring ?? []).find((x) => x.replay === replayId);
  if (!g) return null;
  const h = replayHead(game, g);
  const when = `${h.period === 'OT' || /OT$/.test(h.period) ? h.period : `${h.period} period`} ${g.time}`;
  return {
    title: replayTitleText(h),
    description: `${when}. Watch the goal replay: every player's path, the puck and the game clock.`,
  };
}

/** The HTML for a share link: preview tags, then an immediate redirect to `target`. */
export function shareHtml(meta, { target, image }) {
  const t = esc(meta.title), d = esc(meta.description), u = esc(target), i = esc(image);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${t}</title><meta name="description" content="${d}">
<meta property="og:type" content="website"><meta property="og:site_name" content="NHL Scores"><meta property="og:title" content="${t}"><meta property="og:description" content="${d}"><meta property="og:image" content="${i}"><meta property="og:url" content="${u}">
<meta name="twitter:card" content="summary"><meta name="twitter:title" content="${t}"><meta name="twitter:description" content="${d}"><meta name="twitter:image" content="${i}">
<meta http-equiv="refresh" content="0;url=${u}"><link rel="canonical" href="${u}"></head>
<body style="font:16px system-ui;background:#0f1419;color:#fff;padding:24px"><p>${t}</p><p><a style="color:#9cc3ff" href="${u}">Open the replay</a></p><script>location.replace(${JSON.stringify(target)})</script></body></html>`;
}
