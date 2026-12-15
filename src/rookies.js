// Rookies page data: who the NHL's rookie rules count in a season, how each rookie is playing, where the aging model
// projects him, and the earlier rookies whose first season looked like his (with how those players turned out).
// Pure, no fetching. scripts/rookies-data.js feeds it the season files and writes seasons/<season>-rookies.json.
//
// Comparisons (research: project files rookies/FINDINGS-*.md, backtest of 2018-19 to 2022-23 classes): a rookie is matched on
// the scorecard's own numbers at the same age (rating vs NHL AVG, momentum, shot attempts, goals and assists per game);
// draft slot is never used. The 3 closest earlier rookies show how players who started like him ended up. Their average
// alone predicts a later peak about as well as his own rating (.58 vs .64); half and half does best (.65), so the
// outlook blends the two. Rookie-year numbers settle slowly: the read is only .49 reliable at 20-39 GP, .72 at 62+.
import { seasonRating, seasonAge, leagueAvg, today, agingSeasons } from './aging.js';
import { parseTier, smoothLevel, projectBand, placeInBand, edgesAt } from './agingBands.js';
import { rookieStatus } from './player.js';

export const ROOKIES_VERSION = 3;
export const FIRST_CLASS = 20102011; // 2009-10 has no earlier season to rule out veterans
const MIN_GP_SKATER = 3;
const MIN_GP_COMPARE = 10;
const POOL_MIN_SEASONS = 3;
const MIN_SA_COMPARE = 150;
export const grp = (p) => (p === 'D' ? 'D' : 'F');
const round2 = (v) => (v == null ? null : Math.round(v * 100) / 100);

/** How much to trust a rookie's numbers so far (games played), from the backtest. */
export function confidence(gp) {
  if (gp < 10) return { key: 'none', label: 'Too early' };
  if (gp < 40) return { key: 'early', label: 'Early read' };
  if (gp < 62) return { key: 'fair', label: 'Fair read' };
  return { key: 'solid', label: 'Solid read' };
}

/** bySeason: {season: {id: row}} (season files' players) -> {id: [{season, gp, row}]} oldest first. */
export function buildHistory(bySeason) {
  const hist = {};
  for (const s of Object.keys(bySeason).map(Number).sort((a, b) => a - b)) {
    for (const [id, row] of Object.entries(bySeason[s] ?? {})) (hist[id] ||= []).push({ season: s, gp: row.gp, row });
  }
  return hist;
}

/** A skater's first-season numbers that the comparison uses (all against that season's NHL AVG at his position). */
export function features(row, season) {
  const g = grp(row.p);
  const rtg = seasonRating(row);
  return {
    rtg: rtg - leagueAvg('rtg', season, g),
    mom: Math.log(Math.max(row.mom / row.gp, 0.05) / leagueAvg('mom', season, g)),
    sat: row.sat / row.gp / leagueAvg('sat', season, g) - 1,
    gpg: row.g / row.gp,
    apg: ((row.a1 ?? 0) + (row.a2 ?? 0)) / row.gp,
    rating: rtg,
  };
}

/** How far apart two rookie seasons are (0 = identical). Rating counts loosely so the areas decide. */
export function distance(a, b) {
  return Math.sqrt(((a.age - b.age) / 1.5) ** 2 + ((a.f.rtg - b.f.rtg) / 0.9) ** 2 + ((a.f.mom - b.f.mom) / 0.25) ** 2
    + ((a.f.sat - b.f.sat) / 0.3) ** 2 + ((a.f.gpg - b.f.gpg) / 0.15) ** 2 + ((a.f.apg - b.f.apg) / 0.25) ** 2);
}

/** Label for a distance. */
export const matchLabel = (d) => (d < 1 ? 'Close match' : d < 2 ? 'Loose match' : 'No true twin');

/** Players of a season whose earlier games leave them rookie-eligible, before the age rule (needs a birth date): [{id, row, goalie}]. */
export function rookieCandidates(hist, season) {
  const out = [];
  for (const [id, h] of Object.entries(hist)) {
    const cur = h.find((x) => x.season === season);
    if (!cur) continue;
    const goalie = cur.row.p === 'G';
    if (cur.gp < (goalie ? 1 : MIN_GP_SKATER)) continue;
    const prior = h.filter((x) => x.season < season);
    if (prior.some((x) => x.gp > 25) || prior.filter((x) => x.gp >= 6).length >= 2) continue;
    out.push({ id, row: cur.row, goalie });
  }
  return out;
}

