// Aging curve section on the skater card (History tab): for momentum, shot attempts or the scorecard rating, his tier,
// his seasons against the four tier lines, where the model projects him, and what it said before each past season.
// Numbers: ../src/aging.js.
import { esc } from '../game/core.js';
import { fmt } from './store.js';
import { agingSeasons, agingCard, lineAt, today, peakAge, leagueAvg, METRICS, TIERS, BACKTEST, FIRST_AGE } from '../src/aging.js';

const TIER_COL = ['#1757ac', '#338ced', '#84b9f3', '#cce3fd'];
const PAST = '#fbbf24';
const ORDER = ['rtg', 'mom', 'sat'];
const v1 = (v) => v.toFixed(1);

function chart(c, pos, metric, current) {
  const W = 960, H = 320, L = 44, R = 92, T = 14, B = 30;
  const ages = c.seasons.map((s) => s.age);
  const a0 = Math.max(FIRST_AGE, Math.min(...ages) - 1), a1 = Math.max(c.ahead.at(-1)?.age ?? 0, Math.max(...ages) + 1);
  const val = (x) => today(metric, x, pos);
  const actual = c.seasons.map((s) => ({ ...s, y: val(s.x) }));
  const lines = TIERS.map((_, t) => ({ tier: t, pts: Array.from({ length: a1 - a0 + 1 }, (_, i) => [a0 + i, val(lineAt(metric, pos, t, a0 + i))]) }));
  const ahead = c.ahead.map((q) => ({ ...q, y: val(q.x) }));
  const past = c.past.map((q) => (q ? { ...q, y: val(q.x) } : null));
  const all = [...actual.map((s) => s.y), ...ahead.map((q) => q.y), ...past.filter(Boolean).map((q) => q.y), ...lines.flatMap((l) => l.pts.map((q) => q[1]))];
  let lo = Math.min(...all), hi = Math.max(...all);
  const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
  if (METRICS[metric].ratio) lo = Math.min(0, lo);
  const span = hi - lo;
  const step = [0.25, 0.5, 1, 2, 5, 10].find((s) => span / s <= 7) ?? 10;
  const x = (a) => L + ((a - a0) / Math.max(1, a1 - a0)) * (W - L - R);
  const y = (v) => T + (1 - (v - lo) / span) * (H - T - B);
  let g = '';
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#1f2937"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" class="ag-ax">${Number(v.toFixed(2))}</text>`;
  const avg = leagueAvg(metric, 99999999, pos);
  g += `<line x1="${L}" x2="${W - R}" y1="${y(avg)}" y2="${y(avg)}" stroke="#475569" stroke-dasharray="2 4"/><text x="${L + 4}" y="${y(avg) - 5}" class="ag-ax">NHL AVG</text>`;
  for (let a = Math.ceil(a0 / 2) * 2; a <= a1; a += 2) g += `<text x="${x(a)}" y="${H - 10}" text-anchor="middle" class="ag-ax">${a}</text>`;
  g += `<text x="${W - R + 8}" y="${H - 10}" class="ag-ax">age</text>`;
  const ends = [];
  lines.forEach((l) => {
    const mine = l.tier === c.tier;
    g += `<path d="${l.pts.map(([a, v], i) => `${i ? 'L' : 'M'}${x(a).toFixed(1)},${y(v).toFixed(1)}`).join('')}" fill="none" stroke="${TIER_COL[l.tier]}" stroke-width="${mine ? 2 : 1.5}" opacity="${mine ? 0.9 : 0.35}"><title>${TIERS[l.tier]}: typical path</title></path>`;
    ends.push({ y: y(l.pts.at(-1)[1]), t: TIERS[l.tier], mine });
  });
  ends.sort((p, q) => p.y - q.y); for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 13) ends[i].y = ends[i - 1].y + 13;
  ends.forEach((e) => { g += `<text x="${W - R + 6}" y="${e.y + 4}" class="ag-end${e.mine ? ' mine' : ''}">${e.t}</text>`; });
  const last = actual.at(-1);
  const startY = last.season === current && past.at(-1) ? past.at(-1).y : last.y;
  g += `<path d="${[[last.age, startY], ...ahead.map((q) => [q.age, q.y])].map(([a, v], i) => `${i ? 'L' : 'M'}${x(a).toFixed(1)},${y(v).toFixed(1)}`).join('')}" fill="none" stroke="${TIER_COL[3]}" stroke-width="2.5" stroke-dasharray="6 5" stroke-linecap="round"/>`;
  ahead.slice(0, 3).forEach((q) => { g += `<circle cx="${x(q.age)}" cy="${y(q.y)}" r="5" fill="#111827" stroke="${TIER_COL[3]}" stroke-width="2"><title>Projected at ${q.age}: ${v1(q.y)}</title></circle>`; });
  actual.forEach((s, i) => {
    const q = past[i]; if (!q) return;
    g += `<line x1="${x(s.age)}" x2="${x(s.age)}" y1="${y(q.y)}" y2="${y(s.y)}" stroke="${PAST}" stroke-width="1" opacity=".5"/>`;
    g += `<path d="M${x(s.age) - 5},${y(q.y)}h10" stroke="${PAST}" stroke-width="2.5" stroke-linecap="round"><title>${fmt.season(s.season)}, before the season: projected ${v1(q.y)} (as ${TIERS[q.tier]}); actual ${v1(s.y)}</title></path>`;
  });
  actual.forEach((s) => {
    const live = s.season === current;
    g += `<circle cx="${x(s.age)}" cy="${y(s.y)}" r="${s.gp >= 50 ? 6 : 4.5}" fill="${live ? '#111827' : '#f1f5f9'}" stroke="${live ? '#f1f5f9' : '#111827'}" stroke-width="2"><title>${fmt.season(s.season)}, age ${s.age}, ${s.gp} GP${live ? ' so far' : ''}: ${v1(s.v)} as played, ${v1(s.y)} at today's level</title></circle>`;
  });
  return `<div class="ag-fig pt-scroll"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(METRICS[metric].name)} by age with his projection">${g}</svg></div>`;
}

