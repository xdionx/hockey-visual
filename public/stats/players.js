import '../horn.js'; // goal horns for games with a horn on, on every page
// Compare players view of Momentum stats: stats.html?view=players&season=<20262027>&k=S|G&ids=<id,id,id>&span=last10
// Pick up to three skaters or three goalies: spider overlay, a written strengths / weaknesses summary and a
// side-by-side table. Logic: src/comparePlayers.js; rows and percentiles come from src/compare.js.
import { loadSeason, currentSeason, fmt } from '../player/store.js';
import { getStatic } from '../data.js';
import { recentFile, recentAll } from '../src/seasonStats.js';
import { installPlayerLinks, playerLink } from '../player/link.js';
import { esc } from '../game/core.js';
import { COLS, compareRows, withPercentiles } from '../src/compare.js';
import { MAX_PICKS, columnsFor, modelColumns, contextColumns, scorecardCol, scorecard, rankOf, rankLabel, bestIndex, summarize } from '../src/comparePlayers.js';

installPlayerLinks();
const main = document.querySelector('#stats');
const params = new URLSearchParams(location.search);
const FIRST = 20202021;
const LAST = 10;
const COLORS = ['#38bdf8', '#fbbf24', '#c084fc'];
const FMT = {
  signed1: (v) => fmt.signed(v, 1), signed2: (v) => fmt.signed(v, 2), pct0: (v) => fmt.pct(v, 0), pct1: (v) => fmt.pct(v, 1), dec1: (v) => v.toFixed(1), dec2: (v) => v.toFixed(2),
};
const fv = (c, v) => FMT[c[3]](v);
const prev = (s) => Number(`${Math.floor(s / 10000) - 1}${Math.floor(s / 10000)}`);
const seasons = () => { const out = []; for (let s = currentSeason(); s >= FIRST; s = prev(s)) out.push(s); return out; };
let state = null;
const recentCache = new Map();
const loadRecent = (season) => { if (!recentCache.has(season)) recentCache.set(season, getStatic(`seasons/${recentFile(season)}`).catch(() => null)); return recentCache.get(season); };
const defCache = new Map();
const loadDef = (season) => { if (!defCache.has(season)) defCache.set(season, Promise.all([season, prev(season), prev(prev(season))].map((x) => getStatic(`seasons/${x}-def.json`).catch(() => null)))); return defCache.get(season); };

async function load() {
  const total = await loadSeason(state.season);
  if (!total) { state.data = null; return; }
  let opts = {};
  if (state.last) {
    const recent = await loadRecent(state.season);
    opts = { last: LAST, recent, recentTotal: recentAll(recent, LAST) };
    if (!recent) { state.last = false; opts = {}; }
  }
  opts.defFiles = await loadDef(state.season);
  const d = compareRows(total, opts);
  withPercentiles(d.skaters, COLS.skaters);
  withPercentiles(d.goalies, COLS.goalies);
  state.data = d;
}

const rowsOf = () => (state.kind === 'G' ? state.data.goalies : state.data.skaters);
const picked = () => state.ids[state.kind].map((id) => rowsOf().find((r) => r.id === id)).filter(Boolean);
const mixed = (P) => state.kind === 'S' && new Set(P.map((r) => (r.pos === 'D' ? 'D' : 'F'))).size > 1;
const sName = (r) => r.name.split(' ').slice(1).join(' ') || r.name;

