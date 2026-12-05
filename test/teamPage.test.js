import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTeamPages, scoringDistribution } from '../src/teamPage.js';
import { goalieLineOf, emptySeason, addGame } from '../src/seasonStats.js';

// Two teams, four games (same shape as the deficiencies test) plus a standings file and a schedule.
const row = (n, away, home, ag, hg, an, hn, axg, hxg, agg, hgg) => [n, away, home, ag, hg, an + 5, hn + 5, an, hn, 50, 40, 'REG', 1, 2, axg, hxg, agg, hgg, 30, 25];
const total = {
  season: 20262027, games: 4,
  g: [row(1, 'AAA', 'BBB', 1, 3, 60, 40, 3, 2, 1, 3), row(2, 'BBB', 'AAA', 2, 1, 40, 60, 2, 3, 2, 1), row(3, 'AAA', 'BBB', 0, 2, 60, 40, 3, 2, 0, 2), row(4, 'BBB', 'AAA', 3, 2, 40, 60, 2, 3, 3, 2)],
  players: {
    1: { n: 'Goalie A', t: 'AAA', p: 'G', gp: 4, ga: 10, xga: 8, gs: 4, sa: 100, sg: 10 },
    2: { n: 'Goalie B', t: 'BBB', p: 'G', gp: 4, ga: 4, xga: 12, gs: 4, sa: 100, sg: 4 },
    10: { n: 'Skater A', t: 'AAA', p: 'C', gp: 4, mom: 20, mp: 24, mn: -4, sat: 20, sog: 12, xg: 12, xgg: 4 },
    11: { n: 'Skater B', t: 'BBB', p: 'C', gp: 4, mom: 4, mp: 8, mn: -4, sat: 10, sog: 10, xg: 8, xgg: 10 },
  },
};
const team = (a, name, w, l, gf, ga) => ({ a, name, common: name, conf: 'E', divName: 'Atlantic', gp: 4, w, l, otl: 0, pts: w * 2, pct: w / 4, gf, ga, diff: gf - ga, home: '1-1-0', road: '1-1-0', l10: '2-2-0', strk: 'W1', divSeq: 1, confSeq: 1, leagueSeq: 1, po: 0.5, med: 90, p10: 80, p90: 100, sosRank: 1, left: 78, b2bLeft: 10 });
const standings = { asOf: '2026-10-05', teams: [team('AAA', 'Alphas', 0, 4, 3, 8), team('BBB', 'Betas', 4, 0, 8, 3)] };
const sched = { teams: { AAA: [{ id: 2026020001, date: '2026-10-01', home: 'BBB', away: 'AAA', state: 'OFF' }, { id: 2026020009, date: '2026-10-09', home: 'AAA', away: 'BBB', state: 'FUT' }], BBB: [] } };

test('builds one page object per team with ranks, game log and next games', () => {
  const r = buildTeamPages({ total, standings, sched });
  assert.deepEqual(Object.keys(r.teams).sort(), ['AAA', 'BBB']);
  const a = r.teams.AAA;
  assert.equal(a.log.length, 4);
  assert.equal(a.log[0].opp, 'BBB');
  assert.equal(a.log[0].date, '2026-10-01');
  assert.equal(a.log[0].id, 2026020001);
  assert.equal(a.next.length, 1);
  assert.equal(a.next[0].opp, 'BBB');
  assert.equal(a.metrics.share.r, 1, 'AAA out-shoots BBB');
  assert.equal(r.teams.BBB.metrics.share.r, 2);
  assert.equal(a.skaters.length, 1);
  assert.equal(a.goalies[0].n, 'Goalie A');
});

test('goalie GSAx is expected goals minus goals against, not rescaled by the skater rate', () => {
  const r = buildTeamPages({ total, standings, sched });
  assert.equal(r.teams.AAA.goalies[0].gsax, -2);
  assert.equal(r.teams.BBB.goalies[0].gsax, 8);
  assert.equal(goalieLineOf(total.players[1], 1.5).gsax, -2, 'the same number the goalie cards show');
});

test('no standings or no games means no page', () => {
  assert.equal(buildTeamPages({ total, standings: null }), null);
  assert.equal(buildTeamPages({ total: { g: [], players: {} }, standings }), null);
});

test('scoring distribution: top 3 share of team points, traded points stay with the old team', () => {
  const ln = (id, team, g, a1, pos = 'C') => ({ id, name: `P${id}`, team, pos, g, a1, a2: 0 });
  const total = emptySeason(20262027);
  addGame(total, [ln(1, 'AAA', 2, 1), ln(2, 'AAA', 1, 1), ln(3, 'AAA', 0, 1), ln(4, 'AAA', 0, 1), ln(9, 'AAA', 1, 0, 'G'), ln(5, 'BBB', 1, 0)]);
  addGame(total, [ln(4, 'BBB', 3, 0), ln(5, 'BBB', 1, 0)]); // player 4 traded to BBB
  assert.deepEqual(total.players[4].tp, { AAA: [0, 1], BBB: [3, 0] });
  const d = scoringDistribution(total);
  // 4th (1 pt) is within a point of 3rd (1 pt), so the top grows to 4; the tie goes to fewer GP.
  assert.deepEqual(d.AAA.top.map((p) => p.id), [1, 2, 3, 4]);
  assert.equal(d.AAA.total, 7); // goalies left out
  assert.equal(d.AAA.topPts, 7);
  assert.equal(d.AAA.top3, 6);
  assert.equal(d.BBB.total, 5);
  assert.equal(d.BBB.top[0].id, 4);
  assert.equal(d.BBB.rank.r, 1);
});
