import '../horn.js'; // goal horns for games with a horn on, on every page
// Defensemen view of Momentum stats: stats.html?view=defense&season=<20262027>&rate=60&team=<ABC>&sort=<col>&dir=asc
// Every NHL defenseman's defensive impact (seasons/<season>-dimpact.json, src/dImpact.js): defense rating, creates for
// his forwards, holds opponents down, endurance, break-even shift, with 5v5 minutes and zone starts for context.
import { loadSeason, currentSeason, fmt } from '../player/store.js';
import { getStatic } from '../data.js';
import { installPlayerLinks, playerLink } from '../player/link.js';
import { esc } from '../game/core.js';
import { defenseRatings } from '../src/dImpact.js';

installPlayerLinks();
const main = document.querySelector('#stats');
const params = new URLSearchParams(location.search);
const FIRST = 20212022;
const SHOWN = 50;
const MIN_MIN = 100; // 5v5 minutes to be ranked
const prev = (s) => Number(`${Math.floor(s / 10000) - 1}${Math.floor(s / 10000)}`);
const seasons = () => { const out = []; for (let s = currentSeason(); s >= FIRST; s = prev(s)) out.push(s); return out; };
const sg = (v, d = 1) => fmt.signed(v, d);
const tint = (p) => (p == null ? '' : p < 0.5 ? `background:rgba(248,113,113,${((0.5 - p) * 0.9).toFixed(2)})` : `background:rgba(74,222,128,${((p - 0.5) * 0.75).toFixed(2)})`);
const cache = new Map();
const file = (name) => { if (!cache.has(name)) cache.set(name, getStatic(`seasons/${name}`).catch(() => null)); return cache.get(name); };

// [key, label, short, title, format, higher is better (null = no tint)]
const COLS = (per60) => [
  ['drt', 'Def rating', 'DRT', '7.0 = average D. Adjusted attempts against 60%, 5v5 minutes 17%, holds opponents down 15%, endurance 8%, blended with the two seasons before (50 / 30 / 20). Not part of RTG.', (v) => v.toFixed(1), true],
  [per60 ? 'cr' : 'crG', 'Creates', 'Creates', `His forwards' 5v5 shot attempts ${per60 ? 'per 60' : 'per game'} with him minus with the team's other D; opponents and zone starts taken out.`, (v) => sg(v, 1), true],
  [per60 ? 'hd' : 'hdG', 'Holds down', 'Holds', `Fewer opponent 5v5 shot attempts ${per60 ? 'per 60' : 'per game'} with him on the ice than with the team's other D; opponents and zone starts taken out.`, (v) => sg(v, 1), true],
  ['end', 'Endurance', 'End.', 'How much less his attempts against rise after 40 s of a shift than for the average D (%).', (v) => `${sg(v, 0)}%`, true],
  ['be', 'Break-even', 'B-E', 'Seconds into a shift where his side stops out-attempting the opponents.', (v) => `${v}s`, true],
  ['sh', 'Avg shift', 'Shift', 'His average 5v5 shift this season (seconds).', (v) => `${v}s`, null],
  ['min5', '5v5 min/GP', '5v5', '5v5 minutes per game with shift data.', (v) => v.toFixed(1), null],
  ['oz', 'OZ starts', 'OZ%', 'Share of his zone starts in the offensive zone (NHL stats).', (v) => `${Math.round(v)}%`, null],
];
let state = null;

async function load() {
  const s = state.season;
  const [di, total, def, di1, def1, di2, def2] = await Promise.all([
    file(`${s}-dimpact.json`), loadSeason(s), file(`${s}-def.json`), file(`${prev(s)}-dimpact.json`), file(`${prev(s)}-def.json`), file(`${prev(prev(s))}-dimpact.json`), file(`${prev(prev(s))}-def.json`),
  ]);
  state.di = di; state.names = total?.players ?? {};
  if (!di) return;
  // Past seasons' files don't carry the rating: work it out here the same way.
  if (!Object.values(di.players).some((p) => p.drt != null)) {
    const r = defenseRatings([{ di, def }, { di: di1, def: def1 }, { di: di2, def: def2 }]);
    for (const [id, v] of Object.entries(r)) di.players[id].drt = v;
  }
}

