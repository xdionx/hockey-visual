import { test } from 'node:test';
import assert from 'node:assert/strict';
import { teamTable, goalieLine, teamSkaters } from '../src/matchup.js';

// Rows follow GAME_FIELDS: n, away, home, ag, hg, am, hm, an, hn, as, hs, end, ags, hgs, axg, hxg, agg, hgg, asog, hsog
const total = {
  g: [
    [1, 'AAA', 'BBB', 3, 1, 30, 20, 28, 18, 60, 40, 'REG', 1, 2, 2, 1, 3, 1, 30, 20],
    [2, 'BBB', 'CCC', 2, 2, 25, 25, 25, 25, 50, 50, 'OT', 2, 3, 1.5, 1.5, 2, 1, 25, 25],
    [3, 'CCC', 'AAA', 0, 4, 10, 40, 10, 38, 30, 70, 'REG', 3, 1, 1, 3, 0, 4, 15, 35],
  ],
  players: {
    1: { n: 'A Goalie', t: 'AAA', p: 'G', gp: 2, gs: 2, ga: 1, xga: 2 },
    2: { n: 'B Goalie', t: 'BBB', p: 'G', gp: 2, gs: 2, ga: 5, xga: 3.5 },
    10: { n: 'Al Skater', t: 'AAA', p: 'C', gp: 2, sat: 10, sog: 6, mom: 20, xg: 1, xgg: 2, tg: 2, ab: 1, bl: 0 },
    11: { n: 'Bo Skater', t: 'AAA', p: 'D', gp: 2, sat: 6, sog: 3, mom: 8, xg: 0.5, xgg: 0, tg: 2, ab: 0, bl: 1 },
  },
};

test('teamTable ranks each team (1 = best, fewer is better for attempts allowed)', () => {
  const t = teamTable(total, 1);
  assert.equal(t.teams, 3);
  assert.equal(t.get('AAA').gp, 2);
  assert.equal(t.get('AAA').momShare.rank, 1);
  assert.equal(t.get('AAA').satAgPg.rank, 1); // allowed 70 in 2 games, fewest
  assert.ok(Math.abs(t.get('AAA').finish.v - ((3 + 4) - (2 + 3)) / 2) < 1e-9);
  // Only games before number n count.
  assert.equal(teamTable(total, 1, 2).get('AAA').gp, 1);
});

test('goalieLine and teamSkaters', () => {
  const g = goalieLine(total, 1, 1, 1);
  assert.deepEqual([g.gsax, g.rank, g.of], [1, 1, 2]);
  const sk = teamSkaters(total, 'AAA', 1, { minGp: 1 });
  assert.deepEqual(sk.map((p) => p.name), ['Al Skater', 'Bo Skater']);
  assert.equal(sk[0].momPg, 10);
});

import { lastTable, lastResults } from '../src/matchup.js';
test('lastTable uses each team\'s own last N games and re-ranks them', () => {
  const t = lastTable(total, 1, Infinity, 1);
  assert.equal(t.get('AAA').gp, 1); // only game 3
  assert.equal(t.get('CCC').gp, 1);
  assert.equal(t.get('AAA').momShare.rank, 1);
  assert.equal(lastTable(total, 1, Infinity, 10).get('AAA').gp, 2);
  assert.equal(lastTable(total, 1, 3, 10).get('AAA').gp, 1); // before game 3
});
test('lastResults are newest first with OT/SO losses as OTL', () => {
  assert.deepEqual(lastResults(total, 'BBB'), ['OTL', 'L']); // game 2: BBB 2-2 CCC in OT (BBB home? away) , game 1 loss
});

import { seasonSeries } from '../src/matchup.js';
test('seasonSeries lists earlier meetings between two teams, oldest first, with ids rebuilt from the game number', () => {
  const t = {
    season: 20262027,
    g: [
      [1, 'AAA', 'BBB', 3, 1, 30, 20, 28, 18, 60, 40, 'REG'],
      [2, 'BBB', 'CCC', 2, 2, 25, 25, 25, 25, 50, 50, 'OT'],
      [3, 'BBB', 'AAA', 4, 2, 20, 30, 18, 28, 40, 60, 'REG'],
      [4, 'AAA', 'BBB', 1, 2, 20, 30, 18, 28, 40, 60, 'SO'],
    ],
  };
  const series = seasonSeries(t, 'AAA', 'BBB', 4); // before game 4: only games 1 and 3 count
  assert.deepEqual(series.map((g) => [g.id, g.away, g.home, g.awayScore, g.homeScore, g.end]), [
    [2026020001, 'AAA', 'BBB', 3, 1, 'REG'],
    [2026020003, 'BBB', 'AAA', 4, 2, 'REG'],
  ]);
  assert.equal(seasonSeries(t, 'AAA', 'BBB').length, 3); // no n cutoff: all three meetings
  assert.equal(seasonSeries(t, 'AAA', 'CCC').length, 0); // never met
});

import { playersToWatch, goalieToWatch } from '../src/matchup.js';
import { HOT_MIN_GP } from '../src/hotHand.js';
test('playersToWatch puts hot skaters first, then top skaters, then a cold one', () => {
  const mk = (id, mom, rt) => [String(id), { n: `P${id}`, t: 'AAA', p: 'C', gp: 20, mom, sat: 20, rt, rn: HOT_MIN_GP + 5 }];
  const tot = { players: Object.fromEntries([mk(1, 100, 140), mk(2, 200, 140), mk(3, 150, 140), mk(4, 120, 140)]) };
  const line = (id, rating) => ({ id, pos: 'C', rating });
  const games = [1, 2, 3, 4, 5].map((n) => ({ n, l: [line(1, 9), line(2, 3), line(3, 7), line(4, 7)] }));
  const recent = { teams: { AAA: games } };
  const w = playersToWatch(tot, recent, 'AAA', 1);
  assert.equal(w[0].id, 1); assert.equal(w[0].why, 'hot');
  const p2 = w.find((p) => p.id === 2); // top by momentum and cold: listed once, with the cold flag
  assert.equal(p2.flag, 'cold');
  assert.equal(w.filter((p) => p.id === 2).length, 1);
  assert.ok(w.some((p) => p.why === 'top'));
  assert.equal(goalieToWatch(recent, null, new Map()), null);
});