/** A player's NHL regular seasons for the rookie rule: our season files, topped up with the NHL's own games played (bio.n, {season: gp}), which also covers seasons our files miss. */
export function nhlSeasons(h, n) {
  const gp = {};
  for (const x of h) gp[x.season] = x.gp;
  for (const [s, v] of Object.entries(n ?? {})) gp[s] = Math.max(gp[s] ?? 0, v);
  return Object.entries(gp).map(([s, v]) => ({ season: Number(s), gp: v }));
}

/** The rookies of one season (NHL Calder rules, see rookieStatus): [{id, row, age, goalie}]. Players without a birth date in bio are left out. */
export function rookieIds(hist, bio, season) {
  const out = [];
  for (const c of rookieCandidates(hist, season)) {
    const b = bio[c.id]?.b;
    const st = rookieStatus(b, nhlSeasons(hist[c.id], bio[c.id]?.n), season);
    if (st?.eligible) out.push({ ...c, age: seasonAge(b, season) });
  }
  return out;
}

/** Best 40+ GP season rating vs NHL AVG over a skater's career so far, with the age it came at. */
export function careerBest(h, birth) {
  let best = null, n = 0;
  for (const x of h) {
    if (x.row.p === 'G' || x.gp < 40) continue;
    n++;
    const v = seasonRating(x.row) - leagueAvg('rtg', x.season, grp(x.row.p));
    if (!best || v > best.v) best = { v, season: x.season };
  }
  return best ? { peak: best.v, peakAge: seasonAge(birth, best.season), seasons: n } : { peak: null, peakAge: null, seasons: n };
}

/** Every earlier rookie class as comparison candidates: {season: [{id, name, pos, age, f, pick, ...career}]}. */
export function rookieClasses(hist, bio, seasons, aging) {
  const out = {};
  for (const s of seasons) {
    if (s < FIRST_CLASS) continue;
    out[s] = rookieIds(hist, bio, s).filter((r) => !r.goalie && r.row.gp >= 20 && r.age != null).map((r) => {
      const career = careerBest(hist[r.id], bio[r.id]?.b);
      const code = aging?.tiers?.[r.id] ? parseTier(aging.tiers[r.id]) : null;
      return { id: r.id, name: r.row.n, pos: r.row.p, age: r.age, f: features(r.row, s), pick: bio[r.id]?.d?.[2] ?? null, label: code?.label ?? null, ...career };
    });
  }
  return out;
}

/** The 3 closest earlier rookies (same position group, 3+ seasons of 40+ GP so we know how they ended up). */
export function closest(me, classes, season, k = 3) {
  const pool = [];
  for (const [s, list] of Object.entries(classes)) if (Number(s) < season) for (const c of list) if (grp(c.pos) === grp(me.pos) && c.seasons >= POOL_MIN_SEASONS && c.label && c.id !== me.id) pool.push({ ...c, season: Number(s) });
  return pool.map((c) => ({ c, d: distance(me, c) })).sort((a, b) => a.d - b.d).slice(0, k).map(({ c, d }) => ({
    id: c.id, name: c.name, season: c.season, age: c.age, pick: c.pick, d: round2(d), label: c.label, peak: round2(c.peak), peakAge: c.peakAge, seasons: c.seasons,
    m: { rtg: round2(c.f.rtg), mom: round2(Math.exp(c.f.mom) - 1), sat: round2(c.f.sat), gpg: round2(c.f.gpg), apg: round2(c.f.apg) },
  }));
}

/** Outlook: later peak rating vs NHL AVG, half his own rating so far and half his matches' best seasons (backtest: best of the options). */
export function outlook(own, matches) {
  const m = matches.map((x) => x.peak).filter((v) => v != null);
  if (!m.length) return null;
  return 0.5 * own + 0.5 * (m.reduce((a, b) => a + b, 0) / m.length);
}

