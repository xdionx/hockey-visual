// A skater's NHL EDGE tracking numbers (season to date), slimmed from three EDGE endpoints for the player card's
// "Athletic profile": top skating speed, hardest shot, speed bursts and distance, each with its league percentile.
// Pure, no fetching. Percentiles are of the raw value (higher = more of it, which is better for all of these).

const moment = (g, speed) => (g ? {
  date: g.gameDate,
  away: g.awayTeam?.abbrev ?? null,
  home: g.homeTeam?.abbrev ?? null,
  period: g.periodDescriptor?.number ?? null,
  periodType: g.periodDescriptor?.periodType ?? null,
  time: g.timeInPeriod ?? null,
  mph: speed,
  link: g.gameCenterLink ? `https://www.nhl.com${g.gameCenterLink}` : null,
} : null);

const stat = (value, percentile, avg) => (value == null ? null : { value, pct: percentile ?? null, avg: avg ?? null });

/**
 * detail = edge/skater-detail, speed = edge/skater-skating-speed-detail, shot = edge/skater-shot-speed-detail,
 * dist = edge/skater-skating-distance-detail. Returns null when there is nothing to show.
 */
export function slimSkaterEdge(detail, speed, shot, dist) {
  const ss = detail?.skatingSpeed;
  const ts = detail?.topShotSpeed;
  const d60 = (dist?.skatingDistanceDetails ?? []).find((x) => x.strengthCode === 'all');
  const out = {
    gp: detail?.player?.gamesPlayed ?? null,
    topSpeed: stat(ss?.speedMax?.imperial, ss?.speedMax?.percentile, ss?.speedMax?.leagueAvg?.imperial),
    hardestShot: stat(ts?.imperial, ts?.percentile, ts?.leagueAvg?.imperial),
    bursts: stat(ss?.burstsOver20?.value, ss?.burstsOver20?.percentile, ss?.burstsOver20?.leagueAvg?.value),
    distance60: stat(d60?.distancePer60?.imperial, d60?.distancePer60?.percentile, d60?.distancePer60?.leagueAvg?.imperial),
    maxGameDistance: d60?.distanceMaxGame?.imperial ?? null,
    topSpeedMoment: moment(speed?.topSkatingSpeeds?.[0], speed?.topSkatingSpeeds?.[0]?.skatingSpeed?.imperial),
    hardestShotMoment: moment(shot?.hardestShots?.[0], shot?.hardestShots?.[0]?.shotSpeed?.imperial),
  };
  return out.topSpeed || out.hardestShot || out.bursts || out.distance60 ? out : null;
}
