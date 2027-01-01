import { getData, getStatic, LIVE_REFRESH_MS, live, later, cancelLater } from './data.js';
import { teamLink, teamColors, strengthBadge, onColor, lineCompareHtml, allSkaters, allGoalies, byRating, headshot, ratingColor, signed } from './game/core.js';
import { iceKey } from './game/rink.js';
import { loadReplay, mountReplay, addGoalOverlay, goalLabelHtml, replayHead, replayTitleHtml, shareReplay } from './game/replay.js';
import { playClip, stopClip } from './game/videoPlayer.js';
import { firstsFor } from './firsts.js';
import { FIRST_LABEL } from './src/firsts.js';
import { teamAudio, radioOpen } from './horn.js'; // horn.js also watches for goals in games with a horn on, on every page
import { getDelay, delayScores, delayButton, onDelayChange, delayable } from './delay.js';
import { clockSpan, startClocks } from './clock.js';
import { pushSnapshot, trimSnapshots, pickSnapshot, delayLabel } from './src/delayBuffer.js';
import { playerIndex, linkPlayers, installPlayerLinks, playerLink } from './player/link.js';
import { loadSeason } from './player/store.js';
import { seasonOf } from './src/seasonStats.js';
import { predictGame } from './src/predict.js';
import { notablePlayers, notableRole, missingTop } from './src/lineupAlert.js';
import { noVigAway, edge, BOOK_NAMES } from './src/odds.js';
import { lineView } from './src/spread.js';
import { lastGameDate, gapNote } from './src/gameDays.js';
import { gameSteals } from './src/goalieSteal.js';
import { comeback } from './src/comeback.js';

const $ = (s) => document.querySelector(s);
const dateInput = $('#date');
const gamesEl = $('#games');
let refreshTimer = null;
let current = null; // the scoreboard on screen (games with a data delay are held back to an older refresh)
let latest = null; // the newest scoreboard fetched

// Cards: goals are a scrolling strip; the button opens the full list (remembered per game).
const store = (k, v) => { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch { return null; } };
const openGames = new Set(); // cards the user expanded