/** Tier read and aging projection for a skater, from his seasons so far (band model of the player card). */
export function projection(h, birth, pos, id, aging) {
  const g = grp(pos);
  const rows = h.map((x) => ({ season: x.season, gp: x.gp, row: x.row }));
  const seasons = agingSeasons(rows, birth, pos, 'rtg');
  if (!seasons.length) return null;
  const base = today('rtg', 0, pos);
  const adj = aging.adj?.[id] ?? {};
  const ss = seasons.map((x) => ({ ...x, base, w: x.gp, x: x.x + (adj[String(x.season).slice(2, 4)] ?? 0) }));
  const line = smoothLevel(ss, (q) => q.w, 30).map((v, i) => ({ age: ss[i].age, y: v + base }));
  const last = line.at(-1);
  let code = aging.tiers?.[id], provisional = false;
  if (!code) { // new this season: the strip his level sits in at his age is an early read
    const e = edgesAt(aging, g, last.age);
    let idx = 0;
    for (let i = 0; i < 12; i++) if (last.y >= e[i]) idx = i;
    code = `p${Math.floor(idx / 3)}${'CBA'[idx % 3]}`;
    provisional = true;
  }
  const t = parseTier(code);
  const ahead = [{ age: last.age, x: last.y }, ...projectBand(aging, g, t.idx, last.age, last.y, 32)];
  const pk = ahead.reduce((a, q) => (q.x > a.x ? q : a), ahead[0]);
  return { label: t.label, tier: t.tier, band: t.band, potential: t.potential, provisional, level: round2(last.y), peak: round2(pk.x), peakAge: pk.age,
    place: placeInBand(aging, g, t.idx, last.age, last.y), curve: ahead.map((q) => [q.age, round2(q.x)]) };
}

/** Goalie GSAx per 100 shots vs the season's NHL AVG (our xG runs high before 2021-22, so each season is measured against its own). */
export function goalieGsax(row, season, glg) {
  const fallback = Object.entries(glg ?? {}).sort().slice(-4).reduce((a, [, v], _, arr) => a + v / arr.length, 0);
  return row.sa > 0 && row.xga != null ? (100 * (row.xga - row.ga)) / row.sa - (glg?.[season] ?? fallback) : null;
}


/** A goalie's first-season numbers for the comparison: goals saved above expected per 100 shots (vs the season's NHL AVG), shots faced per game, share of starts. */
export function goalieFeatures(row, season, glg) {
  return { gsax100: goalieGsax(row, season, glg) ?? 0, spg: row.sa / row.gp, starts: (row.gs ?? row.gp) / row.gp, svPct: row.sa ? 1 - row.ga / row.sa : null };
}

/** Distance between two goalie rookie seasons (0 = identical). */
export function goalieDistance(a, b) {
  return Math.sqrt(((a.age - b.age) / 1.5) ** 2 + ((a.f.gsax100 - b.f.gsax100) / 0.8) ** 2 + ((a.f.spg - b.f.spg) / 4) ** 2 + ((a.f.starts - b.f.starts) / 0.25) ** 2);
}

/** Best season GSAx/100 (500+ shots) over a goalie's career so far, with the age it came at and how many such seasons. */
export function goalieCareerBest(h, birth, glg) {
  let best = null, n = 0;
  for (const x of h) {
    if (x.row.p !== 'G' || x.row.sa < 500) continue;
    n++;
    const v = goalieGsax(x.row, x.season, glg);
    if (v != null && (!best || v > best.v)) best = { v, season: x.season };
  }
  return best ? { peak: best.v, peakAge: seasonAge(birth, best.season), seasons: n } : { peak: null, peakAge: null, seasons: n };
}

/** Earlier goalie rookie classes (200+ shots) as comparison candidates: {season: [...]}. */
export function goalieClasses(hist, bio, seasons, aging) {
  const out = {};
  for (const s of seasons) {
    if (s < FIRST_CLASS) continue;
    out[s] = rookieIds(hist, bio, s).filter((r) => r.goalie && r.row.sa >= 200 && r.age != null).map((r) => {
      const code = aging?.tiers?.[r.id] ? parseTier(aging.tiers[r.id]) : null;
      return { id: r.id, name: r.row.n, age: r.age, f: goalieFeatures(r.row, s, aging?.glg), pick: bio[r.id]?.d?.[2] ?? null, label: code?.label ?? null, ...goalieCareerBest(hist[r.id], bio[r.id]?.b, aging?.glg) };
    });
  }
  return out;
}

/** The 3 closest earlier goalie rookies (2+ seasons of 500+ shots, so we know how they ended up). */
export function goalieClosest(me, gclasses, season, k = 3) {
  const pool = [];
  for (const [s, list] of Object.entries(gclasses)) if (Number(s) < season) for (const c of list) if (c.seasons >= 2 && c.label && c.id !== me.id) pool.push({ ...c, season: Number(s) });
  return pool.map((c) => ({ c, d: goalieDistance(me, c) })).sort((a, b) => a.d - b.d).slice(0, k).map(({ c, d }) => ({
    id: c.id, name: c.name, season: c.season, age: c.age, pick: c.pick, d: round2(d), label: c.label, peak: round2(c.peak), peakAge: c.peakAge, seasons: c.seasons,
    m: { gsax100: round2(c.f.gsax100), spg: round2(c.f.spg), starts: round2(c.f.starts), svPct: round2(1000 * c.f.svPct) / 1000 },
  }));
}

