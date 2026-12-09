// Aging curve section on the skater card (History tab): his tier, his seasons against the four tier lines,
// where the model projects him next, and how close its past projections came. Numbers: ../src/aging.js.
import { esc } from '../game/core.js';
import { fmt } from './store.js';
import { agingSeasons, agingCard, trackRecord, per82, leaguePpg, TIERS, CURVES } from '../src/aging.js';

const TIER_COL = ['#1757ac', '#338ced', '#84b9f3', '#cce3fd'];
const PAST = '#fbbf24';
const pos2 = (p) => (p === 'D' ? 'D' : 'F');
const peakAge = (pos, t) => { const c = CURVES[pos2(pos)][t]; return 18 + c.indexOf(Math.max(...c)); };

function chart(c, pos, current) {
  const W = 960, H = 320, L = 40, R = 92, T = 14, B = 30;
  const ages = c.seasons.map((s) => s.age);
  const a0 = Math.max(18, Math.min(...ages) - 1), a1 = Math.max(c.ahead.at(-1)?.age ?? 0, Math.max(...ages) + 1);
  const y82 = (x) => per82(x, pos);
  const actual = c.seasons.map((s) => ({ ...s, v: y82(s.x) }));
  const lines = c.line.map((l) => ({ ...l, pts: l.pts.filter(([a]) => a >= a0 && a <= a1).map(([a, x]) => [a, y82(x)]) }));
  const ahead = c.ahead.map((q) => ({ ...q, v: y82(q.x) }));
  const past = c.past.map((q) => (q ? { ...q, v: y82(q.x) } : null));
  const top = Math.max(...actual.map((s) => s.v), ...ahead.map((q) => q.v), ...lines[Math.min(3, c.tier + 1)].pts.map((q) => q[1]), 10) * 1.08;
  const step = top > 120 ? 40 : top > 60 ? 20 : 10;
  const x = (a) => L + ((a - a0) / Math.max(1, a1 - a0)) * (W - L - R);
  const y = (v) => T + (1 - Math.max(0, v) / top) * (H - T - B);
  let g = '';
  for (let v = 0; v <= top; v += step) g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#1f2937"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" class="ag-ax">${v}</text>`;
  for (let a = Math.ceil(a0 / 2) * 2; a <= a1; a += 2) g += `<text x="${x(a)}" y="${H - 10}" text-anchor="middle" class="ag-ax">${a}</text>`;
  g += `<text x="${W - R + 8}" y="${H - 10}" class="ag-ax">age</text>`;
  // Tier lines: his tier bright, the others faint, each named at its right end.
  const ends = [];
  lines.forEach((l) => {
    const mine = l.tier === c.tier;
    g += `<path d="${l.pts.map(([a, v], i) => `${i ? 'L' : 'M'}${x(a).toFixed(1)},${y(v).toFixed(1)}`).join('')}" fill="none" stroke="${TIER_COL[l.tier]}" stroke-width="${mine ? 2 : 1.5}" opacity="${mine ? 0.9 : 0.35}"><title>${TIERS[l.tier]} ${pos2(pos) === 'D' ? 'defensemen' : 'forwards'}: typical path</title></path>`;
    const e = l.pts.at(-1); if (e) ends.push({ y: y(e[1]), t: TIERS[l.tier], mine });
  });
  ends.sort((p, q) => p.y - q.y); for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 13) ends[i].y = ends[i - 1].y + 13;
  ends.forEach((e) => { g += `<text x="${W - R + 6}" y="${e.y + 4}" class="ag-end${e.mine ? ' mine' : ''}">${e.t}</text>`; });
  // Projection ahead: dashed, from his last season.
  const last = actual.at(-1);
  const from = last.season === current && past.at(-1) ? past.at(-1).v : last.v; // a season in progress: from its pre-season projection
  const proj = [[last.age, from], ...ahead.map((q) => [q.age, q.v])];
  g += `<path d="${proj.map(([a, v], i) => `${i ? 'L' : 'M'}${x(a).toFixed(1)},${y(v).toFixed(1)}`).join('')}" fill="none" stroke="${TIER_COL[3]}" stroke-width="2.5" stroke-dasharray="6 5" stroke-linecap="round"/>`;
  ahead.slice(0, 3).forEach((q) => { g += `<circle cx="${x(q.age)}" cy="${y(q.v)}" r="5" fill="#111827" stroke="${TIER_COL[3]}" stroke-width="2"><title>Projected at ${q.age}: ${q.v.toFixed(0)} points per 82</title></circle>`; });
  // Past projections vs what happened.
  actual.forEach((s, i) => {
    const q = past[i]; if (!q) return;
    g += `<line x1="${x(s.age)}" x2="${x(s.age)}" y1="${y(q.v)}" y2="${y(s.v)}" stroke="${PAST}" stroke-width="1" opacity=".5"/>`;
    g += `<path d="M${x(s.age) - 5},${y(q.v)}h10" stroke="${PAST}" stroke-width="2.5" stroke-linecap="round"><title>${fmt.season(s.season)}, before the season: projected ${q.v.toFixed(0)} points per 82 (as ${TIERS[q.tier]}); he scored at a ${s.v.toFixed(0)} pace</title></path>`;
  });
  actual.forEach((s) => {
    const live = s.season === current;
    g += `<circle cx="${x(s.age)}" cy="${y(s.v)}" r="${s.gp >= 50 ? 6 : 4.5}" fill="${live ? '#111827' : '#f1f5f9'}" stroke="${live ? '#f1f5f9' : '#111827'}" stroke-width="2"><title>${fmt.season(s.season)}, age ${s.age}: ${s.points} points in ${s.gp} GP${live ? ' so far' : ''} = ${s.v.toFixed(0)} per 82 at today's scoring</title></circle>`;
  });
  return `<div class="ag-fig pt-scroll"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Points per 82 games by age with his projection">${g}</svg></div>`;
}