// Favorite teams (any number), saved only in this browser. Their games always sit at the top.
const FAV_KEY = 'favTeams';
const favorites = new Set((() => { try { return JSON.parse(store(FAV_KEY) || '[]'); } catch { return []; } })());
const isFav = (game) => favorites.has(game.away.abbrev) || favorites.has(game.home.abbrev);
function toggleFavorite(abbrev) {
  if (favorites.has(abbrev)) favorites.delete(abbrev); else favorites.add(abbrev);
  store(FAV_KEY, JSON.stringify([...favorites]));
}
// Hide scores: off, favorites only, or all games. A card can be revealed on its own (this visit only).
const HIDE_KEY = 'hideScores';
let hideMode = ['fav', 'all'].includes(store(HIDE_KEY)) ? store(HIDE_KEY) : 'off';
const revealed = new Set();
window.__revealedGames = revealed; // horn.js stays quiet for hidden games only
const spoiled = (game) => started(game) && !revealed.has(game.id) && (hideMode === 'all' || (hideMode === 'fav' && isFav(game)));
const HIDE_LABEL = { off: 'Scores: shown', fav: 'Scores: favorites hidden', all: 'Scores: all hidden' };
function syncHideBtn() { const b = $('#hideScores'); if (b) { b.textContent = HIDE_LABEL[hideMode]; b.dataset.mode = hideMode; } }
/** Live games first, then upcoming, finished last; favorite teams' games above all of them. Ties keep the schedule order. */
const STATE_ORDER = { live: 0, pre: 1, postponed: 2, final: 3 };
function ordered(games) {
  return games.map((g, i) => ({ g, i })).sort((a, b) => (isFav(b.g) - isFav(a.g))
    || ((STATE_ORDER[a.g.status.state] ?? 1) - (STATE_ORDER[b.g.status.state] ?? 1)) || a.i - b.i).map((x) => x.g);
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function shiftDate(iso, days) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The browser tab title carries the date being shown. */
function setTitle(iso) {
  const short = new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  document.title = `NHL Scores · ${short}`;
}

function prettyDate(iso) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function statusText(game) {
  if (game.status.state === 'pre') {
    return new Date(game.startTimeUTC).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  }
  if (game.status.state === 'final' && spoiled(game)) return 'Final'; // no "Final/OT" giveaway
  return game.status.label;
}

/** Bar color by game state: grey = not live, blue = live, orange = last 5 min of the 3rd or any OT/SO, red = final. */
function phase(game) {
  const st = game.status.state;
  if (st === 'final') return 'final';
  if (st !== 'live') return 'idle';
  const label = game.status.label || '';
  if (/OT|Shootout|SO\b/i.test(label)) return 'late';
  if (/^3rd Intermission/i.test(label)) return 'late'; // a live game after the 3rd is heading to OT
  const m = label.match(/^3rd\s+(\d+):(\d+)$/);
  if (m && Number(m[1]) * 60 + Number(m[2]) <= 300) return 'late';
  return 'live';
}

const started = (game) => game.status.state !== 'pre' && game.status.state !== 'postponed';
const sideOf = (game, abbrev) => (abbrev === game.away.abbrev ? 'away' : 'home');
/** Text color that reads on a team color. */
const initials = (g) => `${(g.scorer.firstName || g.scorer.name || '?')[0]}${(g.scorer.lastName || '')[0] ?? ''}`.toUpperCase();

// Shot attempts per game come from a small separate feed (the scoreboard doesn't have them).
const satById = new Map();
const satHist = new Map(); // gameId -> timestamped SAT refreshes, for the data delay
/** SAT as of this game's data delay. */
const satAt = (id) => (getDelay(id) ? pickSnapshot(satHist.get(id) ?? [], getDelay(id) * 1000, Date.now())?.data : null) ?? satById.get(id);
async function loadSat(games) {
  let changed = false;
  await Promise.all(games.filter((g) => started(g) && (g.status.state === 'live' || !satById.has(g.id))).map(async (g) => {
    try {
      const sat = await getData(`sat/${g.id}.json`);
      if (sat && JSON.stringify(sat) !== JSON.stringify(satById.get(g.id))) {
        satById.set(g.id, sat); changed = true;
        const h = satHist.get(g.id) ?? [];
        satHist.set(g.id, trimSnapshots(pushSnapshot(h, sat, Date.now()), Date.now(), (getDelay(g.id) + 75) * 1000));
      }
    } catch { /* SAT is a bonus: the scores still show without it */ }
  }));
  return changed;
}

// "Goalie stole it" and Top performers need the box score (the scoreboard has no player ratings); only for finished games.
const stealsById = new Map(); // gameId -> goalies, see src/goalieSteal.js
const backById = new Map(); // gameId -> comeback or null, see src/comeback.js
const topById = new Map(); // gameId -> the three best-rated players, ranked like the Game page
async function loadSteals(games) {
  let changed = false;
  await Promise.all(games.filter((g) => g.status.state === 'final' && (g.status.settling || !stealsById.has(g.id))).map(async (g) => {
    try {
      const d = await getData(`games/${g.id}.json`);
      if (d?.status?.state !== 'final') return;
      const list = gameSteals(d);
      const back = comeback(d);
      if (JSON.stringify(back) !== JSON.stringify(backById.get(g.id) ?? null)) changed = true;
      backById.set(g.id, back);
      const top = [...allSkaters(d), ...allGoalies(d)].sort(byRating).slice(0, 3);
      if (JSON.stringify([list, top]) !== JSON.stringify([stealsById.get(g.id) ?? [], topById.get(g.id) ?? []])) changed = true;
      stealsById.set(g.id, list);
      topById.set(g.id, top);
    } catch { /* a bonus: the scores still show without it */ }
  }));
  return changed;
}

/** The three best players of a finished game by our rating, under the expanded goals list. */
function topPerformers(game, tc) {
  const top = topById.get(game.id);
  if (game.status.state !== 'final' || spoiled(game) || !top?.length) return '';
  const line = (p) => (p.position === 'G' ? `${p.saves}/${p.shotsAgainst} saves${p.gsax != null ? ` · ${signed(Number(p.gsax.toFixed(1)))} GSAx` : ''}` : `${p.goals} G · ${p.assists} A · ${p.sog} SOG`);
  return `<section class="tp"><h3>Top performers</h3>${top.map((p, i) => `<div class="tp-row" style="--team:${tc[p.side]};--on:${onColor(tc[p.side])}"><i>${i + 1}</i>${headshot(p, 'tp-face')}<span class="tp-who"><strong>${playerLink(p.id, p.fullName)}</strong><small>${esc(p.team)} · ${line(p)}</small></span><b class="tp-rate" style="background:${ratingColor(p.rating)}">${p.rating.toFixed(1)}</b></div>`).join('')}</section>`;
}

function backLine(game, tc) {
  const c = backById.get(game.id);
  if (!c || spoiled(game)) return '';
  // "Of the night" waits for the whole slate, so the tag never moves from one card to another.
  const slate = latest?.games ?? [];
  const best = slate.map((g) => backById.get(g.id)).filter(Boolean).sort((a, b) => b.key - a.key)[0];
  const top = slate.every((g) => g.status.state === 'final') && best?.gameId === c.gameId;
  return `<div class="steal"><span class="tchip" style="background:${tc[c.side]};color:${onColor(tc[c.side])}">${esc(c.team)}</span><span class="steal-who"><b>${esc(c.head)}</b><small>${esc([c.short, c.winner].filter(Boolean).join(' · '))}</small></span><em class="cbk${top ? ' best' : ''}">${top ? 'Comeback of the night' : 'Comeback'}</em></div>`;
}

/** The goalie's line with its tag, under the shot bars. */
function stealLines(game, tc) {
  if (game.status.state !== 'final' || spoiled(game)) return '';
  return (stealsById.get(game.id) ?? []).map((g) => `<div class="steal"><span class="tchip" style="background:${tc[g.side]};color:${onColor(tc[g.side])}">${esc(g.team)}</span><span class="steal-who"><b>${esc(g.name)}</b><small>${g.saves}/${g.shotsAgainst} saves · +${(g.savePctAboveExpected * 100).toFixed(1)}% vs expected · team had ${Math.round(g.momentumShare * 100)}% of momentum</small></span><em title="Won with 30+ shots against, save % 7+ points above expected, and a team with less momentum and less momentum time">Stole it</em></div>`).join('');
}

/** SOG and SAT as two thin split bars, one above the other. */
function statLines(game, tc) {
  if (!started(game)) return '';
  const row = (label, a, b) => {
    if (a == null || b == null) return '';
    const pa = a + b ? Math.round((100 * a) / (a + b)) : 50;
    return `<div class="sx"><b>${a}</b><span class="bar"><i style="width:${pa}%;background:${tc.away}"></i><i style="flex:1;background:${tc.home}"></i></span><b>${b}</b><em>${label}</em></div>`;
  };
  const sat = satAt(game.id);
  const ls = game.linescore.shots;
  return `<div class="sxs">${row('SOG', ls.away, ls.home)}${row('SAT', sat?.away, sat?.home)}</div>`;
}

// Pre-game predictions from our model: season-to-date momentum share, probable starting goalies
// (goals saved above expected) and back-to-backs. Regular season only, before and during the game.
const predictions = new Map(); // date -> Map(gameId -> prediction)
async function loadPredictions(data) {
  if (predictions.has(data.date)) return false;
  const games = data.games.filter((g) => String(g.id).slice(4, 6) === '02' && g.status.state !== 'final' && g.status.state !== 'postponed');
  if (!games.length) { predictions.set(data.date, new Map()); return false; }
  const season = seasonOf(data.date);
  const [total, prev, yesterday] = await Promise.all([
    loadSeason(season), loadSeason(season - 10001),
    getData(`scores/${shiftDate(data.date, -1)}.json`).catch(() => null),
  ]);
  const played = new Set((yesterday?.games ?? []).filter((g) => g.status.state !== 'postponed').flatMap((g) => [g.away.abbrev, g.home.abbrev]));
  const out = new Map();
  for (const g of games) {
    const p = total && predictGame({ total, prev, away: g.away.abbrev, home: g.home.abbrev, n: Number(String(g.id).slice(-4)), b2b: { away: played.has(g.away.abbrev), home: played.has(g.home.abbrev) } });
    if (p) out.set(g.id, p);
  }
  predictions.set(data.date, out);
  seasonsFor.set(data.date, { total, prev });
  return out.size > 0;
}

// Notable scratches: once a team posts its scratches (5-10 minutes before puck drop), flag any of its top 3
// forwards or top 2 defensemen by momentum who aren't dressed. The pick stays the same; see src/lineupAlert.js.
const seasonsFor = new Map(); // date -> { total, prev }
const lineups = new Map(); // gameId -> { away: { posted, out }, home: {...}, at }
const LINEUP_WINDOW_MS = 90 * 60_000; // start checking this long before puck drop
const LINEUP_EVERY_MS = 2 * 60_000;
async function loadLineups(data) {
  const s = seasonsFor.get(data.date);
  if (!s?.total) return false;
  const now = Date.now();
  const due = data.games.filter((g) => {
    const p = predictions.get(data.date)?.get(g.id);
    if (!p || (g.status.state !== 'pre' && g.status.state !== 'live')) return false;
    if (Date.parse(g.startTimeUTC) - now > LINEUP_WINDOW_MS) return false;
    const l = lineups.get(g.id);
    if (l?.away.posted && l?.home.posted) return false; // both lineups in: done
    return !l || now - l.at >= LINEUP_EVERY_MS;
  });
  let changed = false;
  await Promise.all(due.map(async (g) => {
    try {
      const d = await getData(`games/${g.id}.json`);
      if (!d) return;
      const side = (k) => {
        const t = d[k] ?? {};
        const posted = (t.scratches?.length ?? 0) > 0 || g.status.state === 'live';
        const top = notablePlayers(s.total, s.prev, g[k].abbrev);
        return { posted, top, out: posted ? missingTop(top, t.scratches, t.scratchIds) : [] };
      };
      const l = { away: side('away'), home: side('home'), at: Date.now() };
      if (JSON.stringify([l.away, l.home]) !== JSON.stringify([lineups.get(g.id)?.away, lineups.get(g.id)?.home])) changed = true;
      lineups.set(g.id, l);
    } catch { /* the alert is a bonus */ }
  }));
  return changed;
}

// Sportsbook lines the data script saved before puck drop (DraftKings, FanDuel), shown next to our pick.
let odds = null;
// Team records (W-L-OTL) and points from the NHL standings file; shown for today and the next 2 days (other dates would show today's numbers).
let records = null;
getStatic('standings.json').then((st) => {
  records = Object.fromEntries((st?.teams ?? []).map((t) => [t.a, { rec: `${t.w}-${t.l}-${t.otl}`, pts: t.pts }]));
  if (current?.games) render(current);
}).catch(() => {});
function recordOf(game, team) {
  const r = records?.[team.abbrev];
  if (!r || game.gameType !== 2) return '';
  const now = new Date();
  const days = Math.round((Date.parse(`${game.gameDate}T00:00:00Z`) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5);
  if ((days < 0 || days > 2) && game.status.state !== 'live') return ''; // today and the next 2 days (a game still on after midnight keeps it)
  return `<small title="NHL standings: wins-losses-overtime losses, and points">${r.rec} · ${r.pts} pts</small>`;
}
getStatic('odds.json').then((o) => { odds = o; if (current?.games) render(current); }).catch(() => {});
/** Each book's chance for one side of a game, margin removed: [{ name, pct }] (pct for the away team). */
function bookChances(game) {
  const books = odds?.games?.[game.id]?.books ?? {};
  return Object.entries(books).map(([k, b]) => ({ name: BOOK_NAMES[k], p: noVigAway(b.a, b.h) })).filter((x) => x.p != null);
}

/** The edge on one game (we like a side 7+ points more than the books), or null. */
function edgeOf(game) {
  const p = predictions.get(current?.date)?.get(game.id);
  const e = p && game.status.state !== 'final' ? edge(p.away, odds?.games?.[game.id]?.books) : null;
  return e && { ...e, team: game[e.side].abbrev };
}
const edgeTag = (e) => `<span class="edge" title="We give ${esc(e.team)} a ${Math.round(e.ours * 100)}% chance; the books (margin removed) give ${Math.round(e.market * 100)}%. Markets are usually sharp, so treat this as a point to look at, not a bet.">Edge: ${esc(e.team)} +${e.pts}</span>`;

const lastName = (n) => String(n ?? '').split(' ').slice(1).join(' ') || n;
/** Last names, or full names where two share one (Elias and Marcus Pettersson). */
const shortNames = (list) => list.map((p) => esc(list.filter((q) => lastName(q.name) === lastName(p.name)).length > 1 ? p.name : lastName(p.name)));
/** "Our pick" bar: each team's win chance, with what went into it underneath. */
function predictionLine(game, tc) {
  if (game.status.state === 'final') return '';
  const p = predictions.get(current?.date)?.get(game.id);
  const books = bookChances(game);
  if (!p) return '';
  const e = edgeOf(game);
  const { share, goalie, b2b } = p.parts;
  // One bar per source, away on the left like the shot bars above: us first, then each book (margin removed).
  const bar = (label, pAway, title) => {
    const a = Math.round(pAway * 100);
    return `<div class="sx pr-src" title="${esc(title)}"><b>${a}%</b><span class="bar"><i style="width:${a}%;background:${tc.away}"></i><i style="flex:1;background:${tc.home}"></i></span><b>${100 - a}%</b><em>${esc(label)}</em></div>`;
  };
  const ourTitle = 'Our pre-game pick: each team\'s momentum share so far this season (goals left out), its probable starting goalie\'s goals saved above expected, and back-to-backs. Right about 57% of the time on past seasons.';
  const bars = bar('US', p.away, ourTitle) + books.map((b) => bar(b.name === 'DraftKings' ? 'DK' : b.name === 'FanDuel' ? 'FD' : b.name, b.p, `${b.name}'s line with its margin removed`)).join('');
  const row = (k, v) => `<dt>${k}</dt><dd>${v}</dd>`;
  // One line per team (away first, like the bars), each led by a chip in the team's color.
  const chip = (side) => `<span class="tchip" style="background:${tc[side]};color:${onColor(tc[side])}">${esc(game[side].abbrev)}</span>`;
  const lines = (fn) => ['away', 'home'].map((side) => `<span class="tl">${chip(side)}${fn(side)}</span>`).join('');
  const gname = (side) => (goalie[side].name ? esc(lastName(goalie[side].name)) : 'Unknown goalie');
  const lu = lineups.get(game.id);
  const lineupText = (side) => {
    const x = lu?.[side];
    if (!x?.posted) return '<span class="muted">Posts ~10 min before puck drop</span>';
    return `<span class="lu-row">${x.out.length ? x.out.map((p) => `<b title="${esc(p.name)}">${shortNames(x.out)[x.out.indexOf(p)]}</b> ${esc(notableRole(p))}`).join(', ') : 'None'}</span>`;
  };
  const outs = ['away', 'home'].filter((side) => lu?.[side]?.out.length);
  const alert = outs.length ? `<p class="lu-alert" title="Out of the lineup: one of the team's top 3 forwards or top 2 defensemen by momentum. Our pick above doesn't account for who's out.">⚠ ${outs.map((side) => `${esc(game[side].abbrev)} without ${shortNames(lu[side].out).join(' and ')}`).join(' · ')}</p>` : '';
  const why = [
    row('Notable scratches<small>top 3 forwards, top 2 defense by momentum</small>', lines(lineupText)),
    row('Momentum<small>share of play this season</small>', lines((side) => `<b>${Math.round(share[side] * 100)}%</b>`)),
    goalie.away.name && goalie.home.name ? row('Goalies<small>probable starter, goals saved above expected</small>', lines((side) => `${gname(side)} <b>${fmtGsax(goalie[side].gsax).replace(/[()]/g, '')}</b>`)) : '',
    row('Rest', lines((side) => (b2b[side] ? 'Played yesterday' : 'Rested'))),
  ].join('');
  return `<div class="pred">
    <div class="pr-head"><span>Win chance</span>${e ? edgeTag(e) : ''}</div>
    <div class="pr-bars">${bars}</div>
    ${lineCompareHtml(lineView(odds?.games?.[game.id]?.books, { a: p.away, gap: p.gap }), game)}
    ${alert}
    <details class="pred-why" data-pid="${game.id}"${openWhy.has(game.id) ? ' open' : ''}><summary>Why we pick it</summary><dl>${why}</dl>${books.length ? '<p>Book chances have the margin removed.</p>' : ''}</details>
  </div>`;
}
const openWhy = new Set(); // "Why" sections the viewer opened, kept across refreshes
const fmtGsax = (v) => (v == null ? '' : `(${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)})`);

const playIcon = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 1.5v9l8-4.5z" fill="currentColor"/></svg>';

// The goal replay (puck and player tracking) usually comes out before the highlight video:
// until the video arrives, the goal's button opens the replay instead.
const replayIcon = '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="12" r="2" fill="currentColor"/><path d="M11 12h6" stroke="currentColor" stroke-width="2" stroke-dasharray="2 2"/></svg>';

/** This goal's replay id ("<gameId>/<eventId>") once its tracking is out, from the per-game SAT feed. */
function goalReplay(game, g) {
  if (g.period === 'SO') return null;
  return satAt(game.id)?.goals?.find((x) => x.period === g.periodNumber && x.time === g.time)?.replay ?? null;
}

/** How a goal opens: { attrs, icon }. The video when it's out, else the goal replay, else nothing. */
function goalPlay(game, g) {
  const title = `${g.team} · ${g.scorer.name} (${g.period === 'SO' ? 'SO' : `${g.time} ${g.periodName}`})`;
  if (g.highlight) {
    return { icon: playIcon, attrs: `href="${esc(g.highlight)}"${g.highlightId ? ` data-video-id="${esc(g.highlightId)}" data-video-title="${esc(title)}" data-video-label="${esc(goalLabelHtml(game, g))}"${goalReplay(game, g) ? ` data-ov-replay="${esc(goalReplay(game, g))}" data-goal-time="${esc(g.time)}" data-goal-team="${esc(g.team)}" data-goal-period="${esc(g.period)}"` : ''}` : ' target="_blank" rel="noopener"'} aria-label="Watch ${esc(g.scorer.name)}'s goal"` };
  }
  const replay = goalReplay(game, g);
  if (!replay) return { icon: '', attrs: '' };
  const [gid, ev] = replay.split('/');
  return { icon: replayIcon, attrs: `href="replay.html?game=${esc(gid)}&amp;goal=${esc(ev)}" data-goal-replay="${esc(replay)}" data-goal-time="${esc(g.time)}" data-goal-team="${esc(g.team)}" data-goal-period="${esc(g.period)}" title="Goal replay (the video isn't out yet)" aria-label="Watch the replay of ${esc(g.scorer.name)}'s goal"` };
}

/** Period as 1st / 2nd / 3rd (OT and SO stay as they are). */
const ordPeriod = (p) => ({ 1: '1st', 2: '2nd', 3: '3rd' })[p] ?? p;

/** First-NHL-goal / point marks for this game's goals (filled in as player histories load, then the page redraws). */
const gameFirsts = (game) => firstsFor(game.id, current?.date, game.goals, () => { if (current?.games) render(current); });
const firstOf = (marks, game, g, id) => marks.get(`${game.goals.indexOf(g)}:${id}`);

/** An assist with the player's season assist total, e.g. "W. Nylander (12)", flagged when it is his first NHL point. */
const assistText = (a, first) => `${esc(a.name)}${a.assistsToDate != null ? ` (${a.assistsToDate})` : ''}${first ? ` <b class="first">${FIRST_LABEL[first]}</b>` : ''}`;

/** Which goal of the game this is for its scorer (2 = second goal), or 0 for a first goal or a shootout goal. */
function nthInGame(game, g) {
  if (g.period === 'SO') return 0;
  const n = game.goals.filter((x) => x.period !== 'SO' && x.scorer.id === g.scorer.id && game.goals.indexOf(x) <= game.goals.indexOf(g)).length;
  return n >= 2 ? n : 0;
}
const nthLabel = (n) => (n === 3 ? 'Hat trick' : `${n}${{ 2: 'nd', 4: 'th', 5: 'th' }[n] ?? 'th'} goal`);

/** Strength tags as PP / SH / EN (even-strength goals get none). */
const STRENGTH = { PPG: 'PP', SHG: 'SH', EN: 'EN' };
const strengthTags = (g) => g.tags.map((t) => STRENGTH[t]).filter(Boolean);

/** The game's score right after this goal, "BUF 1-0 TBL", with the scoring team in bold. */
function runningScore(game, g) {
  if (g.period === 'SO' || !g.score) return '';
  const side = sideOf(game, g.team);
  const part = (s) => {
    const t = `${esc(game[s].abbrev)} ${g.score[s]}`;
    return s === side ? `<strong>${t}</strong>` : t;
  };
  return `<span class="g-run">${part('away')}\u2013${part('home')}</span>`;
}

/** A goal chip for the scrolling strip: scorer, when, assists; opens the clip. */
function goalChip(game, g, tc) {
  const { attrs, icon } = goalPlay(game, g);
  const color = tc[sideOf(game, g.team)];
  const so = g.period === 'SO';
  const nth = nthInGame(game, g);
  const marks = gameFirsts(game);
  const first = firstOf(marks, game, g, g.scorer.id);
  const when = so ? 'SO' : `${ordPeriod(g.period)} ${g.time}`;
  const assists = so ? 'Shootout' : g.assists.length ? g.assists.map((a) => `<span class="as">${assistText(a, firstOf(marks, game, g, a.id))}</span>`).join(' ') : 'Unassisted';
  const tag = attrs ? 'a' : 'div';
  const logo = game[sideOf(game, g.team)]?.logo;
  const face = `<span class="gc-face"><span class="mug"><b>${esc(initials(g))}</b>${g.scorer.mugshot ? `<img src="${esc(g.scorer.mugshot)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>${logo ? `<span class="logo"><img src="${esc(logo)}" alt="" loading="lazy" onerror="this.parentNode.remove()"></span>` : ''}</span>`;
  return `<${tag} class="gc${attrs ? ' has-play' : ''}"${attrs ? ` ${attrs}` : ''} style="--team:${color}">${face}<span class="gc-txt"><span class="nm"><b>${esc(g.scorer.lastName || g.scorer.name)}${g.scorer.goalsToDate != null ? ` <span class="cnt">(${g.scorer.goalsToDate})</span>` : ''}</b>${runningScore(game, g)}</span><small>${esc(when)}${strengthTags(g).map((t) => ` <em class="st">${t}</em>`).join('')}${nth ? ` <em class="nth">${nthLabel(nth)}</em>` : ''}${first ? ` <em class="first">${FIRST_LABEL[first]}</em>` : ''}</small><small class="al">${assists}</small></span>${attrs ? `<span class="gc-play${icon === replayIcon ? ' rp' : ''}">${icon}</span>` : ''}</${tag}>`;
}

/** A goal tile: who, assists, the running score and a play button. */
function goalTile(game, g, tc) {
  const side = sideOf(game, g.team);
  const { attrs, icon } = goalPlay(game, g);
  const so = g.period === 'SO';
  const marks = gameFirsts(game);
  const first = firstOf(marks, game, g, g.scorer.id);
  const assists = so ? '' : g.assists.length ? g.assists.map((a) => assistText(a, firstOf(marks, game, g, a.id))).join(', ') : 'Unassisted';
  const count = g.scorer.goalsToDate != null ? ` <small>(${g.scorer.goalsToDate})</small>` : '';
  const nth = nthInGame(game, g);
  const tags = (nth ? [nthLabel(nth)] : []).concat(strengthTags(g), g.tags.filter((t) => !STRENGTH[t])).map((t) => `<i class="tag">${esc(t)}</i>`).join('')
    + (first ? `<i class="tag first">${FIRST_LABEL[first]}</i>` : '');
  const meta = so ? 'Deciding shootout goal' : `${runningScore(game, g)} · ${esc(ordPeriod(g.period))} ${esc(g.time)}`;
  const mug = g.scorer.mugshot ? `<img src="${esc(g.scorer.mugshot)}" alt="" loading="lazy" onerror="this.remove()">` : '';
  return `<${attrs ? 'a' : 'div'} class="gt"${attrs ? ` ${attrs}` : ''} style="--team:${tc[side]};--on:${onColor(tc[side])}">
    <span class="gt-face"><span class="gt-mug">${mug}<b>${esc(initials(g))}</b></span>${game[side]?.logo ? `<span class="logo"><img src="${esc(game[side].logo)}" alt="" loading="lazy" onerror="this.parentNode.remove()"></span>` : ''}</span>
    <span class="gt-who"><strong>${esc(g.scorer.name)}${count}${tags}</strong>${assists ? `<em>${assists}</em>` : ''}<small>${meta}</small></span>
    ${attrs ? `<span class="gt-play${icon === replayIcon ? ' rp' : ''}">${icon}</span>` : ''}
  </${attrs ? 'a' : 'div'}>`;
}

// Videos play in a lightbox using NHL's public Brightcove embed player.
// The href stays the NHL.com page, so a middle-click or a missing id still works.

function videoLink(href, id, title, text, cls = '', label = title) {
  const data = id ? ` data-video-id="${esc(id)}" data-video-title="${esc(title)}"` : ' target="_blank" rel="noopener"';
  return `<a${cls ? ` class="${cls}"` : ''} href="${esc(href)}"${data} title="${esc(label)}" aria-label="${esc(label)}">${esc(text)}</a>`;
}

const lightbox = $('#lightbox');
const lightboxFrame = $('#lightbox-frame');

function openVideo(link) {
  clearLightbox();
  resetLightbox();
  playClip(lightboxFrame, link.dataset.videoId, link.dataset.videoTitle);
  const ttl = $('#lightbox-title');
  if (link.dataset.videoLabel) { ttl.innerHTML = link.dataset.videoLabel; ttl.classList.add('gl-title'); } else ttl.textContent = link.dataset.videoTitle;
  $('#lightbox-nhl').href = link.href;
  showLightbox();
  if (link.dataset.ovReplay) addOverlay(link);
}

/** The goal's tracking sprite over the video (see mountVideoOverlay), when its replay data is out. */
async function addOverlay(link) {
  const gen = ++replayGen;
  const stop = await addGoalOverlay(lightbox, lightboxFrame, link, () => gen === replayGen);
  if (stop) { if (gen !== replayGen || !lightbox.open) stop(); else stopReplay = stop; }
}

// Step between a game's goals inside the lightbox (‹ › in its header, or the arrow keys).
// The list is the goal links of the card that was clicked, taken when the lightbox opens.
let lbGoals = [], lbAt = -1;
function showLightbox() {
  const steps = $('#lightbox-steps');
  steps.hidden = lbGoals.length < 2;
  if (!steps.hidden) {
    $('#lightbox-pos').textContent = `${lbAt + 1} / ${lbGoals.length}`;
    $('#lightbox-prev').disabled = lbAt <= 0;
    $('#lightbox-next').disabled = lbAt >= lbGoals.length - 1;
  }
  if (!lightbox.open) lightbox.showModal();
}
function openGoal(link) {
  if (link.dataset.goalReplay) openReplay(link); else openVideo(link);
}
function stepGoal(d) {
  const i = lbAt + d;
  if (!lightbox.open || i < 0 || i >= lbGoals.length) return;
  lbAt = i;
  openGoal(lbGoals[i]);
}
$('#lightbox-prev').addEventListener('click', () => stepGoal(-1));
$('#lightbox-next').addEventListener('click', () => stepGoal(1));
document.addEventListener('keydown', (e) => {
  if (!lightbox.open || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.target.closest?.('input, select, textarea')) return;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); stepGoal(e.key === 'ArrowLeft' ? -1 : 1); }
});
/** Stop whatever the lightbox is playing (video or replay) before the next one loads. */
function clearLightbox() { replayGen++; stopReplay?.(); stopReplay = null; stopClip(lightboxFrame); lightboxFrame.innerHTML = ''; }