function rows() {
  const C = COLS(state.per60);
  let list = Object.entries(state.di.players).map(([id, p]) => ({ id: Number(id), ...p, name: state.names[id]?.n ?? `#${id}` }))
    .filter((r) => r.t >= MIN_MIN * 60);
  // percentiles among all ranked D, before the team filter
  for (const c of C) {
    if (c[5] == null) continue;
    const vals = list.map((r) => r[c[0]]).filter((v) => v != null).sort((a, b) => a - b);
    for (const r of list) if (r[c[0]] != null) (r.pct ??= {})[c[0]] = vals.indexOf(r[c[0]]) / Math.max(1, vals.length - 1);
  }
  const all = list.length;
  if (state.team) list = list.filter((r) => r.tm === state.team);
  const k = state.sort, dir = state.dir === 'asc' ? 1 : -1;
  list.sort((a, b) => (k === 'name' ? dir * a.name.localeCompare(b.name) : (a[k] == null) - (b[k] == null) || dir * (a[k] - b[k])));
  return { list, all, C };
}

function render() {
  const { season } = state;
  const chips = `<nav class="ms-seasons" aria-label="Season">${seasons().map((s) => `<a class="ms-chip" href="?view=defense&season=${s}"${s === season ? ' aria-current="true"' : ''}>${fmt.season(s)}</a>`).join('')}</nav>`;
  const head = `<section class="ms-hero"><span class="pc-kicker">Our model · regular season · 5v5</span><h1>Every <b>defenseman</b></h1>
    <p>How every NHL defenseman helps his own forwards and holds the other team down, compared with his own team's other D. Opponent quality and zone starts are taken out.</p>${chips}</section>`;
  if (!state.di) { main.innerHTML = `${head}<section class="pc-card"><p class="pq-note">${fmt.season(season)} hasn't been built yet. Pick another season above.</p></section>`; return; }
  const { list, all, C } = rows();
  const teams = [...new Set(Object.values(state.di.players).map((p) => p.tm))].sort();
  const btn = (attr, k, label, on) => `<button type="button" ${attr}="${k}" aria-pressed="${on}">${label}</button>`;
  const ctl = `<div class="cm-ctl"><div class="pc-type td-span" role="group" aria-label="Rate">${btn('data-rate', 'g', 'Per game', !state.per60)}${btn('data-rate', '60', 'Per 60', state.per60)}</div>
    <label class="ms-select${state.team ? ' ms-on' : ''}"><span>Team</span><select data-dteam aria-label="Team"><option value="">All teams</option>${teams.map((t) => `<option${t === state.team ? ' selected' : ''}>${t}</option>`).join('')}</select></label></div>`;
  const th = (k, l, title, cl = '') => `<th class="${cl}" data-dsort="${k}" title="${esc(title ?? '')}"${state.sort === k ? ` aria-sort="${state.dir === 'asc' ? 'ascending' : 'descending'}"` : ''}>${l}${state.sort === k ? (state.dir === 'asc' ? ' ▲' : ' ▼') : ''}</th>`;
  const short = matchMedia('(max-width: 640px)').matches;
  const rk = (r, k) => (r.rk?.[k] ? ` <small>${fmt.ord(r.rk[k])}</small>` : '');
  const thead = `<thead><tr><th class="l">#</th>${th('name', 'Player', '', 'l')}${short ? '' : '<th class="l">Team</th>'}${th('gp', 'GP', 'Games with shift data')}${C.map((c) => th(c[0], short ? c[2] : c[1], c[3])).join('')}</tr></thead>`;
  const body = list.slice(0, state.more ? 9999 : SHOWN).map((r, i) => `<tr><td class="l">${i + 1}</td><td class="l">${playerLink(r.id, r.name)}${short ? ` <small>${esc(r.tm)}</small>` : ''}</td>${short ? '' : `<td class="l">${esc(r.tm)}</td>`}<td>${r.gp}</td>
    ${C.map((c) => { const v = r[c[0]]; return `<td class="v" style="${c[5] == null ? '' : tint(r.pct?.[c[0]])}">${v == null ? '<small>-</small>' : `<i>${c[4](v)}</i>${c[0] === 'drt' && !short ? rk(r, 'drt') : ''}`}</td>`; }).join('')}</tr>`).join('');
  const pooled = (state.di.league?.seasons ?? 1) > 1 ? `Endurance and break-even pool the last ${state.di.league.seasons} seasons because one season is too noisy.` : 'Endurance and break-even use this season only.';
  main.innerHTML = `${head}<section class="pc-card">${ctl}<div class="cm-key"><span style="background:#7f1d1d"></span>bottom <span style="background:#1e293b"></span>middle <span style="background:#14532d"></span>top of NHL D · tap a column to sort</div>
    <div class="cm-scroll"><table class="cm-t">${thead}<tbody>${body}</tbody></table></div>
    ${list.length > SHOWN && !state.more ? `<button type="button" class="ms-more" data-dmore>Show all ${list.length}</button>` : ''}
    <p class="cm-note">${list.length} of ${all} defensemen with ${MIN_MIN}+ 5v5 minutes and shift data (${state.di.games} games). Everything compares him with his own team's other D, so team quality cancels out. ${pooled} Per game = per 60 rate x his 5v5 minutes, so it rewards workload. None of this feeds RTG.</p></section>`;
}

