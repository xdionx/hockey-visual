// "Athletic profile" on a skater's player card: top speed, hardest shot, speed bursts and distance from NHL EDGE tracking.
// Descriptive only (season to date, no per-game history), so it stays out of momentum, scorecards and the spider chart.
import { esc } from '../game/core.js';

const ord = (n) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};
const pctOf = (x) => (x?.pct == null ? null : Math.round(x.pct * 100));
const tone = (p) => (p == null ? 'mid' : p >= 75 ? 'hi' : p >= 40 ? 'mid' : 'lo');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

function momentLine(m) {
  if (!m?.date) return '';
  const per = m.period == null ? '' : ` · ${m.periodType === 'OT' ? 'OT' : m.periodType === 'SO' ? 'SO' : `P${m.period}`} ${esc(m.time ?? '')}`;
  const game = m.away && m.home ? ` · ${esc(m.away)} @ ${esc(m.home)}` : '';
  const link = m.link ? ` <a href="${esc(m.link)}" target="_blank" rel="noopener">game</a>` : '';
  return `${day(m.date)}${game}${per}${link}`;
}

function tile(label, value, unit, x, sub) {
  const p = pctOf(x);
  const avg = x?.avg != null ? `NHL avg ${x.avg}` : '';
  return `<div class="ath-t ath-${tone(p)}"><span class="ath-k">${label}</span>
    <span class="ath-v">${value}<small>${unit}</small></span>
    <span class="ath-scale"><i class="ath-mid"></i>${p == null ? '' : `<b style="left:${p}%"></b>`}</span>
    <span class="ath-pl"><span>${p == null ? '' : `<em>${ord(p)}</em> percentile`}</span><span>${avg}</span></span>
    ${sub ? `<span class="ath-sub">${sub}</span>` : ''}</div>`;
}

/** The full-card section (a .pc-card), or '' when EDGE has nothing for this player. */
export function athleticSection(e) {
  if (!e) return '';
  const tiles = [
    e.topSpeed ? tile('Top speed', e.topSpeed.value.toFixed(1), ' mph', { ...e.topSpeed, avg: e.topSpeed.avg?.toFixed(1) }, momentLine(e.topSpeedMoment)) : '',
    e.hardestShot ? tile('Hardest shot', e.hardestShot.value.toFixed(1), ' mph', { ...e.hardestShot, avg: e.hardestShot.avg?.toFixed(1) }, momentLine(e.hardestShotMoment)) : '',
    e.bursts ? tile('Speed bursts', String(e.bursts.value), ' over 20 mph', { ...e.bursts, avg: e.bursts.avg == null ? null : Math.round(e.bursts.avg) }, e.gp ? `${(e.bursts.value / e.gp).toFixed(1)} per game` : '') : '',
    e.distance60 ? tile('Distance / 60', e.distance60.value.toFixed(1), ' mi', { ...e.distance60, avg: e.distance60.avg?.toFixed(1) }, e.maxGameDistance ? `Most in one game: ${e.maxGameDistance.toFixed(1)} mi` : '') : '',
  ].join('');
  return `<section class="pc-card ath" id="sk-ath"><h2>Athletic profile <small>NHL EDGE tracking, this season · percentile vs NHL skaters</small></h2><div class="ath-grid">${tiles}</div></section>`;
}

/** One line of chips for the quick view. */
export function athleticChips(e) {
  if (!e) return '';
  const chip = (x, label, fmt) => (x ? `<span class="ath-chip"><b>${fmt(x.value)}</b> ${label}${pctOf(x) == null ? '' : ` <i class="ath-${tone(pctOf(x))}">${pctOf(x)}</i>`}</span>` : '');
  const html = [chip(e.topSpeed, 'mph top speed', (v) => v.toFixed(1)), chip(e.hardestShot, 'mph hardest shot', (v) => v.toFixed(1)), chip(e.bursts, 'bursts over 20', String)].join('');
  return html ? `<div class="pq-grp"><h3>Athletic profile</h3><div class="ath-chips">${html}</div></div>` : '';
}
