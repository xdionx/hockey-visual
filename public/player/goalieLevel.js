// Goalie card: the 3-year level tile and section (his level against this season, the outlook for the rest of the
// season, and the workload flag). The math and the evidence behind it live in ../src/goalieLevel.js.
import { esc } from '../game/core.js';
import { fmt } from './store.js';
import { MIN_SHOTS, FLAG } from '../src/goalieLevel.js';

const STATUS = {
  cold: { label: 'Running cold', color: '#f87171' },
  hot: { label: 'Running hot', color: '#4ade80' },
  level: { label: 'At his level', color: '#38bdf8' },
};
const EARLY = { label: '', color: '#cbd5e1' }; // too few shots this season to call
const sv = fmt.sv;
const vsAvg = (v) => (Math.abs(v) < 0.0005 ? sv(0) : `${v > 0 ? '+' : '−'}${sv(Math.abs(v))}`);
const pct = (v) => `${Math.round(v * 100)}%`;

/** Third tile of the headline strip. */
export function levelTile(l) {
  const tip = 'Save % to expect from him: his past 3 seasons against each year’s NHL AVG, recent seasons counting more, pulled toward average when he has faced fewer shots';
  const sub = l.level == null ? `<em>needs ${MIN_SHOTS.toLocaleString('en-US')} shots over 3 years</em>`
    : `${l.rank ? `<span class="rkb">${l.rank.tied ? 'T' : ''}${fmt.ord(l.rank.rank)} NHL</span>` : ''}<em>SV% to expect from him</em>`;
  return `<div class="hl-c lv-t" tabindex="0" title="${esc(tip)}"><span class="hl-k">3-year level</span><span class="hl-v">${l.level == null ? '–' : sv(l.level)}</span><span class="hl-s">${sub}</span></div>`;
}

/** Scale: this season's dot, his level, the range 8 in 10 seasons land in, and the NHL AVG. */
function scale(l, st) {
  const W = 520, pad = 14;
  const lo = Math.min(0.835, l.level - 0.02), hi = Math.max(0.935, l.level + 0.02);
  const X = (v) => pad + ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (W - 2 * pad);
  const now = X(l.now.sv), lvl = X(l.level), avg = X(l.avg), a = X(l.band[0]), b = X(l.band[1]);
  const nowText = Math.min(W - 44, Math.max(44, now));
  return `<svg viewBox="0 0 ${W} 146" role="img" aria-label="3-year level ${sv(l.level)}, this season ${sv(l.now.sv)}, NHL average ${sv(l.avg)}">
    <text class="b" x="${nowText}" y="16" text-anchor="middle">This season</text><text class="n" x="${nowText}" y="41" text-anchor="middle" style="fill:${st.color}">${sv(l.now.sv)}</text>
    <line x1="${now}" x2="${now}" y1="44" y2="62" stroke="${st.color}" stroke-width="2"/>
    <rect x="${pad}" y="68" width="${W - 2 * pad}" height="8" rx="4" fill="#26344f"/><rect x="${a}" y="64" width="${b - a}" height="16" rx="8" fill="#38bdf8" opacity=".38"/>
    <line x1="${avg}" x2="${avg}" y1="58" y2="86" stroke="#aeb8c8" stroke-width="2" stroke-dasharray="3 3"/>
    <circle cx="${now}" cy="72" r="8" fill="${st.color}" stroke="#0d1524" stroke-width="2"/><rect x="${lvl - 3}" y="58" width="6" height="28" rx="2" fill="#fff"/>
    <line x1="${lvl}" x2="${lvl}" y1="90" y2="100" stroke="#fff" stroke-width="2"/><text class="b" x="${lvl}" y="114" text-anchor="middle">3-year level</text><text class="n" x="${lvl}" y="138" text-anchor="middle">${sv(l.level)}</text></svg>
    <div class="gc-legend"><span><i style="background:#1f5f80"></i>Where 8 in 10 would land on ${l.now.sa.toLocaleString('en-US')} shots</span><span><i style="background:repeating-linear-gradient(90deg,#aeb8c8 0 3px,transparent 3px 6px);border-radius:0;height:3px;width:16px"></i>NHL AVG ${sv(l.avg)}</span></div>`;
}

