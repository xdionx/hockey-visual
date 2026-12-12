// Hot hand chip on roster and Leaders lists (design: project files hot-hand/, Dion 2026-12-12: icon with the +/- value, details in
// the hover card). Pages render HTML strings, so this adds the chip afterwards: it watches the page and, next to every player link
// (a.pn[data-pid], a.rk-name on Rookies) in a table or list row, puts the flame / snowflake chip for a hot or cold skater. Also fills .hh-slot[data-hot-id]
// (the quick player card header). Current season, regular season only: the Leaders page skips past seasons and the playoffs.
import { getStatic } from './data.js';
import { currentSeason } from './player/store.js';
import { recentFile } from './src/seasonStats.js';
import { formsFor } from './src/hotHand.js';
import { hotChip } from './hothand.js';

let formsP = null;
/** Map of skater id -> hot hand form for the current regular season (one load per page). */
export function getForms() {
  formsP ??= (async () => {
    const season = currentSeason();
    const [total, recent] = await Promise.all([getStatic(`seasons/${season}.json`).catch(() => null), getStatic(`seasons/${recentFile(season)}`).catch(() => null)]);
    return total && recent ? formsFor(total, recent) : new Map();
  })().catch(() => new Map());
  return formsP;
}

const SCOPE = 'td, li, .td-pn, .t-nm'; // rows of tables and lists; names inside running text stay plain
const page = location.pathname.split('/').pop();
const params = new URLSearchParams(location.search);
const current = () => (!params.get('season') || Number(params.get('season')) === currentSeason()) && params.get('type') !== 'playoffs';

const idOf = (a) => String(a.dataset.pid ?? new URL(a.href, location.href).searchParams.get('id'));

function decorate(forms, root = document) {
  for (const a of root.querySelectorAll('a.pn[data-pid], a.rk-name')) {
    if (a.dataset.hot || !a.closest(SCOPE)) continue;
    a.dataset.hot = '1';
    const chip = hotChip(forms.get(idOf(a)));
    if (chip) a.insertAdjacentHTML('afterend', chip);
  }
  for (const s of root.querySelectorAll('.hh-slot[data-hot-id]:empty')) {
    const chip = hotChip(forms.get(String(s.dataset.hotId)));
    if (chip) s.innerHTML = chip;
  }
}

async function install() {
  const forms = await getForms();
  if (!forms.size) return;
  let queued = false;
  const run = () => { queued = false; decorate(forms); };
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(run); } }).observe(document.body, { childList: true, subtree: true });
  run();
}

if (typeof document !== 'undefined' && !window.__hotdecor) {
  window.__hotdecor = true;
  const list = ['team.html', 'stats.html'].includes(page) && (page !== 'stats.html' || current());
  // The quick player card opens on any page, so every page watches for its slot; list decorating only runs on the pages above.
  if (list) install();
  else new MutationObserver((_, obs) => { if (document.querySelector('.hh-slot[data-hot-id]')) { obs.disconnect(); install(); } }).observe(document.body, { childList: true, subtree: true });
}
