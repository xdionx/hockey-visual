// Players page: season top 10 forwards / 5 defensemen / 5 goalies, the past two weeks (each team's last 6 games), and player search.
// Ranking is the scorecard rating (src/playersPage.js). Design: project files players-page/ (mockup C).
import { getStatic } from '../data.js';
import { loadSeason, currentSeason } from '../player/store.js';
import { esc, logo, headshot } from '../game/core.js';
import { playerUrl } from '../player/link.js';
import { recentFile } from '../src/seasonStats.js';
import { formsFor } from '../src/hotHand.js';
import '../hovertip.js';
import { activeStreaks, fullStreak, sortStreaks, MIN_POINT_STREAK, MIN_GOAL_STREAK } from '../src/streaks.js';
import { hotChip, hotBars } from '../hothand.js';
import { milestoneTiles, recentDone, markLabel } from '../src/milestones.js';
import { seasonLists, recentLists, teamsOf, searchPlayers, RECENT_WINDOW, RECENT_MIN_GP, RECENT_MIN_GS, seasonMins } from '../src/playersPage.js';

const root = document.getElementById('players');
const params = new URLSearchParams(location.search);
const SEASON = currentSeason();
const st = { team: '', rookie: params.get('rookies') === '1', active: true, tab: params.get('tab') === 'recent' ? 'recent' : 'season', view: params.get('view') === 'milestones' ? 'ms' : 'leaders', seg: 'close', allClose: false, allDone: false };
let ms = null, forms = new Map(), total = null, recent = null, rookies = new Set(), index = null, ratings = {}, mins = null, streaks = { points: [], goals: [] };

const POS = { F: 'Forward', D: 'Defense', G: 'Goalie' };
const mugOf = (id, team, name) => headshot({ fullName: name, headshot: `https://assets.nhle.com/mugs/nhl/${SEASON}/${team}/${id}.png` }, 'pl-mug');
const logoOf = (team) => logo({ abbrev: team, logo: `https://assets.nhle.com/logos/nhl/svg/${team}_light.svg`, darkLogo: `https://assets.nhle.com/logos/nhl/svg/${team}_dark.svg` }, 'pl-logo', true);