/** SV% against the NHL AVG: the seasons behind the level, then this one (faded, still going). */
function seasonBars(l) {
  const rows = [...l.seasons, l.now];
  const w = 110, max = Math.max(0.03, ...rows.map((r) => Math.abs(r.rel)));
  return `<svg viewBox="0 0 ${rows.length * w} 178" role="img" aria-label="Save percentage against the NHL average by season"><line x1="0" x2="${rows.length * w}" y1="82" y2="82" stroke="#aeb8c8" stroke-dasharray="4 4"/>${rows.map((r, i) => {
    const x = i * w + w / 2, h = Math.max(3, (Math.abs(r.rel) / max) * 38), up = r.rel >= 0;
    return `<rect x="${x - 24}" y="${up ? 82 - h : 82}" width="48" height="${h}" rx="3" fill="${up ? '#4ade80' : '#f87171'}"${r === l.now ? ' opacity=".55"' : ''}/><text class="b" x="${x}" y="${up ? 82 - h - 6 : 82 + h + 15}" text-anchor="middle">${vsAvg(r.rel)}</text><text x="${x}" y="158" text-anchor="middle">${String(r.season).slice(2, 4)}-${String(r.season).slice(6, 8)}</text><text x="${x}" y="175" text-anchor="middle">${sv(r.sv)}<tspan class="sv"> · ${r.gs} GS</tspan></text>`;
  }).join('')}</svg>`;
}

const flagBox = (f) => `<div class="lv-box warn"><b>${pct(f.was)} → ${pct(f.now)}</b><p><strong>Watch his workload</strong>Share of team starts, past 3 seasons to this one. After a drop like this at ${FLAG.age} or older, ${FLAG.withDrop}% lost the job or fell well below NHL AVG within 2 seasons, against ${FLAG.without}% without it. An injury can cause it too.</p></div>`;

const TIER = {
  top: 'Goalies in the top quarter by 3-year level finished the next season above NHL AVG 71% of the time.',
  middle: 'Goalies in the middle half by 3-year level finished the next season above NHL AVG about 52% of the time.',
  bottom: 'Goalies in the bottom quarter by 3-year level finished the next season above NHL AVG 43% of the time.',
};

/** The section under the summary. */
export function levelSection(l, name = '') {
  const who = esc(name.split(' ').slice(1).join(' ') || name || 'He');
  const wrap = (sub, tag, html) => `<section class="pc-card gc-sec lv" id="gc-lvl"><h2>3-year level <small>${sub}</small>${tag}</h2>${html}</section>`;
  if (l.level == null) {
    return wrap('how good he usually is', '', `<p class="lv-lead">Too early to say.</p><p class="lv-n">${who} faced ${l.shots3.toLocaleString('en-US')} NHL shots over the past 3 seasons. His level appears once that reaches ${MIN_SHOTS.toLocaleString('en-US')}.</p>${l.flag ? `<div class="lv-more">${flagBox(l.flag)}</div>` : ''}`);
  }
  const st = STATUS[l.status] ?? EARLY;
  const gap = sv(Math.abs(l.now.sv - l.level));
  const lead = l.status === 'hot' ? `${who} is ${gap} above his usual level. Goalies usually drift back toward it.`
    : l.status === 'cold' ? `${who} is ${gap} below his usual level. Goalies usually drift back toward it.`
      : l.status === 'level' ? `${who} is playing close to the level he has shown over 3 years.`
        : `${who} has faced only ${l.now.sa} shots this season, too few to call him hot or cold.`;
  return wrap('how good he usually is, against how he is playing now', st.label ? `<span class="lv-tag" style="color:${st.color}">${st.label}</span>` : '', `<p class="lv-lead">${lead}</p>
    <div class="lv-g"><div><h3 class="pc-sub">This season against his level</h3><div class="gc-fig">${scale(l, st)}</div></div><div><h3 class="pc-sub">SV% vs NHL AVG by season</h3><div class="gc-fig">${seasonBars(l)}</div></div></div>
    <div class="lv-more"><div class="lv-box"><b>${sv(l.outlook)}</b><p><strong>Rest of season outlook</strong>SV% to expect from here: his level, adjusted for what he has done so far this season.</p></div>${l.flag ? flagBox(l.flag) : ''}</div>
    <p class="lv-n">Built from his past 3 seasons against each year’s NHL AVG, with recent seasons counting more. ${TIER[l.tier]} One season is a much weaker guide.</p>`);
}
