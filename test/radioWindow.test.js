import { test } from 'node:test';
import assert from 'node:assert/strict';
import { radioWindowOpen, gameEndEstimate, RADIO_POSTGAME_MS } from '../src/radioWindow.js';

const M = 60_000;
const START = '2026-12-12T00:00:00Z';
const t0 = Date.parse(START);
const memStore = () => { const d = {}; return { d, get: (k) => structuredClone(d[k] ?? {}), set: (k, v) => { d[k] = structuredClone(v); } }; };
const game = (id, state, label = '', gameType = 2) => ({ id, startTimeUTC: START, gameType, status: { state, label } });

test('pregame: open 30 min before the start, not before', () => {
  const s = memStore();
  assert.equal(radioWindowOpen(game(1, 'pre'), t0 - 31 * M, s), false);
  assert.equal(radioWindowOpen(game(1, 'pre'), t0 - 29 * M, s), true);
});

test('watched to the end: open 30 min from when it was last seen live', () => {
  const s = memStore();
  const end = t0 + 140 * M;
  assert.equal(radioWindowOpen(game(2, 'live', '3rd 0:04'), end, s), true);
  assert.equal(radioWindowOpen(game(2, 'final', 'Final'), end + 5000, s), true);
  assert.equal(radioWindowOpen(game(2, 'final', 'Final'), end + 29 * M, s), true);
  assert.equal(radioWindowOpen(game(2, 'final', 'Final'), end + RADIO_POSTGAME_MS + 1000, s), false);
});

test('page loaded after the game: estimated end, fixed on first look', () => {
  const s = memStore();
  assert.equal(gameEndEstimate(game(3, 'final', 'Final')), t0 + 155 * M);
  assert.equal(radioWindowOpen(game(3, 'final', 'Final'), t0 + 170 * M, s), true);
  assert.equal(radioWindowOpen(game(3, 'final', 'Final'), t0 + 186 * M, s), false);
  // Seen live long ago (left mid-game), then back after the end: the estimate, not the old live time.
  radioWindowOpen(game(4, 'live', '2nd 5:00'), t0 + 60 * M, s);
  assert.equal(radioWindowOpen(game(4, 'final', 'Final'), t0 + 170 * M, s), true);
});

test('overtime, shootout and playoff overtime run longer', () => {
  assert.equal(gameEndEstimate(game(5, 'final', 'Final/OT')), t0 + 165 * M);
  assert.equal(gameEndEstimate(game(5, 'final', 'Final/SO')), t0 + 173 * M);
  assert.equal(gameEndEstimate(game(5, 'final', 'Final/3rd OT', 3)), t0 + (155 + 18 + 70) * M);
});

test('old finished games stay closed and are not kept', () => {
  const s = memStore();
  assert.equal(radioWindowOpen(game(6, 'final', 'Final'), t0 + 3 * 86_400_000, s), false);
  assert.deepEqual(s.d.radioEndAt, {});
  assert.equal(radioWindowOpen(game(7, 'postponed', 'Postponed'), t0, s), false);
});