function row(r, i) {
  const sv3 = (v) => (v == null ? '-' : v.toFixed(3).replace(/^0/, ''));
  const pts = r.pos === 'G' ? `<span class="pl-s">${r.gaa == null ? '-' : r.gaa.toFixed(2)}</span><span class="pl-s">${sv3(r.sv)}</span><span class="pl-s ${r.svx > 0 ? 'up' : r.svx < 0 ? 'down' : ''}">${r.svx == null ? '-' : `${r.svx > 0 ? '+' : ''}${r.svx.toFixed(1)}`}</span>` : `<span class="pl-s">${r.g}</span><span class="pl-s">${r.a}</span><span class="pl-s">${r.g + r.a}</span>`;
  return `<a class="pl-row ${r.pos === 'G' ? 'gl' : 'sk'}" href="${playerUrl(r.id)}"><span class="pl-rk">${i + 1}</span>${mugOf(r.id, r.team, r.name)}<span class="pl-nm"><span class="pl-nl"><b>${esc(r.name)}</b>${hotChip(forms.get(r.id))}${r.rookie ? '<i class="pl-rookie" data-tip="Rookie">ROOKIE</i>' : ''}</span>${hotBars(forms.get(r.id))}</span><span class="pl-tm" data-tip="${esc(r.team)}">${logoOf(r.team)}</span><span class="pl-gp">${r.gp}</span>${pts}<span class="pl-v">${r.rtg.toFixed(2)}</span></a>`;
}
function card(title, note, list, skater = true) {
  const body = list.length ? list.map(row).join('') : '<p class="pl-empty">No players match these filters.</p>';
  return `<section class="pl-card"><h2>${title}</h2><p class="pl-note">${note}</p><div class="pl-hd ${skater ? 'sk' : 'gl'}"><span>#</span><span></span><span>Player</span><span>Team</span><span>GP</span>${skater ? '<span>G</span><span>A</span><span>P</span>' : '<span data-tip="Goals against per 60 minutes">GAA</span><span>SV%</span><span data-tip="Save % minus the save % an average goalie would have on the same shots, in points">vs exp</span>'}<span>RTG</span></div>${body}</section>`;
}
function streakRow(label, list, min, unit) {
  const chips = list.filter((r) => (!st.team || r.team === st.team) && (!st.rookie || r.rookie)).map((r) => {
    const sub = unit === 'goals' ? `${r.g} G` : `${r.g} G · ${r.a} A`;
    return `<a class="pl-stk" href="${playerUrl(r.id)}">${mugOf(r.id, r.team, r.name)}<span class="pl-stk-n"><b>${esc(r.name)}</b><small>${logoOf(r.team)}${r.more ? '' : sub}</small></span><span class="pl-stk-v"><b>${r.len}${r.more ? '+' : ''}</b><small>games</small></span></a>`;
  }).join('');
  return `<h3>${label} <small>${min}+ games</small></h3>${chips ? `<div class="pl-stks">${chips}</div>` : '<p class="pl-empty">No streaks with these filters.</p>'}`;
}
function streakStrip() {
  if (!streaks.points.length && !streaks.goals.length) return '';
  return `<section class="pl-card pl-streaks"><h2>Active streaks</h2><p class="pl-note">Games in a row the player has appeared in, this regular season. Missed games don't break a streak.</p>${streakRow('Point streaks', streaks.points, MIN_POINT_STREAK, 'points')}${streakRow('Goal streaks', streaks.goals, MIN_GOAL_STREAK, 'goals')}</section>`;
}
// Streaks longer than the recent file's window are counted again from the player's game log.
async function fillStreaks() {
  let changed = false;
  await Promise.all(Object.entries(streaks).flatMap(([kind, list]) => list.map(async (row, i) => {
    if (!row.more) return;
    const log = await getStatic(`plog/${row.id}.json`).catch(() => null);
    if (String(log?.season) !== String(SEASON)) return;
    list[i] = fullStreak(row, log, kind);
    changed = true;
  })));
  if (changed) sortStreaks(streaks);
  return changed;
}
function columns() {
  const opts = { rookies, team: st.team, rookiesOnly: st.rookie };
  const s = seasonLists(total, opts);
  const r = recentLists(recent, opts);
  const m = mins;
  return `<div class="pl-cols" data-tab="${st.tab}">
    <div class="pl-col pl-col-season"><h2 class="pl-colh">Season</h2>
      ${card('Top 10 forwards', `Season rating, min ${m.minGp} GP`, s.F)}${card('Top 5 defensemen', `Season rating, min ${m.minGp} GP`, s.D)}${card('Top 5 goalies', `Season rating, min ${m.minGs} starts`, s.G, false)}</div>
    <div class="pl-col pl-col-recent"><h2 class="pl-colh">Past 2 weeks <small>(last ${RECENT_WINDOW} team games)</small></h2>
      ${card('Forwards', `Average rating, min ${RECENT_MIN_GP} played`, r.F)}${card('Defensemen', `Average rating, min ${RECENT_MIN_GP} played`, r.D)}${card('Goalies', `Average rating, min ${RECENT_MIN_GS} played`, r.G, false)}</div></div>`;
}