/** Put the lightbox back to plain video (a goal replay adds a two-line title, a Share button and its own frame style). */
function resetLightbox() {
  lightboxFrame.classList.remove('replay');
  $('#lightbox-title').classList.remove('rp-title', 'gl-title');
  const sh = lightbox.querySelector('.lb-share'); if (sh) sh.hidden = true;
}

// A goal replay before the video is out: the same player as the Game page, built from the game's box score.
let replayGen = 0, stopReplay = null;
async function openReplay(link) {
  const replayId = link.dataset.goalReplay, gameId = replayId.split('/')[0];
  const ttl = $('#lightbox-title');
  clearLightbox();
  resetLightbox();
  lightboxFrame.classList.add('replay');
  lightboxFrame.innerHTML = '<p class="rp-msg">Loading replay…</p>';
  ttl.textContent = 'Goal replay';
  $('#lightbox-nhl').href = `https://www.nhl.com/ppt-replay/goal/${replayId}`;
  showLightbox();
  const gen = ++replayGen;
  try {
    const [game, data] = await Promise.all([getData(`games/${gameId}.json`), loadReplay(replayId)]);
    if (gen !== replayGen || !lightbox.open) return;
    // The box score can lag the play-by-play by a few seconds: find the goal by its replay id, else by when it was scored.
    const goals = game?.scoring ?? [];
    const g = goals.find((x) => x.replay === replayId) ?? goals.find((x) => x.time === link.dataset.goalTime && x.team === link.dataset.goalTeam && String(x.period) === link.dataset.goalPeriod);
    if (!g) throw new Error('goal not found');
    const head = replayHead(game, g), c = teamColors(game, { dark: true });
    ttl.innerHTML = replayTitleHtml(head); ttl.classList.add('rp-title');
    let share = lightbox.querySelector('.lb-share');
    if (!share) { share = document.createElement('button'); share.type = 'button'; share.className = 'lb-share'; share.textContent = 'Share'; lightbox.querySelector('.lb-head').insertBefore(share, $('#lightbox-nhl')); }
    share.hidden = false; share.onclick = () => shareReplay(replayId, head);
    const roster = ['away', 'home'].flatMap((s) => ['forwards', 'defense', 'goalies'].flatMap((k) => game.players?.[s]?.[k] ?? [])).map((p) => [p.id, p.name, p.position, p.headshot ?? null]);
    lightboxFrame.innerHTML = '';
    stopReplay = mountReplay(lightboxFrame, data, {
      ice: iceKey(game), scorerId: g.scorer.id, colors: { [game.away.abbrev]: c.away, [game.home.abbrev]: c.home },
      names: [[g.scorer.id, g.scorer.name], ...g.assists.map((a) => [a.id, `${a.name} (A)`])], roster, head,
    });
  } catch {
    if (gen !== replayGen) return;
    lightboxFrame.innerHTML = `<p class="rp-msg">The replay isn't available yet. <a href="https://www.nhl.com/ppt-replay/goal/${esc(replayId)}" target="_blank" rel="noopener">Try NHL.com</a></p>`;
  }
}

