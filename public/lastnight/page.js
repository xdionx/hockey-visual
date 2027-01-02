// Last Night: top and bottom scorecard ratings league-wide for one date, split by position,
// ice time leaders, and every goal from the night. Loads data/scores/<date>.json for the night's
// game ids, then data/games/<id>.json for each (same files the box score page uses) and builds
// the page from src/lastNight.js.
import { getData, getStatic, later, cancelLater } from '../data.js';
import { teamLink, teamColors, logo, headshot, esc, prettyDate, ratingColor, allSkaters, allGoalies, byRating, videoButton, visualizerButton, decisionLabel } from '../game/core.js';
import { playerRow, ratingBadge, skaterCard, goalieCard, shareBtn } from '../game/d5-scorecards.js';
import { iceKey } from '../game/rink.js';
import { loadReplay, mountReplay, replayHead, addGoalOverlay, goalLabelHtml } from '../game/replay.js';
import { playClip, stopClip } from '../game/videoPlayer.js';
import { buildLastNight } from '../src/lastNight.js';
import { nightComebacks } from '../src/comeback.js';
import { nightSteals } from '../src/goalieSteal.js';
import { firstsFor } from '../firsts.js';
import { FIRST_LABEL } from '../src/firsts.js';

const $ = (s) => document.querySelector(s);
const main = $('#ln-main');
const params = new URLSearchParams(location.search);
let refreshTimer = null;

function shiftDate(iso, days) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function defaultDate() {
  const q = params.get('date');
  if (q) return q;
  const latest = await getStatic('latest.json').catch(() => null);
  return shiftDate(latest?.date ?? new Date().toISOString().slice(0, 10), -1); // "last night" relative to today's slate
}

function setTitle(iso) {
  const short = new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  document.title = `Last Night · ${short}`;
}

// ---- Rendering ----

const POS_LABEL = { F: 'Forwards', D: 'Defense', G: 'Goalies' };

/** Scale for the breakdown bar, shared by every skater card built on this page. */
function skaterScale(game) {
  return Math.max(1.5, ...allSkaters(game).map((x) => Object.values(x.gameScoreParts).reduce((a, v) => a + Math.max(0, v), 0)), ...allSkaters(game).map((x) => -Object.values(x.gameScoreParts).reduce((a, v) => a + Math.min(0, v), 0))) * 1.05;
}

/** Top 3 of the night: a bigger version of the box score's own player row, expandable into the same full
 * scorecard (skaterCard/goalieCard), with our own box score link next to Share. */
function heroCard(p, i) {
  const game = gameOf(p);
  const c = teamColors(game);
  const g = p.pos === 'G';
  const line = g
    ? `${esc(p.gameLabel)} · ${p.goalsAgainst} GA, ${p.savePct != null ? (p.savePct * 100).toFixed(1) : '—'} SV%`
    : `${esc(p.gameLabel)} · ${p.goals}G ${p.assists}A - ${p.points}P`;
  const detail = g ? goalieCard(p, c, game) : skaterCard(game, p, c, skaterScale(game));
  const boxLink = `<a class="ln-box-link" href="game.html?id=${p.gameId}">Box score &rarr;</a>`;
  return `<details class="ln-hero-card${i === 0 ? ' top1' : ''}" style="--team:${c[p.side]}">
    <summary>
      ${i === 0 ? '<span class="ln-star">&#9733;</span>' : ''}
      ${headshot(p, 'ln-head')}
      <div class="ln-info"><div class="ln-name">${esc(p.fullName)}</div><div class="ln-line">${line}</div></div>
      ${ratingBadge(p.rating, true)}
      <span class="pr-chev" aria-hidden="true"></span>
    </summary>
    <div class="pr-detail"><div class="pr-share">${boxLink}${shareBtn(p)}</div>${detail}</div>
  </details>`;
}

/** Top 30 skaters who rated under 6 that night (src/form.js). Hidden on nights with none. */
function quietSection(rows) {
  const ord = (n) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
  const cards = rows.map((r) => {
    const game = gameById.get(r.gameId);
    const p = game && allSkaters(game).find((x) => x.id === r.id);
    if (!p) return '';
    const side = game.away.abbrev === r.team ? 'away' : 'home';
    const note = r.under === 1 ? `First night under 6 in ${r.games} games` : `${ord(r.under)} night under 6 in ${r.games} games`;
    return `<a class="ln-steal ln-quiet" style="--team:${teamColors(game, { dark: true })[side]}" href="game.html?id=${r.gameId}">
      ${headshot(p, 'ln-head')}
      <div class="ln-info"><div class="ln-name">${logo(game[side], 'ln-ice-logo', true)}${esc(r.name)}</div>
        <div class="ln-steal-line"><b>${ord(r.rank)} NHL</b> &middot; usually <b>${r.avg.toFixed(1)}</b></div>
        <div class="ln-line">${note}</div></div>
      ${ratingBadge(r.rating)}
    </a>`;
  }).join('');
  return cards ? `<section class="ln-hero ln-steals"><h2>Quiet stars</h2><div class="ln-steal-grid">${cards}</div><p class="ln-steal-note">Skaters in the top 30 by season rating going into the night who rated under 6.</p></section>` : '';
}

