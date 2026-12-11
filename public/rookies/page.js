// Rookies page: every rookie of a season (NHL Calder rules), how they play, draft round and pick, where the aging model projects
// them, and the earlier rookies whose first season looked like theirs. Data: seasons/<season>-rookies.json (src/rookies.js,
// rebuilt on every publish, so a rookie's closest match changes as the season goes on). Design: project files rookies/.
import { getStatic } from '../data.js';
import { currentSeason, fmt } from '../player/store.js';
import { esc } from '../game/core.js';
import { playerUrl } from '../player/link.js';
import { today } from '../src/aging.js';
import { FIRST_CLASS, matchLabel } from '../src/rookies.js';

const root = document.querySelector('#rookies') ?? document.querySelector('#stats'); // its own page, or a view of the Momentum stats page
const inStats = root.id === 'stats';
const withView = (q) => { if (inStats) q.set('view', 'rookies'); return q.size ? `?${q}` : location.pathname; };
const params = new URLSearchParams(location.search);
const NOW = currentSeason();
const prevSeason = (s) => Number(`${Math.floor(s / 10000) - 1}${Math.floor(s / 10000)}`);
const seasonList = () => { const out = []; for (let s = NOW; s >= FIRST_CLASS; s = prevSeason(s)) out.push(s); return out; };
const season = seasonList().includes(Number(params.get('season'))) ? Number(params.get('season')) : NOW;
const live = season === NOW;

const state = {
  tab: params.get('tab') === 'goalies' ? 'goalies' : 'skaters',
  pos: ['F', 'D'].includes(params.get('pos')) ? params.get('pos') : '',
  draft: ['1', '2', 'u'].includes(params.get('draft')) ? params.get('draft') : '',
  min: Number(params.get('min')) || (live ? 10 : 20),
  sort: ['outlook', 'rating', 'peak', 'pick'].includes(params.get('sort')) ? params.get('sort') : 'outlook',
  open: params.get('open') || '',
  all: false,
};
let data = null;

const sign = (v, d = 2) => (v == null ? '-' : `${v >= 0 ? '+' : ''}${v.toFixed(d)}`);
const pct = (v) => (v == null ? '-' : `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%`);
const cls = (v) => (v == null ? '' : v >= 0 ? 'up' : 'down');
const grp = (p) => (p === 'D' ? 'D' : 'F');
const roundKey = (d) => (!d ? 'u' : d.round >= 4 ? '4' : String(d.round));
const draftChip = (d) => (d ? `<span class="rk-dr rk-r${roundKey(d)}" title="${d.year} NHL Draft, ${esc(d.team)}: round ${d.round}, pick ${d.overall} overall">R${d.round} · #${d.overall}</span>` : '<span class="rk-dr rk-ru" title="Not drafted">Undrafted</span>');
const tm = (t) => `<span class="rk-tm">${esc(t)}</span>`;
const CONF = { none: 'Too early', early: 'Early read', fair: 'Fair read', solid: 'Solid read' };
const confTip = 'How much to trust a rookie year so far: it predicts the later peak at .49 with 20-39 GP, .66 with 40-61 GP, .72 with 62+.';
const tag = (p, gp, none = 'No read yet') => (p ? `<span class="rk-tag${p.tier === 3 ? ' s' : ''}" title="${p.provisional ? 'Early read from his level against players his age' : 'Career tier from the aging model'}">${esc(p.label)}</span>` : `<span class="rk-tag n">${gp < 10 ? 'Too early' : none}</span>`);
const simCls = (d) => (d < 1 ? 'rk-s1' : d < 2 ? 'rk-s2' : 'rk-s3');