function syncUrl() {
  const q = new URLSearchParams({ view: 'defense', season: state.season });
  if (state.per60) q.set('rate', '60');
  if (state.team) q.set('team', state.team);
  if (state.sort !== 'drt') q.set('sort', state.sort);
  if (state.dir !== 'desc') q.set('dir', state.dir);
  history.replaceState(null, '', `?${q}`);
}

main.addEventListener('click', async (e) => {
  const a = e.target.closest('a.ms-chip');
  if (a && !e.metaKey && !e.ctrlKey) { e.preventDefault(); state.season = Number(new URL(a.href).searchParams.get('season')); state.more = false; await load(); syncUrl(); render(); return; }
  const b = e.target.closest('[data-rate],[data-dsort],[data-dmore]');
  if (!b) return;
  if (b.dataset.rate) {
    state.per60 = b.dataset.rate === '60';
    const swap = { crG: 'cr', hdG: 'hd', cr: 'crG', hd: 'hdG' };
    if (swap[state.sort] && state.sort.endsWith('G') === state.per60) state.sort = swap[state.sort];
  }
  if (b.dataset.dsort) { if (state.sort === b.dataset.dsort) state.dir = state.dir === 'asc' ? 'desc' : 'asc'; else { state.sort = b.dataset.dsort; state.dir = b.dataset.dsort === 'name' ? 'asc' : 'desc'; } }
  if (b.hasAttribute('data-dmore')) state.more = true;
  syncUrl(); render();
});
main.addEventListener('change', (e) => { if (e.target.matches('[data-dteam]')) { state.team = e.target.value || null; syncUrl(); render(); } });

async function start() {
  const list = seasons();
  const asked = Number(params.get('season'));
  state = { season: list.includes(asked) ? asked : list[0], per60: params.get('rate') === '60', team: (params.get('team') || '').toUpperCase() || null,
    sort: params.get('sort') || 'drt', dir: params.get('dir') === 'asc' ? 'asc' : 'desc', more: false };
  await load();
  render();
}
start().catch((err) => { console.error(err); main.innerHTML = '<p class="msg">Could not load the season file. Try again in a minute.</p>'; });
