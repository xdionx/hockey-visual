// Renders a player summary (src/playerSummary.js) as design B: a written paragraph on the left, Strengths and Watch lists on the right.
import { esc } from '../game/core.js';

const list = (title, cls, items, tip) => (items.length ? `<div class="sm-${cls}"><h4>${title}</h4><ul>${items.map((i) => `<li${tip?.(i) ? ` title="${esc(tip(i))}"` : ''}>${esc(i.text)}</li>`).join('')}</ul></div>` : '');

/** tip(item) -> hover text or ''. */
export function summaryHtml(sm, { id = '', tip = null } = {}) {
  const lists = list('Strengths', 'up', sm.up, tip) + list('Watch', 'dn', sm.down, tip);
  return `<section class="gc-verdict sm-card ${sm.tone === 'mid' ? '' : sm.tone}"${id ? ` id="${id}"` : ''} aria-label="Summary">
    <div class="sm-main"><div class="sm-tag">${esc(sm.tag)}</div><p class="sm-lead">${esc(sm.lead)}</p>${sm.body ? `<p>${esc(sm.body)}</p>` : ''}${sm.trend ? `<div class="sm-trend">${esc(sm.trend)}</div>` : ''}</div>
    <div class="sm-lists">${lists || '<p class="pq-note">Nothing stands out in the top or bottom of the league.</p>'}</div></section>`;
}