function spark(curve, level, w = 84, h = 26, lo = 6.4, hi = 9.2) {
  const c = (curve ?? []).filter((q) => q[0] <= 30);
  if (c.length < 2) return '';
  const x0 = c[0][0], x1 = c.at(-1)[0];
  const X = (a) => 2 + ((a - x0) / (x1 - x0)) * (w - 4);
  const Y = (v) => h - 3 - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (h - 6);
  const d = c.map((q, i) => `${i ? 'L' : 'M'}${X(q[0]).toFixed(1)},${Y(q[1]).toFixed(1)}`).join('');
  const pk = c.reduce((a, q) => (q[1] > a[1] ? q : a), c[0]);
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="${d}" fill="none" stroke="#7cb3ff" stroke-width="2" stroke-dasharray="3 3"/><circle cx="${X(c[0][0]).toFixed(1)}" cy="${Y(level ?? c[0][1]).toFixed(1)}" r="3.5" fill="#f1f5f9"/><circle cx="${X(pk[0]).toFixed(1)}" cy="${Y(pk[1]).toFixed(1)}" r="3" fill="#fbbf24"/></svg>`;
}

const outlookRating = (r) => (r.outlook == null ? null : today('rtg', r.outlook, r.pos));
const SORTS = {
  outlook: (r) => (r.outlook ?? -9),
  rating: (r) => r.rating,
  peak: (r) => (r.proj ? r.proj.peak : -9),
  pick: (r) => (r.draft ? -r.draft.overall : -999),
};

function skaterRows() {
  const keep = data.skaters.filter((r) => r.gp >= state.min && (!state.pos || grp(r.pos) === state.pos)
    && (!state.draft || (state.draft === '1' && r.draft?.round === 1) || (state.draft === '2' && r.draft?.round >= 2) || (state.draft === 'u' && !r.draft)));
  return keep.sort((a, b) => SORTS[state.sort](b) - SORTS[state.sort](a));
}

function compareBlock(r) {
  if (!r.comps.length) return '<p class="rk-note">Needs 10 games for a comparison.</p>';
  const M = [['Rating vs NHL AVG', (m) => sign(m.rtg)], ['Momentum vs NHL AVG', (m) => pct(m.mom)], ['SAT vs NHL AVG', (m) => pct(m.sat)], ['Goals per game', (m) => m.gpg.toFixed(2)], ['Assists per game', (m) => m.apg.toFixed(2)]];
  const me = { rtg: r.rtg, mom: r.mom, sat: r.sat, gpg: r.gpg, apg: r.apg };
  const log = data.log?.[r.id] ?? [];
  const logLine = log.length > 1 ? `<p class="rk-log">Closest match so far: ${log.map(([gp, n]) => `${esc(n)} (from ${gp} GP)`).join(' → ')}</p>` : '';
  const path = `<div class="rk-sum"><span>Tier read ${tag(r.proj, r.gp)}</span>${r.proj ? `<span>Projected peak <b>${r.proj.peak.toFixed(1)}</b> at ${r.proj.peakAge}</span><span class="rk-path">${spark(r.proj.curve, r.proj.level, 150, 34)}</span>` : ''}<span class="mut">MOM ${pct(r.mom)} · SAT ${pct(r.sat)}</span></div>`;
  return `${path}<table class="rk-cmp"><thead><tr><th>Rookie year, same age</th><th>${esc(r.name)} (${r.age})</th>${r.comps.map((c) => `<th><a href="${playerUrl(c.id)}">${esc(c.name)}</a> (${c.age})<br><span class="rk-sim ${simCls(c.d)}">${matchLabel(c.d)}</span></th>`).join('')}</tr></thead><tbody>
    ${M.map(([l, f]) => `<tr><td>${l}</td><td><b>${f(me)}</b></td>${r.comps.map((c) => `<td>${f(c.m)}</td>`).join('')}</tr>`).join('')}
    <tr><td>Best season so far (vs NHL AVG)</td><td>${r.outlook == null ? '-' : `<b>${sign(r.outlook)}</b> outlook`}</td>${r.comps.map((c) => `<td>${sign(c.peak)} at ${c.peakAge}</td>`).join('')}</tr>
    <tr><td>Where each one ended up</td><td>${tag(r.proj, r.gp)}</td>${r.comps.map((c) => `<td><span class="rk-tag${c.label.startsWith('Superstar') ? ' s' : ''}">${esc(c.label)}</span></td>`).join('')}</tr>
    <tr><td>Drafted</td><td>${draftChip(r.draft)}</td>${r.comps.map((c) => `<td>${c.pick ? `#${c.pick}` : 'Undrafted'}</td>`).join('')}</tr></tbody></table>${logLine}
    <p class="rk-note">Matched on the scorecard's own numbers at the same age (rating, momentum, shot attempts, goals and assists per game). Draft slot is shown but never used. A lower-rated rookie can match a higher-rated player when the areas line up. Outlook = half his rating so far, half his matches' best seasons (this beat either alone when tested on the 2018-19 to 2022-23 classes). Matches are players who stayed in the league, so outlooks lean a little optimistic.</p>`;
}

function skatersHtml() {
  const rows = skaterRows();
  const shown = state.all ? rows : rows.slice(0, 30);
  const sorts = [['outlook', 'Outlook'], ['rating', 'Rating so far'], ['peak', 'Projected peak'], ['pick', 'Draft pick']];
  const body = shown.map((r, i) => {
    const open = state.open === r.id;
    const c = r.comps[0];
    const o = outlookRating(r);
    return `<tr class="rk-row" data-open="${r.id}" aria-expanded="${open}"><td class="rk-hide-m rk-n">${i + 1}</td>
      <td class="l"><a class="rk-name" href="${playerUrl(r.id)}">${esc(r.name)}</a><span class="rk-sub">${tm(r.team)} ${r.pos} · ${r.age}</span></td>
      <td class="l">${draftChip(r.draft)}</td>
      <td>${r.gp}<span class="rk-sub ${r.conf}" title="${confTip}">${CONF[r.conf]}</span></td>
      <td><b>${r.rating.toFixed(2)}</b><span class="rk-sub ${cls(r.rtg)}">${sign(r.rtg)}</span></td>
      <td class="rk-hide-m ${cls(r.mom)}">${pct(r.mom)}</td><td class="rk-hide-m ${cls(r.sat)}">${pct(r.sat)}</td>
      <td>${o == null ? '<span class="mut">-</span>' : `<b>${o.toFixed(2)}</b>`}</td>
      <td class="l rk-hide-m">${c ? `<b>${esc(c.name)}</b><span class="rk-sub"><span class="rk-sim ${simCls(c.d)}">${matchLabel(c.d)}</span></span>` : '<span class="mut">-</span>'}</td>
      <td class="l rk-hide-m">${tag(r.proj, r.gp)}${r.proj ? `<span class="rk-sub">peak ${r.proj.peak.toFixed(1)} at ${r.proj.peakAge}</span>` : ''}</td>
      <td class="rk-arrow">${open ? '▾' : '▸'}</td></tr>${open ? `<tr class="rk-open"><td colspan="11">${compareBlock(r)}</td></tr>` : ''}`;
  }).join('') || '<tr><td colspan="11" class="msg">No rookies match these filters.</td></tr>';
  return `<section class="pc-card"><div class="rk-sort"><span>Sort by</span>${sorts.map(([k, l]) => `<button type="button" data-sort="${k}" aria-pressed="${state.sort === k}">${l}</button>`).join('')}<span style="flex:1"></span><span>${rows.length} rookies</span></div>
  <table class="pc-table rk-table"><thead><tr><th class="rk-hide-m">#</th><th class="l">Player</th><th class="l">Draft</th><th title="${confTip}">GP</th><th title="Scorecard rating per game, and against that position's NHL AVG">Rating</th><th class="rk-hide-m" title="Momentum per game vs that position's NHL AVG">MOM</th><th class="rk-hide-m" title="Shot attempts per game vs that position's NHL AVG">SAT</th><th title="Half his rating so far, half his closest matches' best seasons">Outlook</th><th class="l rk-hide-m">Closest match</th><th class="l rk-hide-m">Tier read</th><th></th></tr></thead><tbody>${body}</tbody></table>
  ${!state.all && rows.length > shown.length ? `<p class="rk-more"><button type="button" data-all>Show all ${rows.length}</button></p>` : ''}
  <p class="rk-note">Rating = scorecard rating per game, with the gap to that position's NHL AVG under it. MOM and SAT = momentum and shot attempts per game vs NHL AVG. Outlook = half his rating so far, half his closest matches' best seasons. Tier read = the aging card's tier (Potential = fewer than 3 seasons). Tap a rookie for the earlier rookies he looks like, his projected path and the full numbers. Rookie = NHL Calder rules: 25 or younger on Sept 15, no earlier season over 25 GP, fewer than 2 earlier seasons of 6+ GP.</p></section>`;
}

function goalieBlock(g) {
  const sv = (v) => (v == null ? '-' : v.toFixed(3).slice(1));
  const pathLine = g.proj
    ? `<span>Tier read ${tag(g.proj, g.gp)}</span><span>Projected peak <b>${sign(g.proj.peak)}</b> GSAx/100 at ${g.proj.peakAge}</span><span class="rk-path">${spark(g.proj.curve, g.proj.level, 150, 34, -1.5, 3)}</span>`
    : `<span>Tier read <span class="rk-tag n">No read yet</span></span><span class="rk-prog" title="${g.sa} of 600 shots"><i style="width:${Math.min(100, g.sa / 6)}%"></i></span><span class="mut">${g.sa} of 600 shots needed</span>`;
  const sum = `<div class="rk-sum">${pathLine}<span class="mut">SV% ${sv(g.svPct)} · ${g.gs ?? '-'} starts</span></div>`;
  if (!g.comps?.length) return `${sum}<p class="rk-note">Needs about 150 shots against for a comparison.</p>`;
  const M = [['GSAx per 100 shots', (m) => sign(m.gsax100)], ['SV%', (m) => sv(m.svPct)], ['Shots against per game', (m) => m.spg.toFixed(1)], ['Share of games started', (m) => `${Math.round(m.starts * 100)}%`]];
  const me = { gsax100: g.gsax100, svPct: g.svPct, spg: g.spg ?? g.sa / g.gp, starts: (g.gs ?? g.gp) / g.gp };
  return `${sum}<table class="rk-cmp"><thead><tr><th>Rookie year, same age</th><th>${esc(g.name)} (${g.age})</th>${g.comps.map((c) => `<th><a href="${playerUrl(c.id)}">${esc(c.name)}</a> (${c.age})<br><span class="rk-sim ${simCls(c.d)}">${matchLabel(c.d)}</span></th>`).join('')}</tr></thead><tbody>
    ${M.map(([l, f]) => `<tr><td>${l}</td><td><b>${f(me)}</b></td>${g.comps.map((c) => `<td>${f(c.m)}</td>`).join('')}</tr>`).join('')}
    <tr><td>Best season (GSAx/100, 500+ shots)</td><td>-</td>${g.comps.map((c) => `<td>${c.peak == null ? '-' : `${sign(c.peak)} at ${c.peakAge}`}</td>`).join('')}</tr>
    <tr><td>Where each one ended up</td><td>${tag(g.proj, g.gp)}</td>${g.comps.map((c) => `<td><span class="rk-tag${c.label.startsWith('Superstar') ? ' s' : ''}">${esc(c.label)}</span></td>`).join('')}</tr>
    <tr><td>Drafted</td><td>${draftChip(g.draft)}</td>${g.comps.map((c) => `<td>${c.pick ? `#${c.pick}` : 'Undrafted'}</td>`).join('')}</tr></tbody></table>
    <p class="rk-note">Matched on age, GSAx per 100 shots against the season's NHL AVG, shots faced per game and share of starts. Draft slot is not used. A few hundred shots is a noisy sample, so treat the matches as context.</p>`;
}

function goaliesHtml() {
  const rows = data.goalies.filter((g) => g.gp >= 1 && (!state.draft || (state.draft === '1' && g.draft?.round === 1) || (state.draft === '2' && g.draft?.round >= 2) || (state.draft === 'u' && !g.draft)));
  const body = rows.map((g, i) => {
    const open = state.open === g.id;
    const c = g.comps?.[0];
    return `<tr class="rk-row" data-open="${g.id}" aria-expanded="${open}"><td class="rk-hide-m rk-n">${i + 1}</td><td class="l"><a class="rk-name" href="${playerUrl(g.id)}">${esc(g.name)}</a><span class="rk-sub">${tm(g.team)} G · ${g.age}</span></td><td class="l">${draftChip(g.draft)}</td>
    <td>${g.gp}<span class="rk-sub">${g.gs ?? '-'} starts</span></td><td>${g.sa}</td><td class="rk-hide-m">${g.svPct == null ? '-' : g.svPct.toFixed(3).slice(1)}</td>
    <td class="${cls(g.gsax100)}"><b>${sign(g.gsax100)}</b><span class="rk-sub ${cls(g.gsax)}">${sign(g.gsax, 1)} goals</span></td>
    <td class="l rk-hide-m">${c ? `<b>${esc(c.name)}</b><span class="rk-sub"><span class="rk-sim ${simCls(c.d)}">${matchLabel(c.d)}</span></span>` : '<span class="mut">-</span>'}</td>
    <td class="l rk-hide-m">${g.proj ? `${tag(g.proj, g.gp)}<span class="rk-sub">peak ${sign(g.proj.peak)} at ${g.proj.peakAge}</span>` : `<span class="rk-prog" title="${g.sa} of 600 shots"><i style="width:${Math.min(100, g.sa / 6)}%"></i></span><span class="rk-sub">${g.sa}/600 shots</span>`}</td>
    <td class="rk-arrow">${open ? '▾' : '▸'}</td></tr>${open ? `<tr class="rk-open"><td colspan="10">${goalieBlock(g)}</td></tr>` : ''}`;
  }).join('') || '<tr><td colspan="10" class="msg">No goalie rookies yet.</td></tr>';
  return `<section class="pc-card"><table class="pc-table rk-table"><thead><tr><th class="rk-hide-m">#</th><th class="l">Goalie</th><th class="l">Draft</th><th>GP</th><th>Shots</th><th class="rk-hide-m">SV%</th><th title="Goals saved above expected per 100 shots, against the season's NHL AVG">GSAx/100</th><th class="l rk-hide-m">Closest match</th><th class="l rk-hide-m">Tier read</th><th></th></tr></thead><tbody>${body}</tbody></table>
  <p class="rk-note">GSAx = goals saved above what our shot-quality model expects; GSAx/100 = per 100 shots, against the season's NHL AVG. A goalie gets a tier read after about 600 shots (a few seasons for a backup); until then the bar shows how close he is. Tap a goalie for the earlier goalie rookies he looks like. Goalies age gently, flat to about 27, but a few hundred shots is a noisy sample.</p></section>`;
}

function render() {
  const sk = data.skaters.filter((r) => r.gp >= state.min).length;
  const toggle = (attr, items, cur) => `<div class="ms-toggle" role="group">${items.map(([v, l]) => `<button type="button" data-${attr}="${v}" aria-pressed="${cur === v}">${l}</button>`).join('')}</div>`;
  root.innerHTML = `<section class="ms-hero"><span class="pc-kicker">Our model · regular season</span><h1>The <b>rookies</b></h1>
    <p>Every rookie of the season: how they play, where they were drafted, where the aging model sees them going, and the earlier rookies they look like.</p>
    <nav class="ms-seasons" aria-label="Season">${seasonList().map((s) => `<a class="ms-chip" href="${withView(new URLSearchParams({ season: s }))}"${s === season ? ' aria-current="true"' : ''}>${fmt.season(s)}</a>`).join('')}</nav></section>
    ${live ? '<div class="rk-live"><i></i><span><b>Class in progress.</b> Rookie numbers move a lot early in a season. The tier reads, outlooks and closest matches are rebuilt with every update, and the page notes when a rookie\'s closest match changes.</span></div>' : ''}
    <div class="rk-tabs"><button type="button" data-tab="skaters" aria-pressed="${state.tab === 'skaters'}">Skaters (${sk})</button><button type="button" data-tab="goalies" aria-pressed="${state.tab === 'goalies'}">Goalies (${data.goalies.length})</button></div>
    <div class="ms-filters">${state.tab === 'skaters' ? toggle('pos', [['', 'All skaters'], ['F', 'Forwards'], ['D', 'Defense']], state.pos) : ''}${toggle('draft', [['', 'Any draft'], ['1', 'Round 1'], ['2', 'Round 2+'], ['u', 'Undrafted']], state.draft)}
    ${state.tab === 'skaters' ? `<label class="ms-select"><span>Min GP</span><select data-min>${[1, 10, 20, 40, 62].map((n) => `<option${n === state.min ? ' selected' : ''}>${n}</option>`).join('')}</select></label>` : ''}</div>
    ${state.tab === 'skaters' ? skatersHtml() : goaliesHtml()}`;
  const q = new URLSearchParams();
  if (season !== NOW) q.set('season', season);
  if (state.tab !== 'skaters') q.set('tab', state.tab);
  for (const k of ['pos', 'draft']) if (state[k]) q.set(k, state[k]);
  if (state.sort !== 'outlook') q.set('sort', state.sort);
  if (state.open) q.set('open', state.open);
  history.replaceState(null, '', withView(q));
}

root.addEventListener('click', (e) => {
  if (e.target.closest('a')) return;
  const t = e.target.closest('[data-tab],[data-pos],[data-draft],[data-sort],[data-open],[data-all]');
  if (!t) return;
  const d = t.dataset;
  if ('tab' in d) { state.tab = d.tab; state.open = ''; }
  else if ('pos' in d) state.pos = d.pos;
  else if ('draft' in d) state.draft = d.draft;
  else if ('sort' in d) state.sort = d.sort;
  else if ('open' in d) state.open = state.open === d.open ? '' : d.open;
  else if ('all' in d) state.all = true;
  render();
});
root.addEventListener('change', (e) => {
  if (e.target.matches('[data-min]')) { state.min = Number(e.target.value); render(); }
});

document.title = `Rookies ${fmt.season(season)}${inStats ? ' · Momentum stats' : ''}`;
getStatic(`seasons/${season}-rookies.json`).then((d) => {
  if (!d?.skaters) throw new Error('empty');
  data = d;
  render();
}).catch(() => {
  root.innerHTML = `<section class="ms-hero"><span class="pc-kicker">Our model · regular season</span><h1>The <b>rookies</b></h1></section><p class="msg">${fmt.season(season)} rookies are still being built. Try another season.</p>`;
});
