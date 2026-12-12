// Aging curve section on the skater card (History tab): for momentum, shot attempts or the scorecard rating, his tier,
// his seasons against the four tier lines, where the model projects him, and what it said before each past season.
// Numbers: ../src/aging.js.
import { esc } from '../game/core.js';
import { fmt } from './store.js';
import { agingSeasons, today, TIERS } from '../src/aging.js';
import { parseTier, smoothLevel, edgesAt, placeInBand, projectBand, missedGames, lowGames } from '../src/agingBands.js';

let DATA = null;
let ELITE = null;
const eliteHtml = (e) => `<div class="ag-elite"><b>Elite defender</b> ${e.label}</div>`;
const READY = fetch(new URL('./aging-data.json', import.meta.url)).then((r) => (r.ok ? r.json() : null)).then((d) => { DATA = d; return d; }).catch(() => null);

const PAST = '#fbbf24';

const STRIP = ['#64748b', '#94a3b8', '#338ced', '#84b9f3']; // tier colors, A brighter than C
const OP = { A: 0.62, B: 0.42, C: 0.24 };
const PLACE = { above: 'Above his band', top: 'Top of his band', middle: 'Middle of his band', bottom: 'Bottom of his band', below: 'Below his band' };
const curve = (P) => { if (P.length < 2) return ''; let d = `M${P[0][0].toFixed(1)},${P[0][1].toFixed(1)}`;
  for (let i = 0; i < P.length - 1; i++) { const p0 = P[i - 1] || P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] || p2;
    d += `C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)},${(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)} ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)},${(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`; }
  return d; };

/** Band model for one player: seasons {season, age, gp, x (chart units), w}, his smooth line, projection and past projections. */
function bandModel(data, group, code, seasons, prior, current) {
  const t = parseTier(code);
  if (!t || !seasons.length) return null;
  const line = smoothLevel(seasons, (s) => s.w, prior).map((v, i) => ({ age: seasons[i].age, y: v + seasons[i].base }));
  const last = line.at(-1);
  const ahead = projectBand(data, group, t.idx, last.age, last.y, Math.max(36, last.age + 3));
  const past = seasons.map((s, i) => {
    if (i < 2) return null;
    const pl = smoothLevel(seasons.slice(0, i), (q) => q.w, prior), from = seasons[i - 1];
    return projectBand(data, group, t.idx, from.age, pl.at(-1) + from.base, s.age).at(-1)?.x ?? null;
  });
  const done = seasons.map((s, i) => ({ s, p: past[i] })).filter(({ s, p }) => p != null && s.season !== current && s.w >= (group === 'G' ? 600 : 20));
  const mae = done.length ? done.reduce((a, { s, p }) => a + Math.abs(s.x + s.base - p), 0) / done.length : null;
  return { t, line, ahead, past, record: mae == null ? null : { n: done.length, mae }, place: placeInBand(data, group, t.idx, last.age, last.y) };
}

