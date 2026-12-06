// Defensive impact for defensemen, from the saved 5v5 stints (src/stints.js). Pure.
//
//   creates   : his forwards' 5v5 shot attempts for /60 with him minus without him (each forward vs himself),
//               after taking out how leaky the opponents on the ice were.
//   held      : opponents' 5v5 attempts /60 against his team when he's off the ice minus when he's on, after
//               taking out how dangerous the opponents on the ice were (+ = he holds them down).
//   zone starts: both are corrected for his offensive-zone start share relative to his team's other D
//               (NHL stats API puckPossessions; +10 points of OZ share is worth +3.3 creates and +1.3 held per 60).
//   endurance : how much less his attempts against (vs expected) rise after 40 s of a shift than the average D's.
//   break-even: seconds into a shift where his side stops out-attempting the opponents (vs expected).
// Checked in the d-influence study (2021-22 to 2026-27): creates and held repeat r .4-.55 season to season.
export const DIMPACT_VERSION = 1;
const H = 3600;
const SHRINK = 3 * H; // on-ice quality shrinks 3 hours toward league
const MIN_PAIR = 1200; // seconds a forward needs with and without him to count
export const MIN_SECS = 6000; // 100 min of 5v5 before a D is ranked
const OZ_CREATE = 0.33, OZ_HELD = 0.13; // per point of relative OZ start share
const END_BINS = [0, 20, 40, 60]; // seconds into a shift
const END_K = 300 * 60; // endurance shrink: 300 min of late-shift time
const NET_BINS = 10; // 10 s bins, last is 90 s+
const NET_PRIOR = 8 * H; // break-even: 8 h of league curve per bin
const BIN_K = H; // charts: each bin pulled toward the league with 1 h of its curve

const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const endBin = (x) => (x >= 60 ? 3 : x >= 40 ? 2 : x >= 20 ? 1 : 0);
const r1 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10) / 10);

/** Weighted least squares line y = a + b x. */
function fitLine(xs, ys, ws) {
  let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < xs.length; i++) { const w = ws[i]; sw += w; sx += w * xs[i]; sy += w * ys[i]; sxx += w * xs[i] * xs[i]; sxy += w * xs[i] * ys[i]; }
  const b = (sw * sxy - sx * sy) / (sw * sxx - sx * sx || 1);
  return { a: (sy - b * sx) / sw, b };
}

const MIDS = Array.from({ length: NET_BINS }, (_, i) => (i < NET_BINS - 1 ? 5 + 10 * i : 100));
const rate = (v) => (v[0] ? ((v[1] - v[2]) / v[0]) * H : null);
const sum3 = (a, c) => [a[0] + c[0], a[1] + c[1], a[2] + c[2]];
const bins3 = (e) => [0, 1, 2, 3].map((i) => e.slice(i * 3, i * 3 + 3));

/** League shift curves from raw sums { e: 4 x [t, ca, exp], n: 10 x [t, net] }. */
function leagueShift(raw) {
  const eb = bins3(raw.e);
  const drop = rate(sum3(eb[2], eb[3])) - rate(sum3(eb[0], eb[1]));
  const curve = eb.map(rate);
  const net = MIDS.map((_, i) => (raw.n[i * 2] ? (raw.n[i * 2 + 1] / raw.n[i * 2]) * H : 0));
  const line = fitLine(MIDS, net, MIDS.map((_, i) => Math.sqrt(raw.n[i * 2] / H)));
  return { drop, curve, net, line, out: { drop: r1(drop), curve: curve.map(r1), net: net.map(r1), be: Math.round(line.a / -line.b) } };
}

/** One D's endurance, break-even and chart curves from his raw sums, shrunk toward the league. */
function shiftStats(raw, lg) {
  const eb = bins3(raw.e), n = raw.n;
  const early = rate(sum3(eb[0], eb[1])), late = rate(sum3(eb[2], eb[3])), lateT = eb[2][0] + eb[3][0];
  const drop = early != null && late != null ? late - early : null;
  const w = lateT / (lateT + END_K), dropS = drop == null ? lg.drop : w * drop + (1 - w) * lg.drop;
  const net = MIDS.map((_, i) => (n[i * 2] ? (n[i * 2 + 1] / n[i * 2]) * H : 0));
  const xs = [...MIDS, ...MIDS], ys = [...net, ...MIDS.map((m) => lg.line.a + lg.line.b * m)];
  const ws = [...MIDS.map((_, i) => Math.sqrt(n[i * 2] / H)), ...MIDS.map(() => Math.sqrt(NET_PRIOR / H))];
  const fl = fitLine(xs, ys, ws), be = fl.b < 0 ? Math.min(150, fl.a / -fl.b) : 150;
  return {
    end: r1((1 - dropS / lg.drop) * 100), drop: r1(drop), lateMin: Math.round(lateT / 60),
    curve: eb.map((v, i) => ((v[1] - v[2] + (lg.curve[i] * BIN_K) / H) / (v[0] + BIN_K)) * H).map(r1),
    be: Math.round(be), net: MIDS.map((_, i) => ((n[i * 2 + 1] + (lg.net[i] * BIN_K) / H) / (n[i * 2] + BIN_K)) * H).map(r1),
  };
}