/** Comebacks (src/comeback.js) and goalies who stole a game (src/goalieSteal.js). Hidden on nights with neither. */
function nightStory(games) {
  const backs = nightComebacks(games), steals = nightSteals(games);
  if (!backs.length && !steals.length) return '';
  const byId = (id) => games.find((g) => g.id === id);
  const back = (c, i) => {
    const game = byId(c.gameId), col = teamColors(game, { dark: true })[c.side];
    return `<a class="ln-steal ln-back${i === 0 ? ' best' : ''}" style="--team:${col}" href="game.html?id=${c.gameId}">
      ${logo(game[c.side], 'ln-back-logo', true)}
      <div class="ln-info"><div class="ln-name">${esc(game[c.side].name)}</div>
        <div class="ln-steal-line"><b>${esc(c.head)}</b></div>
        <div class="ln-line">${esc([c.short, c.winner].filter(Boolean).join(' · '))}</div>
        <div class="ln-line">${esc(gameLabelOf(game))}</div></div>
      <em class="ln-steal-tag cbk${i === 0 ? ' best' : ''}">${i === 0 ? 'Comeback of the night' : 'Comeback'}</em></a>`;
  };
  const steal = steals.map((p) => {
    const game = byId(p.gameId), col = teamColors(game, { dark: true })[p.side];
    return `<a class="ln-steal" style="--team:${col}" href="game.html?id=${p.gameId}">${headshot(p, 'ln-head')}
      <div class="ln-info"><div class="ln-name">${logo(game[p.side], 'ln-ice-logo', true)}${esc(p.fullName ?? p.name)}</div>
      <div class="ln-steal-line">${p.saves}/${p.shotsAgainst} saves &middot; <b>+${(p.savePctAboveExpected * 100).toFixed(1)}%</b> vs expected</div>
      <div class="ln-line">${esc(gameLabelOf(game))} &middot; team momentum ${Math.round(p.momentumShare * 100)}%</div></div>
      <em class="ln-steal-tag">Stole it</em></a>`;
  }).join('');
  return `<section class="ln-hero ln-steals"><h2>How the night went</h2><div class="ln-steal-grid">${backs.map(back).join('')}${steal}</div><p class="ln-steal-note">Comeback: won after trailing by 2 or more. Comeback of the night is the biggest deficit; a tie goes to the one that happened latest. Stole it: a goalie win with 30+ shots against, save % 7+ above expected and the team second in momentum.</p></section>`;
}
const gameLabelOf = (game) => `${game.away.abbrev} ${game.linescore.totals.away}–${game.linescore.totals.home} ${game.home.abbrev}`;

// Keep a lookup from player row back to its full game object (needed for team colors and the expand card).
let gameById = new Map();
const gameOf = (p) => gameById.get(p.gameId);

function statLine(p) {
  if (p.pos === 'G') {
    const sv = p.savePct != null ? (p.savePct * 100).toFixed(1) : '—';
    const svx = p.savePctAboveExpected != null ? `${p.savePctAboveExpected > 0 ? '+' : ''}${(p.savePctAboveExpected * 100).toFixed(1)}` : '—';
    return `<b>${p.goalsAgainst}</b>GA <b>${p.xga != null ? p.xga.toFixed(1) : '—'}</b>xGA <b>${sv}</b>SV% <b>${svx}</b>SV%ax`;
  }
  return `<b>${p.goals}</b>G <b>${p.assists}</b>A <b>${p.points}</b>P <b>${p.momentum != null ? `${p.momentum > 0 ? '+' : ''}${p.momentum.toFixed(1)}` : '—'}</b>MOM`;
}

/** Same expandable row used on the Game Stats tab, so tapping it opens its full scorecard in place. */
function posRow(p, rank) {
  const game = gameOf(p);
  const c = teamColors(game);
  // playerRow is shared with the box score page itself, so add our own link to it there rather than
  // changing the shared component (which would be self-referential on that page).
  const boxLink = `<a class="ln-box-link" href="game.html?id=${p.gameId}">Box score &rarr;</a>`;
  return playerRow(game, p, c, skaterScale(game), rank).replace('<div class="pr-share">', `<div class="pr-share">${boxLink}`);
}