function bandChart(data, group, m, seasons, current, unit) {
  const W = 960, H = 320, L = 44, R = 120, T = 12, B = 30;
  const { t } = m;
  const ages = seasons.map((s) => s.age);
  const a0 = Math.max(data.ages[0], Math.min(...ages) - 1), a1 = Math.min(data.ages[1], Math.max(m.ahead.at(-1)?.age ?? 0, Math.max(...ages) + 1));
  const E = []; for (let a = a0; a <= a1; a++) E.push([a, edgesAt(data, group, a)]);
  // Range: the strips plus his line, with room above the top edge; a single season far outside is pinned to the edge.
  const eLo = Math.min(...E.map(([, e]) => e[0])), eHi = Math.max(...E.map(([, e]) => e.at(-1)));
  const core = [...m.line.map((q) => q.y), ...m.ahead.filter((q) => q.age <= a1).map((q) => q.x), eLo, eHi + (eHi - eLo) * 0.35];
  const sv = seasons.map((s) => s.x + s.base);
  let lo = Math.min(...core, ...sv.filter((v) => v > eLo - (eHi - eLo) * 0.3)), hi = Math.max(...core, ...sv.filter((v) => v < eHi + (eHi - eLo) * 0.8));
  const pad = (hi - lo) * 0.05; lo -= pad; hi += pad;
  const step = [0.1, 0.25, 0.5, 1, 2].find((s) => (hi - lo) / s <= 7) ?? 2;
  const x = (a) => L + ((a - a0) / Math.max(1, a1 - a0)) * (W - L - R);
  const y = (v) => T + (1 - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * (H - T - B);
  const P = (pts) => pts.map(([a, v], i) => `${i ? 'L' : 'M'}${x(a).toFixed(1)},${y(v).toFixed(1)}`).join('');
  let g = '';
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) g += `<text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" class="ag-ax">${Number(v.toFixed(2))}</text>`;
  for (let i = 0; i < E[0][1].length; i++) g += `<path d="${P(E.map(([a, e]) => [a, e[i]]))}" fill="none" stroke="#334155" stroke-width="1"/>`;
  const ends = [];
  const shown = [t.idx - 1, t.idx, t.idx + 1].filter((i) => i >= 0 && i < 12);
  const top = (e, i) => (i + 1 < e.length ? e[i + 1] : hi);
  for (const i of shown) {
    const tier = Math.floor(i / 3), band = ['C', 'B', 'A'][i % 3], mine = i === t.idx;
    g += `<path d="${P(E.map(([a, e]) => [a, e[i]]))}${P(E.slice().reverse().map(([a, e]) => [a, top(e, i)])).replace('M', 'L')}Z" fill="${STRIP[tier]}" fill-opacity="${mine ? OP[band] : OP[band] * 0.55}"><title>${TIERS[tier]} ${band}</title></path>`;
    const e = E.at(-1)[1]; ends.push({ y: y((e[i] + top(e, i)) / 2), t: `${TIERS[tier]} ${band}`, mine });
  }
  for (let tier = 0; tier < 4; tier++) { const i = tier * 3 + 1; if (shown.includes(i) || shown.includes(i - 1) || shown.includes(i + 1)) continue; const e = E.at(-1)[1]; ends.push({ y: y((e[i] + top(e, i)) / 2), t: TIERS[tier], faint: true }); }
  g += `<path d="${P(E.map(([a, e]) => [a, e[t.idx]]))}${P(E.slice().reverse().map(([a, e]) => [a, top(e, t.idx)])).replace('M', 'L')}Z" fill="none" stroke="${PAST}" stroke-width="1.5" stroke-dasharray="5 3"/>`;
  { const av = seasons[0].base; if (av >= lo && av <= hi) g += `<line x1="${L}" x2="${W - R}" y1="${y(av)}" y2="${y(av)}" stroke="#94a3b8" stroke-dasharray="2 4"/><text x="${L + 4}" y="${y(av) - 5}" class="ag-ax">NHL AVG</text>`; }
  for (let a = Math.ceil(a0 / 2) * 2; a <= a1; a += 2) g += `<text x="${x(a)}" y="${H - 10}" text-anchor="middle" class="ag-ax">${a}</text>`;
  g += `<text x="${W - R + 8}" y="${H - 10}" class="ag-ax">age</text>`;
  ends.sort((p, q) => p.y - q.y); for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 13) ends[i].y = ends[i - 1].y + 13;
  ends.forEach((e) => { g += `<text x="${W - R + 8}" y="${e.y + 4}" class="ag-end${e.mine ? ' mine' : ''}${e.faint ? ' faint' : ''}">${e.t}${e.mine ? ' (his)' : ''}</text>`; });
  const ln = m.line.filter((q) => q.age <= a1);
  const lastL = ln.at(-1);
  g += `<path d="${curve([...ln.map((q) => [x(q.age), y(q.y)])])}" fill="none" stroke="#f1f5f9" stroke-width="2.5"/>`;
  g += `<path d="${curve([[x(lastL.age), y(lastL.y)], ...m.ahead.filter((q) => q.age <= a1).map((q) => [x(q.age), y(q.x)])])}" fill="none" stroke="#f1f5f9" stroke-width="2" stroke-dasharray="6 5" opacity=".75"/>`;
  m.ahead.slice(0, 3).filter((q) => q.age <= a1).forEach((q) => { g += `<circle cx="${x(q.age)}" cy="${y(q.x)}" r="4.5" fill="#111827" stroke="#f1f5f9" stroke-width="1.5"><title>Projected at ${q.age}: ${q.x.toFixed(2)}</title></circle>`; });
  seasons.forEach((s, i) => { const q = m.past[i]; if (q == null) return; g += `<path d="M${x(s.age) - 5},${y(q)}h10" stroke="${PAST}" stroke-width="2.5" stroke-linecap="round"><title>${fmt.season(s.season)}, before the season: projected ${q.toFixed(2)}; actual ${(s.x + s.base).toFixed(2)}</title></path>`; });
  seasons.forEach((s) => {
    const cx = x(s.age), cy = y(s.raw ?? s.x + s.base), live = s.season === current, miss = s.miss, low = s.low;
    const tip = `${fmt.season(s.season)}, age ${s.age}: ${(s.raw ?? s.x + s.base).toFixed(2)} ${unit}${s.raw != null ? ` (adjusted ${(s.x + s.base).toFixed(2)})` : ''}, ${s.label}${live ? ' so far' : ''}${low ? ' (under 25% of team games, small sample)' : miss ? ' (missed games)' : ''}`;
    g += low ? `<circle cx="${cx}" cy="${cy}" r="5" fill="none" stroke="#f1f5f9" stroke-opacity=".55" stroke-width="1.5" stroke-dasharray="2.5 2"><title>${tip}</title></circle>`
      : miss ? `<g><title>${tip}</title><circle cx="${cx}" cy="${cy}" r="5.5" fill="#111827" stroke="#f1f5f9" stroke-width="1.5"/><path d="M${cx},${cy - 5.5} A5.5,5.5 0 0 0 ${cx},${cy + 5.5}Z" fill="#f1f5f9"/></g>`
      : `<circle cx="${cx}" cy="${cy}" r="5.5" fill="${live ? '#111827' : '#f1f5f9'}" stroke="${live ? '#f1f5f9' : '#111827'}" stroke-width="1.5"><title>${tip}</title></circle>`;
  });
  return `<div class="ag-fig pt-scroll"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${unit} by age against his tier band">${g}</svg></div>`;
}

