import test from 'node:test';
import assert from 'node:assert/strict';
import { addGameToLogs, finishLogs } from '../src/playerLog.js';
import { startFromGame } from '../src/goalieCard.js';

const game = {
  id: 2026020012, gameDate: '2026-10-10', away: { abbrev: 'MIN' }, home: { abbrev: 'NSH' },
  players: { home: { forwards: [{ id: 1, rating: 7.2, gameScore: 1.4 }], defense: [{ id: 2, rating: 5.1 }], goalies: [] }, away: { forwards: [], defense: [], goalies: [] } },
  shots: [
    { team: 'home', kind: 'goal', x: 80, y: 2, shooterId: 1, goalieId: 9, shotType: 'wrist', homePlate: true, period: '1', time: '5:00' },
    { team: 'home', kind: 'sog', x: 60, y: -10, shooterId: 2, goalieId: 9, shotType: 'slap', homePlate: false, period: '2', time: '1:00' },
  ],
  scoring: [{ period: '1', time: '5:00', scorer: { id: 1, fullName: 'A Forward' }, assists: [{ id: 2 }], highlightId: 55, highlight: 'h' }],
};
const lines = [
  { id: 1, team: 'NSH', pos: 'C', g: 1, a1: 0, a2: 0, sat: 3, mom: 2 },
  { id: 2, team: 'NSH', pos: 'D', g: 0, a1: 1, a2: 0, sat: 1, mom: 1 },
  { id: 9, team: 'MIN', pos: 'G' },
];

test('player logs hold each skater\'s line, rating, shots and clips, and each goalie\'s shots faced', () => {
  const logs = finishLogs(addGameToLogs(new Map(), 20262027, game, lines));
  const a = logs.get(1).games[0];
  assert.equal(a.n, 12);
  assert.equal(a.home, true);
  assert.equal(a.opp, 'MIN');
  assert.equal(a.rating, 7.2);
  assert.equal(a.shots.length, 1);
  assert.deepEqual(a.clips.map((c) => [c.kind, c.hid]), [['G', 55]]);
  assert.equal(logs.get(2).games[0].clips[0].kind, 'A1');
  assert.equal(logs.has(9) && logs.get(9).games.length, 0);
  // The goalie's mini game gives the same start as the full saved game.
  assert.deepEqual(startFromGame(logs.get(9).starts[0], 9), startFromGame(game, 9));
});
