import test from 'node:test';
import assert from 'node:assert/strict';
import { top3, byPosition, iceTimeLeaders, allGoals, nightStats, buildLastNight } from '../src/lastNight.js';

function game(id, overrides = {}) {
  return {
    id,
    status: { state: 'final', label: 'Final' },
    away: { abbrev: 'EDM', name: 'Edmonton Oilers' },
    home: { abbrev: 'CGY', name: 'Calgary Flames' },
    linescore: { totals: { away: 5, home: 2 } },
    threeStars: [],
    scoring: [],
    players: {
      away: { forwards: [], defense: [], goalies: [] },
      home: { forwards: [], defense: [], goalies: [] },
    },
    ...overrides,
  };
}

const skater = (id, pos, rating, toiSeconds, extra = {}) => ({ id, fullName: `Player ${id}`, position: pos, rating, toiSeconds, goals: 0, assists: 0, points: 0, ...extra });
const goalie = (id, rating, played = true, extra = {}) => ({ id, fullName: `Goalie ${id}`, position: 'G', rating, played, toi: '60:00', ...extra });

test('top3: skaters and goalies mixed, highest rating first', () => {
  const g1 = game(1, {
    players: {
      away: { forwards: [skater(1, 'C', 9.8, 1200)], defense: [], goalies: [] },
      home: { forwards: [], defense: [], goalies: [goalie(2, 9.1)] },
    },
  });
  const g2 = game(2, {
    players: {
      away: { forwards: [], defense: [skater(3, 'D', 8.9, 1600)], goalies: [] },
      home: { forwards: [skater(4, 'C', 5.0, 900)], defense: [], goalies: [] },
    },
  });
  assert.deepEqual(top3([g1, g2]).map((p) => p.id), [1, 2, 3]);
});

test('byPosition: rough nights need the TOI floor, so a quiet bench player is left out', () => {
  const g1 = game(1, {
    players: {
      away: {
        forwards: [skater(1, 'C', 8.3, 1200), skater(2, 'L', 3.9, 900), skater(3, 'R', 4.0, 300)],
        defense: [],
        goalies: [],
      },
      home: { forwards: [], defense: [], goalies: [] },
    },
  });
  const pos = byPosition([g1]);
  assert.deepEqual(pos.F.big.map((p) => p.id), [1]);
  // player 2 is rough (12+ min, under 4.5); player 3 had too little ice time to count
  assert.deepEqual(pos.F.rough.map((p) => p.id), [2]);
});

test('byPosition: goalies are rough by rating alone (no TOI floor), just need to have played', () => {
  const g1 = game(1, {
    players: {
      away: { forwards: [], defense: [], goalies: [goalie(1, 3.1), goalie(2, 7.0, false)] },
      home: { forwards: [], defense: [], goalies: [] },
    },
  });
  const pos = byPosition([g1]);
  assert.deepEqual(pos.G.rough.map((p) => p.id), [1]);
  assert.deepEqual(pos.G.big, []); // the backup never played, so he's not on either list
});

test('iceTimeLeaders: ranks by minutes, independent of rating, split by position', () => {
  const g1 = game(1, {
    players: {
      away: {
        forwards: [skater(1, 'C', 3.9, 1200), skater(2, 'L', 8.0, 1100)],
        defense: [skater(3, 'D', 7.0, 1600)],
        goalies: [],
      },
      home: { forwards: [], defense: [], goalies: [] },
    },
  });
  const ice = iceTimeLeaders([g1]);
  assert.deepEqual(ice.F.map((p) => p.id), [1, 2]); // 1200s > 1100s despite the lower rating
  assert.deepEqual(ice.D.map((p) => p.id), [3]);
});

test('allGoals: flags the goal-winning goal as the one that put the lead out of reach', () => {
  const g1 = game(1, {
    linescore: { totals: { away: 3, home: 1 } },
    scoring: [
      { team: 'EDM', period: '1', time: '5:00' }, // 1-0
      { team: 'CGY', period: '1', time: '10:00' }, // 1-1
      { team: 'EDM', period: '2', time: '2:00' }, // 2-1, puts EDM ahead for good (CGY final is 1)
      { team: 'EDM', period: '3', time: '15:00' }, // 3-1, insurance
    ],
  });
  const goals = allGoals([g1]);
  assert.deepEqual(goals.map((g) => g.gwg), [false, false, true, false]);
});

test('allGoals: carries the running score after each goal, for each game in order', () => {
  const g1 = game(1, {
    linescore: { totals: { away: 2, home: 1 } },
    scoring: [
      { team: 'EDM', period: '1', time: '5:00' },
      { team: 'CGY', period: '1', time: '10:00' },
      { team: 'EDM', period: '2', time: '2:00' },
    ],
  });
  const goals = allGoals([g1]);
  assert.deepEqual(goals.map((g) => [g.scoreAfter.away.score, g.scoreAfter.home.score]), [[1, 0], [1, 1], [2, 1]]);
  assert.equal(goals[0].scoreAfter.away.abbrev, 'EDM');
  assert.equal(goals[0].scoreAfter.home.abbrev, 'CGY');
});

test('nightStats: counts 9+ ratings and whether our top pick is the game\'s own first star', () => {
  const g1 = game(1, {
    threeStars: [{ star: 1, id: 1 }, { star: 2, id: 9 }],
    players: {
      away: { forwards: [skater(1, 'C', 9.8, 1200)], defense: [], goalies: [] },
      home: { forwards: [], defense: [], goalies: [] },
    },
  });
  const g2 = game(2, {
    threeStars: [{ star: 1, id: 99 }],
    players: {
      away: { forwards: [skater(2, 'C', 9.1, 1200)], defense: [], goalies: [] },
      home: { forwards: [], defense: [], goalies: [] },
    },
  });
  const stats = nightStats([g1, g2]);
  assert.equal(stats.gamesPlayed, 2);
  assert.equal(stats.nineplus, 2);
  assert.equal(stats.goalieOnTop, false);
  assert.equal(stats.starChecked, 2);
  assert.equal(stats.starMatches, 1); // only game 1's top rating matched its own first star
});

test('buildLastNight: drops games that are not yet final', () => {
  const live = game(1, { status: { state: 'live' } });
  const final = game(2);
  const out = buildLastNight([live, final]);
  assert.deepEqual(out.games.map((g) => g.id), [2]);
});
