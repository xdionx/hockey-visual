// Per-game Defense rating for defensemen: 5v5 shot attempts against while on the ice, vs what the league rate
// in that same game would give for the same minutes. 7.0 = average. Pure; reads the saved stints (src/stints.js).
export const DEF_GAME_BASE = 7.0;
export const DEF_GAME_PER_ATTEMPT = 0.25; // rating points per attempt saved (1 SD of a D's night is ~4.7 attempts)
export const MIN_DEF_SECS = 300; // under 5 min of 5v5 is too little to rate

const clamp = (x) => Math.max(1, Math.min(10, x));

/** { [playerId]: { drt, att, exp, secs } } for every defenseman with 5+ minutes of 5v5 in this game. */
export function gameDefense(st) {
  const rows = st?.rows ?? [], pos = st?.pos ?? {};
  if (!rows.length) return {};
  let T = 0, A = 0;
  const per = {};
  const add = (ids, s, against) => { for (const id of ids) { const o = (per[id] ??= { s: 0, ag: 0 }); o.s += s; o.ag += against; } };
  for (const [s, h, a, ha, aa] of rows) { T += s; A += ha + aa; add(h, s, aa); add(a, s, ha); }
  if (!T) return {};
  const rate = A / (2 * T); // attempts against per player-second
  const out = {};
  for (const [id, o] of Object.entries(per)) {
    if (pos[id] !== 'D' || o.s < MIN_DEF_SECS) continue;
    const exp = rate * o.s;
    out[id] = { drt: Math.round(clamp(DEF_GAME_BASE + (exp - o.ag) * DEF_GAME_PER_ATTEMPT) * 10) / 10, att: o.ag, exp: Math.round(exp * 10) / 10, secs: o.s };
  }
  return out;
}

/** Stamps each rated defenseman in the game with defRt = { drt, att, exp, rank, of }. Returns true when anything changed. */
export function attachGameDefense(g, st) {
  const res = gameDefense(st);
  const ids = Object.keys(res);
  const ranked = ids.sort((a, b) => res[b].drt - res[a].drt || res[a].att - res[b].att);
  let changed = false;
  for (const side of ['away', 'home']) for (const p of g.players?.[side]?.defense ?? []) {
    const r = res[p.id];
    const next = r ? { drt: r.drt, att: r.att, exp: r.exp, rank: ranked.indexOf(String(p.id)) + 1, of: ranked.length } : undefined;
    if (JSON.stringify(p.defRt) !== JSON.stringify(next)) { if (next) p.defRt = next; else delete p.defRt; changed = true; }
  }
  return changed;
}