function bandPanel(p, data, group, code, seasons, prior, unit, note) {
  const m = bandModel(data, group, code, seasons, prior, p.currentSeason);
  if (!m) return '';
  const tile = (v, k, s = '', cls = '', extra = '') => `<div class="pq-t ${cls}"><span class="pq-v">${v}</span><span class="pq-k">${k}</span>${s ? `<span class="pq-s">${s}</span>` : ''}${extra}</div>`;
  const next = m.ahead[0], in3 = m.ahead[2] ?? m.ahead.at(-1);
  const tiles = `<div class="pq-grid pc-grid ag-tiles">
    ${tile(esc(m.t.label), m.t.potential ? 'Early read' : 'Career tier', (m.t.potential ? 'fewer than 3 full seasons so far' : 'set by his best 3 seasons'), 'ag-tier')}
    ${tile(PLACE[m.place], 'Right now', `adjusted level ${m.line.at(-1).y.toFixed(2)} at ${m.line.at(-1).age}`)}
    ${tile(next.x.toFixed(2), `Projected at ${next.age}`, unit)}
    ${tile(in3.x.toFixed(2), `Projected at ${in3.age}`, unit)}
    ${m.record ? tile(`±${m.record.mae.toFixed(2)}`, 'Past projections', `average miss over ${m.record.n} season${m.record.n === 1 ? '' : 's'}`) : ''}</div>`;
  const legend = `<div class="ag-leg"><span><i class="ag-line"></i>His level (smoothed)</span><span><i class="ag-dash" style="border-color:#f1f5f9"></i>Projected</span><span><i class="ag-dot"></i>Season</span>${group === 'G' ? '' : '<span><i class="ag-half"></i>Missed games (under 90%)</span><span><i class="ag-low"></i>Under 25% of games (small sample)</span>'}<span><i class="ag-box"></i>His band</span><span><i class="ag-bar" style="background:${PAST}"></i>Projected before that season</span></div>`;
  return `<div class="ag-panel" data-ag-panel="rtg">${tiles}${group === 'D' && ELITE?.id === p.id ? eliteHtml(ELITE) : ''}${legend}${bandChart(data, group, m, seasons, p.currentSeason, unit)}<p class="pq-note">${note}</p></div>`;
}

/** Skater rating band panel (needs DATA). */
function skaterBand(p, rows) {
  if (!DATA.tiers[p.id]) return '';
  const g = p.position === 'D' ? 'D' : 'F';
  const base = today('rtg', 0, p.position);
  const adj = DATA.adj[p.id] ?? {};
  // NHL games played (our 2010-11 and 2021-22 season files are only partly built); the season in progress has no
  // linemate adjustment yet, so it takes his average adjustment over his last 3 seasons.
  const nhlGp = new Map(rows.map((r) => [r.season, r.gp]));
  const recent = Object.entries(adj).sort().slice(-3).map(([, v]) => v);
  const adjOf = (season) => adj[String(season).slice(2, 4)] ?? (season === p.currentSeason && recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : 0);
  const seasons = agingSeasons(rows, p.birthDate, p.position, 'rtg').map((s) => { const gp = nhlGp.get(s.season) ?? s.gp;
    return { season: s.season, age: s.age, gp, w: gp, base, x: s.x + adjOf(s.season), raw: s.x + base, miss: missedGames(s.season, gp, p.currentSeason), low: lowGames(s.season, gp, p.currentSeason), label: `${gp} GP` }; });
  const grpName = g === 'D' ? 'defensemen' : 'forwards';
  return bandPanel(p, DATA, g, DATA.tiers[p.id], seasons, 30, 'rating',
    `Dots = his scorecard rating per game at today's level (each season compared with that season's NHL AVG for ${grpName}). The line, bands and tiers use an adjusted rating whose on-ice part is adjusted for linemates and opponents from 2010-11 on, so playing with a star doesn't lift a player's tier; that runs lower for top players, and the tooltip shows both. His tier is set by his best 3 seasons against players his age, among every ${g === 'D' ? 'defenseman' : 'forward'} since 2009-10. The strips show where players in each band typically sit at each age; his band is outlined, with the band above and below shaded. The projection keeps his distance from the middle of his band. Gold = what that said before each season.`);
}

