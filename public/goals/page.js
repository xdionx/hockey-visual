// Goal finder: search every goal by player, team, zone, shot type, strength, situation, period or clock time, and play
// the clips back to back. Filters and data rows are in src/goalFinder.js. Design: project files goal-finder/.
import { getStatic } from '../data.js';
import { currentSeason } from '../player/store.js';
import { playClip, stopClip } from '../game/videoPlayer.js';
import { goalsFile, expandGoals, sortGoals, emptyFilters, matchGoal, bigPlayers, isNot, inZone, suggest, filterEntries, nameEntries, goalClock, periodName, plain,
  FIRST_GOALS_SEASON, FIRSTS, BIG_GAMES, mergeFirsts, SHOT_TYPES, STRENGTHS, SITUATIONS, PERIODS, GAME_TYPES, ZONE_NAMES } from '../src/goalFinder.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const PAGE = 40;
const PLAY_MAX = 200;

const CURRENT = currentSeason();
const SEASONS = [];
for (let s = CURRENT; s >= FIRST_GOALS_SEASON; s -= 10001) SEASONS.push([String(s).slice(0, 4), `${String(s).slice(0, 4)}-${String(s).slice(6)}`]);

const N = {};
const TEAMS = {};
const loaded = new Map(); // season start year -> goals
let G = [];
let entries = []; // what the search box can suggest
let F = emptyFilters(CURRENT);
let cur = [];
let shown = PAGE;

// First NHL goals and points: the list shipped with the page, plus what the data job has found since.
const firstsReady = Promise.all([
  fetch(new URL('./firsts.json', import.meta.url)).then((r) => (r.ok ? r.json() : null)).catch(() => null),
  getStatic('seasons/goal-firsts.json').catch(() => null),
]).then(([shipped, saved]) => mergeFirsts(shipped, saved));
async function loadSeasonGoals(year) {
  if (!loaded.has(year)) {
    loaded.set(year, Promise.all([getStatic(`seasons/${goalsFile(Number(year) * 10001 + 1)}`), firstsReady]).then(([file, firsts]) => {
      Object.assign(N, file?.names);
      Object.assign(TEAMS, file?.teams);
      return expandGoals(file, firsts);
    }).catch(() => { loaded.delete(year); return null; }));
  }
  return loaded.get(year);
}
/** Loads what the season filter needs (none picked = every season), then redraws. */
let wanted = 0;
async function refresh() {
  const ticket = ++wanted;
  const picked = F.sn.filter((y) => !isNot(F, 'sn', y));
  const years = picked.length ? picked : SEASONS.map(([y]) => y).filter((y) => !isNot(F, 'sn', y));
  if (years.some((y) => !loaded.has(y))) $('count').textContent = 'Loading…';
  const lists = await Promise.all(years.map(loadSeasonGoals));
  if (ticket !== wanted) return;
  G = sortGoals(lists.flatMap((l) => l ?? []));
  entries = [...filterEntries(), ...nameEntries(G, N, TEAMS)];
  shown = PAGE;
  draw(lists.some((l) => l === null));
}