gamesEl.addEventListener('click', (e) => {
  const link = e.target.closest('a[data-goal-replay], a[data-video-id]');
  if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  // A goal (strip chip or tile) gets ‹ › to the game's other goals; recap and condensed open alone.
  const list = link.closest('.gstrip, .gts');
  lbGoals = list ? [...list.querySelectorAll('a[data-goal-replay], a[data-video-id]')] : [];
  lbAt = lbGoals.indexOf(link);
  if (lbAt < 0) lbGoals = [];
  openGoal(link);
});
$('#lightbox-close').addEventListener('click', () => lightbox.close());
lightbox.addEventListener('click', (e) => e.target === lightbox && lightbox.close()); // backdrop
lightbox.addEventListener('close', () => { clearLightbox(); resetLightbox(); lbGoals = []; lbAt = -1; }); // stops playback

function teamBlock(game, side, tc, big) {
  const team = game[side];
  const ls = game.linescore;
  const other = side === 'away' ? 'home' : 'away';
  const loser = game.status.state === 'final' && ls.totals[side] < ls.totals[other];
  return `<div class="tb ${side}${loser ? ' loser' : ''}${big ? ' big' : ''}" style="--team:${tc[side]}">
    ${big ? teamAudio(game, team.abbrev, { horn: game.status.state !== 'final' }) : ''}
    <img src="${esc(team.logo.replace('_light.', '_dark.'))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
    <span class="nm">${teamLink(team.abbrev, esc(team.name || team.abbrev))}${big ? recordOf(game, team) : ''}</span>
    <button type="button" class="fav${favorites.has(team.abbrev) ? ' on' : ''}" data-fav="${esc(team.abbrev)}" aria-pressed="${favorites.has(team.abbrev)}" title="${favorites.has(team.abbrev) ? 'Remove from' : 'Add to'} favorites: ${esc(team.abbrev)} games stay at the top (saved in this browser)" aria-label="Favorite ${esc(team.name || team.abbrev)}">${favorites.has(team.abbrev) ? '★' : '☆'}</button>
    <b class="tot">${started(game) ? ls.totals[side] : ''}</b>
  </div>`;
}

