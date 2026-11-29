import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zoneTimeRow, EDGE_TEAM_IDS } from '../src/edge.js';

test('zoneTimeRow keeps 5v5 zone time', () => {
  const raw = {
    zoneTimeDetails: [
      { strengthCode: 'all', offensiveZonePctg: 0.5, defensiveZonePctg: 0.3, offensiveZoneRank: 1 },
      { strengthCode: 'es', offensiveZonePctg: 0.399431412, defensiveZonePctg: 0.4158373, offensiveZoneRank: 26 },
    ],
    shotDifferential: { sogDifferential: -2.0 },
  };
  assert.deepEqual(zoneTimeRow(raw), { oz: 0.3994, dz: 0.4158, rank: 26, sogDiff: -2 });
});

test('zoneTimeRow returns null without 5v5 data', () => {
  assert.equal(zoneTimeRow({ zoneTimeDetails: [] }), null);
  assert.equal(zoneTimeRow(null), null);
});

test('EDGE ids cover all 32 current teams plus ARI', () => {
  assert.equal(Object.keys(EDGE_TEAM_IDS).length, 33);
});