function positionColumn(pos, group) {
  const big = group.big.map((p, i) => posRow(p, i + 1)).join('');
  const rough = group.rough.map((p, i) => posRow(p, i + 1)).join('');
  return `<div class="ln-poscol">
    <div class="ln-poscol-h"><h2>${POS_LABEL[pos]}</h2><button type="button" class="ln-viewall-btn" data-pos="${pos}">See all &rarr;</button></div>
    ${group.big.length ? `<div class="grp-label">Big nights</div><div class="pr-cols one">${big}</div>` : ''}
    ${group.rough.length ? `<div class="grp-label">Rough nights</div><div class="pr-cols one">${rough}</div>` : ''}
    ${!group.big.length && !group.rough.length ? '<p class="ln-empty">Nobody crossed either line tonight.</p>' : ''}
  </div>`;
}

function iceRow(p) {
  const mm = String(Math.floor((p.toiSeconds ?? 0) / 60)).padStart(2, '0');
  const ss = String((p.toiSeconds ?? 0) % 60).padStart(2, '0');
  const game = gameOf(p);
  const team = game ? (p.side === 'away' ? game.away : game.home) : { abbrev: p.team };
  return `<a class="ln-ice-row" href="game.html?id=${p.gameId}">${headshot(p, 'ln-ice-head')}<div class="ln-info"><div class="ln-name">${logo(team, 'ln-ice-logo', true)}${esc(p.fullName)}</div><div class="ln-line">${esc(p.gameLabel)}</div></div><span class="ln-toi">${mm}:${ss}</span></a>`;
}

function goalActs(game, g) {
  const title = `${esc(g.team)} · ${esc(g.scorer.fullName)}`;
  const c = teamColors(game);
  const replayPayload = g.replay ? {
    id: g.replay, scorer: g.scorer.id, title: `${title} · Goal replay`, head: JSON.stringify(replayHead(game, g)),
    fallback: g.visualizer ?? '', ice: iceKey(game) ?? '', away: game.away.abbrev, home: game.home.abbrev,
    'away-color': c.away, 'home-color': c.home,
    names: JSON.stringify([[g.scorer.id, g.scorer.name], ...g.assists.map((a) => [a.id, `${a.name} (A)`])]),
    roster: JSON.stringify([...allSkaters(game), ...allGoalies(game)].map((p) => [p.id, p.name ?? p.fullName, p.position, p.headshot ?? null])),
  } : null;
  return `<div class="goal-acts">${visualizerButton(g.visualizer, `${title} · Goal visualizer`, '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="12" r="2" fill="currentColor"/><path d="M11 12h6" stroke="currentColor" stroke-width="2" stroke-dasharray="2 2"/></svg>', 'goal-viz', replayPayload)}${videoButton(g.highlightId, title, '&#9654;', 'goal-play', g.highlight, goalLabelHtml(game, g), g.replay ?? '')}</div>`;
}

// First NHL goal / point marks. They arrive a moment after the page, which then redraws its goal list.
let onFirsts = () => {};
function firstLabel(g, id) {
  const game = gameById.get(g.gameId);
  if (!game) return '';
  const i = game.scoring.findIndex((x) => x.period === g.period && x.time === g.time && x.scorer.id === g.scorer.id);
  const k = firstsFor(game.id, game.gameDate, game.scoring, () => onFirsts()).get(`${i}:${id}`);
  return k ? ` <span class="goal-first">${FIRST_LABEL[k]}</span>` : '';
}

/** The scorer line (team logo, "Name (N)" [tag]) and context line (score, period/time, assists) shared by the
 * goal row and, in short form, the lightbox's goal playlist. */
function goalWhoHtml(g, tags) {
  const game = gameById.get(g.gameId);
  const team = game ? (g.side === 'away' ? game.away : game.home) : { abbrev: g.team };
  return `${logo(team, 'goal-team-logo', true)}${esc(g.scorer.fullName)}${g.scorer.goalsToDate != null ? ` (${g.scorer.goalsToDate})` : ''}${tags?.length ? ` <span class="goal-tag">${tags.join(' ')}</span>` : ''}${firstLabel(g, g.scorer.id)}`;
}
function goalCtxHtml(g) {
  const away = `${esc(g.scoreAfter.away.abbrev)} ${g.scoreAfter.away.score}`;
  const home = `${g.scoreAfter.home.score} ${esc(g.scoreAfter.home.abbrev)}`;
  const score = g.side === 'away' ? `<b class="goal-scored">${away}</b>–${home}` : `${away}–<b class="goal-scored">${home}</b>`;
  return `${score} · ${g.period === 'SO' ? 'Shootout' : `${g.period === 'OT' ? 'OT' : `P${g.period}`}, ${esc(g.time)}`} · ${g.assists.length ? g.assists.map((a) => `${esc(a.name)}${a.assistsToDate != null ? ` (${a.assistsToDate})` : ''}${firstLabel(g, a.id)}`).join(', ') : 'unassisted'}`;
}