const isTeamKey = (key) => key === 't' || key === 'o';
const label = (key, v) => (isTeamKey(key) ? TEAMS[v] || v : N[v] || '');
const CHIP = {
  sn: (v) => SEASONS.find(([y]) => y === v)?.[1] ?? v, gt: (v) => GAME_TYPES.find(([k]) => k === v)[1],
  s: (v) => label('s', v), a: (v) => label('a', v), pt: (v) => label('pt', v), k: (v) => `On: ${label('k', v)}`, t: (v) => `Team: ${label('t', v)}`, o: (v) => `Against ${label('o', v)}`,
  y: (v) => v, st: (v) => STRENGTHS.find(([k]) => k === v)?.[1] ?? v, f: (v) => SITUATIONS.find(([k]) => k === v)[1], p: (v) => PERIODS.find(([k]) => k === v)[1],
  bg: (v) => BIG_GAMES.find(([k]) => k === v)[1],
  fs: (v) => FIRSTS.find(([k]) => k === v)[1], z: (v) => ZONE_NAMES[v], min: (v) => `${F.left ? 'Clock' : 'Period'} minute ${v}`, sec: (v) => `${F.left ? 'Clock' : 'Period'} second :${String(v).padStart(2, '0')}`,
};
// A picked player's chip switches between these; Point is a goal or an assist.
const ROLES = [['s', 'Goal'], ['a', 'Assist'], ['pt', 'Point']];
const isRole = (key) => ROLES.some(([k]) => k === key);
const isPlayerKey = (key) => key === 'k' || isRole(key);
const picksOf = (key) => (Array.isArray(F[key]) ? F[key] : F[key] ? [F[key]] : []);
const unflag = (key, v) => { F.not = F.not.filter((x) => x !== `${key}:${v}`); };
const flip = (key, v) => { if (isNot(F, key, v)) unflag(key, v); else F.not.push(`${key}:${v}`); };
/** A tap cycles a button or zone: picked, then NOT, then off. */
function cycle(key, v) {
  if (!F[key].includes(v)) { unflag(key, v); F[key] = [...F[key], v]; }
  else if (!isNot(F, key, v)) flip(key, v);
  else { unflag(key, v); F[key] = F[key].filter((x) => x !== v); }
}

// ---- Controls ----

const GROUPS = { sn: SEASONS, gt: GAME_TYPES, y: SHOT_TYPES.map((y) => [y, y === 'cradle' ? 'cradle (lacrosse)' : y]), st: STRENGTHS, f: SITUATIONS, fs: FIRSTS, bg: BIG_GAMES, p: PERIODS };
for (const [id, list] of Object.entries(GROUPS)) {
  $(id).innerHTML = list.map(([v, l]) => `<button type="button" data-v="${v}">${l}</button>`).join('');
  $(id).onclick = (e) => {
    const v = e.target.dataset.v;
    if (!v) return;
    cycle(id, v);
    if (id === 'sn') refresh(); else redraw();
  };
}
$('mode').onclick = (e) => { if (e.target.dataset.v) { F.left = e.target.dataset.v === '1'; redraw(); } };
for (const [k, max] of [['min', 20], ['sec', 59]]) {
  $(k).oninput = (e) => {
    const d = e.target.value.replace(/\D/g, '');
    e.target.value = d;
    F[k] = d === '' ? '' : String(Math.min(max, Number(d)));
    redraw();
  };
}

/** Type a few letters, pick the result. */
function typeahead(key, placeholder) {
  $(key).innerHTML = `<input placeholder="${placeholder}" aria-label="${placeholder}" role="combobox" aria-expanded="false" autocomplete="off"><button type="button" class="clr" aria-label="Clear ${placeholder}" hidden>&#10005;</button><ul role="listbox" hidden></ul>`;
  const [input, clear, ul] = $(key).children;
  let hits = [];
  let at = 0;
  const close = () => { ul.hidden = true; input.setAttribute('aria-expanded', 'false'); };
  const pick = (v) => { if (F[key]) unflag(key, F[key]); F[key] = v; close(); input.blur(); redraw(); };
  const show = () => {
    const words = plain(input.value).split(/\s+/).filter(Boolean);
    const count = new Map();
    for (const g of G) {
      if (F.gt.length && !F.gt.includes(g.gt)) continue;
      for (const v of key === 'a' ? g.a : [g[key]]) if (v) count.set(v, (count.get(v) ?? 0) + 1);
    }
    hits = words.length ? [...count].map(([v, n]) => ({ v, n, name: label(key, v), words: plain(`${label(key, v)}${isTeamKey(key) ? ` ${v}` : ''}`).split(/[ -]/) }))
      .filter((o) => words.every((w) => o.words.some((p) => p.startsWith(w)))).sort((a, b) => b.n - a.n).slice(0, 8) : [];
    ul.innerHTML = hits.map((o, i) => `<li role="option" data-i="${i}" class="${i === at ? 'on' : ''}"><span>${esc(o.name)}</span><small>${o.n}</small></li>`).join('') || '<li><small>No match</small></li>';
    ul.hidden = !words.length;
    input.setAttribute('aria-expanded', String(!ul.hidden));
  };
  input.oninput = () => { at = 0; show(); };
  input.onfocus = () => input.select();
  input.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(0, Math.min(hits.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1))); show(); }
    else if (e.key === 'Enter' && hits[at]) pick(hits[at].v);
    else if (e.key === 'Escape') close();
  };
  input.onblur = () => { close(); input.value = F[key] ? label(key, F[key]) : ''; };
  ul.onpointerdown = (e) => e.preventDefault();
  ul.onclick = (e) => { const li = e.target.closest('[data-i]'); if (li) pick(hits[li.dataset.i].v); };
  clear.onclick = () => pick(isTeamKey(key) ? '' : 0);
}
typeahead('s', 'Scorer');
typeahead('a', 'Assist by');
typeahead('t', 'Team');
typeahead('o', 'Against team');
typeahead('k', 'Goalie');