function spider(P, cols) {
  const ax = cols.filter((c) => c[0] !== 'fo' || (P.length && P.every((r) => r.pos === 'C')));
  if (ax.length < 3) return '';
  const S = 360, c = S / 2, R = 118, n = ax.length;
  const ang = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
  const pt = (i, f) => [c + Math.cos(ang(i)) * R * f, c + Math.sin(ang(i)) * R * f];
  const poly = (f) => ax.map((_, i) => pt(i, f).join(',')).join(' ');
  const f1 = (x) => Math.round(x * 10) / 10;
  let svg = `<svg viewBox="-70 -5 ${S + 140} ${S + 10}" role="img" aria-label="Spider graph of NHL percentiles for ${esc(P.map((r) => r.name).join(', '))}">`;
  svg += [0.25, 0.5, 0.75, 1].map((f) => `<polygon points="${poly(f)}" fill="none" stroke="${f === 0.5 ? '#64748b' : '#26344f'}" stroke-width="${f === 0.5 ? 1.5 : 1}"${f === 0.5 ? ' stroke-dasharray="4 3"' : ''}/>`).join('');
  svg += ax.map((_, i) => `<line x1="${c}" y1="${c}" x2="${f1(pt(i, 1)[0])}" y2="${f1(pt(i, 1)[1])}" stroke="#26344f"/>`).join('');
  P.forEach((r, i) => {
    if (state.hidden.has(r.id)) return;
    const at = (j) => pt(j, Math.max(0.03, r.pct[ax[j][0]] ?? 0)).map(f1);
    svg += `<polygon points="${ax.map((_, j) => at(j).join(',')).join(' ')}" fill="${COLORS[i]}" fill-opacity=".16" stroke="${COLORS[i]}" stroke-width="2.4" stroke-linejoin="round"/>`;
    svg += ax.map((_, j) => `<circle cx="${at(j)[0]}" cy="${at(j)[1]}" r="4" fill="${COLORS[i]}" stroke="#0a0e17" stroke-width="1.5"/>`).join('');
  });
  svg += ax.map((a, i) => { const [x, y] = pt(i, 1.2); const cs = Math.cos(ang(i)); return `<text x="${f1(x)}" y="${f1(y + 4)}" text-anchor="${Math.abs(cs) < 0.2 ? 'middle' : cs > 0 ? 'start' : 'end'}" fill="#cbd5e1" font-size="12" font-weight="600">${a[1]}</text>`; }).join('');
  return `${svg}</svg>`;
}

function summaryHtml(P, cols) {
  const s = summarize(rowsOf(), P, state.kind, fv);
  const items = (xs) => xs.map((x) => `${esc(x.label)} ${x.value} <small>(${x.rank})</small>`).join(', ');
  const cards = P.map((r, i) => {
    const p = s.players[i];
    return `<div class="cp-sum" style="--c:${COLORS[i]}"><b>${playerLink(r.id, r.name)} <small>${esc(r.team)} ${esc(r.pos)} · Scorecard ${p.overall == null ? '-' : fv(scorecardCol(state.kind), p.overall)}</small></b>
      <p><span class="up">Strengths:</span> ${p.strengths.length ? items(p.strengths) : 'no area in the NHL top quarter'}.</p>
      <p><span class="down">Weaknesses:</span> ${p.weaknesses.length ? `${items(p.weaknesses)} ${p.weaknesses.length > 1 ? 'are' : 'is'} below NHL AVG` : 'nothing below NHL AVG'}.</p>
      ${P.length > 1 ? `<p class="so">${p.leads.length ? `Best of the ${P.length === 2 ? 'two' : 'three'} in ${p.leads.join(', ')}.` : 'Does not lead the group in any area.'}</p>` : ''}</div>`;
  }).join('');
  let bottom = '';
  if (s.bottom) {
    const b = s.bottom;
    bottom = `<p class="cp-bottom"><b>Bottom line:</b> ${esc(P[b.top].name)} has the highest scorecard (${fv(scorecardCol(state.kind), s.overall[b.top])}), ${b.lead < 0.2 ? 'barely ahead of' : `${b.lead.toFixed(1)} ahead of`} ${esc(P[b.second].name)}.${b.gapLabel ? ` The biggest gap between them is ${esc(b.gapLabel)}, where ${esc(P[b.gapWinner].name)} is clearly better.` : ''}${b.third != null ? ` ${esc(P[b.third].name)} trails at ${fv(scorecardCol(state.kind), s.overall[b.third])}.` : ''}</p>`;
  }
  return `<section class="pc-card cp-card"><h2 class="cp-h">Summary of the selected ${state.kind === 'G' ? 'goalies' : 'players'}</h2><div class="cp-sums">${cards}</div>${bottom}</section>`;
}