function panel(p, rows, metric, on) {
  const pos = p.position;
  const seasons = agingSeasons(rows, p.birthDate, pos, metric);
  if (!seasons.length) return '';
  const c = agingCard(seasons, pos, metric, { current: p.currentSeason, upTo: Math.max(36, seasons.at(-1).age + 3) });
  if (!c) return '';
  const M = METRICS[metric];
  const grpName = pos === 'D' ? 'defensemen' : 'forwards';
  const live = seasons.at(-1).season === p.currentSeason ? seasons.at(-1) : null;
  const pre = live ? c.past.at(-1) : null;
  const next = c.ahead[0], in3 = c.ahead[2] ?? c.ahead.at(-1);
  const val = (x) => v1(today(metric, x, pos));
  const tile = (v, k, s = '', cls = '') => `<div class="pq-t ${cls}"><span class="pq-v">${v}</span><span class="pq-k">${k}</span>${s ? `<span class="pq-s">${s}</span>` : ''}</div>`;
  const avg = v1(leagueAvg(metric, 99999999, pos));
  const tiles = `<div class="pq-grid pc-grid ag-tiles">
    ${tile(esc(c.name), 'Aging tier', `${grpName}, ${M.label} peaks at ${peakAge(metric, pos, c.tier)}`, 'ag-tier')}
    ${live && pre ? tile(val(live.x), `This season at ${live.age}`, `so far; projected ${val(pre.x)} before the season`) : ''}
    ${tile(val(next.x), `Projected at ${next.age}`, `next season; NHL AVG ${avg}`)}
    ${tile(val(in3.x), `Projected at ${in3.age}`, M.label)}
    ${c.record ? tile(`±${c.record.mae.toFixed(2)}`, 'Past projections', `average miss over ${c.record.n} season${c.record.n === 1 ? '' : 's'}`) : ''}</div>`;
  const legend = `<div class="ag-leg"><span><i class="ag-dot"></i>His seasons (hollow = this season so far)</span><span><i class="ag-dash" style="border-color:${TIER_COL[3]}"></i>Projected</span><span><i class="ag-bar" style="background:${PAST}"></i>Projected before that season</span><span><i class="ag-bar" style="background:${TIER_COL[c.tier]}"></i>${esc(c.name)} line</span></div>`;
  const [mod, flat] = BACKTEST[metric];
  const what = metric === 'rtg'
    ? 'Rating = average scorecard rating per game. Seasons before this one are rebuilt from the season totals (we only save game ratings this season), so they can differ from a real average by about 0.1 (0.2 before 2020-21).'
    : `${M.label} = ${M.name.toLowerCase()}, from every game's play-by-play (2009-10 on).`;
  return `<div class="ag-panel" data-ag-panel="${metric}"${on ? '' : ' hidden'}>${tiles}${legend}${chart(c, pos, metric, p.currentSeason)}
    <p class="pq-note">${what} Every season is shown at today's level (compared with that season's NHL AVG for ${grpName}), so eras compare. Lines = how ${grpName} in each tier typically age in this stat, following the same players season to season over 17 seasons. His tier is the line his seasons sit closest to, recent seasons counting most; the projection follows it from his level. Gold = what the model said before that season, using only the seasons before it. Across every skater since 2011-12 it missed by ${mod} on average a season ahead, vs ${flat} for "same as last season".</p></div>`;
}

/** The section's HTML ('' for goalies or without a birth date or seasons of ours). rows: buildView rows (with .ours). */
export function agingSection(p, viewRows) {
  if (p.goalie || !p.birthDate) return '';
  const rows = (viewRows ?? []).filter((r) => r.ours?.row).map((r) => ({ season: r.season, gp: r.gp, row: r.ours.row, plusMinus: r.plusMinus }));
  const panels = ORDER.map((m, i) => panel(p, rows, m, i === 0)).join('');
  if (!panels) return '';
  const tabs = `<div class="pc-type ag-tabs" role="group" aria-label="Stat">${ORDER.map((m, i) => `<button type="button" data-ag-metric="${m}" aria-pressed="${i === 0}">${METRICS[m].label}</button>`).join('')}</div>`;
  return `<section class="pc-card" id="sk-age"><h2>Aging curve <small>his tier, his seasons and where the model projects him</small></h2>${tabs}${panels}</section>`;
}

/** Switches the section's stat (one listener for the page). */
export function installAging(root = document) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-ag-metric]');
    if (!b) return;
    const sec = b.closest('#sk-age');
    sec.querySelectorAll('[data-ag-metric]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    sec.querySelectorAll('[data-ag-panel]').forEach((x) => { x.hidden = x.dataset.agPanel !== b.dataset.agMetric; });
    sec.querySelectorAll('.pt-scroll').forEach((el) => { el.scrollLeft = el.scrollWidth; });
  });
}