function goalRow(g) {
  const game = gameById.get(g.gameId);
  const tags = [...(g.gwg ? ['GWG'] : []), ...(g.period === 'SO' ? ['SO'] : g.period === 'OT' ? ['OT'] : [])];
  return `<div class="goal-row" data-team="${esc(g.team)}" data-gwg="${g.gwg ? '1' : ''}" data-ot="${g.period === 'SO' || g.period === 'OT' ? '1' : ''}">
    <div class="goal-info"><div class="who">${goalWhoHtml(g, tags)}</div>
    <div class="ctx">${goalCtxHtml(g)}</div></div>
    ${goalActs(game, g)}
  </div>`;
}

/** Game-group header ("PHI @ BOS"), shared by the goal list and the lightbox playlist: both teams' logos,
 * each side shaded in that team's own color, with the @ matching the home team. */
function gameHeaderHtml(game) {
  if (!game) return '';
  return `<div class="goal-game-h">
    <span class="ggh-side ggh-away">${logo(game.away, 'ggh-logo', true)}${esc(game.away.abbrev)}</span>
    <span class="ggh-at" aria-hidden="true">@</span>
    <span class="ggh-side ggh-home">${esc(game.home.abbrev)}${logo(game.home, 'ggh-logo', true)}</span>
  </div>`;
}

// ---- "Goals from last night" filters: by team, by favorite teams (shared with the Scores page's own
// favorites, read-only here), or a player type-ahead that swaps the list for just that player's night. ----
const FAV_KEY = 'favTeams';
const getFavTeams = () => { try { return new Set(JSON.parse(localStorage.getItem(FAV_KEY) || '[]')); } catch { return new Set(); } };
let goalFilter = { team: '', favOnly: false };
let goalPlayerSel = null;

function teamsInGoals(model) {
  const byAbbrev = new Map();
  for (const game of model.games) { byAbbrev.set(game.away.abbrev, game.away); byAbbrev.set(game.home.abbrev, game.home); }
  return [...byAbbrev.values()].sort((a, b) => a.abbrev.localeCompare(b.abbrev));
}

function filteredGoals(model) {
  if (!goalFilter.team && !goalFilter.favOnly) return model.goals;
  const fav = goalFilter.favOnly ? getFavTeams() : null;
  return model.goals.filter((g) => {
    const game = gameById.get(g.gameId);
    if (!game) return false;
    if (goalFilter.team) return game.away.abbrev === goalFilter.team || game.home.abbrev === goalFilter.team;
    return fav.has(game.away.abbrev) || fav.has(game.home.abbrev);
  });
}

/** Every scorer/assister of the night, tallied, for the player type-ahead. */
function playerIndex(model) {
  const map = new Map();
  for (const g of model.goals) {
    if (!map.has(g.scorer.id)) map.set(g.scorer.id, { id: g.scorer.id, name: g.scorer.fullName, goals: 0, assists: 0 });
    map.get(g.scorer.id).goals++;
    for (const a of g.assists) {
      if (!map.has(a.id)) map.set(a.id, { id: a.id, name: a.name, goals: 0, assists: 0 });
      map.get(a.id).assists++;
    }
  }
  return map;
}

function playerGoalEvents(model, player) {
  const events = [];
  for (const g of model.goals) {
    if (g.scorer.id === player.id) events.push({ type: 'goal', g });
    const a = g.assists.find((x) => x.id === player.id);
    if (a) events.push({ type: 'assist', g });
  }
  return events;
}

function playerResultHtml(model, player) {
  const events = playerGoalEvents(model, player);
  const last = events[events.length - 1]?.g;
  const game = last ? gameById.get(last.gameId) : null;
  const team = game ? (last.side === 'away' ? game.away : game.home) : { abbrev: '' };
  const lines = events.map((e) => `<div class="gf-line">${e.type === 'goal' ? 'Goal' : `Assist on ${esc(e.g.scorer.fullName)}`}: ${goalCtxHtml(e.g)}</div>`).join('');
  return `<div class="gf-player-result">
    <h3>${logo(team, 'ggh-logo', true)} ${esc(player.name)} &mdash; last night <button type="button" id="gfClearPlayer" class="gf-clear">&times; clear</button></h3>
    ${lines || '<p class="ln-empty">No goals or assists last night.</p>'}
  </div>`;
}

function goalFilterBarHtml(model) {
  const teams = teamsInGoals(model);
  const favSet = getFavTeams();
  return `<div class="goal-filters">
    <select id="gfTeam" class="gf-select">
      <option value="">All teams</option>
      ${teams.map((t) => `<option value="${esc(t.abbrev)}"${goalFilter.team === t.abbrev ? ' selected' : ''}>${esc(t.abbrev)}</option>`).join('')}
    </select>
    <button type="button" id="gfFav" class="gf-fav${goalFilter.favOnly ? ' on' : ''}"${favSet.size ? '' : ' disabled title="Star a team on the Scores page to use this"'}><span class="star">${goalFilter.favOnly ? '&#9733;' : '&#9734;'}</span> Favorites</button>
    <div class="gf-search-wrap">
      <input type="text" id="gfSearch" class="gf-search" placeholder="Find a player&hellip;" autocomplete="off" value="${goalPlayerSel ? esc(goalPlayerSel.name) : ''}">
      <div id="gfDropdown" class="gf-dropdown" hidden></div>
    </div>
  </div>`;
}

