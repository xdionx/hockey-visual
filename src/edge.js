// NHL EDGE team tracking data (api-web.nhle.com/v1/edge). Only a season summary per team: no per-game history.
// We keep one number per team and season for the Momentum Stats team table: the share of 5v5 time the team spends
// in the offensive zone (puck possession in the NHL's own tracking). Tested in scripts/edge-lab/: it tracks our
// momentum share (r about 0.8 over five seasons) and did not improve next-season predictions, so it is shown, not used in picks.

// EDGE ids are not 1..32. ARI (53) played through 2023-24, UTA (68) from 2024-25.
export const EDGE_TEAM_IDS = {
  NJD: 1, NYI: 2, NYR: 3, PHI: 4, PIT: 5, BOS: 6, BUF: 7, MTL: 8, OTT: 9, TOR: 10, CAR: 12, FLA: 13, TBL: 14, WSH: 15, CHI: 16, DET: 17,
  NSH: 18, STL: 19, CGY: 20, COL: 21, EDM: 22, VAN: 23, ANA: 24, DAL: 25, LAK: 26, SJS: 28, CBJ: 29, MIN: 30, WPG: 52, ARI: 53, VGK: 54, SEA: 55, UTA: 68,
};

/** { oz, dz, sogDiff, rank } from a team-zone-time-details response (5v5 zone time, shares 0-1), or null. */
export function zoneTimeRow(raw) {
  const es = raw?.zoneTimeDetails?.find((r) => r.strengthCode === 'es');
  if (!es || typeof es.offensiveZonePctg !== 'number') return null;
  const r4 = (v) => Math.round(v * 10000) / 10000;
  return {
    oz: r4(es.offensiveZonePctg),
    dz: r4(es.defensiveZonePctg),
    rank: es.offensiveZoneRank ?? null,
    sogDiff: raw.shotDifferential?.sogDifferential != null ? Math.round(raw.shotDifferential.sogDifferential * 100) / 100 : null,
  };
}