// The data delay button sits in the card footer while a game can still be on (radio + horn icons are in the team rows).
const footExtra = (game) => (game.status.state === 'final' ? '' : delayButton(game, waitFor.get(game.id)));
/** Preseason and playoff games get a tag; they never count toward our season stats (regular season only). */
const GAME_TYPES = { 1: ['pre', 'Preseason'], 3: ['po', 'Playoffs'] };
function typeTag(game) {
  const t = GAME_TYPES[game.gameType];
  return t ? `<span class="gtype ${t[0]}" title="${t[0] === 'pre' ? 'Preseason: not counted in our season stats' : 'Playoffs: kept apart from our regular-season stats'}">${t[1]}</span>` : '';
}

function gameHtml(game) {
  const tc = teamColors(game, { dark: true });
  // Before puck drop the box score page is a preview (pick, goalies, lineups); it needs the live data service.
  const hasBox = game.status.state === 'live' || game.status.state === 'final' || (game.status.state === 'pre' && live);
  const open = openGames.has(game.id);
  const n = game.goals.length;
  const head = `<div class="gh"><h3>Goals</h3><button type="button" class="more" aria-expanded="${open}" data-id="${game.id}">${open ? '▴ Hide' : `▾ Show all (${n})`}</button>${open ? '' : `<span class="gs-navs"><button type="button" class="gs-nav" data-step="-1" aria-label="Previous goals" disabled>${chev(-1)}</button><button type="button" class="gs-nav" data-step="1" aria-label="More goals">${chev(1)}</button></span>`}</div>`;
  const goals = !started(game) ? ''
    : !n ? '<p class="no-goals">No goals yet.</p>'
    : `${head}${open ? `<div class="gts">${game.goals.map((g) => goalTile(game, g, tc)).join('')}</div>
    <button type="button" class="more more-bottom" aria-expanded="true" data-id="${game.id}">▴ Hide goals</button>${topPerformers(game, tc)}` : `<div class="gwrap"><div class="gstrip" tabindex="0" aria-label="Goals, scroll sideways">${game.goals.map((g) => goalChip(game, g, tc)).join('')}</div></div>`}`;
  const links = [
    game.video?.recap ? videoLink(game.video.recap, game.video.recapId, `${game.away.abbrev} @ ${game.home.abbrev} · Recap`, 'Recap') : '',
    game.video?.condensed ? videoLink(game.video.condensed, game.video.condensedId, `${game.away.abbrev} @ ${game.home.abbrev} · Condensed game`, 'Condensed') : '',
  ].join('');
  return `<article class="game cd ph-${phase(game)}${spoiled(game) ? ' nospoil' : ''}" data-id="${game.id}" style="--away:${tc.away};--home:${tc.home}">
    <div class="status ${game.status.state}"><span class="label">${spoiled(game) && game.status.state === 'live' ? 'Live' : `${clockSpan(game, statusText(game), seenFor.get(game.id), true)}${strengthBadge(game, tc)}`}</span><span class="hdr-r">${typeTag(game)}<span class="venue" title="${esc(game.venue)}">${esc(game.venue)}</span></span></div>
    <div class="tbs">${teamBlock(game, 'away', tc, true)}${teamBlock(game, 'home', tc, true)}</div>
    ${spoiled(game) ? `<button type="button" class="reveal" data-reveal="${game.id}">Score hidden · tap to show</button>` : ''}
    ${statLines(game, tc)}
    ${backLine(game, tc)}
    ${stealLines(game, tc)}
    ${predictionLine(game, tc)}
    ${goals}
    <div class="cd-foot"><span class="videos">${links}</span>${hasBox ? `<a class="cg-box" href="game.html?id=${game.id}" aria-label="View game: ${esc(game.away.abbrev)} at ${esc(game.home.abbrev)}">View Game ›</a>` : ''}${footExtra(game)}</div>
  </article>`;
}