const ord = (n) => { const t = n % 100; return n.toLocaleString('en-US') + (t >= 11 && t <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th')); };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayOf = (d) => `${MON[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}`;
const NOUN = { goals: 'goal', assists: 'assist', points: 'point', gamesPlayed: 'game', wins: 'win', shutouts: 'shutout' };
const eta = (r) => (r.need === 1 && r.s === 'gamesPlayed' ? '<small class="now">next game</small>' : r.s === 'gamesPlayed' ? `<small>in ${r.need} games</small>` : `<small>about ${r.eta} ${r.eta === 1 ? 'game' : 'games'}</small>`);
const msWho = (r, what) => `<span class="ms-who"><span class="top"><b>${esc(r.n)}</b><span class="ms-tm">${esc(r.t ?? '')}</span></span>${what}</span>`;
const recScope = (rec) => (rec.sc === 'NHL' ? 'NHL' : ms?.names?.[rec.sc] ?? rec.sc);
const recLine = (r, done) => `<span class="ms-badge">RECORD</span> <em>${esc(recScope(r.rec))} all-time ${markLabel(r.s)} leader</em> · ${done ? `passed ${esc(r.rec.nm)}` : `passes ${esc(r.rec.nm)} (${r.rec.v.toLocaleString('en-US')})`}`;
function closeRow(r) {
  const pct = Math.max(4, Math.min(100, ((r.c - r.lo) / (r.m - r.lo)) * 100));
  return `<a class="ms-row" href="${playerUrl(r.id)}">${mugOf(r.id, r.t, r.n)}${msWho(r, `<span class="ms-what">${r.rec ? `${recLine(r, false)} · has ${r.c.toLocaleString('en-US')}` : `<em>${ord(r.m)}</em> career ${NOUN[r.s]} · has ${r.c.toLocaleString('en-US')}`}</span><span class="ms-bar"><i style="width:${pct}%"></i></span>`)}<span class="ms-r"><b>${r.need} to go</b>${eta(r)}</span></a>`;
}
function doneRow(r) {
  return `<a class="ms-row" href="${playerUrl(r.id)}">${mugOf(r.id, r.t, r.n)}${msWho(r, `<span class="ms-what">${r.rec ? recLine(r, true) : `<em>${ord(r.m)}</em> career ${NOUN[r.s]}`}</span>`)}<span class="ms-r"><b style="font-size:12px">${dayOf(r.d)}</b><small>${r.ha === 'H' ? 'vs' : '@'} ${esc(r.o)}</small></span></a>`;
}
function milestones() {
  if (!ms) return '<p class="pl-msg">Milestones are not available yet.</p>';
  const keep = (r) => (!st.team || r.t === st.team) && (!st.rookie || rookies.has(String(r.id)));
  const close = ms.close.filter(keep);
  const done = recentDone(ms.done.filter(keep), ms.asof);
  const doneAll = ms.done.filter(keep);
  const doneShown = st.allDone ? doneAll : done;
  const closeShown = st.allClose ? close : close.slice(0, 12);
  const tiles = milestoneTiles(ms.close.filter(keep)).map((r) => `<a class="ms-tile" href="${playerUrl(r.id)}">${mugOf(r.id, r.t, r.n)}<div><div class="big">${r.rec ? 'RECORD' : r.m.toLocaleString('en-US')}</div><div class="lbl">${esc(r.n)} · ${r.rec ? `${esc(recScope(r.rec))} all-time ${markLabel(r.s)} record` : `career ${markLabel(r.s)}`}</div><div class="to">${r.need} to go · ${r.s === 'gamesPlayed' && r.need === 1 ? 'next game' : `about ${r.eta} ${r.eta === 1 ? 'game' : 'games'}`}</div></div></a>`).join('');
  const more = (n, shown, key, text) => (n > shown ? `<button type="button" class="ms-more" data-more="${key}">${text}</button>` : '');
  return `${tiles ? `<div class="ms-tile-big">${tiles}</div>` : ''}
    <div class="ms-seg" role="tablist"><button type="button" data-seg="close" aria-pressed="${st.seg === 'close'}">Close</button><button type="button" data-seg="done" aria-pressed="${st.seg === 'done'}">Recently reached</button></div>
    <div class="ms-two" data-seg="${st.seg}">
      <section class="ms-card ms-c1"><h2>Close</h2><p class="pl-note">Next career mark, due before the season ends at this season's pace (last season counts half). Career totals from NHL.com.</p>${closeShown.length ? closeShown.map(closeRow).join('') : '<p class="pl-empty">Nobody is close to a mark with these filters.</p>'}${more(close.length, closeShown.length, 'close', `Show all ${close.length} due this season`)}</section>
      <section class="ms-card ms-c2"><h2>Recently reached</h2><p class="pl-note">${st.allDone ? 'All this season' : 'Past 2 weeks (all-time records, 2 months)'}. Tap a name for the player card.</p>${doneShown.length ? doneShown.map(doneRow).join('') : '<p class="pl-empty">No milestones reached in this window.</p>'}${more(doneAll.length, doneShown.length, 'done', `Show all ${doneAll.length} this season`)}</section>
    </div>`;
}

function shell() {
  const teams = teamsOf(total);
  root.innerHTML = `<div class="pl-filters">
    <div class="pl-search"><input id="pl-q" type="search" placeholder="Search any player" autocomplete="off" aria-label="Search players"><div class="pl-hit" id="pl-hit" hidden></div></div>
    <select id="pl-team" aria-label="Team"><option value="">All teams</option>${teams.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}</select>
    <label class="pl-chip"><input type="checkbox" id="pl-act" checked> Active players only</label>
    <button type="button" class="pl-chip${st.rookie ? ' on' : ''}" id="pl-rk" aria-pressed="${st.rookie}">Rookies only</button></div>
    <div class="ms-view"><button type="button" data-view="leaders">Leaders</button><button type="button" data-view="ms">Milestones</button></div>
    <div class="pl-tabs" role="tablist"><button type="button" data-tab="season">Season</button><button type="button" data-tab="recent">Past 2 weeks</button><button type="button" data-tab="ms">Milestones</button></div>
    <div id="pl-body"></div>`;
  const tabs = () => {
    root.querySelectorAll('.pl-tabs button').forEach((b) => b.setAttribute('aria-pressed', String(st.view === 'ms' ? b.dataset.tab === 'ms' : b.dataset.tab === st.tab)));
    root.querySelectorAll('.ms-view button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === st.view)));
  };
  const draw = () => { document.getElementById('pl-body').innerHTML = st.view === 'ms' ? milestones() : streakStrip() + columns(); tabs(); };
  document.getElementById('pl-team').onchange = (e) => { st.team = e.target.value; draw(); };
  document.getElementById('pl-rk').onclick = (e) => { st.rookie = !st.rookie; e.currentTarget.classList.toggle('on', st.rookie); e.currentTarget.setAttribute('aria-pressed', String(st.rookie)); draw(); };
  root.querySelector('.pl-tabs').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.tab === 'ms') st.view = 'ms'; else { st.view = 'leaders'; st.tab = b.dataset.tab; } draw(); };
  root.querySelector('.ms-view').onclick = (e) => { const b = e.target.closest('button'); if (b) { st.view = b.dataset.view; draw(); } };
  document.getElementById('pl-body').onclick = (e) => {
    const g = e.target.closest('[data-seg]'); const m = e.target.closest('[data-more]');
    if (g && g.tagName === 'BUTTON') { st.seg = g.dataset.seg; draw(); } else if (m) { if (m.dataset.more === 'close') st.allClose = true; else st.allDone = true; draw(); }
  };
  const q = document.getElementById('pl-q'), hit = document.getElementById('pl-hit'), act = document.getElementById('pl-act');
  const search = async () => {
    const text = q.value.trim();
    if (text.length < 2) { hit.hidden = true; return; }
    if (!act.checked && !index) index = (await getStatic('seasons/players-index.json').catch(() => null))?.players ?? [];
    const res = searchPlayers(text, { current: total.players, past: index ?? [], activeOnly: act.checked, ratings, rookies });
    const line = (r) => `<a class="pl-sr" href="${playerUrl(r.id)}">${mugOf(r.id, r.team, r.name)}<span class="pl-sn"><b>${esc(r.name)}</b><small>${POS[r.pos]} · ${esc(r.team)}${r.rookie ? ' · Rookie' : ''}</small></span>${logoOf(r.team)}<span class="pl-sv"><b>${r.rtg != null ? r.rtg.toFixed(2) : '-'}</b><small>${r.gp} GP</small></span></a>`;
    const old = (r) => `<a class="pl-sr old" href="${playerUrl(r.id)}"><span class="pl-mug mug-fallback">${esc(r.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join(''))}</span><span class="pl-sn"><b>${esc(r.name)}</b><small>${POS[r.pos]} · last team ${esc(r.team)} · ${r.from}-${String(r.to).slice(2)}</small></span><span class="pl-lim">Limited profile</span><span class="pl-sv"><small>${r.gp} GP</small></span></a>`;
    hit.innerHTML = (res.active.length ? `<div class="pl-sh">Active players</div>${res.active.map(line).join('')}` : '') + (res.past.length ? `<div class="pl-sh">Past players</div>${res.past.map(old).join('')}` : '')
      + (!res.active.length && !res.past.length ? `<p class="pl-empty">No match${act.checked ? '. Untick "Active players only" to search past players.' : '. We only have players since 2009-10.'}</p>` : '');
    hit.hidden = false;
  };
  q.oninput = search;
  act.onchange = () => { st.active = act.checked; search(); };
  document.addEventListener('click', (e) => { if (!e.target.closest('.pl-search')) hit.hidden = true; });
  q.addEventListener('focus', () => { if (q.value.trim().length >= 2) search(); });
  draw();
}

async function init() {
  [total, recent] = await Promise.all([loadSeason(SEASON), getStatic(`seasons/${recentFile(SEASON)}`).catch(() => null)]);
  if (!total?.players) { root.innerHTML = '<p class="pl-msg">Season totals are not available yet.</p>'; return; }
  ms = await getStatic('seasons/milestones.json').catch(() => null);
  const rk = await getStatic(`seasons/${SEASON}-rookies.json`).catch(() => null);
  rookies = new Set([...(rk?.skaters ?? []), ...(rk?.goalies ?? [])].map((r) => String(r.id)));
  forms = formsFor(total, recent);
  mins = seasonMins(total);
  for (const list of Object.values(seasonLists(total, { rookies, size: {} }))) for (const r of list) ratings[r.id] = r.rtg;
  recent ??= { season: SEASON, names: {}, teams: {} };
  document.getElementById('asof').textContent = `${SEASON.toString().slice(0, 4)}-${SEASON.toString().slice(6)} season · ${total.games} games`;
  streaks = activeStreaks(total, recent, { rookies });
  await fillStreaks();
  shell();
}
init().catch((err) => { console.error(err); root.innerHTML = '<p class="pl-msg">Could not load players.</p>'; });
