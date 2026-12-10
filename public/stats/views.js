// Momentum stats has four groups (src/statsNav.js) over seven views: Rookies (../rookies/page.js, stats.html?view=rookies), Defensemen (defense.js, stats.html?view=defense), Compare players (players.js, stats.html?view=players), Stats (page.js, the default), Team deficiencies (deficiencies.js,
// stats.html?view=teams) and League deficiencies (league.js, stats.html?view=league). Only the chosen view's module loads, so each view stays its own file.
import { GROUPS, resolve, hrefFor, firstOf } from '../src/statsNav.js';
const params = new URLSearchParams(location.search);
const view = ['teams', 'league', 'compare', 'players', 'defense', 'rookies'].includes(params.get('view')) ? params.get('view') : 'stats';

// Two rows: four groups (Leaders, Compare, Weak spots, Model), then the sub-pages of the current group.
// Links carry the season across; hrefs are filled in on click so they follow a season picked on the page.
const { group: curGroup, item: curItem } = resolve(params);
const nav = document.querySelector('#ms-nav');
const link = (item, text, on, cls = '') => `<a class="${cls}" data-item="${item.id}" href="${hrefFor(item, params.get('season'))}"${on ? ' aria-current="page"' : ''}>${text}</a>`;
nav.innerHTML = `<div class="ms-l1">${GROUPS.map((g) => link(firstOf(g), g.label, g === curGroup)).join('')}</div>
  <div class="ms-l2" role="group" aria-label="${curGroup.label}">${curGroup.items.map((i) => link(i, i.label, i.id === curItem.id)).join('')}</div>`;
nav.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-item]');
  if (!a) return;
  const item = GROUPS.flatMap((g) => g.items).find((i) => i.id === a.dataset.item);
  a.href = hrefFor(item, new URLSearchParams(location.search).get('season'));
});
nav.querySelector('.ms-l2 [aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
document.body.dataset.view = view;
if (view === 'rookies') {
  document.title = 'Rookies · Momentum stats';
  import('../rookies/page.js');
} else if (view === 'defense') {
  document.title = 'Defensemen · Momentum stats';
  import('./defense.js');
} else if (view === 'players') {
  document.title = 'Compare players · Momentum stats';
  import('./players.js');
} else if (view === 'compare') {
  document.title = 'Compare · Momentum stats';
  import('./compare.js');
} else if (view === 'league') {
  document.title = 'League deficiencies · Momentum stats';
  import('./league.js');
} else if (view === 'teams') {
  document.title = 'Team deficiencies · Momentum stats';
  import('./deficiencies.js');
} else {
  import('./page.js');
}
