// Hot hand chip and last-5 bars (design: project files hot-hand/ mockup C). Logic in ../src/hotHand.js.
import { esc } from './game/core.js';

const FLAME = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2c1 3.5-1.5 5-3 7.5-1 1.8-.5 3.5.8 4.5C9.5 12 11 11 12 9c2 2 5 4.5 4.5 8A5.5 5.5 0 0 1 11 22a6 6 0 0 1-5.5-6c0-4 3-6.5 4.5-9.5.7-1.4 1.8-3 2-4.5z"/></svg>';
const FLAKE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7M9 3.5l3 2.5 3-2.5M9 20.5l3-2.5 3 2.5"/></svg>';
const f1 = (x) => x.toFixed(1);
const sg = (x) => `${x > 0 ? '+' : ''}${f1(x)}`;

/** Bigger last-5 graph for the hover card: a bar per game with its rating underneath, dashed line = his average before them. */
export function hotGraph(f) {
  const [lo, hi] = range(f), H = 44;
  const y = (v) => Math.max(3, Math.round(((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * H));
  const col = (v) => colour(f, v);
  return `<div class="hg"><div class="hg-bars" style="height:${H}px">${f.l5.map((v) => `<i class="${col(v)}" style="height:${y(v)}px"></i>`).join('')}<u style="bottom:${y(f.early)}px"></u></div><div class="hg-v">${f.l5.map((v) => `<span>${f1(v)}</span>`).join('')}</div><div class="hg-k">Last 5 ${unit(f)}, oldest to newest. Dashed line: ${f1(f.early)}, his average before them.</div><div class="ht-m">${note(f)}</div></div>`;
}

const unit = (f) => (f.goalie ? 'starts' : 'games');
const range = (f) => (f.goalie ? [2, 12] : [5, 11]);
const colour = (f, v) => (f.goalie ? (v >= f.early + 2 ? 'up' : v <= f.early - 3 ? 'dn' : '') : v >= f.early + 1 ? 'up' : v <= f.early - 1 ? 'dn' : '');
const note = (f) => (f.goalie
  ? 'Shows when his last 5 starts are 2.0 or more above, or 3.0 or more below, the starts before them (10+ starts). Goalie scores swing a lot. So far this season a hot stretch has not carried into the next start (43% above his own average), a cold one has (67% below it).'
  : 'Shows when the last 5 games are 1.0 or more above or below the games before them (15+ GP). Hot players beat their own average in the next game 62% of the time, cold players 41%.');
const tipText = (f) => `${f.flag === 'hot' ? 'Hot hand' : 'Ice cold'}: last 5 ${unit(f)} ${f1(f.l5avg)} RTG
${f.goalie ? 'Starts' : 'Games'} before that: ${f1(f.early)} (${sg(f.dev)}).`;

/** The flame (hot) or snowflake (cold) chip with the gap, or '' when the player is neither. */
export function hotChip(f) {
  if (!f?.flag) return '';
  return `<span class="hh ${f.flag}" data-tip="${esc(tipText(f))}" data-tip-html="${esc(hotGraph(f))}" tabindex="0">${f.flag === 'hot' ? FLAME : FLAKE}${sg(f.dev)}</span>`;
}

/** Five bars for the last 5 games, oldest to newest. Orange / blue when a game is 1.0 above / below his earlier average; dashed line = that average. */
export function hotBars(f) {
  if (!f) return '';
  const [lo, hi] = range(f), H = 22;
  const y = (v) => Math.max(2, Math.round(((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * H));
  const bars = f.l5.map((v) => `<i class="${colour(f, v)}" style="height:${y(v)}px"></i>`).join('');
  return `<span class="hform" data-tip="${esc(`Last 5 ${unit(f)}`)}" data-tip-html="${esc(hotGraph(f))}" tabindex="0">${bars}<u style="bottom:${y(f.early)}px"></u></span>`;
}
