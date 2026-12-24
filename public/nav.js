// Site menu, shared by every page: Scores, Standings, Momentum stats (Leaders, Compare, Weak spots, Model) and the Simulator.
import './modal.js';
import './hovertip.js';
import './hotdecor.js';
import './teamPicker.js';
import { openSearch } from './search.js';
import { GROUPS, resolve, hrefFor, firstOf } from './src/statsNav.js';
import { betaLink } from './src/betaLink.js';
// Injected at the top of <body>; links are relative, so it works at the site root and under /test/.
const path = location.pathname.split('/').pop() || 'index.html';
const here = {
  'index.html': 'scores', 'game.html': 'scores', 'last-night.html': 'lastNight', 'player.html': 'stats', 'standings.html': 'standings', 'team.html': 'teams', 'players.html': 'players', 'goals.html': 'goals', 'sim.html': 'sim', 'stats.html': 'stats',
}[path] ?? null;
const statsGroup = path === 'stats.html' ? resolve(location.search).group.id : null;
const cur = (on) => (on ? ' aria-current="page"' : '');
const sub = () => GROUPS.map((g) => `<a href="${hrefFor(firstOf(g))}"${cur(statsGroup === g.id)}>${g.label}</a>`).join('');

const beta = betaLink(location);
const betaA = `<a class="beta" href="${beta.href.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">${beta.label}</a>`;

const SEARCH_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M20 20l-4.3-4.3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

const nav = document.createElement('div');
nav.className = 'hv-nav';
nav.innerHTML = `<div class="in"><a class="brand" href="./">NHL <i>Scores</i></a>
  <nav class="links" aria-label="Site">
    <a href="./"${cur(here === 'scores')}>Scores</a>
    <a href="last-night.html"${cur(here === 'lastNight')}>Last Night</a>
    <a href="standings.html"${cur(here === 'standings')}>Standings</a>
    <a href="team.html"${cur(here === 'teams')}>Teams</a>
    <a href="players.html"${cur(here === 'players')}>Players</a>
    <a href="goals.html"${cur(here === 'goals')}>Goals</a>
    <div class="dd${here === 'stats' ? ' on' : ''}"><button type="button" aria-haspopup="true" aria-expanded="false">Momentum stats &#9662;</button><div class="menu">${sub()}</div></div>
    <a href="sim.html"${cur(here === 'sim')}>Simulator</a>
    ${betaA}
  </nav>
  <button class="search" type="button" aria-label="Search players or teams" title="Search (press /)">${SEARCH_ICON}</button>
  <button class="burger" type="button" aria-label="Menu" aria-expanded="false">&#9776;</button></div>
  <div class="sheet"><a href="./"${cur(here === 'scores')}>Scores</a><a href="last-night.html"${cur(here === 'lastNight')}>Last Night</a><a href="standings.html"${cur(here === 'standings')}>Standings</a><a href="team.html"${cur(here === 'teams')}>Teams</a><a href="players.html"${cur(here === 'players')}>Players</a><a href="goals.html"${cur(here === 'goals')}>Goals</a><a href="stats.html">Momentum stats</a><div class="sub">${sub()}</div><a href="sim.html"${cur(here === 'sim')}>Simulator</a>${betaA}</div>`;
document.body.prepend(nav);
document.body.classList.add('hv-has-nav');

// Pages rewrite their query as you switch views, so re-read it just before the link is followed.
for (const a of nav.querySelectorAll('a.beta')) {
  const sync = () => a.setAttribute('href', betaLink(location).href);
  for (const type of ['pointerdown', 'focus', 'click', 'contextmenu']) a.addEventListener(type, sync);
}

const dd = nav.querySelector('.dd');
const sheet = nav.querySelector('.sheet');
const burger = nav.querySelector('.burger');
const ddBtn = dd.querySelector('button');
const closeAll = () => { dd.classList.remove('open'); ddBtn.setAttribute('aria-expanded', 'false'); sheet.classList.remove('open'); burger.setAttribute('aria-expanded', 'false'); };
ddBtn.addEventListener('click', (e) => { e.stopPropagation(); const open = dd.classList.toggle('open'); ddBtn.setAttribute('aria-expanded', String(open)); });
burger.addEventListener('click', (e) => { e.stopPropagation(); const open = sheet.classList.toggle('open'); burger.setAttribute('aria-expanded', String(open)); });
nav.querySelector('.search').addEventListener('click', () => openSearch());
document.addEventListener('click', (e) => { if (!nav.contains(e.target)) closeAll(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAll(); });