/**
 * games: [{ home, away, rows, pos }] (rows in game order, as saved); zs: { [D id]: offensive-zone start % } (optional);
 * past: earlier seasons' dimpact files, to pool endurance and break-even (optional).
 * Returns { v, league: {...}, players: { [id]: {...} } } for defensemen.
 */
export function dImpact(games, zs = {}, past = []) {
  const POS = {};
  let T = 0, A = 0;
  const on = new Map(); // id -> [t, for, against]
  const acc = (m, k, n) => { let v = m.get(k); if (!v) m.set(k, (v = new Array(n).fill(0))); return v; };
  for (const g of games) {
    Object.assign(POS, g.pos);
    for (const [t, hs, as, ha, aa] of g.rows) {
      T += 2 * t; A += ha + aa;
      for (const p of hs) { const v = acc(on, p, 3); v[0] += t; v[1] += ha; v[2] += aa; }
      for (const p of as) { const v = acc(on, p, 3); v[0] += t; v[1] += aa; v[2] += ha; }
    }
  }
  if (!T) return { v: DIMPACT_VERSION, league: null, players: {} };
  const L = (A / T) * H; // attempts per 60 per side
  const qo = new Map(), qd = new Map(); // how much more each skater's side attempts / allows per 60 than league
  for (const [p, [t, f, a]] of on) {
    qo.set(p, ((f + (L * SHRINK) / H) / (t + SHRINK)) * H - L);
    qd.set(p, ((a + (L * SHRINK) / H) / (t + SHRINK)) * H - L);
  }
  const avgQ = (q, ids) => mean(ids.map((p) => q.get(p) ?? 0));
  // Calibrate: how much one point of opponent quality moves attempts per 60.
  let nx = 0, dx = 0, nx2 = 0, dx2 = 0;
  for (const g of games) for (const [t, hs, as, ha, aa] of g.rows) for (const [opp, cf, ca] of [[as, ha, aa], [hs, aa, ha]]) {
    const x = avgQ(qo, opp), y = (ca / t) * H - L, x2 = avgQ(qd, opp), y2 = (cf / t) * H - L;
    nx += t * x * y; dx += t * x * x; nx2 += t * x2 * y2; dx2 += t * x2 * x2;
  }
  const b = dx ? nx / dx : 0, b2 = dx2 ? nx2 / dx2 : 0;

  const team = new Map(), dWith = new Map(), ow = new Map(), ft = new Map(), games5 = new Map();
  const endP = new Map(), endL = [0, 1, 2, 3].map(() => [0, 0, 0]); // [t, ca, exp]
  const netP = new Map(), netL = Array.from({ length: NET_BINS }, () => [0, 0]); // [t, net vs exp]
  const shifts = new Map();
  for (const g of games) {
    const P = g.pos ?? {};
    const isD = (p) => P[p] === 'D';
    const streak = new Map(); let prev = new Set();
    const seen = new Set();
    for (const [t, hs, as, ha, aa] of g.rows) {
      for (const [mine, opp, cf, ca, tm] of [[hs, as, ha, aa, g.home], [as, hs, aa, ha, g.away]]) {
        const ec = (t / H) * (L + b * avgQ(qo, opp)), ef = (t / H) * (L + b2 * avgQ(qd, opp));
        const held = ec - ca, crea = cf - ef;
        const tt = acc(team, tm, 3); tt[0] += t; tt[1] += held; tt[2] += crea;
        const myD = mine.filter(isD), myF = mine.filter((p) => P[p] === 'F');
        for (const x of myD) {
          const v = acc(dWith, `${x}|${tm}`, 3); v[0] += t; v[1] += held; v[2] += crea;
          if (!seen.has(x)) { seen.add(x); games5.set(x, (games5.get(x) ?? 0) + 1); }
          const st = prev.has(x) ? streak.get(x) ?? 0 : 0;
          // endurance: whole stint at its starting point in the shift; break-even: split into 10 s slices
          const eb = endBin(st), e = acc(endP, x, 12);
          e[eb * 3] += t; e[eb * 3 + 1] += ca; e[eb * 3 + 2] += ec;
          endL[eb][0] += t; endL[eb][1] += ca; endL[eb][2] += ec;
          const n = acc(netP, x, NET_BINS * 2);
          for (let k = 0; k < t;) {
            const dt = Math.min(10 - ((st + k) % 10), t - k), f = dt / t, bin = Math.min(NET_BINS - 1, Math.floor((st + k) / 10));
            const net = (cf - ef - (ca - ec)) * f;
            n[bin * 2] += dt; n[bin * 2 + 1] += net; netL[bin][0] += dt; netL[bin][1] += net;
            k += dt;
          }
        }
        for (const p of myF) {
          const f = acc(ft, p, 2); f[0] += t; f[1] += crea;
          for (const x of myD) { const v = acc(ow, `${x}|${p}`, 2); v[0] += t; v[1] += crea; }
        }
      }
      const now = new Set([...hs, ...as]);
      for (const p of prev) if (!now.has(p) && isD(p)) acc(shifts, p, 0).push(streak.get(p) ?? 0);
      for (const p of now) streak.set(p, (prev.has(p) ? streak.get(p) ?? 0 : 0) + t);
      prev = now;
    }
    for (const p of prev) if (isD(p)) acc(shifts, p, 0).push(streak.get(p) ?? 0);
  }

  const lRaw = { e: endL.flat(), n: netL.flat() };
  const lg = leagueShift(lRaw);

  const players = {};
  const best = new Map(); // D -> [key, row] for the team he played most for
  for (const [k, v] of dWith) { const x = Number(k.split('|')[0]); if (!best.has(x) || v[0] > best.get(x)[1][0]) best.set(x, [k, v]); }
  const create = new Map();
  for (const [k, a] of ow) {
    const [x, p] = k.split('|').map(Number), o = [ft.get(p)[0] - a[0], ft.get(p)[1] - a[1]];
    if (a[0] < MIN_PAIR || o[0] < MIN_PAIR) continue;
    const c = acc(create, x, 2); c[0] += a[0]; c[1] += a[0] * (a[1] / a[0] - o[1] / o[0]) * H;
  }
  // team D average OZ share, for relative zone starts
  const teamOz = new Map();
  for (const [x, [k, v]] of best) if (zs[x] != null) { const tm = k.split('|')[1], z = acc(teamOz, tm, 2); z[0] += v[0]; z[1] += v[0] * zs[x]; }

  for (const [x, [k, v]] of best) {
    if (POS[x] !== 'D') continue;
    const tm = k.split('|')[1], tt = team.get(tm), o = [tt[0] - v[0], tt[1] - v[1], tt[2] - v[2]];
    if (o[0] < 1) continue;
    const gp = games5.get(x) ?? 0;
    const secs = [...dWith].filter(([kk]) => kk.startsWith(`${x}|`)).reduce((s, [, r]) => s + r[0], 0);
    const heldRaw = (v[1] / v[0] - o[1] / o[0]) * H;
    const c = create.get(x), crRaw = c ? c[1] / c[0] : null;
    const tz = teamOz.get(tm), ozRel = zs[x] != null && tz?.[0] ? zs[x] - tz[1] / tz[0] : null;
    const cr = crRaw == null ? null : crRaw - (ozRel ?? 0) * OZ_CREATE;
    const hd = heldRaw - (ozRel ?? 0) * OZ_HELD;
    const raw = { e: endP.get(x) ?? new Array(12).fill(0), n: netP.get(x) ?? new Array(NET_BINS * 2).fill(0) };
    const sx = shiftStats(raw, lg);
    const sl = shifts.get(x) ?? [];
    const min5 = gp ? secs / gp / 60 : 0;
    players[x] = {
      tm, gp, t: Math.round(secs), min5: r1(min5),
      cr: r1(cr), crG: cr == null ? null : Math.round(cr * min5 / 60 * 100) / 100, crRaw: r1(crRaw), fmin: c ? Math.round(c[0] / 60) : 0,
      hd: r1(hd), hdG: Math.round(hd * min5 / 60 * 100) / 100, hdRaw: r1(heldRaw),
      oz: r1(zs[x]), ozRel: r1(ozRel),
      ...sx, raw: { e: raw.e.map(r1), n: raw.n.map(r1) }, sh: sl.length ? Math.round(mean(sl)) : null, long: sl.length ? Math.round((sl.filter((s) => s >= 60).length / sl.length) * 100) : null,
    };
  }
  let league = { ...lg.out, seasons: 1 };
  // Endurance and break-even are noisy in one season: pool them with past seasons' files (same players, raw sums).
  if (past.length) {
    const sumArr = (a, b) => a.map((v, i) => v + (b?.[i] ?? 0));
    const pl = { e: lRaw.e.slice(), n: lRaw.n.slice() };
    for (const f of past) if (f?.lraw) { pl.e = sumArr(pl.e, f.lraw.e); pl.n = sumArr(pl.n, f.lraw.n); }
    const plg = leagueShift(pl);
    for (const [x, p] of Object.entries(players)) {
      const r = { e: p.raw.e.slice(), n: p.raw.n.slice() };
      let n = 1;
      for (const f of past) { const q = f?.players?.[x]?.raw; if (q) { r.e = sumArr(r.e, q.e); r.n = sumArr(r.n, q.n); n++; } }
      Object.assign(p, { ...shiftStats(r, plg), seasonsPooled: n, endS: p.end, beS: p.be });
    }
    league = { ...league, ...plg.out, seasons: 1 + past.filter((f) => f?.lraw).length };
  }
  // Ranks among D with enough 5v5 time (1 = best)
  const ranked = Object.entries(players).filter(([, p]) => p.t >= MIN_SECS);
  const rank = (key, hi = true) => {
    const s = ranked.filter(([, p]) => p[key] != null).sort((a, b) => (hi ? b[1][key] - a[1][key] : a[1][key] - b[1][key]));
    s.forEach(([, p], i) => { p.rk = p.rk ?? {}; p.rk[key] = i + 1; });
  };
  for (const k of ['cr', 'crG', 'hd', 'hdG', 'end', 'be', 'min5']) rank(k);
  return {
    v: DIMPACT_VERSION,
    league: { L: r1(L), b: Math.round(b * 1000) / 1000, b2: Math.round(b2 * 1000) / 1000, ...league, n: ranked.length },
    lraw: { e: lRaw.e.map(r1), n: lRaw.n.map(r1) },
    players,
  };
}