// Goal strips scroll sideways: touch swipes natively, a mouse drags (below).
// A refresh rebuilds the cards, so remember where each strip was scrolled to.
const stripPos = new Map();
function saveStrips() { gamesEl.querySelectorAll('.cd').forEach((c) => { const st = c.querySelector('.gstrip'); if (st) stripPos.set(c.dataset.id, st.scrollLeft); }); }
function restoreStrips() { gamesEl.querySelectorAll('.cd').forEach((c) => { const st = c.querySelector('.gstrip'); if (st && stripPos.has(c.dataset.id)) st.scrollLeft = stripPos.get(c.dataset.id); }); markStripEnds(); }
/** The right-edge fade means "more goals this way"; at the end the last tile shows crisp.
 *  The fade is an overlay on the wrapper, never a mask on the scroller itself: iOS Safari can stop
 *  scrolling a strip whose mask changes mid-scroll, which left it stuck on the last goal. */
function markStripEnds() {
  gamesEl.querySelectorAll('.gstrip').forEach((st) => {
    const w = st.parentElement;
    w?.classList.toggle('at-end', st.scrollLeft + st.clientWidth >= st.scrollWidth - 2);
    const nav = st.closest('.cd')?.querySelectorAll('.gs-nav');
    if (nav?.length === 2) {
      nav[0].disabled = st.scrollLeft <= 2;
      nav[1].disabled = st.scrollLeft + st.clientWidth >= st.scrollWidth - 2;
      nav[0].parentElement.hidden = nav[0].disabled && nav[1].disabled; // every goal fits: no arrows
    }
  });
}