// ---- Rink ----

const rect = (x1, x2, y1, y2) => [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];
// [zone, polygon in rink feet (net at +x, y > 0 = left), label x, label y on screen, label, one line]
const RINK = [
  ['behind-net', rect(89, 100, -42.5, 42.5), 0, -95.5, 'Behind net', true],
  ['side-left', [[54, 19], [69, 19], [89, 8], [89, 42.5], [54, 42.5]], -31, -70, 'Left side'],
  ['side-right', [[54, -19], [69, -19], [89, -8], [89, -42.5], [54, -42.5]], 31, -70, 'Right side'],
  ['point-left', rect(25, 54, 0, 42.5), -21, -41, 'Left point'], ['point-right', rect(25, 54, -42.5, 0), 21, -41, 'Right point'],
  ['outer-plate', [[79, -13.5], [69, -19], [54, -19], [54, 19], [69, 19], [79, 13.5]], 0, -67, 'Outer plate'],
  ['net-front', [[89, -8], [79, -13.5], [79, 13.5], [89, 8]], 0, -83, 'Net front', true],
  ['outside', rect(14, 25, -42.5, 42.5), 0, -19, 'Outside the zone', true],
];
const zonePicks = (zone) => F.z.filter((z) => inZone(zone, z));
function rink(list) {
  const count = {};
  for (const g of list) count[g.z] = (count[g.z] ?? 0) + 1;
  const had = document.activeElement?.closest?.('#rink [data-z]')?.dataset.z;
  $('rink').innerHTML = '<clipPath id="ice"><path d="M-42.5,-25 V-72 Q-42.5,-100 -14.5,-100 H14.5 Q42.5,-100 42.5,-72 V-25 Z"/></clipPath>'
    + RINK.map(([zone, poly, x, y, text, line]) => {
      const picks = zonePicks(zone);
      const not = picks.some((z) => isNot(F, 'z', z));
      const on = picks.length > 0 && !not;
      const n = count[zone] ?? 0;
      const plate = zone === 'net-front' || zone === 'outer-plate';
      const name = not ? `⊘ ${text}` : text;
      const words = line ? `<text x="${x}" y="${y + 1}" font-size="3.4">${name} <tspan font-weight="800" font-size="4.4">${n}</tspan></text>`
        : `<text x="${x}" y="${y}" font-size="3.4">${name}</text><text x="${x}" y="${y + 6}" font-size="5.5" font-weight="800">${n}</text>`;
      return `<g data-z="${zone}" role="button" tabindex="0" aria-pressed="${on}" aria-label="${not ? 'Not ' : ''}${ZONE_NAMES[zone]}, ${n} goals"><polygon points="${poly.map(([a, b]) => `${-b},${-a}`).join(' ')}"${zone === 'outside' ? '' : ' clip-path="url(#ice)"'} fill="${not ? '#1d4ed8' : on ? '#be123c' : plate ? '#fde68a' : '#e8eff9'}" stroke="#475569" stroke-width=".5"/><g fill="${on || not ? '#fff' : '#0f172a'}" text-anchor="middle" style="pointer-events:none">${words}</g></g>`;
    }).join('')
    + '<line x1="-42.5" x2="42.5" y1="-25" y2="-25" stroke="#1d4ed8" stroke-width="1.2" style="pointer-events:none"/>';
  if (had) $('rink').querySelector(`[data-z="${had}"]`).focus();
}
function tapZone(e) {
  const zone = e.target.closest('[data-z]')?.dataset.z;
  if (!zone) return;
  // A typed "point" or "home plate" covers two zones: split it before changing one of them.
  for (const group of F.z.filter((z) => z === 'point' || z === 'plate')) {
    const not = isNot(F, 'z', group);
    unflag('z', group);
    const parts = RINK.map(([z]) => z).filter((z) => inZone(z, group));
    F.z = [...F.z.filter((z) => z !== group), ...parts];
    if (not) F.not.push(...parts.map((z) => `z:${z}`));
  }
  cycle('z', zone);
  redraw();
}
$('rink').onclick = tapZone;
$('rink').onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tapZone(e); } };