function tableHtml(P) {
  const all = rowsOf();
  const cols = columnsFor(state.kind);
  const model = modelColumns(state.kind);
  const ctx = contextColumns(state.kind);
  const score = scorecardCol(state.kind);
  const cell = (r, i, c, b) => {
    const v = r.v[c[0]];
    if (v == null) return `<div class="cp-cell" style="--c:${COLORS[i]}"><div class="v mute">-</div><div class="r">${c[0] === 'fo' ? 'centers only' : 'not enough data'}</div></div>`;
    return `<div class="cp-cell${b === i ? ' best' : ''}" style="--c:${COLORS[i]}"><div class="v">${fv(c, v)}</div><div class="r">${rankLabel(rankOf(all, r, c))}</div><i><b style="width:${Math.max(3, Math.round(r.pct[c[0]] * 100))}%"></b></i></div>`;
  };
  const line = (c, label = c[1], tip = c[5]) => { const b = bestIndex(P, c); return `<tr><th scope="row" title="${esc(tip)}">${label}</th>${P.map((r, i) => `<td>${cell(r, i, c, b)}</td>`).join('')}</tr>`; };
  const wins = P.map((_, i) => model.filter((c) => bestIndex(P, c) === i).length);
  const top = Math.max(...wins);
  return `<section class="pc-card cp-card"><div class="cp-scroll"><table class="cp-t"><thead><tr><td></td>${P.map((r, i) => `<th scope="col"><div class="cp-ph" style="--c:${COLORS[i]}"><span class="nm">${playerLink(r.id, r.name)}</span><span class="ov">${esc(r.team)} · ${esc(r.pos)} · Scorecard <b>${scorecard(r) == null ? '-' : fv(score, scorecard(r))}</b></span></div></th>`).join('')}</tr></thead><tbody>
    ${P.length > 1 ? `<tr class="cp-tally"><th scope="row">Areas won<small>best of the ${P.length === 2 ? 'two' : 'three'}</small></th>${wins.map((w) => `<td><b class="${w === top && w > 0 ? 'up' : ''}">${w}</b> <small>of ${model.length}</small></td>`).join('')}</tr>` : ''}
    <tr class="sec"><td colspan="${P.length + 1}">Scorecard</td></tr>${line(score, 'Scorecard<small>average game rating</small>', 'Our scorecard: the average of his game ratings, the same number as on the player card')}
    <tr class="sec"><td colspan="${P.length + 1}">The areas behind it</td></tr>${model.map((c) => line(c)).join('')}
    ${ctx.length ? `<tr class="sec"><td colspan="${P.length + 1}">Context</td></tr>${ctx.map((c) => line(c)).join('')}` : ''}</tbody></table></div>
    <p class="cp-note">▲ best of the ${P.length === 2 ? 'two' : 'three'} in that row. Ties are not highlighted.</p></section>`;
}

function slotsHtml() {
  const P = picked();
  const noun = state.kind === 'G' ? 'goalie' : 'skater';
  const full = P.length >= MAX_PICKS;
  let h = `<div class="cp-find"><div class="cp-row"><input id="cp-search" type="search" placeholder="${full ? 'Remove a player to add another' : `Search for a ${noun} by name`}" value="${esc(state.text)}" aria-label="Search ${noun}s" autocomplete="off"${full ? ' disabled' : ''}>
    <select data-pteam aria-label="Team"${full ? ' disabled' : ''}><option value="">All teams</option>${[...new Set(rowsOf().map((r) => r.team))].sort().map((x) => `<option${x === state.team ? ' selected' : ''}>${x}</option>`).join('')}</select></div>`;
  if (state.open && !full) {
    const t = state.text.trim().toLowerCase();
    const used = new Set(state.ids[state.kind]);
    const list = rowsOf().filter((r) => !used.has(r.id) && (!state.team || r.team === state.team) && (!t || r.name.toLowerCase().includes(t)))
      .sort((a, b) => (scorecard(b) ?? -1) - (scorecard(a) ?? -1)).slice(0, 8);
    h += `<div class="cp-pick" role="listbox"><ul>${list.map((r) => `<li><button type="button" data-add="${r.id}"><span class="tm">${esc(r.team)}</span>${esc(r.name)}<small>${esc(r.pos)} · ${r.gp} ${state.kind === 'G' ? 'GS' : 'GP'} · Scorecard ${scorecard(r) == null ? '-' : fv(scorecardCol(state.kind), scorecard(r))}</small></button></li>`).join('') || '<li class="none">No match.</li>'}</ul>
      <p class="cp-hint">${t || state.team ? '' : 'Best scorecard first. '}${state.kind === 'G' ? 'Goalies only compare with goalies.' : 'Skaters only compare with skaters. Forwards and defensemen are ranked within their own position.'}</p></div>`;
  }
  h += '</div><div class="cp-slots">';
  for (let i = 0; i < MAX_PICKS; i++) {
    const r = P[i];
    h += r ? `<div class="cp-slot" style="--c:${COLORS[i]}"><span class="tm">${esc(r.team)}</span><div class="tx"><b>${esc(r.name)}</b><small>${esc(r.pos)} · ${r.gp} ${state.kind === 'G' ? 'starts' : 'GP'}</small></div><button type="button" class="x" data-rm="${r.id}" aria-label="Remove ${esc(r.name)}">×</button></div>`
      : `<button type="button" class="cp-slot empty" data-open>+ Add ${noun}</button>`;
  }
  return `${h}</div>`;
}