/** The section's HTML, or '' for goalies, players without a birth date, or no NHL regular seasons. */
export function agingSection(p) {
  if (p.goalie || !p.birthDate || !p.nhl?.length) return '';
  const pos = p.position;
  const seasons = agingSeasons(p.nhl.slice().reverse(), p.birthDate, pos);
  const c = agingCard(seasons, pos, { current: p.currentSeason, upTo: Math.max(36, seasons.at(-1).age + 3) });
  if (!c) return '';
  const tr = trackRecord(c, pos, { current: p.currentSeason });
  const live = seasons.at(-1).season === p.currentSeason ? seasons.at(-1) : null;
  const pre = live ? c.past.at(-1) : null;
  const grpName = pos === 'D' ? 'defensemen' : 'forwards';
  const next = c.ahead[0];
  const in3 = c.ahead[2] ?? c.ahead.at(-1);
  const tile = (v, k, s = '', cls = '') => `<div class="pq-t ${cls}"><span class="pq-v">${v}</span><span class="pq-k">${k}</span>${s ? `<span class="pq-s">${s}</span>` : ''}</div>`;
  const tiles = `<div class="pq-grid pc-grid ag-tiles">
    ${tile(esc(c.name), 'Aging tier', `${grpName}, peak at ${peakAge(pos, c.tier)}`, 'ag-tier')}
    ${live && pre ? tile(per82(live.x, pos).toFixed(0), `Pace at ${live.age}`, `points per 82 so far; projected ${per82(pre.x, pos).toFixed(0)} before the season`) : ''}
    ${tile(per82(next.x, pos).toFixed(0), `Projected at ${next.age}`, 'points per 82, next season')}
    ${tile(per82(in3.x, pos).toFixed(0), `Projected at ${in3.age}`, 'points per 82')}
    ${tr ? tile(`±${tr.mae.toFixed(0)}`, 'Past projections', `off by this many points per 82 on average, ${tr.n} seasons, ${Math.round(tr.within10 * 100)}% within 10`) : ''}</div>`;
  const legend = `<div class="ag-leg"><span><i class="ag-dot"></i>His seasons (hollow = this season so far)</span><span><i class="ag-dash" style="border-color:${TIER_COL[3]}"></i>Projected</span><span><i class="ag-bar" style="background:${PAST}"></i>Projected before that season</span><span><i class="ag-bar" style="background:${TIER_COL[c.tier]}"></i>${esc(c.name)} line</span></div>`;
  const note = `Points per 82 games at today's scoring (${(leaguePpg(p.currentSeason, pos) * 82).toFixed(0)} = NHL AVG for regular ${grpName}), so seasons from any era compare. Lines = how ${grpName} in each tier typically age, following the same players from one season to the next over 17 seasons. His tier is the line his seasons sit closest to, recent seasons counting most; the projection follows that line from his level. Each gold mark is what the model would have said before that season, using only the seasons before it. Across every NHL skater since 2010-11 that was off by 9 points per 82 on average, a little better than "same as last season" (10).`;
  return `<section class="pc-card" id="sk-age"><h2>Aging curve <small>points per 82 by age, his tier's line and where it points</small></h2>${tiles}${legend}${chart(c, pos, p.currentSeason)}<p class="pq-note">${note}</p></section>`;
}