// Defense rating for defensemen: 7.0 + 0.75 x z of a blend that best predicted next season's attempt suppression
// (617 D season pairs, 2021-22 to 2025-26, leave-one-season-out): adjusted attempts against (the Defending model) 60%,
// 5v5 minutes per game 17%, holds opponents down per game 15%, endurance 8%. Each season's blend is mixed 50 / 30 / 20
// with the two before it (same prediction, much steadier: repeats r .74-.88). Predicts next season r .505.
export const DRT_WEIGHTS = { negd: 0.38, min5: 0.11, hdG: 0.09, end: 0.05 };
const DRT_BLEND = [0.5, 0.3, 0.2];

function seasonComposite(di, def) {
  const rows = Object.entries(di?.players ?? {}).filter(([id, p]) => p.t >= MIN_SECS && def?.players?.[id]?.d != null)
    .map(([id, p]) => ({ id, negd: -def.players[id].d, min5: p.min5, hdG: p.hdG, end: p.endS ?? p.end }));
  if (rows.length < 20) return new Map();
  const z = {};
  for (const k of Object.keys(DRT_WEIGHTS)) {
    const a = rows.map((r) => r[k]).filter((v) => v != null), m = mean(a), sd = Math.sqrt(mean(a.map((v) => (v - m) ** 2))) || 1;
    z[k] = (v) => (v == null ? 0 : (v - m) / sd);
  }
  return new Map(rows.map((r) => [r.id, Object.entries(DRT_WEIGHTS).reduce((s, [k, w]) => s + w * z[k](r[k]), 0)]));
}

