// Team pages (team.html?t=VAN): one object per team built from files the site already saves (season totals, the def file,
// last-10 lines, standings with the sim, the schedule, EDGE). Pure, no fetching. The UI is public/team/page.js.
import { seasonModel } from './momentumModel.js';
import { deficiencies, headline } from './deficiencies.js';
import { skaterTable, rankIn } from './skaterCard.js';
import { gameObj, leagueSavePct, qualityStarts } from './seasonStats.js';

const mean = (a) => { const v = a.filter((x) => x != null); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };
/** { r, t } rank among values (1 = best), or null. */
const rk = (arr, v, hi = true) => {
  if (v == null) return null;
  const r = rankIn(arr.filter((x) => x != null), v, hi);
  return r ? { r: r.rank, t: !!r.tied } : null;
};
export const GOALIE_RANK_MIN_STARTS = 5;

/**
 * Scoring distribution: each team's skaters by points scored for that team (a traded player's points with his old team
 * stay there when the season file has his per-team split, tp), the top 3, and their share of all the team's points.
 * Returns { ABC: { top: [{ id, n, p, g, a, pts, share }], total, topPts, share, rank } }; rank 1 = most top-heavy.
 * top grows to 4 or 5 players when they are within CLOSE_PTS of the 3rd scorer (Dion: show 4-5 when they are all close);
 * share and rank always use the top 3 alone (share3, rank) so teams compare on one scale. Ties go to more goals, then fewer games.
 */
export const CLOSE_PTS = 1;
export function scoringDistribution(total) {
  const by = {};
  for (const [id, r] of Object.entries(total?.players ?? {})) {
    if (r.p === 'G') continue;
    const split = r.tp ? Object.entries(r.tp) : [[r.t, [r.g ?? 0, (r.a1 ?? 0) + (r.a2 ?? 0)]]];
    for (const [team, [g, a]] of split) {
      if (!team || g + a <= 0) continue;
      (by[team] ??= []).push({ id: Number(id), n: r.n, p: r.p, gp: r.gp, g, a, pts: g + a });
    }
  }
  const out = {};
  for (const [team, list] of Object.entries(by)) {
    list.sort((x, y) => y.pts - x.pts || y.g - x.g || x.gp - y.gp);
    const sum = list.reduce((n, x) => n + x.pts, 0);
    let n = Math.min(3, list.length);
    while (n === 3 ? list[3]?.pts >= list[2].pts - CLOSE_PTS : n === 4 && list[4]?.pts >= list[2].pts - CLOSE_PTS) n++;
    const top = list.slice(0, n).map((x) => ({ ...x, share: x.pts / sum }));
    const topPts = top.reduce((m, x) => m + x.pts, 0);
    const top3 = list.slice(0, 3).reduce((m, x) => m + x.pts, 0);
    out[team] = { top, total: sum, topPts, share: topPts / sum, top3, share3: top3 / sum, scorers: list.length };
  }
  const shares = Object.values(out).map((x) => x.share3);
  for (const x of Object.values(out)) x.rank = rk(shares, x.share3);
  return out;
}

/**
 * inputs: { total, def, recent, standings (data/standings.json), sched (data/standings-sched.json), edge (data/edge-teams.json) }.
 * Returns { asOf, games, teams: { ABC: team } } or null without standings and a season file.
 * Goalie GSAx here is expected goals (src/goalieXg.js) minus goals against, which is already on the league's goal scale,
 * so it is not multiplied by the league rate the way skater finishing is.
 */