function goalsSectionHtml(model) {
  const goals = goalPlayerSel ? [] : filteredGoals(model);
  const goalsShown = goals.slice(0, GOALS_SHOWN);
  return `
    <div class="sec-h"><h2>Goals from last night <small><span class="ln-dot">&middot; </span>${model.goals.length} goals, ${model.games.length} games</small></h2>${model.goals.length ? '<button type="button" id="playAll" class="playall">&#9654; Play all</button>' : ''}</div>
    ${goalFilterBarHtml(model)}
    ${goalPlayerSel ? playerResultHtml(model, goalPlayerSel) : ''}
    <div id="goalsList">${goalPlayerSel ? '' : (goalsShown.length ? renderGoalRows(goalsShown) : '<p class="ln-empty">No goals match these filters.</p>')}</div>
    ${!goalPlayerSel && goals.length > GOALS_SHOWN ? `<button type="button" id="showAllGoals" class="ln-showall">Show all ${goals.length} goals &rarr;</button>` : ''}
  `;
}

function refreshGoalsSection(model) {
  $('#goalsSec').innerHTML = goalsSectionHtml(model);
  wireGoalsSection(model);
}

function wireGoalsSection(model) {
  const sec = $('#goalsSec');
  sec.querySelector('#gfTeam')?.addEventListener('change', (e) => {
    goalFilter = { team: e.target.value, favOnly: false };
    goalPlayerSel = null;
    refreshGoalsSection(model);
  });
  sec.querySelector('#gfFav')?.addEventListener('click', (e) => {
    if (e.currentTarget.disabled) return;
    goalFilter = { team: '', favOnly: !goalFilter.favOnly };
    goalPlayerSel = null;
    refreshGoalsSection(model);
  });
  const search = sec.querySelector('#gfSearch');
  const dd = sec.querySelector('#gfDropdown');
  search?.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    if (!q) { dd.hidden = true; dd.innerHTML = ''; if (goalPlayerSel) { goalPlayerSel = null; refreshGoalsSection(model); } return; }
    const matches = [...playerIndex(model).values()].filter((p) => p.name.toLowerCase().includes(q)).slice(0, 6);
    dd.hidden = !matches.length;
    dd.innerHTML = matches.map((p) => `<div class="gf-opt" data-id="${p.id}">${esc(p.name)}<small>${p.goals}G ${p.assists}A</small></div>`).join('');
    dd.querySelectorAll('.gf-opt').forEach((opt) => opt.addEventListener('click', () => {
      goalPlayerSel = matches.find((p) => p.id === Number(opt.dataset.id));
      goalFilter = { team: '', favOnly: false };
      refreshGoalsSection(model);
    }));
  });
  sec.querySelector('#gfClearPlayer')?.addEventListener('click', () => { goalPlayerSel = null; refreshGoalsSection(model); });
  wireGoalPlaylist(sec);
  sec.querySelector('#showAllGoals')?.addEventListener('click', (e) => {
    $('#goalsList').innerHTML = renderGoalRows(filteredGoals(model));
    wireGoalPlaylist(sec);
    e.target.remove();
  });
}

/** Goal rows with a small heading dividing each game's goals, since allGoals() already groups them by game. */
function renderGoalRows(goals) {
  let lastGameId = null;
  return goals.map((g) => {
    const header = g.gameId !== lastGameId ? gameHeaderHtml(gameById.get(g.gameId)) : '';
    lastGameId = g.gameId;
    return header + goalRow(g);
  }).join('');
}

// Player cards reuse the box score's playerRow/skaterCard/goalieCard (Share button included), but that
// component's own click wiring (mountShare, in d5-scorecards.js) assumes one game for the whole page;
// here every row can be from a different game, so resolve each click to its own player's own game.
// Bound once (main itself persists across renders, unlike the elements inside it).
main.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-share]');
  if (!b) return;
  e.preventDefault();
  b.disabled = true;
  try {
    const id = Number(b.dataset.share);
    const game = [...gameById.values()].find((g) => [...allSkaters(g), ...allGoalies(g)].some((x) => x.id === id));
    if (!game) return;
    const ranked = [...allSkaters(game), ...allGoalies(game)].sort(byRating);
    const p = ranked.find((x) => x.id === id);
    if (!p) return;
    const [{ shareCard }, cards] = await Promise.all([import('../share.js'), import('../src/shareCards.js')]);
    await shareCard(p.position === 'G' ? cards.goalieGameCard(game, p, { ranked }) : cards.skaterGameCard(game, p, { ranked }));
  } finally { b.disabled = false; }
});