// ---- Results ----

const clock = (g) => { const [m, s] = goalClock(g, F.left); return `${m}:${String(s).padStart(2, '0')}${F.left ? ' left' : ''}`; };
function row(g, i) {
  const tag = (t) => ` <span class="gf-tag gf-first">${t}</span>`;
  const firstPoint = (id) => g.fp.includes(id);
  const big = bigPlayers(g, F);
  const name = (id) => (big.has(id) ? `<mark class="gf-big">${esc(N[id])}</mark>` : esc(N[id]));
  const who = g.a.length ? g.a.map((a) => `${name(a)}${firstPoint(a) ? tag('1st NHL point') : ''}`).join(', ') : 'Unassisted';
  const mine = g.fg && firstPoint(g.s) ? '1st NHL goal & point' : g.fg ? '1st NHL goal' : firstPoint(g.s) ? '1st NHL point' : '';
  return `<div class="gf-row"><button type="button" data-i="${i}" aria-label="Play ${esc(N[g.s])}"${g.h ? '' : ' disabled title="No clip"'}>${g.h ? '&#9654;' : '&ndash;'}</button><span class="gf-tm">${g.t}</span><div><b>${name(g.s)}</b>${mine ? tag(mine) : ''}${g.f.map((t) => `<span class="gf-tag">${t}</span>`).join('')}<div class="gf-m">${who} · ${g.k ? `on ${esc(N[g.k])}` : 'empty net'}</div></div><div class="gf-r">${[g.y, ZONE_NAMES[g.z]].filter(Boolean).join(' · ')}<br>${g.m} · ${g.date} · ${periodName(g)} ${clock(g)}</div></div>`;
}
function draw(failed = false) {
  cur = G.filter((g) => matchGoal(g, F));
  for (const key of ['s', 'a', 't', 'o', 'k']) {
    const [input, clear] = $(key).children;
    if (document.activeElement !== input) input.value = F[key] ? label(key, F[key]) : '';
    clear.hidden = !F[key];
  }
  for (const id of Object.keys(GROUPS)) {
    for (const b of $(id).children) {
      const picked = F[id].includes(b.dataset.v);
      const not = picked && isNot(F, id, b.dataset.v);
      b.classList.toggle('on', picked && !not);
      b.classList.toggle('not', not);
      b.setAttribute('aria-pressed', picked && !not);
      const text = b.dataset.label ??= b.textContent;
      b.textContent = not ? `⊘ ${text}` : text;
      if (not) b.setAttribute('aria-label', `Not ${text}`); else b.removeAttribute('aria-label');
    }
  }
  for (const b of $('mode').children) { const on = F.left === (b.dataset.v === '1'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  for (const k of ['min', 'sec']) if (document.activeElement !== $(k)) $(k).value = F[k] === '' ? '' : k === 'sec' ? F[k].padStart(2, '0') : F[k];
  $('chips').innerHTML = Object.keys(CHIP).flatMap((k) => picksOf(k).map((v) => {
    const not = isNot(F, k, v);
    const text = esc(`${not ? '⊘ NOT ' : ''}${CHIP[k](v)}`);
    const roles = isRole(k) ? `<span class="gf-role" role="group" aria-label="${esc(label(k, v))} counts as">${ROLES.map(([r, l]) => `<button type="button" data-k="${k}" data-v="${v}" data-role="${r}" class="${r === k ? 'on' : ''}" aria-pressed="${r === k}">${l}</button>`).join('')}</span>` : '';
    return `<span class="gf-chip${not ? ' not' : ''}">${roles}<button type="button" data-k="${k}" data-v="${esc(v)}" data-act="flip" title="${not ? 'Include instead' : 'Exclude instead (NOT)'}">${text}</button><button type="button" data-k="${k}" data-v="${esc(v)}" aria-label="Remove ${text}">&#10005;</button></span>`;
  })).join('');
  $('count').innerHTML = `${cur.length.toLocaleString('en-US')} <small>goal${cur.length === 1 ? '' : 's'}${failed ? ' · a season failed to load' : ''}</small>`;
  const clips = cur.filter((g) => g.h).length;
  $('all').disabled = !clips;
  $('all').textContent = clips > PLAY_MAX ? `▶ Play newest ${PLAY_MAX}` : '▶ Play all';
  rink(G.filter((g) => matchGoal(g, F, 'z')));
  $('list').innerHTML = cur.slice(0, shown).map(row).join('') || '<p class="gf-m">No goals match.</p>';
  $('more').hidden = cur.length <= shown;
}
const redraw = () => { shown = PAGE; draw(); };

$('chips').onclick = (e) => {
  const { k, v, act, role } = e.target.dataset;
  if (!k) return;
  const value = isPlayerKey(k) ? Number(v) : v;
  if (role) setRole(k, role);
  else if (act === 'flip') flip(k, value);
  else {
    unflag(k, value);
    F[k] = Array.isArray(F[k]) ? F[k].filter((x) => x !== v) : isPlayerKey(k) ? 0 : '';
  }
  if (k === 'sn') refresh(); else redraw();
};
/** Move a player to another role. A player already in that role trades places. */
function setRole(from, to) {
  if (from === to) return;
  const [id, other] = [F[from], F[to]];
  const [not, otherNot] = [isNot(F, from, id), isNot(F, to, other)];
  unflag(from, id); unflag(to, other);
  F[to] = id; F[from] = other;
  if (not) flip(to, id);
  if (otherNot) flip(from, other);
}
// Search box: suggestions to pick from (click, or arrows and Enter). Typing alone changes nothing.
let found = { rest: '', hits: [] };
let sel = 0;
const closeSearch = () => { $('qlist').hidden = true; $('q').setAttribute('aria-expanded', 'false'); };
function showSearch() {
  const typed = $('q').value.trim();
  found = suggest(typed, entries);
  sel = Math.max(0, Math.min(sel, found.hits.length - 1));
  $('qlist').innerHTML = found.hits.map((h, i) => `<li role="option" id="qo${i}" data-i="${i}" aria-selected="${i === sel}" class="${i === sel ? 'on' : ''}"><span>${h.not ? '⊘ NOT ' : ''}${esc(h.label)}</span><small>${h.key === 's' || h.key === 'a' ? h.roles.map((r) => `${r.weight} ${r.key === 's' ? 'G' : 'A'}`).join(' · ') : `${h.kind}${h.weight ? ` · ${h.weight}` : ''}`}</small></li>`).join('') || '<li><small>No match</small></li>';
  $('qlist').hidden = !typed;
  $('q').setAttribute('aria-expanded', String(!!typed));
  if (found.hits.length) $('q').setAttribute('aria-activedescendant', `qo${sel}`); else $('q').removeAttribute('aria-activedescendant');
}
function choose(h) {
  const { key, value } = h;
  if (key === 'time') [F.min, F.sec] = value;
  else if (key === 's' || key === 'a') {
    // A new player takes the first open role their numbers allow, so a second player can be the assist.
    if (!ROLES.some(([k]) => F[k] === value)) {
      const slot = [key, 's', 'a', 'pt'].find((k) => !F[k]) ?? key;
      if (F[slot]) unflag(slot, F[slot]);
      F[slot] = value;
      unflag(slot, value);
      if (h.not) flip(slot, value);
    }
  } else {
    if (!Array.isArray(F[key])) { if (F[key]) unflag(key, F[key]); F[key] = value; } else if (!F[key].includes(value)) F[key] = [...F[key], value];
    unflag(key, value);
    if (h.not) flip(key, value);
  }
  $('q').value = found.rest;
  sel = 0;
  if (found.rest) showSearch(); else closeSearch();
  redraw();
}
$('q').oninput = () => { sel = 0; showSearch(); };
$('q').onfocus = () => { if ($('q').value.trim()) showSearch(); };
$('q').onblur = closeSearch;
$('q').onkeydown = (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel += e.key === 'ArrowDown' ? 1 : -1; showSearch(); }
  else if (e.key === 'Enter') { e.preventDefault(); if (!$('qlist').hidden && found.hits[sel]) choose(found.hits[sel]); }
  else if (e.key === 'Escape') { e.preventDefault(); closeSearch(); }
};
$('qlist').onpointerdown = (e) => e.preventDefault();
$('qlist').onclick = (e) => { const li = e.target.closest('[data-i]'); if (li) choose(found.hits[li.dataset.i]); };
$('more').onclick = () => { shown += PAGE; draw(); };
$('filtersBtn').onclick = () => $('filtersBtn').setAttribute('aria-expanded', $('side').classList.toggle('open'));

// ---- Clips, back to back ----

let queue = [];
let at = 0;
function show(i) {
  at = i;
  const g = queue[i];
  $('dt').textContent = `${N[g.s]} (${g.t}) · ${g.m} · ${g.date} · ${periodName(g)} ${clock(g)}`;
  stopClip($('vid'));
  $('vid').innerHTML = '';
  playClip($('vid'), g.h, $('dt').textContent, { onEnded: () => { if ($('auto').checked && $('dlg').open && at === i && i + 1 < queue.length) show(i + 1); } });
  const n = queue[i + 1];
  $('next').textContent = `${i + 1} of ${queue.length}${n ? ` · Up next: ${N[n.s]}` : ''}`;
  $('prev').disabled = !i;
  $('nx').disabled = !n;
}
function play(from) {
  const clips = cur.filter((g) => g.h);
  const i = Math.max(0, clips.indexOf(from));
  const first = Math.max(0, i - PLAY_MAX / 2);
  queue = clips.slice(first, Math.max(first + PLAY_MAX, i + 1));
  if (!queue.length) return;
  show(i - first);
  $('dlg').showModal();
}
$('all').onclick = () => play();
$('list').onclick = (e) => { const b = e.target.closest('button[data-i]'); if (b) play(cur[Number(b.dataset.i)]); };
$('x').onclick = () => $('dlg').close();
$('dlg').onclose = () => { stopClip($('vid')); $('vid').innerHTML = ''; };
$('prev').onclick = () => show(at - 1);
$('nx').onclick = () => show(at + 1);

refresh();
