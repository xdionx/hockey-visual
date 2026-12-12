import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTier, smoothLevel, edgesAt, stripMid, placeInBand, projectBand, seasonGames, missedGames, lowGames } from '../src/agingBands.js';

const data = JSON.parse(readFileSync(new URL('../public/player/aging-data.json', import.meta.url)));

test('parseTier reads tier, band and Potential', () => {
  assert.deepEqual(parseTier('3A'), { tier: 3, band: 'A', potential: false, idx: 11, label: 'Superstar A' });
  assert.equal(parseTier('p2B').label, 'Potential Above avg B');
  assert.equal(parseTier(undefined), null);
});

test('smoothLevel blends neighbors and shrinks toward 0', () => {
  const s = [{ x: 1, gp: 80 }, { x: 3, gp: 80 }, { x: 1, gp: 80 }];
  const l = smoothLevel(s, (q) => q.gp, 0);
  assert.ok(Math.abs(l[1] - 2) < 1e-9);
  assert.ok(smoothLevel(s, (q) => q.gp, 100)[1] < l[1]);
});

test('strips are stacked in order with no overlap at every age, for forwards, defensemen and goalies', () => {
  for (const g of ['F', 'D', 'G']) for (let a = data.ages[0]; a <= data.ages[1]; a++) {
    const e = edgesAt(data, g, a);
    assert.equal(e.length, 12); // lower edge of each of the 12 bands; Superstar A is open on top
    for (let i = 1; i < e.length; i++) assert.ok(e[i] > e[i - 1], `${g} ${a} edge ${i}`);
  }
});

test('placeInBand and stripMid', () => {
  const e = edgesAt(data, 'F', 27), i = 5;
  assert.equal(placeInBand(data, 'F', i, 27, (e[i] + e[i + 1]) / 2), 'middle');
  assert.equal(placeInBand(data, 'F', i, 27, e[i] - 0.1), 'below');
  assert.equal(placeInBand(data, 'F', i, 27, e[i + 1] + 0.1), 'above');
  assert.ok(stripMid(data, 'F', 11, 27) > e[11]);
});

test('projectBand keeps a fading distance from the band middle', () => {
  const mid = stripMid(data, 'F', 11, 22);
  const p = projectBand(data, 'F', 11, 22, mid + 1, 28);
  assert.equal(p.length, 6);
  assert.ok(p[0].x - stripMid(data, 'F', 11, 23) > p[2].x - stripMid(data, 'F', 11, 25));
});

test('missed games: under 90% of the team games, never the current season', () => {
  assert.equal(seasonGames(20122013), 48);
  assert.equal(missedGames(20232024, 73, 20262027), true);
  assert.equal(missedGames(20232024, 74, 20262027), false);
  assert.equal(missedGames(20122013, 43, 20262027), true);
  assert.equal(missedGames(20262027, 10, 20262027), false);
});

import { eliteDefender } from '../src/agingBands.js';
test('elite defender = top 10% of ranked D by Defense rating', () => {
  const file = { league: { nDrt: 200 }, players: { a: { rk: { drt: 20 } }, b: { rk: { drt: 21 } }, c: {} } };
  assert.equal(eliteDefender(file, 'a').label, '20th of 200 NHL D in Defense rating');
  assert.equal(eliteDefender(file, 'b'), null);
  assert.equal(eliteDefender(file, 'c'), null);
  assert.equal(eliteDefender(null, 'a'), null);
});

test('lowGames: under 25% of team games, never the current season', () => {
  assert.equal(lowGames(20232024, 20, 20262027), true);
  assert.equal(lowGames(20232024, 21, 20262027), false);
  assert.equal(lowGames(20262027, 5, 20262027), false);
});
