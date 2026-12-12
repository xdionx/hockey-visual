// "Defensive impact" section on a defenseman's card, from seasons/<season>-dimpact.json (src/dImpact.js):
// creates for his forwards, holds opponents down, endurance, break-even shift, with two shift charts and a map.
import { esc } from '../game/core.js';
import { fmt } from './store.js';

const UP = '#4ade80', DOWN = '#f87171', HIM = '#38bdf8', AVG = '#8b95a7';
const sg = (n, d = 1) => fmt.signed(n, d);
const tone = (v) => (v == null ? '' : v >= 0 ? ` style="color:${UP}"` : ` style="color:${DOWN}"`);
const rk = (p, k, n) => (p.rk?.[k] ? `<span class="rkb">${fmt.ord(p.rk[k])} of ${n} NHL D</span>` : '<span class="rkb" style="visibility:hidden">-</span>');

function tile(label, value, good, sub, tip) {
  return `<div class="pq-t pq-ours di-t" tabindex="0" title="${esc(`${label}\n${tip}`)}"><span class="pq-k">${label}</span><span class="pq-v"${good == null ? '' : tone(good)}>${value}</span><span class="pq-s">${sub}</span></div>`;
}

// Small line chart: x labels, series [{ name, ys, color, dash }], optional vertical markers [{ x, label, color }].
function lines({ xs, xl, series, marks = [], yLabel, xMax, xMin, ticks = null }) {
  const W = 440, Hh = 230, L = 40, R = 86, T = 16, B = 30;
  const all = series.flatMap((s) => s.ys).filter((v) => v != null);
  const lo = Math.floor(Math.min(0, ...all) / 10) * 10, hi = Math.ceil(Math.max(0, ...all) / 10) * 10;
  const x0 = xMin ?? xs[0], x1 = xMax ?? xs.at(-1);
  const X = (v) => L + ((v - x0) / (x1 - x0 || 1)) * (W - L - R), Y = (v) => T + ((hi - v) / (hi - lo || 1)) * (Hh - T - B);
  const step = (hi - lo) / 10 > 4 ? 20 : 10;
  const yt = []; for (let v = lo; v <= hi; v += step) yt.push(v);
  const grid = yt.map((v) => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="${v === 0 ? '#3b4d6e' : '#1e2a40'}"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${v > 0 ? '+' : ''}${v}</text>`).join('');
  const xt = (ticks ?? xs.map((v, i) => [v, xl[i]])).map(([v, l]) => (l ? `<text x="${X(v)}" y="${Hh - 10}" text-anchor="middle">${l}</text>` : '')).join('');
  const mk = marks.filter((m) => m.x != null && m.x <= x1).map((m, i) => `<line x1="${X(m.x)}" x2="${X(m.x)}" y1="${T}" y2="${Hh - B}" stroke="${m.color}" stroke-dasharray="3 3"/><text x="${X(m.x) + 4}" y="${T + 10 + i * 13}" fill="${m.color}" style="fill:${m.color}">${esc(m.label)}</text>`).join('');
  const ends = [];
  const path = series.map((s) => {
    const pts = s.ys.map((v, i) => (v == null ? null : [X(xs[i]), Y(v), v, i])).filter(Boolean);
    if (!pts.length) return '';
    const last = pts.at(-1); ends.push({ y: last[1], name: s.name, color: s.color });
    return `<polyline points="${pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')}" fill="none" stroke="${s.color}" stroke-width="2"${s.dash ? ' stroke-dasharray="5 4"' : ''}/>${pts.map((p) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${s.dot ? 4 : 3}" fill="${s.color}" stroke="#0b1220" stroke-width="1.5"><title>${esc(s.name)}, ${esc(xl[p[3]] || `${xs[p[3]]}s`)}: ${sg(p[2])} per 60</title></circle>`).join('')}`;
  }).join('');
  // keep end labels apart
  ends.sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 13) ends[i].y = ends[i - 1].y + 13;
  const lab = ends.map((e) => `<text x="${W - R + 6}" y="${e.y + 4}" style="fill:${e.color}">${esc(e.name)}</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${esc(yLabel)}">${grid}${xt}${mk}${path}${lab}</svg>`;
}

function map(file, id, names) {
  const pts = Object.entries(file.players).filter(([, p]) => p.rk && p.crG != null);
  if (pts.length < 10) return '';
  const W = 440, Hh = 280, P = 34;
  const xs = pts.map(([, p]) => p.crG), ys = pts.map(([, p]) => p.hdG);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const X = (v) => P + ((v - x0) / (x1 - x0 || 1)) * (W - P - 12), Y = (v) => 12 + ((y1 - v) / (y1 - y0 || 1)) * (Hh - P - 12);
  const dot = ([pid, p], me) => `<circle cx="${X(p.crG).toFixed(1)}" cy="${Y(p.hdG).toFixed(1)}" r="${me ? 7 : 3}" fill="${me ? '#fbbf24' : AVG}" ${me ? 'stroke="#fff" stroke-width="1.5"' : 'opacity=".45"'}><title>${esc(names[pid] ?? pid)}: creates ${sg(p.crG, 2)}, holds down ${sg(p.hdG, 2)} per game</title></circle>`;
  return `<svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Every NHL defenseman: creates for his forwards against holds opponents down, per game">
    <line x1="${P}" x2="${W - 8}" y1="${Y(0)}" y2="${Y(0)}" stroke="#2a3b58" stroke-dasharray="4 4"/><line x1="${X(0)}" x2="${X(0)}" y1="12" y2="${Hh - P}" stroke="#2a3b58" stroke-dasharray="4 4"/>
    <text x="${P + 4}" y="24">holds down</text><text x="${W - 12}" y="24" text-anchor="end">both</text><text x="${P + 4}" y="${Hh - P - 6}">neither</text><text x="${W - 12}" y="${Hh - P - 6}" text-anchor="end">creates</text>
    ${pts.filter(([pid]) => Number(pid) !== id).map((q) => dot(q, false)).join('')}${pts.filter(([pid]) => Number(pid) === id).map((q) => dot(q, true)).join('')}
    <text x="${P}" y="${Hh - 10}">creates for his forwards, per game →</text><text transform="translate(14 ${Hh - P}) rotate(-90)">holds opponents down, per game →</text></svg>`;
}

/** The section html, or '' when the file has no row for him. */
export function dImpactSection(file, id, names = {}) {
  const p = file?.players?.[id];
  if (!p || p.t < 3600) return '';
  const lg = file.league, n = lg.n;
  const last = p.lateMin < 60 ? ' (few long shifts yet, close to average)' : '';
  const pooled = (p.seasonsPooled ?? 1) > 1 ? `last ${p.seasonsPooled} seasons` : 'this season';
  const drt = p.drt == null ? '' : tile('Defense rating', p.drt.toFixed(1), null, `${p.rk?.drt ? `<span class="rkb">${fmt.ord(p.rk.drt)} of ${lg.nDrt} NHL D</span>` : ''} <i>7.0 = average D</i>`, 'Defense rating: 7.0 is an average NHL defenseman, about 6.0 to 8.0 covers most. Built from what best predicted next season\'s shot suppression: adjusted attempts against (the Defending model) 60%, 5v5 minutes per game 17%, holds opponents down 15%, endurance 8%. Each season is blended with the two before (50 / 30 / 20). Not part of RTG.');
  const tiles = `<div class="pq-grid pc-grid di-grid${drt ? ' di-5' : ''}">
    ${drt}
    ${tile('Creates for his forwards', p.crG == null ? '-' : sg(p.crG, 1), p.crG, `${rk(p, 'crG', n)} <i>shot attempts per game vs his team's other D · ${p.cr == null ? '' : `${sg(p.cr)} per 60`}</i>`, "His forwards' 5v5 shot attempts with him on the ice minus with the team's other D, after taking out how leaky the opponents were and his zone starts. Per game = per 60 rate x his 5v5 minutes.")}
    ${tile('Holds opponents down', sg(p.hdG, 1), p.hdG, `${rk(p, 'hdG', n)} <i>fewer opponent attempts per game · ${sg(p.hd)} per 60</i>`, "Opponents' 5v5 shot attempts per 60 against his team with him off the ice minus with him on, after taking out how dangerous the opponents were and his zone starts.")}
    ${tile('Endurance', `${sg(p.end, 0)}%`, p.end, `${rk(p, 'end', n)} <i>less drop-off late in shifts than the average D${last} · ${pooled}${p.endS != null ? `; this season ${sg(p.endS, 0)}%` : ''}</i>`, 'How much less his attempts against (vs expected) rise after 40 seconds of a shift than they do for the average defenseman. Pulled toward average until he has 300 minutes of late-shift time.')}
    ${tile('Break-even shift', `${p.be}s`, null, `${rk(p, 'be', n)} <i>his side out-attempts the opponents until here · his avg 5v5 shift ${p.sh ?? '-'}s · ${pooled}${p.beS != null ? `; this season ${p.beS}s` : ''}</i>`, `Seconds into a shift where his side stops winning the shot battle (attempts for minus against, vs expected). Average D: ${lg.be}s.`)}
  </div>`;
  const ctx = `<p class="di-ctx"><b>${p.min5}</b> 5v5 min/game ${rk(p, 'min5', n)} · <b>${p.oz == null ? '-' : `${Math.round(p.oz)}%`}</b> offensive-zone starts${p.ozRel == null ? '' : ` (${sg(p.ozRel, 0)} vs his team's D)`} · <b>${p.long ?? '-'}%</b> of shifts 60 s+ · <b>${p.gp}</b> games with shift data</p>`;
  const end = lines({ xs: [10, 30, 50, 70], xl: ['0-20s', '20-40s', '40-60s', '60s+'], series: [{ name: 'Average D', ys: lg.curve, color: AVG, dash: true }, { name: 'Him', ys: p.curve, color: HIM, dot: true }], yLabel: 'Opponent attempts per 60 vs expected, by seconds into his shift' });
  const mids = [5, 15, 25, 35, 45, 55, 65, 75, 85, 100];
  const sh = lines({ xs: mids, xl: ['0-10s', '10-20s', '20-30s', '30-40s', '40-50s', '50-60s', '60-70s', '70-80s', '80-90s', '90s+'], xMin: 0, xMax: 100, ticks: [[0, '0s'], [20, '20s'], [40, '40s'], [60, '60s'], [80, '80s'], [100, '90s+']], series: [{ name: 'Average D', ys: lg.net, color: AVG, dash: true }, { name: 'Him', ys: p.net, color: HIM }], marks: [{ x: p.be, label: `breaks even ${p.be}s`, color: '#fbbf24' }, { x: p.sh, label: `avg shift ${p.sh}s`, color: '#cbd5e1' }], yLabel: "His side's attempts minus opponents', per 60, by seconds into his shift" });
  return `<section class="pc-card gc-sec" id="sk-dimp" data-tab="def"><h2>Defensive impact <small>5v5, compared with every NHL defenseman (${n} with 100+ min)</small></h2>
    ${tiles}${ctx}
    <div class="di-charts"><div><h3 class="pc-sub">Endurance <small>${pooled}, opponent attempts per 60 vs expected, by seconds into his shift (lower is better)</small></h3><div class="gc-fig">${end}</div></div>
    <div><h3 class="pc-sub">Shift value <small>${pooled}, his side's attempts minus opponents', per 60, by seconds into his shift</small></h3><div class="gc-fig">${sh}</div></div></div>
    <h3 class="pc-sub">Creates vs holds down <small>every NHL defenseman, per game</small></h3><div class="sk-tw"><div class="gc-fig">${map(file, Number(id), names)}</div></div>
    <p class="pq-note">All numbers are 5v5 and compare him with his own team's other defensemen, so team quality cancels out. Opponent quality (how much the five skaters he faced attempt and allow) and his offensive-zone start share are taken out. Endurance, break-even and the two shift charts pool his last six seasons (2021-22 on) because one season is too noisy; this season's own number is shown under each tile. Not part of the RTG scorecard.</p></section>`;
}