// Arrow buttons in the Goals header (mouse only, see styles.css) step the strip one screenful of goals, lining up on a goal's left edge.
const chev = (dir) => `<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="${dir < 0 ? 'M9 2 4 7l5 5' : 'M5 2l5 5-5 5'}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
gamesEl.addEventListener('click', (e) => {
  const btn = e.target.closest('.gs-nav');
  if (!btn) return;
  const st = btn.closest('.cd')?.querySelector('.gstrip');
  if (!st) return;
  const chips = [...st.querySelectorAll('.gc')];
  const left = st.scrollLeft, base = st.getBoundingClientRect().left - left;
  const x = (c) => c.getBoundingClientRect().left - base; // chip's left edge in strip coordinates
  if (!chips.length) return;
  const w = chips[0].offsetWidth, gap = chips[1] ? x(chips[1]) - x(chips[0]) - w : 6;
  const perView = Math.max(1, Math.floor((st.clientWidth + gap) / (w + gap)));
  const lead = Math.max(0, chips.findIndex((c) => x(c) + w / 2 > left)); // leftmost goal in view
  const i = Math.min(chips.length - 1, Math.max(0, lead + perView * Number(btn.dataset.step)));
  const to = i === 0 ? 0 : x(chips[i]);
  settleTouch(); // hold live refreshes until the strip stops moving
  st.scrollTo({ left: Math.max(0, to), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
});
gamesEl.addEventListener('scroll', (e) => {
  if (!e.target.classList?.contains('gstrip')) return;
  markStripEnds();
  if (touchHold) settleTouch();
}, true);
window.addEventListener('resize', markStripEnds);

// A finger on a strip (or its momentum glide after the finger lifts) also holds off live refreshes:
// rebuilding the cards mid-swipe swaps the strip out from under the finger.
let touching = false;
let touchHold = 0;
function settleTouch() {
  clearTimeout(touchHold);
  touchHold = setTimeout(() => { touchHold = 0; if (!touching) releaseRender(); }, 180);
}
gamesEl.addEventListener('touchstart', (e) => { if (e.target.closest('.gstrip')) { touching = true; clearTimeout(touchHold); touchHold = 0; } }, { passive: true });
const touchDone = () => { if (touching) { touching = false; settleTouch(); } };
window.addEventListener('touchend', touchDone, { passive: true });
window.addEventListener('touchcancel', touchDone, { passive: true });

/** Goal scorers and assists in one game, so their names link to player cards. */
const namesCache = new Map();
function gameNames(game) {
  const key = `${game.id}:${(game.goals ?? []).length}`;
  if (!namesCache.has(key)) {
    const people = (game.goals ?? []).flatMap((g) => [
      { ...g.scorer, fullName: [g.scorer.firstName, g.scorer.lastName].filter(Boolean).join(' ') },
      ...(g.assists ?? []),
    ]);
    const avoid = ['away', 'home'].flatMap((s) => [game[s]?.name, game[s]?.placeName, game[s]?.commonName, game[s]?.abbrev]);
    namesCache.set(key, playerIndex(people, { avoid }));
  }
  return namesCache.get(key);
}

$('#hideScores')?.addEventListener('click', () => {
  hideMode = { off: 'fav', fav: 'all', all: 'off' }[hideMode];
  revealed.clear(); store(HIDE_KEY, hideMode); syncHideBtn();
  if (current?.games) render(current);
});
syncHideBtn();

/** "No games Dec 23–25. Next game day: …" above the last games before a break, or on an empty date. */
function gapHtml(data) {
  const n = gapNote(data, etDate(Date.now()));
  if (!n) return '';
  const fmt = (iso, opts) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { ...opts, timeZone: 'UTC' });
  const day = (iso) => fmt(iso, { month: 'short', day: 'numeric' });
  const lead = n.empty ? 'No games scheduled on this date.' : n.from ? `No games ${n.from === n.to ? day(n.from) : `${day(n.from)} – ${day(n.to)}`}.` : '';
  const next = n.next
    ? `Next game day: <a href="?date=${esc(n.next)}" data-goto="${esc(n.next)}">${esc(fmt(n.next, { weekday: 'long', month: 'long', day: 'numeric' }))} ›</a>`
    : 'No future games are scheduled.';
  return `<p class="gap-note">${lead ? `<b>${esc(lead)}</b> ` : ''}${next}</p>`;
}
gamesEl.addEventListener('click', (e) => {
  const link = e.target.closest('a[data-goto]');
  if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  load(link.dataset.goto);
});

function render(data) {
  if (stripBusy()) { heldRender = data; return; } // finish the drag first
  heldRender = null;
  saveStrips();
  $('#dateLabel').textContent = prettyDate(data.date);
  setTitle(data.date);
  const edges = data.games.map((g) => ({ g, e: edgeOf(g) })).filter((x) => x.e).sort((a, b) => b.e.pts - a.e.pts);
  const edgeList = edges.length ? `<section class="edges"><h2>Where we differ from the market</h2><ul>${edges.map(({ g, e }) => `<li>${edgeTag(e)} <span>${esc(g.away.abbrev)} @ ${esc(g.home.abbrev)} · us ${Math.round(e.ours * 100)}%, books ${Math.round(e.market * 100)}%</span></li>`).join('')}</ul><p>Markets are usually sharp. Our stats page tracks how these games turn out.</p></section>` : '';
  gamesEl.innerHTML = gapHtml(data)
    + (data.games.length ? edgeList + ordered(data.games).map((g) => linkPlayers(gameHtml(g), gameNames(g))).join('') : '');
  restoreStrips();
}

gamesEl.addEventListener('toggle', (e) => {
  const d = e.target.closest?.('details.pred-why');
  if (!d) return;
  const id = Number(d.dataset.pid);
  if (d.open) openWhy.add(id); else openWhy.delete(id);
}, true);

gamesEl.addEventListener('click', (e) => {
  const rev = e.target.closest('button[data-reveal]');
  if (rev) { revealed.add(Number(rev.dataset.reveal)); if (current?.games) render(current); return; }
  const fav = e.target.closest('button[data-fav]');
  if (fav) { toggleFavorite(fav.dataset.fav); if (current?.games) render(current); return; }
  const more = e.target.closest('.cd .more');
  if (!more) return;
  const id = Number(more.dataset.id);
  if (openGames.has(id)) openGames.delete(id); else openGames.add(id);
  if (current?.games) render(current);
});

// Mouse drag on a goal strip: follows the mouse 1:1 (one write per frame), then glides to a stop
// after release, like a touch swipe. Live refreshes wait until the strip is still, so a rebuild
// never yanks the strip out from under the mouse.
let drag = null;
let glide = null;
let heldRender = null;
const stripBusy = () => !!(drag?.moved || glide || touching || touchHold);
function releaseRender() {
  if (stripBusy() || !heldRender) return;
  const data = heldRender;
  heldRender = null;
  render(data);
}
function stopGlide() { if (glide) { cancelAnimationFrame(glide.raf); glide.strip.classList.remove('dragging'); glide = null; } }
gamesEl.addEventListener('pointerdown', (e) => {
  const strip = e.target.closest('.gstrip');
  stopGlide();
  if (!strip || e.pointerType !== 'mouse' || e.button !== 0) { releaseRender(); return; }
  drag = { strip, x: e.clientX, left: strip.scrollLeft, moved: false, samples: [], raf: 0, to: strip.scrollLeft };
});
window.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!drag.moved) {
    if (Math.abs(e.clientX - drag.x) < 5) return;
    drag.moved = true;
    drag.x = e.clientX; // start from here, so the strip doesn't jump by the 5px dead zone
    drag.left = drag.strip.scrollLeft;
    drag.strip.classList.add('dragging');
  }
  drag.to = drag.left - (e.clientX - drag.x);
  drag.samples.push([e.timeStamp, e.clientX]);
  if (drag.samples.length > 6) drag.samples.shift();
  if (!drag.raf) drag.raf = requestAnimationFrame(() => { if (drag) { drag.raf = 0; drag.strip.scrollLeft = drag.to; } });
}, { passive: true });
window.addEventListener('pointerup', () => {
  if (!drag) return;
  const { strip, moved, samples, to } = drag;
  cancelAnimationFrame(drag.raf);
  drag = null;
  if (!moved) { releaseRender(); return; }
  strip.scrollLeft = to;
  // a drag is not a click: swallow the click that follows so no video or player card opens
  const stop = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
  window.addEventListener('click', stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 0);
  // Release speed from the last ~100ms of movement, in px per ms.
  const recent = samples.filter((s) => samples[samples.length - 1][0] - s[0] < 100);
  const [t0, x0] = recent[0] ?? [0, 0];
  const [t1, x1] = recent[recent.length - 1] ?? [0, 0];
  let v = t1 > t0 ? -(x1 - x0) / (t1 - t0) : 0;
  const finish = () => { glide = null; strip.classList.remove('dragging'); releaseRender(); };
  if (Math.abs(v) < 0.15 || matchMedia('(prefers-reduced-motion: reduce)').matches) { finish(); return; }
  v = Math.max(-4, Math.min(4, v));
  let last = performance.now();
  const step = (now) => {
    const dt = Math.min(32, now - last);
    last = now;
    const before = strip.scrollLeft;
    strip.scrollLeft = before + v * dt;
    v *= Math.pow(0.994, dt); // smooth ease-out
    if (Math.abs(v) < 0.02 || strip.scrollLeft === before || !strip.isConnected) { finish(); return; }
    glide.raf = requestAnimationFrame(step);
  };
  glide = { strip, raf: requestAnimationFrame(step) };
});
gamesEl.addEventListener('dragstart', (e) => { if (e.target.closest('.gstrip')) e.preventDefault(); });

let lastText = '';

// ── Data delay for video/audio (see delay.js) ──
const waitFor = new Map(); // gameId -> ms of history still missing (page just opened)
let seenFor = new Map(); // gameId -> when the shown reading reached the viewer (live clock)
let tickTimer = null;
/** The scoreboard as each game's viewer should see it: games with a delay come from an older refresh. */
function delayedView(data) {
  const { games, wait, seenAt } = delayScores(data.date, null);
  waitFor.clear();
  for (const [k, v] of wait) waitFor.set(k, v);
  seenFor = seenAt;
  return games.some((g, i) => g !== data.games[i]) ? { ...data, games } : data;
}
/** Draw what's due now. While a delay is on, this runs every second so held-back plays land on time. */
function show(force = false) {
  cancelLater(tickTimer); tickTimer = null;
  if (!latest?.games) return;
  const v = delayedView(latest);
  current = v;
  // The radio-open flags make a pregame card redraw when its radio buttons appear; the delay bits redraw the chips.
  const text = JSON.stringify(v) + v.games.map((g) => `${radioOpen(g) ? 1 : 0}:${getDelay(g.id)}:${Math.ceil((waitFor.get(g.id) ?? 0) / 1000)}:${getDelay(g.id) ? JSON.stringify(satAt(g.id)) : ''}`).join(',');
  if (force || text !== lastText) render(v); // only redraw when something changed
  lastText = text;
  if (v.games.some((g, i) => getDelay(g.id) && (delayable(g) || delayable(latest.games[i])))) tickTimer = later(() => show(), 1000);
}
onDelayChange(() => show(true));

// Which date is "Today"? Games belong to their start date in Eastern time (what the NHL API
// uses). The day only turns over at 10:00 local time, and any date with live games wins.
const TURNOVER_HOUR = 10;
function etDate(ms) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}
async function defaultDate() {
  const now = Date.now();
  const shifted = new Date(now - TURNOVER_HOUR * 3600_000);
  const local = `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, '0')}-${String(shifted.getDate()).padStart(2, '0')}`;
  const et = etDate(now);
  const base = local < et ? local : et; // never ahead of Eastern today
  const hasLive = async (d) => {
    try { return !!(await getData(`scores/${d}.json`))?.games?.some((g) => g.status.state === 'live'); } catch { return false; }
  };
  for (const d of [shiftDate(base, 1), base, shiftDate(base, -1)]) {
    if (d <= et && await hasLive(d)) return d;
  }
  // No games that day (a break, the off-season): stay on the last day that had some.
  try { return lastGameDate(await getData(`scores/${base}.json`), base); } catch { return base; }
}

// Scores come from the live Worker when configured, else the static data/scores/<date>.json
// files a GitHub Action saves (server.js serves those live when running locally).
async function load(date, { quiet = false } = {}) {
  cancelLater(refreshTimer); refreshTimer = null;
  if (window.__radioShell) return; // this page now only hosts the radio; the page on screen is in the frame
  // Live games keep refreshing in a hidden tab too, so goal horns sound while the reader is elsewhere.
  if (!quiet) { gamesEl.innerHTML = '<p class="msg">Loading…</p>'; lastText = ''; }
  try {
    if (!date) date = await defaultDate();
    dateInput.value = date;
    history.replaceState(null, '', `?date=${date}`);
    const data = await getData(`scores/${date}.json`);
    if (!data) {
      current = { date }; latest = null; cancelLater(tickTimer);
      $('#dateLabel').textContent = prettyDate(date);
      setTitle(date);
      gamesEl.innerHTML = '<p class="msg">No scores saved for this date.</p>';
      return;
    }
    delayScores(date, data); // keep this refresh for the data delay
    latest = data;
    show();
    loadSat(data.games).then((changed) => { if (changed && latest === data) show(true); });
    loadSteals(data.games).then((changed) => { if (changed && latest === data) show(true); });
    loadPredictions(data).then(async (changed) => {
      if ((await loadLineups(data)) || changed) { if (latest === data) show(true); }
    }).catch(() => {});
    // Keep live games fresh: every few seconds while a game is on, every minute before puck drop.
    const states = data.games.map((g) => g.status.state);
    if (states.includes('live') || data.games.some((g) => g.status.imminent)) refreshTimer = later(() => load(data.date, { quiet: true }), LIVE_REFRESH_MS);
    // A minute at a time too while a finished game's post-game radio buttons are up, so they go when it's over.
    else if (states.includes('pre') || data.games.some((g) => g.status.settling || (g.status.state === 'final' && radioOpen(g)))) refreshTimer = later(() => load(data.date, { quiet: true }), 60_000);
  } catch (err) {
    if (!quiet) gamesEl.innerHTML = `<p class="msg">Couldn't load scores: ${esc(err.message)}</p>`;
    else if (current?.date) refreshTimer = later(() => load(current.date, { quiet: true }), LIVE_REFRESH_MS); // a blip: keep trying
  }
}