/** seasons: [{ di, def }] newest first (this season, last, the one before). Returns { [id]: rating } for this season's ranked D. */
export function defenseRatings(seasons) {
  const comps = seasons.slice(0, 3).map((s) => seasonComposite(s?.di, s?.def));
  const blended = [...comps[0]].map(([id]) => {
    let num = 0, den = 0;
    comps.forEach((c, i) => { if (c.has(id)) { num += DRT_BLEND[i] * c.get(id); den += DRT_BLEND[i]; } });
    return [id, num / den];
  });
  if (!blended.length) return {};
  const vals = blended.map(([, v]) => v), m = mean(vals), sd = Math.sqrt(mean(vals.map((v) => (v - m) ** 2))) || 1;
  return Object.fromEntries(blended.map(([id, v]) => [id, Math.round((7 + 0.75 * ((v - m) / sd)) * 10) / 10]));
}

/** Adds drt (defense rating) and its rank to a dimpact file in place. */
export function addDefenseRatings(file, seasons) {
  const r = defenseRatings(seasons);
  for (const [id, v] of Object.entries(r)) if (file.players[id]) file.players[id].drt = v;
  const s = Object.entries(file.players).filter(([, p]) => p.drt != null).sort((a, b) => b[1].drt - a[1].drt);
  s.forEach(([, p], i) => { p.rk = p.rk ?? {}; p.rk.drt = i + 1; });
  file.league.nDrt = s.length;
  return file;
}
