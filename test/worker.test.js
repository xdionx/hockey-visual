import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ttlFor, scoreboardTtl } from '../worker/index.js';

test('cache rules: live 5s, not started 60s, yesterday 1h, 2+ days old cached for good', () => {
  assert.equal(ttlFor('live', '2026-11-18', '2026-11-18'), 5);
  assert.equal(ttlFor('pre', '2026-11-18', '2026-11-18'), 60);
  assert.equal(ttlFor('final', '2026-11-18', '2026-11-18'), 3600);
  assert.equal(ttlFor('final', '2026-11-17', '2026-11-18'), 3600);
  assert.equal(ttlFor('final', '2026-11-16', '2026-11-18'), 30 * 86400);
});

test('a date with any live game refreshes every 2 seconds', () => {
  const board = (states) => ({ date: '2026-11-18', games: states.map((state) => ({ status: { state } })) });
  assert.equal(scoreboardTtl(board(['final', 'live', 'pre']), '2026-11-18'), 2);
  assert.equal(scoreboardTtl(board(['final', 'pre']), '2026-11-18'), 60);
  assert.equal(scoreboardTtl(board(['final']), '2026-11-17'), 3600);
});

test('a game that just ended (NHL state OVER) is re-checked every minute until it is FINAL', () => {
  assert.equal(ttlFor('final', '2026-11-22', '2026-11-22', true), 60);
  const board = { date: '2026-11-22', games: [{ status: { state: 'final' } }, { status: { state: 'final', settling: true } }] };
  assert.equal(scoreboardTtl(board, '2026-11-22'), 60);
});

test('tracking sprite is slimmed to players plus per-frame x/y, puck without a player entry', async () => {
  const { slimTracking } = await import('../worker/index.js');
  const raw = [
    { timeStamp: 1, onIce: { 52074: { id: 52074, playerId: 8479973, x: 135.9008, y: 510.1791, sweaterNumber: 74, teamAbbrev: 'WPG' }, 1: { id: 1, playerId: '', x: 10, y: 20.04, sweaterNumber: '', teamAbbrev: '' } } },
    { timeStamp: 2, onIce: { 52074: { id: 52074, playerId: 8479973, x: 140, y: 500, sweaterNumber: 74, teamAbbrev: 'WPG' } } },
  ];
  const s = slimTracking(raw);
  assert.deepEqual(s.players, { 52074: ['WPG', 74, 8479973] });
  assert.deepEqual(s.frames[0], { 52074: [135.9, 510.2], 1: [10, 20] });
  assert.deepEqual(s.frames[1], { 52074: [140, 500] });
  assert.deepEqual(slimTracking(null), { players: {}, frames: [] });
});

test('a finished game with a goal still missing its video is re-checked each minute', () => {
  assert.equal(ttlFor('final', '2026-11-18', '2026-11-18', false, true), 60);
  assert.equal(ttlFor('final', '2026-11-16', '2026-11-18', false, true), 30 * 86400);
  const board = (highlightId) => ({ date: '2026-11-18', games: [{ status: { state: 'final' }, goals: [{ highlightId }] }] });
  assert.equal(scoreboardTtl(board(null), '2026-11-18'), 60);
  assert.equal(scoreboardTtl(board('123'), '2026-11-18'), 3600);
});