/** Goalie section (GSAx per 100 shots vs NHL AVG). */
function goalieBand(p, rows) {
  const avgNow = (() => { const v = Object.entries(DATA.glg).sort().slice(-4).map(([, x]) => x); return v.reduce((a, b) => a + b, 0) / v.length; })();
  const seasons = rows.filter((r) => r.row?.sa > 0 && r.row.xga != null).map((r) => ({ season: r.season, age: seasonAgeOf(p, r.season), gp: r.row.gp, w: r.row.sa, base: 0,
    x: (100 * (r.row.xga - r.row.ga)) / r.row.sa - (DATA.glg[r.season] ?? avgNow), miss: false, label: `${r.row.sa} shots` })).filter((s) => s.age != null).sort((a, b) => a.season - b.season);
  return bandPanel(p, DATA, 'G', DATA.tiers[p.id], seasons, 1500, 'GSAx/100',
    'GSAx/100 = goals saved above expected per 100 shots, compared with that season\'s NHL AVG (our expected goals run high before 2021, so each season is measured against its own average). His tier is set by his best 3 seasons scaled to a starter\'s workload, among every goalie with 3+ seasons of 600+ shots since 2009-10; the top 10% are Superstars. Goalies age gently: flat to about 27, then a slow fade.');
}

/** The section's HTML ('' for goalies or without a birth date or seasons of ours). rows: buildView rows (with .ours). */
export function agingSection(p, viewRows) {
  if (p.goalie || !p.birthDate) return '';
  ELITE = null;
  const rows = (viewRows ?? []).filter((r) => r.ours?.row).map((r) => ({ season: r.season, gp: r.gp, row: r.ours.row, plusMinus: r.plusMinus }));
  const fill = () => { const el = document.querySelector('#sk-age [data-ag-slot="rtg"]'); if (el) el.innerHTML = skaterBand(p, rows); };
  if (!DATA) READY.then((d) => { if (d) fill(); });
  return `<section class="pc-card" id="sk-age"><h2>Aging curve <small>his tier, his seasons and where the model projects him</small></h2><div data-ag-slot="rtg">${DATA ? skaterBand(p, rows) : ''}</div></section>`;
}

/** Defensemen: the Defense rating's top 10% get an "Elite defender" note on the tier tile (info from eliteDefender()). */
export function showElite(info) {
  ELITE = info;
  const tiles = document.querySelector('#sk-age .ag-tiles');
  if (tiles && info && !document.querySelector('#sk-age .ag-elite')) tiles.insertAdjacentHTML('afterend', eliteHtml(info));
}
const seasonAgeOf = (p, season) => { if (!p.birthDate) return null; const [y, m, d] = p.birthDate.split('-').map(Number); return Number(String(season).slice(4, 8)) - y - (m > 2 || (m === 2 && d > 1) ? 1 : 0); };

/** Goalie aging section ('' without a birth date or seasons of ours). */
export function goalieAgingSection(p, viewRows) {
  if (!p.goalie || !p.birthDate) return '';
  const rows = (viewRows ?? []).filter((r) => r.ours?.row).map((r) => ({ season: r.season, row: r.ours.row }));
  if (!rows.length) return '';
  const body = DATA ? goalieBand(p, rows) : '';
  if (!DATA) READY.then((d) => { if (!d) return; const el = document.querySelector('#sk-age [data-ag-slot="g"]'); if (el) el.innerHTML = goalieBand(p, rows); });
  return `<section class="pc-card" id="sk-age"><h2>Aging curve <small>his tier, his seasons and where he is headed</small></h2><div data-ag-slot="g">${body}</div></section>`;
}