function statsStrip(stats) {
  const chips = [
    `${stats.gamesPlayed} game${stats.gamesPlayed === 1 ? '' : 's'} played`,
    `<b>${stats.nineplus}</b> rating${stats.nineplus === 1 ? '' : 's'} of 9+`,
    stats.goalieOnTop ? 'Top rating of the night was a goalie' : 'Top rating of the night was a skater',
    stats.starChecked ? `Top-rated skater or goalie matched the NHL's 1st star in <b>${stats.starMatches} of ${stats.starChecked}</b> games` : '',
  ].filter(Boolean);
  return `<div class="sec"><div class="sec-h"><h2>By the numbers</h2></div><div class="chip-row">${chips.map((c) => `<span class="chip">${c}</span>`).join('')}</div></div>`;
}

const GOALS_SHOWN = 8;

// Every goal of the night with a video highlight, as detached links (not in the DOM): the one list
// "Play all" and every goal's own play button step through, whether or not that goal is on screen.
let nightVideoLinks = [];
function buildNightVideoLinks(goals) {
  return goals.filter((g) => g.highlightId).map((g) => {
    const a = document.createElement('a');
    a.dataset.videoId = g.highlightId;
    a.dataset.videoTitle = `${g.team} · ${g.scorer.fullName}`;
    // So the video lightbox can title the goal and lay the tracking sprite over it (see addGoalOverlay).
    Object.assign(a.dataset, { ovGame: g.gameId, goalTime: g.time, goalPeriod: g.period, goalTeam: g.team });
    if (g.replay) a.dataset.ovReplay = g.replay;
    a.dataset.gameLabel = g.gameLabel;
    a.dataset.gameId = g.gameId;
    a.dataset.who = goalWhoHtml(g);
    a.dataset.ctx = goalCtxHtml(g);
    a.href = g.highlight || `https://www.nhl.com/video/${g.highlightId}`;
    return a;
  });
}

/** Quiet stars come from the season's form file, so they arrive after the page. */
async function paintQuiet(model) {
  const { season, gameDate } = model.games[0];
  const form = await getStatic(`seasons/${season}-form.json`).catch(() => null);
  const slot = $('#quietSec');
  const html = quietSection(form?.quiet?.[gameDate] ?? []);
  // The date may have changed while the file loaded.
  if (!slot || !html || gameById.get(model.games[0].id) !== model.games[0]) return;
  slot.innerHTML = html;
  slot.hidden = false;
}

function render(model) {
  if (!model.games.length) { main.innerHTML = '<p class="msg">No final games on this date yet.</p>'; return; }
  nightVideoLinks = buildNightVideoLinks(model.goals);
  goalFilter = { team: '', favOnly: false };
  goalPlayerSel = null;
  const hero = model.top3.map(heroCard).join('');
  const cols = ['F', 'D', 'G'].map((pos) => positionColumn(pos, model.positions[pos])).join('');
  const ice = model.iceTime;
  main.innerHTML = `
    <section class="ln-hero"><h2>Top 3 of the night</h2><div class="ln-hero-grid">${hero}</div></section>
    <div id="quietSec" hidden></div>
    ${nightStory(model.games)}
    <section class="ln-poscols">${cols}</section>
    <section class="grid2">
      <div class="sec"><div class="sec-h"><h2>Ice time leaders &middot; Forwards</h2></div>${ice.F.map(iceRow).join('') || '<p class="ln-empty">No data.</p>'}</div>
      <div class="sec"><div class="sec-h"><h2>Ice time leaders &middot; Defense</h2></div>${ice.D.map(iceRow).join('') || '<p class="ln-empty">No data.</p>'}</div>
    </section>
    <section class="sec" id="goalsSec">${goalsSectionHtml(model)}</section>
    ${statsStrip(model.stats)}
  `;
  wireGoalsSection(model);
  wireViewAll(model);
  onFirsts = () => {
    nightVideoLinks = buildNightVideoLinks(model.goals);
    const expanded = !$('#showAllGoals') && $('#goalsList')?.children.length > GOALS_SHOWN;
    const typing = document.activeElement?.id === 'gfSearch';
    if (typing) return; // don't pull the box out from under the typing; the next redraw has the marks
    refreshGoalsSection(model);
    if (expanded) $('#showAllGoals')?.click();
  };
  paintQuiet(model);
}

// ---- Goal video/replay lightbox, with Play all + step through every goal of the night ----

const lightbox = $('#lightbox');
const lightboxFrame = $('#lightbox-frame');
const lightboxList = $('#lightbox-list');
let replayGen = 0, stopReplay = null;
let lbGoals = [], lbAt = -1;
const autoBtn = $('#lightbox-auto');
let autoPlay = localStorage.getItem('hv-ln-autoplay') !== 'off';
function showAutoPlay() { autoBtn.textContent = `Auto play: ${autoPlay ? 'On' : 'Off'}`; autoBtn.setAttribute('aria-pressed', String(autoPlay)); }
autoBtn.addEventListener('click', () => { autoPlay = !autoPlay; localStorage.setItem('hv-ln-autoplay', autoPlay ? 'on' : 'off'); showAutoPlay(); });
showAutoPlay();

