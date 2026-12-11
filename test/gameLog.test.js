import test from 'node:test';
import assert from 'node:assert/strict';
import { slimGameLog, logFromPlog, logSeasons, oursFromBox } from '../src/gameLog.js';

test('slimGameLog: skater rows newest first', () => {
  const j = { gameLog: [
    { gameId: 1, gameDate: '2026-01-01', homeRoadFlag: 'H', opponentAbbrev: 'BOS', teamAbbrev: 'TOR', goals: 1, assists: 1, points: 2, plusMinus: 1, shots: 4, toi: '20:00', pim: 0, powerPlayGoals: 0 },
    { gameId: 2, gameDate: '2026-01-03', homeRoadFlag: 'R', opponentAbbrev: 'NYR', teamAbbrev: 'TOR', goals: 0, assists: 0, points: 0, plusMinus: -1, shots: 1, toi: '18:10', pim: 2 },
  ] };
  const out = slimGameLog(j, '20252026', '2');
  assert.deepEqual(out.games.map((g) => g.id), [2, 1]);
  assert.equal(out.games[1].p, 2);
  assert.equal(out.games[0].home, false);
});

test('slimGameLog: goalie rows', () => {
  const out = slimGameLog({ gameLog: [{ gameId: 5, gameDate: '2025-05-17', homeRoadFlag: 'R', opponentAbbrev: 'DAL', gamesStarted: 1, decision: 'L', shotsAgainst: 20, goalsAgainst: 2, savePctg: 0.9, toi: '61:33' }] }, 20242025, 3);
  assert.equal(out.type, 3);
  assert.deepEqual([out.games[0].gs, out.games[0].dec, out.games[0].sa, out.games[0].ga], [1, 'L', 20, 2]);
});

test('logFromPlog and logSeasons', () => {
  const rows = logFromPlog({ games: [{ id: '2025020001', date: '2025-10-01', home: true, opp: 'BOS', line: { g: 1, a1: 1, a2: 0, sog: 3, toi: 1200 } }] });
  assert.equal(rows[0].p, 2);
  assert.equal(rows[0].toi, '20:00');
  assert.deepEqual(logSeasons({ nhl: [{ season: 20232024 }, { season: 20242025 }, { season: 20242025 }] }, 2), [20242025, 20232024]);
  assert.deepEqual(logSeasons({}, 3), []);
});

test('oursFromBox finds skaters and goalies', () => {
  const game = { players: { away: { forwards: [{ id: 1, attempts: 5, momentum: 2, rating: 7 }], defense: [], goalies: [] }, home: { forwards: [], defense: [], goalies: [{ id: 9, gsax: 1.2, rating: 8 }] } } };
  assert.equal(oursFromBox(game, 1).sat, 5);
  assert.equal(oursFromBox(game, 9).gsax, 1.2);
  assert.equal(oursFromBox(game, 3), null);
});