// Back to the tab: if a browser froze it anyway (phones do), catch up right away instead of waiting a tick.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && refreshTimer && current?.date) load(current.date, { quiet: true });
});

dateInput.addEventListener('change', () => dateInput.value && load(dateInput.value));
$('#prev').addEventListener('click', () => current && load(shiftDate(current.date, -1)));
$('#next').addEventListener('click', () => current && load(shiftDate(current.date, 1)));
$('#today').addEventListener('click', () => load());

// Swipe the page sideways to change the day: left = next day, right = previous day.
// Ignores swipes that start on horizontal scrollers (goal strips), inputs, or while the lightbox is open.
{
  let t = null;
  const scrollsSideways = (el) => {
    for (; el && el !== document.body; el = el.parentElement) {
      if (el.scrollWidth > el.clientWidth + 2 && /(auto|scroll)/.test(getComputedStyle(el).overflowX)) return true;
    }
    return false;
  };
  document.addEventListener('touchstart', (e) => {
    t = null;
    if (e.touches.length !== 1 || lightbox.open || window.getSelection()?.toString()) return;
    if (e.target.closest('input, select, textarea, dialog, .gstrip') || scrollsSideways(e.target)) return;
    t = { x: e.touches[0].clientX, y: e.touches[0].clientY, at: Date.now() };
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (!t) return;
    const { x, y, at } = t; t = null;
    const c = e.changedTouches[0];
    const dx = c.clientX - x, dy = c.clientY - y;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2 || Date.now() - at > 800 || !current) return;
    load(shiftDate(current.date, dx < 0 ? 1 : -1));
  }, { passive: true });
  document.addEventListener('touchcancel', () => { t = null; }, { passive: true });
}

load(new URLSearchParams(location.search).get('date'));
installPlayerLinks();
startClocks();
