// Navigation map of the Momentum stats page: four groups, each with a row of sub-pages.
// Every sub-page is a url: stats.html?view=<other view> for the standalone views, or stats.html?sec=<card> for a
// section of the main Stats page. Old links (?view=compare, ?view=teams, plain stats.html) keep working.
export const GROUPS = [
  { id: 'leaders', label: 'Leaders', items: [
    { id: 'players', label: 'Players', sec: 'players' },
    { id: 'goalies', label: 'Goalies', sec: 'goalies' },
    { id: 'defense', label: 'Defensemen', view: 'defense' },
    { id: 'scoring', label: 'Scoring', sec: 'scoring' },
    { id: 'finishing', label: 'Finishing', sec: 'finishing' },
    { id: 'teams', label: 'Teams', sec: 'teams' },
    { id: 'rookies', label: 'Rookies', view: 'rookies' },
  ] },
  { id: 'compare', label: 'Compare', items: [
    { id: 'everyone', label: 'Everyone', view: 'compare' },
    { id: 'pick', label: 'Pick players', view: 'players' },
  ] },
  { id: 'weak', label: 'Weak spots', items: [
    { id: 'by-team', label: 'By team', view: 'teams' },
    { id: 'league', label: 'League-wide', view: 'league' },
  ] },
  { id: 'model', label: 'Model', items: [
    { id: 'wins', label: 'Does it win games?', sec: 'wins' },
    { id: 'seasons', label: 'Season by season', sec: 'seasons' },
    { id: 'market', label: 'Us vs the market', sec: 'market' },
    { id: 'versions', label: 'Versions', sec: 'versions' },
  ] },
];

const ITEMS = GROUPS.flatMap((g) => g.items.map((item) => ({ ...item, group: g })));
export const DEFAULT_ITEM = 'players';

/** The sub-page a query string points at (defaults to Leaders > Players). */
export function resolve(search) {
  const p = search instanceof URLSearchParams ? search : new URLSearchParams(search);
  const view = p.get('view');
  const sec = p.get('sec');
  const hit = (view && ITEMS.find((i) => i.view === view)) || (sec && ITEMS.find((i) => i.sec === sec)) || ITEMS.find((i) => i.id === DEFAULT_ITEM);
  return { group: hit.group, item: hit };
}

/** stats.html link for a sub-page; carries the season (and leaves the default page as plain stats.html). */
export function hrefFor(item, season = null) {
  const q = new URLSearchParams();
  if (item.view) q.set('view', item.view);
  else if (item.id !== DEFAULT_ITEM) q.set('sec', item.sec);
  if (season) q.set('season', season);
  return `stats.html${q.size ? `?${q}` : ''}`;
}

/** The first sub-page of a group (where the group tab goes). */
export const firstOf = (group) => group.items[0];