/** The "How this score works" note, built from the same column list the table uses so it never drifts. */
function explainHtml() {
  const model = modelColumns(state.kind);
  const ctx = contextColumns(state.kind);
  const li = (c) => `<li><b>${c[1]}</b>: ${esc(c[5].replace(/\.$/, ''))}${c[4] < 0 ? ' (lower is better)' : ''}.</li>`;
  return `<details class="pc-card cp-card cp-how"${state.how ? ' open' : ''}><summary>How this score works</summary>
    <p><b>Scorecard</b> is the headline number, the same score as on the player cards. Every game a player gets a rating from our scorecard model${state.kind === 'G' ? ' (for goalies, goals saved above expected on the shots they faced)' : ' (goals and assists, shots, penalties, on-ice attempts and goals, momentum and more)'}, and the ${state.last ? `last ${LAST} games` : 'season'} scorecard is the average of those game ratings. Its rank, like "4th NHL", is among ${state.kind === 'G' ? 'all goalies' : 'players in the same group (forwards with forwards, defensemen with defensemen)'} with enough rated games (${state.last ? 3 : 5}+).</p>
    <p><b>The areas</b> explain where the scorecard comes from and what kind of player each one is. They don't add up to the scorecard. Each is shown as a value and an NHL rank, and as a percentile (100 is the best in the league, 50 is NHL AVG, 0 is the worst) in the spider and the bars.</p>
    <ul>${model.map(li).join('')}</ul>
    ${ctx.length ? `<p><b>Context rows</b> are shown for reference and are not scored areas:</p><ul>${ctx.map(li).join('')}</ul>` : ''}
    <p><b>Strengths</b> in the summary are areas at the 75th percentile or higher, <b>weaknesses</b> are below 50 (below NHL AVG), and "best of the three" is the highest value among the players you picked.</p>
    <p><b>Small samples.</b> ${state.last ? `Last ${LAST} games is a small sample, so numbers swing a lot.` : 'Early in a season, or with few games, numbers move a lot from one game to the next.'}</p></details>`;
}

function render() {
  const { season } = state;
  const chips = `<nav class="ms-seasons" aria-label="Season">${seasons().map((s) => `<a class="ms-chip" href="?view=players&season=${s}"${s === season ? ' aria-current="true"' : ''}>${fmt.season(s)}</a>`).join('')}</nav>`;
  const head = `<section class="ms-hero"><span class="pc-kicker">Our model · ${state.last ? `last ${LAST} games` : 'regular season'}</span><h1>Compare <b>players</b></h1>
    <p>Pick up to three skaters or three goalies. The spider shows each player's shape, the summary calls out strengths and weaknesses, and the table has every number and NHL rank.</p>${chips}</section>`;
  if (!state.data) { main.innerHTML = `${head}<section class="pc-card"><p class="pq-note">${fmt.season(season)} hasn't been built yet. Pick another season above.</p></section>`; return; }
  const btn = (attr, k, label, on) => `<button type="button" ${attr}="${k}" aria-pressed="${on}">${label}</button>`;
  const ctl = `<div class="cm-ctl"><div class="ms-toggle" role="group" aria-label="Group">${btn('data-k', 'S', 'Skaters', state.kind === 'S')}${btn('data-k', 'G', 'Goalies', state.kind === 'G')}</div>
    <div class="pc-type td-span" role="group" aria-label="Span">${btn('data-span', 'all', 'All games', !state.last)}${btn('data-span', 'last', `Last ${LAST} games`, state.last)}</div></div>`;
  const P = picked();
  const dropped = state.ids[state.kind].length - P.length;
  let body;
  if (!P.length) {
    body = `<section class="pc-card cp-card cp-empty"><p>Pick a ${state.kind === 'G' ? 'goalie' : 'skater'} to start, or</p><button type="button" class="ms-more" data-top>Start with the top 3 by scorecard</button></section>`;
  } else {
    const cols = modelColumns(state.kind);
    const spiderCols = cols;
    const lead = P.length > 1 ? `Spider axes are percentiles against the NHL (100 = best); the dashed ring is NHL AVG. Tap a name to hide that player. ${state.kind === 'S' ? 'Faceoffs join the spider only when all are centers. ' : ''}` : '';
    body = `<section class="pc-card cp-card"><div class="cp-leg">${P.map((r, i) => `<button type="button" data-hide="${r.id}" aria-pressed="${!state.hidden.has(r.id)}" style="--c:${COLORS[i]}"><span class="dot"></span>${esc(r.name)}</button>`).join('')}</div>
      <div class="cp-spider">${spider(P, spiderCols)}</div><p class="cp-note">${lead}Percentiles are within position group${mixed(P) ? ' (forwards vs forwards, defense vs defense), so compare the bars, not the raw numbers' : ''}. NHL AVG = league median.</p></section>${summaryHtml(P, cols)}${tableHtml(P)}`;
  }
  main.innerHTML = `${head}<section class="pc-card cp-card">${ctl}${slotsHtml()}${dropped > 0 ? `<p class="pq-note">${dropped} picked ${dropped === 1 ? 'player has' : 'players have'} too few games in this view and ${dropped === 1 ? 'is' : 'are'} hidden.</p>` : ''}</section>${explainHtml()}${body}`;
  if (state.focus) { const s = document.querySelector('#cp-search'); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } state.focus = false; }
}