export function buildTeamPages({ total, def = null, recent = null, standings, sched = null, edge = null }) {
  if (!total?.g?.length || !standings?.teams?.length) return null;
  const m = seasonModel(total);
  const d = deficiencies(total, { defFiles: def ? [def] : null });
  if (!m?.teams?.length || !d) return null;
  const tbl = skaterTable(total, { def });
  const games = total.g.map(gameObj);
  const ed = edge?.seasons?.[String(total.season)] ?? {};
  const rows = [...tbl.rows.values()];
  const st = standings.teams;
  const goalieRows = Object.entries(total.players).filter(([, r]) => r.p === 'G' && (r.gs ?? 0) >= GOALIE_RANK_MIN_STARTS && r.xga != null).map(([id, r]) => ({ id: Number(id), gsax: r.xga - r.ga, rating: (r.rn ?? 0) >= 5 ? r.rt / r.rn : null }));
  const lgSv = leagueSavePct(total);
  const dist = scoringDistribution(total);
  const teams = {};
  for (const s of st) {
    const a = s.a;
    const mt = m.teams.find((t) => t.abbrev === a);
    const dt = d.teams.find((t) => t.abbrev === a);
    if (!mt || !dt) continue;
    const T = { a, name: s.name, common: s.common, conf: s.conf, divName: s.divName, gp: s.gp, w: s.w, l: s.l, otl: s.otl, pts: s.pts, pct: s.pct, gf: s.gf, ga: s.ga, diff: s.diff, home: s.home, road: s.road, l10: s.l10, strk: s.strk, divSeq: s.divSeq, confSeq: s.confSeq, leagueSeq: s.leagueSeq, po: s.po, med: s.med, p10: s.p10, p90: s.p90, sosRank: s.sosRank, left: s.left, b2bLeft: s.b2bLeft, logo: s.logo, darkLogo: s.darkLogo };
    T.hl = headline(dt);
    const A = dt.areas;
    const S = dt.special ?? { pp: { rate: null, opp: 0, league: null }, pk: { rate: null, opp: 0, league: null }, disc: { taken: 0, drawn: 0 }, fo: { value: null, rank: null } }; // rows before the special-teams fields
    T.metrics = {
      share: { v: mt.ngShare, ...rk(m.teams.map((t) => t.ngShare), mt.ngShare) },
      sat: { v: mt.sat5Share ?? mt.satShare, ...rk(m.teams.map((t) => t.sat5Share ?? t.satShare), mt.sat5Share ?? mt.satShare), five: mt.sat5Share != null },
      gf: { v: s.gf / s.gp, ...rk(st.map((x) => x.gf / x.gp), s.gf / s.gp) },
      ga: { v: s.ga / s.gp, ...rk(st.map((x) => x.ga / x.gp), s.ga / s.gp, false) },
      play: { v: A.play.value, r: A.play.rank },
      fin: { v: A.finishing.value, r: A.finishing.rank, sh: A.finishing.shPct, xsh: A.finishing.xShPct },
      goal: { v: A.goaltending.value, r: A.goaltending.rank },
      pp: { v: S.pp.rate, ...rk(d.teams.map((t) => t.special?.pp.rate), S.pp.rate), n: S.pp.opp, lg: S.pp.league, spg: S.pp.secPerGoal ?? null },
      pk: { v: S.pk.rate, ...rk(d.teams.map((t) => t.special?.pk.rate), S.pk.rate), n: S.pk.opp, lg: S.pk.league, spg: S.pk.secPerGoal ?? null },
      disc: { taken: S.disc.taken, drawn: S.disc.drawn, ...rk(d.teams.map((t) => (t.special ? t.special.disc.drawn - t.special.disc.taken : null)), S.disc.drawn - S.disc.taken) },
      fo: { v: S.fo.value, r: S.fo.rank },
      oz: ed[a] ? { v: ed[a].oz, dz: ed[a].dz, r: ed[a].rank } : null,
    };
    T.trouble = dt.trouble.map((x) => x.key ?? x.k);
    T.strengths = dt.strengths.map((x) => x.key ?? x.k);
    T.avg = { gf: mean(st.map((x) => x.gf / x.gp)), ga: mean(st.map((x) => x.ga / x.gp)) };
    const dateOf = new Map((sched?.teams?.[a] ?? []).map((g) => [g.id % 10000, g.date]));
    T.log = games.filter((g) => g.away === a || g.home === a).sort((x, y) => x.n - y.n).map((g) => {
      const home = g.home === a;
      const f = home ? 'h' : 'a', o = home ? 'a' : 'h';
      return { n: g.n, id: Number(`${String(total.season).slice(0, 4)}02${String(g.n).padStart(4, '0')}`), date: dateOf.get(g.n) ?? null, opp: home ? g.away : g.home, home, gf: g[f + 'g'], ga: g[o + 'g'], end: g.end, share: g[f + 'n'] / (g[f + 'n'] + g[o + 'n']), sat: g.as5 != null ? g[f + 's5'] / (g[f + 's5'] + g[o + 's5'] || 1) : g[f + 's'] / (g[f + 's'] + g[o + 's']) };
    });
    const played = new Set(T.log.map((l) => l.n));
    T.next = (sched?.teams?.[a] ?? []).filter((g) => !['OFF', 'FINAL', 'OVER'].includes(g.state) && !played.has(g.id % 10000)).slice(0, 5).map((g) => ({ id: g.id, date: g.date, opp: g.home === a ? g.away : g.home, home: g.home === a }));
    const last = recent?.teams?.[a] ?? [];
    const tags = new Map(dt.players.filter((p) => !p.goalie).map((p) => [p.id, { cost: p.cost, k: [...new Set((p.reasons ?? []).map((r) => r.k))] }]));
    T.skaters = Object.entries(total.players).filter(([, r]) => r.t === a && r.p !== 'G').map(([id, r]) => {
      id = Number(id);
      const x = tbl.rows.get(id);
      const grp = r.p === 'D' ? 'D' : 'F';
      const pool = rows.filter((y) => y.group === grp);
      const val = (k) => x?.v[k] ?? null;
      const rr = (k, hi = true) => (x ? rk(pool.map((y) => y.v[k]), val(k), hi) : null);
      return { id, n: r.n, p: r.p, grp, gp: r.gp, g: r.g ?? 0, a: (r.a1 ?? 0) + (r.a2 ?? 0), rating: val('rating'), ratingR: rr('rating'), mom: val('play'), momR: rr('play'), sat: val('sat'), scoring: val('scoring') != null ? val('scoring') * r.gp : null, def: val('def'), defR: rr('def'),
        big: r.tg >= 5 ? (r.ab ?? 0) / r.tg : null, l10: last.map((gm) => gm.l.find((p) => p.id === id)?.rating ?? null), tags: tags.get(id) ?? null };
    }).sort((p, q) => (q.rating ?? -1) - (p.rating ?? -1) || q.gp - p.gp);
    const dg = new Map((dt.goalies ?? []).map((g) => [g.id, g]));
    T.goalies = Object.entries(total.players).filter(([, r]) => r.t === a && r.p === 'G').map(([id, r]) => {
      id = Number(id);
      const gsax = r.xga != null ? r.xga - r.ga : null;
      const rated = (r.rn ?? 0) >= 5 ? r.rt / r.rn : null;
      const qs = qualityStarts(r, lgSv);
      return { id, n: r.n, p: 'G', gp: r.gp, gs: r.gs ?? 0, sv: r.sa ? 1 - (r.sg ?? 0) / r.sa : null, rating: rated, ratingR: rated != null ? rk(goalieRows.map((y) => y.rating), rated) : null, gsax, gsaxR: (r.gs ?? 0) >= GOALIE_RANK_MIN_STARTS && gsax != null ? rk(goalieRows.map((y) => y.gsax), gsax) : null,
        svx: r.sa && gsax != null ? gsax / r.sa : null, qsPct: qs?.qsPct ?? null, withPct: dg.get(id)?.withHim?.ptsPct ?? null, l10: last.map((gm) => gm.l.find((p) => p.id === id)?.rating ?? null), };
    }).sort((p, q) => q.gs - p.gs);
    T.dist = dist[a] ?? null;
    teams[a] = T;
  }
  return { asOf: standings.asOf ?? null, games: total.games, season: total.season, teams };
}