/** The goalies' entry. */
export function goalieEntry(r, season, hist, bio, aging, gclasses = {}) {
  const b = bio[r.id] ?? {};
  const h = hist[r.id];
  let proj = null;
  const code = aging.tiers?.[r.id];
  if (code) {
    const t = parseTier(code);
    const seasons = h.filter((x) => x.row.sa > 0).map((x) => ({ season: x.season, age: seasonAge(b.b, x.season), gp: x.gp, w: x.row.sa, base: 0, x: goalieGsax(x.row, x.season, aging.glg) })).filter((s) => s.age != null && s.x != null);
    if (seasons.length) {
      const last = smoothLevel(seasons, (q) => q.w, 1500).at(-1);
      const lastAge = seasons.at(-1).age;
      const ahead = [{ age: lastAge, x: last }, ...projectBand(aging, 'G', t.idx, lastAge, last, 34)];
      const pk = ahead.reduce((a, q) => (q.x > a.x ? q : a), ahead[0]);
      proj = { label: t.label, tier: t.tier, potential: t.potential, level: round2(last), peak: round2(pk.x), peakAge: pk.age, curve: ahead.map((q) => [q.age, round2(q.x)]) };
    }
  }
  const row = r.row;
  const comps = row.sa >= MIN_SA_COMPARE ? goalieClosest({ id: r.id, age: r.age, f: goalieFeatures(row, season, aging.glg) }, gclasses, season) : [];
  return { id: r.id, name: row.n, team: row.t, age: r.age, country: b.c ?? null, draft: draftOf(b), gp: row.gp, gs: row.gs ?? null, sa: row.sa, ga: row.ga,
    svPct: row.sa ? round2(1000 * (1 - row.ga / row.sa)) / 1000 : null, gsax: round2(row.xga - row.ga), gsax100: round2(goalieGsax(row, season, aging.glg)), spg: round2(row.sa / row.gp), proj, comps };
}

const draftOf = (b) => (b?.d ? { year: b.d[0], round: b.d[1], overall: b.d[2], team: b.d[3] } : null);

/**
 * One season's rookies file.
 *   hist: buildHistory() of every season file; bio: {id: {b: birth date, c: country, d: [year, round, overall, team] | null}};
 *   aging: public/player/aging-data.json; classes: rookieClasses(); prev: the file as last saved (keeps each rookie's match log).
 */
export function buildRookies({ season, hist, bio, aging, classes, gclasses = null, prev = null, built = new Date().toISOString() }) {
  gclasses ??= goalieClasses(hist, bio, Object.keys(classes ?? {}).map(Number), aging);
  const ids = rookieIds(hist, bio, season);
  const log = prev?.log ?? {};
  const skaters = [], goalies = [];
  for (const r of ids) {
    if (r.age == null) continue;
    if (r.goalie) { goalies.push(goalieEntry(r, season, hist, bio, aging, gclasses)); continue; }
    const row = r.row, b = bio[r.id] ?? {};
    const f = features(row, season);
    const me = { id: r.id, pos: row.p, age: r.age, f };
    const comps = row.gp >= MIN_GP_COMPARE ? closest(me, classes, season) : [];
    const proj = row.gp >= MIN_GP_COMPARE ? projection(hist[r.id], b.b, row.p, r.id, aging) : null;
    if (comps.length) { // keep a note of every time the closest match changes as games pile up
      const l = log[r.id] ?? [];
      if (l.at(-1)?.[1] !== comps[0].name) l.push([row.gp, comps[0].name]);
      log[r.id] = l;
    }
    skaters.push({
      id: r.id, name: row.n, team: row.t, pos: row.p, age: r.age, country: b.c ?? null, draft: draftOf(b), gp: row.gp, g: row.g, a: (row.a1 ?? 0) + (row.a2 ?? 0),
      rating: round2(f.rating), rtg: round2(f.rtg), mom: round2(Math.exp(f.mom) - 1), sat: round2(f.sat), gpg: round2(f.gpg), apg: round2(f.apg),
      conf: confidence(row.gp).key, proj, outlook: comps.length ? round2(outlook(f.rtg, comps)) : null, comps,
    });
  }
  skaters.sort((a, b) => b.rating - a.rating);
  goalies.sort((a, b) => b.sa - a.sa);
  return { season, v: ROOKIES_VERSION, built, skaters, goalies, log };
}