/** Every goal in the current list, down the right side of the lightbox, to jump straight to — grouped by game, same as the goal list on the page. */
function renderPlaylist(list, at) {
  if (!list.length) { lightboxList.hidden = true; lightboxList.innerHTML = ''; return; }
  lightboxList.hidden = false;
  let lastGameLabel = null;
  lightboxList.innerHTML = list.map((el, i) => {
    const header = el.dataset.gameLabel && el.dataset.gameLabel !== lastGameLabel ? gameHeaderHtml(gameById.get(Number(el.dataset.gameId))) : '';
    lastGameLabel = el.dataset.gameLabel;
    return header + `<button type="button" class="lb-item${i === at ? ' on' : ''}" data-i="${i}"><span class="lb-who">${el.dataset.who ?? esc(el.dataset.videoTitle ?? '')}</span><span class="lb-ctx">${el.dataset.ctx ?? ''}</span></button>`;
  }).join('');
  lightboxList.querySelectorAll('.lb-item').forEach((btn) => btn.addEventListener('click', () => openAt(list, Number(btn.dataset.i))));
  // Keep the playing goal in view inside the list (scrollIntoView would move the page too).
  requestAnimationFrame(() => {
    const on = lightboxList.querySelector('.lb-item.on');
    if (on) lightboxList.scrollTop += on.getBoundingClientRect().top - lightboxList.getBoundingClientRect().top - (lightboxList.clientHeight - on.offsetHeight) / 2;
  });
}

function clearLightbox() { replayGen++; stopReplay?.(); stopReplay = null; stopClip(lightboxFrame); lightboxFrame.innerHTML = ''; }
function resetLightbox() { lightboxFrame.classList.remove('replay'); $('#lightbox-title').classList.remove('rp-title', 'gl-title'); }

function showLightboxSteps() {
  const steps = $('#lightbox-steps');
  steps.hidden = lbGoals.length < 2;
  autoBtn.hidden = steps.hidden;
  if (!steps.hidden) {
    $('#lightbox-pos').textContent = `${lbAt + 1} / ${lbGoals.length}`;
    $('#lightbox-prev').disabled = lbAt <= 0;
    $('#lightbox-next').disabled = lbAt >= lbGoals.length - 1;
  }
  if (!lightbox.open) lightbox.showModal();
}

function openVideoLink(link) {
  clearLightbox(); resetLightbox();
  // When a clip of the playlist ends, the next one starts (unless Auto play is off).
  const list = lbGoals, at = lbAt;
  playClip(lightboxFrame, link.dataset.videoId, link.dataset.videoTitle, {
    onEnded: () => { if (autoPlay && lightbox.open && lbGoals === list && lbAt === at) stepGoal(1); },
  });
  const ttl = $('#lightbox-title');
  if (link.dataset.videoLabel) { ttl.innerHTML = link.dataset.videoLabel; ttl.classList.add('gl-title'); } else ttl.textContent = link.dataset.videoTitle;
  $('#lightbox-nhl').href = link.getAttribute('href') || `https://www.nhl.com/video/${link.dataset.videoId}`;
  showLightboxSteps();
  if (link.dataset.ovReplay || link.dataset.ovGame) { // the goal's tracking sprite over the video
    const gen = ++replayGen;
    addGoalOverlay(lightbox, lightboxFrame, link, () => gen === replayGen).then((stop) => { if (stop) { if (gen !== replayGen || !lightbox.open) stop(); else stopReplay = stop; } });
  }
}

function openReplayLink(link) {
  const d = link.dataset;
  clearLightbox(); resetLightbox();
  lightboxFrame.classList.add('replay');
  lightboxFrame.innerHTML = '<p class="rp-msg">Loading replay&hellip;</p>';
  $('#lightbox-title').textContent = d.replayTitle ?? 'Goal replay';
  $('#lightbox-nhl').href = d.replayFallback || 'https://www.nhl.com';
  showLightboxSteps();
  const gen = ++replayGen;
  loadReplay(d.replayId).then((data) => {
    if (gen !== replayGen || !lightbox.open) return;
    const head = d.replayHead ? JSON.parse(d.replayHead) : null;
    stopReplay = mountReplay(lightboxFrame, data, { ice: d.replayIce || null, scorerId: d.replayScorer, colors: { [d.replayAway]: d.replayAwayColor, [d.replayHome]: d.replayHomeColor }, names: d.replayNames ? JSON.parse(d.replayNames) : null, roster: d.replayRoster ? JSON.parse(d.replayRoster) : null, head });
  }).catch(() => {
    if (gen !== replayGen) return;
    lightboxFrame.innerHTML = `<p class="rp-msg">The replay isn't available here.${d.replayFallback ? ` <a href="${esc(d.replayFallback)}" target="_blank" rel="noopener">Watch it on NHL.com</a>` : ''}</p>`;
  });
}

