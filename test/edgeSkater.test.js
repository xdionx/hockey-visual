import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slimSkaterEdge } from '../src/edgeSkater.js';
import { athleticSection, athleticChips } from '../public/player/athletic.js';

const detail = {
  player: { gamesPlayed: 29 },
  topShotSpeed: { imperial: 84.38, percentile: 0.5853, leagueAvg: { imperial: 81.9959 } },
  skatingSpeed: { speedMax: { imperial: 24.013, percentile: 0.9981, leagueAvg: { imperial: 21.9636 } }, burstsOver20: { value: 256, percentile: 1, leagueAvg: { value: 30.357 } } },
};
const speed = { topSkatingSpeeds: [{ gameCenterLink: '/gamecenter/sea-vs-edm/2026/10/03/2026020028', gameDate: '2026-10-03', skatingSpeed: { imperial: 24.013 }, timeInPeriod: '04:16', periodDescriptor: { number: 1, periodType: 'REG' }, homeTeam: { abbrev: 'EDM' }, awayTeam: { abbrev: 'SEA' } }] };
const shot = { hardestShots: [{ gameCenterLink: '/gamecenter/edm-vs-phi/2026/11/15/2026020326', gameDate: '2026-11-15', shotSpeed: { imperial: 84.38 }, timeInPeriod: '04:13', periodDescriptor: { number: 1, periodType: 'REG' }, homeTeam: { abbrev: 'PHI' }, awayTeam: { abbrev: 'EDM' } }] };
const dist = { skatingDistanceDetails: [{ strengthCode: 'all', distancePer60: { imperial: 10.47, percentile: 0.98, leagueAvg: { imperial: 9.62 } }, distanceMaxGame: { imperial: 4.68 } }] };

test('EDGE skater data is slimmed to values, percentiles and the two moments', () => {
  const e = slimSkaterEdge(detail, speed, shot, dist);
  assert.equal(e.topSpeed.value, 24.013);
  assert.equal(e.bursts.value, 256);
  assert.equal(e.distance60.pct, 0.98);
  assert.equal(e.topSpeedMoment.link, 'https://www.nhl.com/gamecenter/sea-vs-edm/2026/10/03/2026020028');
  assert.equal(e.hardestShotMoment.home, 'PHI');
  assert.equal(slimSkaterEdge(null, null, null, null), null);
});

test('Athletic profile renders tiles with percentile and moments, and nothing without data', () => {
  const e = slimSkaterEdge(detail, speed, shot, dist);
  const html = athleticSection(e);
  assert.match(html, /Top speed/);
  assert.match(html, /24\.0/);
  assert.match(html, /100th<\/em> percentile/);
  assert.match(html, /Oct 3 · SEA @ EDM · P1 04:16/);
  assert.match(html, /8\.8 per game/);
  assert.equal(athleticSection(null), '');
  assert.match(athleticChips(e), /256<\/b> bursts over 20/);
  assert.equal(athleticChips(null), '');
});
