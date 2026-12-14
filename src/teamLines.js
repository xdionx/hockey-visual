// Team lines for the team page's Lines tab: each team's most-used 5v5 forward trios and defense pairs, built from the
// saved 5v5 stints (src/stints.js). Pure; scripts/update-data.js writes the result as seasons/<season>-lines.json.

export const LINES_VERSION = 1;
export const MIN_SECONDS = 60 * 60; // a trio or pair needs 60 minutes together to be listed
const KEEP_TRIOS = 8, KEEP_PAIRS = 5, LAST = 10;
const GAME_MIN = 60; // seconds together in one game before the last-10 strip counts it

/**
 * games: [{ id, date, home, away, hg, ag, rows, goals, pos }] in date order (rows/goals/pos as stintData; home/away = team abbrevs,
 * hg/ag = final score). players: { id: { n, p } } from the season file (name and position C/L/R/D).
 * Returns { v, games, teams: { ABC: { sec, cf, ca, gf, ga, trios, pairs, last } }, names: { id: [name, pos] } }.
 * Trios = the three forwards of a 3F+2D five, pairs = its two defensemen. Each listed unit: { ids, sec, cf, ca, gf, ga, gp };
 * last = the team's last 10 games: { id, date, opp, home, gf, ga, u: { 'id-id-id': seconds together } } for listed units.
 */
export function teamLines(games, players = {}) {
  const T = {};
  const team = (a) => (T[a] ??= { sec: 0, cf: 0, ca: 0, gf: 0, ga: 0, trio: new Map(), pair: new Map(), log: [] });
  const unit = (m, k) => { let o = m.get(k); if (!o) m.set(k, (o = { sec: 0, cf: 0, ca: 0, gf: 0, ga: 0, g: new Set() })); return o; };
  const split = (ids, pos) => {
    const f = ids.filter((i) => pos[i] === 'F'), d = ids.filter((i) => pos[i] === 'D');
    return f.length === 3 && d.length === 2 ? [f.join('-'), d.join('-')] : null;
  };
  let n = 0;
  for (const g of games) {
    if (!g?.rows?.length || !g.home || !g.away) continue;
    n++;
    const pos = g.pos ?? {};
    const per = { [g.home]: {}, [g.away]: {} };
    const side = (ab, ids, s, cf, ca) => {
      const t = team(ab);
      t.sec += s; t.cf += cf; t.ca += ca;
      const k = split(ids, pos);
      if (!k) return;
      for (const [m, key] of [[t.trio, k[0]], [t.pair, k[1]]]) {
        const o = unit(m, key);
        o.sec += s; o.cf += cf; o.ca += ca; o.g.add(g.id);
        per[ab][key] = (per[ab][key] ?? 0) + s;
      }
    };
    for (const [s, hs, as, ha, aa] of g.rows) { side(g.home, hs, s, ha, aa); side(g.away, as, s, aa, ha); }
    for (const [hs, as, homeScored] of g.goals ?? []) {
      for (const [ab, ids, scored] of [[g.home, hs, homeScored === 1], [g.away, as, homeScored !== 1]]) {
        const t = team(ab), f = scored ? 'gf' : 'ga';
        t[f]++;
        const k = split(ids, pos);
        if (!k) continue;
        if (t.trio.has(k[0])) t.trio.get(k[0])[f]++;
        if (t.pair.has(k[1])) t.pair.get(k[1])[f]++;
      }
    }
    for (const ab of [g.home, g.away]) {
      const home = ab === g.home;
      team(ab).log.push({ id: g.id, date: g.date, opp: home ? g.away : g.home, home, gf: home ? g.hg : g.ag, ga: home ? g.ag : g.hg, u: per[ab] });
    }
  }
  const names = {};
  const list = (m, keep) => [...m.entries()].filter(([, o]) => o.sec >= MIN_SECONDS).sort((a, b) => b[1].sec - a[1].sec).slice(0, keep)
    .map(([k, o]) => {
      const ids = k.split('-').map(Number);
      for (const id of ids) if (players[id]) names[id] = [players[id].n, players[id].p];
      return { ids, sec: o.sec, cf: o.cf, ca: o.ca, gf: o.gf, ga: o.ga, gp: o.g.size };
    });
  const teams = {};
  for (const [ab, t] of Object.entries(T)) {
    const trios = list(t.trio, KEEP_TRIOS), pairs = list(t.pair, KEEP_PAIRS);
    const keys = new Set([...trios, ...pairs].map((x) => x.ids.join('-')));
    const last = t.log.slice(-LAST).map((x) => ({ ...x, u: Object.fromEntries(Object.entries(x.u).filter(([k, s]) => keys.has(k) && s >= GAME_MIN)) }));
    teams[ab] = { sec: t.sec, cf: t.cf, ca: t.ca, gf: t.gf, ga: t.ga, trios, pairs, last };
  }
  return { v: LINES_VERSION, games: n, teams, names };
}

/** Share of team 5v5 time for the top line, the top 4 trios together and the top pair: { top, top4, pair } (0-1). */
export function lineShares(t) {
  const sh = (x) => (t.sec ? x.sec / t.sec : 0);
  return { top: t.trios[0] ? sh(t.trios[0]) : 0, top4: t.trios.slice(0, 4).reduce((s, x) => s + sh(x), 0), pair: t.pairs[0] ? sh(t.pairs[0]) : 0 };
}

/** Rank (1 = highest) of v among all values, and whether it is tied: { r, t }. */
export function rankOf(v, all) {
  return { r: 1 + all.filter((x) => x > v + 1e-9).length, t: all.filter((x) => Math.abs(x - v) < 1e-9).length > 1 };
}