function openAt(list, i) {
  lbGoals = list;
  lbAt = i;
  openVideoLink(list[i]);
  renderPlaylist(list, i);
}

function wireGoalPlaylist(container = document) {
  // The video button always opens here, in the lightbox, playing the video highlight — never a
  // plain NHL.com redirect. "Play all" and every goal's own play button share one playlist covering
  // the whole night, in page order, shown down the right side of the lightbox — whether or not the
  // clicked goal happens to be one of the ones currently on screen.
  const rows = [...container.querySelectorAll('.goal-row')];
  rows.forEach((row) => {
    const play = row.querySelector('.goal-play[data-video-id]');
    if (play) {
      const i = nightVideoLinks.findIndex((a) => a.dataset.videoId === play.dataset.videoId);
      play.addEventListener('click', (e) => { e.preventDefault(); if (i >= 0) openAt(nightVideoLinks, i); });
    }
    // The visualizer/replay icon is separate: a single clip, not part of the playlist.
    const viz = row.querySelector('.goal-viz[data-replay-id]');
    viz?.addEventListener('click', (e) => { e.preventDefault(); lbGoals = []; lbAt = -1; openReplayLink(viz); renderPlaylist([], -1); });
  });
  container.querySelector('#playAll')?.addEventListener('click', () => { if (nightVideoLinks.length) openAt(nightVideoLinks, 0); });
}

function stepGoal(d) {
  const i = lbAt + d;
  if (!lightbox.open || i < 0 || i >= lbGoals.length) return;
  openAt(lbGoals, i);
}
$('#lightbox-prev').addEventListener('click', () => stepGoal(-1));
$('#lightbox-next').addEventListener('click', () => stepGoal(1));
document.addEventListener('keydown', (e) => {
  if (!lightbox.open || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.target.closest?.('input, select, textarea')) return;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); stepGoal(e.key === 'ArrowLeft' ? -1 : 1); }
});
$('#lightbox-close').addEventListener('click', () => lightbox.close());
lightbox.addEventListener('click', (e) => e.target === lightbox && lightbox.close());
lightbox.addEventListener('close', clearLightbox);

// ---- "Show all" on the goals list: expands the same list in place on the page, no cap ----
// ---- "See all" on a position column: full ranked list for that position, sortable, in the view-all lightbox ----
function wireViewAll(model) {
  document.querySelectorAll('.ln-viewall-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pos = btn.dataset.pos;
      renderViewAll(model, pos);
      $('#viewall').showModal();
    });
  });
}

function renderViewAll(model, pos) {
  const players = model.allPositions[pos];
  $('#viewall-title').innerHTML = `${POS_LABEL[pos]} &mdash; Last Night`;
  const tabs = ['F', 'D', 'G'].map((p) => `<button type="button" class="ln-tab${p === pos ? ' on' : ''}" data-pos="${p}">${POS_LABEL[p]}</button>`).join('');
  $('#viewall-body').innerHTML = `<div class="ln-tabs">${tabs}</div><div class="pr-cols one">${players.map((p, i) => posRow(p, i + 1)).join('')}</div>`;
  $('#viewall-body').querySelectorAll('.ln-tab').forEach((t) => t.addEventListener('click', () => renderViewAll(model, t.dataset.pos)));
}
$('#viewall-close').addEventListener('click', () => $('#viewall').close());
$('#viewall').addEventListener('click', (e) => e.target === $('#viewall') && $('#viewall').close());

// ---- Load ----

async function load(iso) {
  main.innerHTML = '<p class="msg">Loading&hellip;</p>';
  setTitle(iso);
  $('#date').value = iso;
  $('#dateLabel').textContent = prettyDate(iso);
  try {
    const day = await getData(`scores/${iso}.json`);
    const ids = (day?.games ?? []).filter((g) => g.status?.state === 'final').map((g) => g.id);
    if (!ids.length) { main.innerHTML = '<p class="msg">No final games on this date.</p>'; return; }
    const games = (await Promise.all(ids.map((id) => getData(`games/${id}.json`).catch(() => null)))).filter(Boolean);
    gameById = new Map(games.map((g) => [g.id, g]));
    const model = buildLastNight(games);
    render(model);
  } catch (err) {
    main.innerHTML = `<p class="msg">Couldn't load last night: ${esc(err.message)}</p>`;
  }
}

function goto(iso) {
  const url = new URL(location.href);
  url.searchParams.set('date', iso);
  history.replaceState(null, '', url);
  cancelLater(refreshTimer);
  load(iso);
}

$('#prev').addEventListener('click', () => goto(shiftDate($('#date').value, -1)));
$('#next').addEventListener('click', () => goto(shiftDate($('#date').value, 1)));
$('#date').addEventListener('change', () => goto($('#date').value));
$('#today').addEventListener('click', async () => goto(await defaultDate()));

defaultDate().then(goto);