function syncUrl() {
  const q = new URLSearchParams({ view: 'players', season: state.season });
  if (state.kind === 'G') q.set('k', 'G');
  if (state.ids[state.kind].length) q.set('ids', state.ids[state.kind].join(','));
  if (state.last) q.set('span', 'last10');
  history.replaceState(null, '', `?${q}`);
}

main.addEventListener('click', async (e) => {
  const a = e.target.closest('a.ms-chip');
  if (a && !e.metaKey && !e.ctrlKey) { e.preventDefault(); state.season = Number(new URL(a.href).searchParams.get('season')); await load(); syncUrl(); render(); return; }
  const b = e.target.closest('[data-k],[data-span],[data-open],[data-rm],[data-add],[data-hide],[data-top]');
  if (!b) { if (state.open && !e.target.closest('.cp-find')) { state.open = false; render(); } return; }
  const d = b.dataset;
  const ids = state.ids[state.kind];
  if (d.k) { state.kind = d.k; state.open = false; state.text = ''; state.team = ''; }
  else if (d.span) { state.last = d.span === 'last'; await load(); }
  else if (b.hasAttribute('data-open')) { state.open = true; state.focus = true; }
  else if (d.rm) { state.ids[state.kind] = ids.filter((x) => x !== Number(d.rm)); }
  else if (d.add) { if (ids.length < MAX_PICKS) ids.push(Number(d.add)); state.open = false; state.text = ''; state.team = ''; }
  else if (d.hide) { const id = Number(d.hide); if (state.hidden.has(id)) state.hidden.delete(id); else state.hidden.add(id); }
  else if (b.hasAttribute('data-top')) state.ids[state.kind] = [...rowsOf()].sort((x, y) => (scorecard(y) ?? -1) - (scorecard(x) ?? -1)).slice(0, MAX_PICKS).map((r) => r.id);
  syncUrl(); render();
});
main.addEventListener('toggle', (e) => { if (e.target.matches('.cp-how')) state.how = e.target.open; }, true);
main.addEventListener('focusin', (e) => { if (e.target.id === 'cp-search' && !state.open) { state.open = true; state.focus = true; render(); } });
main.addEventListener('input', (e) => { if (e.target.id === 'cp-search') { state.text = e.target.value; state.open = true; state.focus = true; render(); } });
main.addEventListener('change', (e) => { if (e.target.matches('[data-pteam]')) { state.team = e.target.value; state.open = true; render(); } });

async function start() {
  const list = seasons();
  const asked = Number(params.get('season'));
  let season = list.includes(asked) ? asked : list[0];
  if (!list.includes(asked)) {
    const cur = await loadSeason(season);
    if (!cur || (cur.games ?? 0) < 150) season = list[1] ?? season;
  }
  const kind = params.get('k') === 'G' ? 'G' : 'S';
  const ids = (params.get('ids') || '').split(',').map(Number).filter(Boolean).slice(0, MAX_PICKS);
  state = { season, kind, ids: { S: kind === 'S' ? ids : [], G: kind === 'G' ? ids : [] }, last: params.get('span') === 'last10', open: false, text: '', team: '', hidden: new Set(), focus: false, how: false };
  await load();
  render();
}
start().catch((err) => { console.error(err); main.innerHTML = '<p class="msg">Could not load the season file. Try again in a minute.</p>'; });
