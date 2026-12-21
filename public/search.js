// Global search in the nav menu: jump to any player or team from any page (nav.js injects the button).
// Players: the same search as the Players page (src/playersPage.js), lazy-loading the season total and the
// past-players index on first use. Teams: src/teamNames.js. Loaded by nav.js on every page.
import './modal.js';
import { getStatic } from './data.js';
import { loadSeason, currentSeason } from './player/store.js';
import { searchPlayers } from './src/playersPage.js';
import { matchTeams } from './src/teamNames.js';
import { playerUrl } from './player/link.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const logoUrl = (a) => `https://assets.nhle.com/logos/nhl/svg/${a}_dark.svg`;
const POS = { F: 'Forward', D: 'Defense', G: 'Goalie' };

let dlg = null, input = null, hits = null;
let total = null, index = null, loading = null;

function ensureDialog() {
  if (dlg) return dlg;
  dlg = document.createElement('dialog');
  dlg.id = 'gs-dialog';
  dlg.className = 'gs-dlg';
  dlg.innerHTML = `<div class="gs-h"><input id="gs-q" type="search" placeholder="Search players or teams" autocomplete="off" aria-label="Search players or teams"><button type="button" class="gs-x" aria-label="Close">&times;</button></div><div class="gs-body" id="gs-body"><p class="gs-empty">Type a player name or team.</p></div>`;
  document.body.append(dlg);
  input = dlg.querySelector('#gs-q');
  hits = dlg.querySelector('#gs-body');
  dlg.querySelector('.gs-x').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => { input.value = ''; hits.innerHTML = '<p class="gs-empty">Type a player name or team.</p>'; });
  input.addEventListener('input', run);
  return dlg;
}

async function loadData() {
  if (loading) return loading;
  loading = (async () => {
    total = (await loadSeason(currentSeason()).catch(() => null)) ?? null;
    index = (await getStatic('seasons/players-index.json').catch(() => null))?.players ?? [];
  })();
  return loading;
}

const teamRow = (t) => `<a class="gs-row" href="team.html?t=${esc(t.a)}"><img class="gs-logo" src="${esc(logoUrl(t.a))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'"><span class="gs-n"><b>${esc(t.name)}</b><small>${esc(t.a)}</small></span></a>`;
const playerRow = (r) => `<a class="gs-row" href="${playerUrl(r.id)}"><span class="gs-mug mug-fallback">${esc(r.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join(''))}</span><span class="gs-n"><b>${esc(r.name)}</b><small>${POS[r.pos] ?? r.pos} · ${esc(r.team)}${r.from ? ` · last ${r.from}-${String(r.to).slice(2)}` : ''}</small></span></a>`;

async function run() {
  const text = input.value.trim();
  if (text.length < 2) { hits.innerHTML = '<p class="gs-empty">Type a player name or team.</p>'; return; }
  await loadData();
  const teams = matchTeams(text);
  const players = total ? searchPlayers(text, { current: total.players, past: index ?? [], activeOnly: false, limit: 6 }) : { active: [], past: [] };
  const sections = [];
  if (teams.length) sections.push(`<div class="gs-sh">Teams</div>${teams.map(teamRow).join('')}`);
  if (players.active.length) sections.push(`<div class="gs-sh">Players</div>${players.active.map(playerRow).join('')}`);
  if (players.past.length) sections.push(`<div class="gs-sh">Past players</div>${players.past.map(playerRow).join('')}`);
  hits.innerHTML = sections.length ? sections.join('') : '<p class="gs-empty">No match.</p>';
}

export function openSearch() {
  ensureDialog();
  dlg.showModal();
  input.focus();
}

document.addEventListener('keydown', (e) => {
  if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '')) {
    e.preventDefault();
    openSearch();
  }
});
