import test from 'node:test';
import assert from 'node:assert/strict';
import { lastGameDate, gapNote } from '../src/gameDays.js';

const board = (date, games, prevDate, nextDate) => ({ date, games: Array(games).fill({}), prevDate, nextDate });

test('an empty date opens on the last day with games', () => {
  assert.equal(lastGameDate(board('2026-12-24', 0, '2026-12-22', '2026-12-26'), '2026-12-24'), '2026-12-22');
  assert.equal(lastGameDate(board('2026-12-22', 11, '2026-12-21', '2026-12-26'), '2026-12-22'), '2026-12-22');
  assert.equal(lastGameDate(null, '2026-12-24'), '2026-12-24');
});

test('note before a break, on empty days, and at the end of the schedule', () => {
  assert.deepEqual(gapNote(board('2026-12-22', 11, '2026-12-21', '2026-12-26'), '2026-12-23'),
    { empty: false, next: '2026-12-26', from: '2026-12-23', to: '2026-12-25' });
  assert.equal(gapNote(board('2026-12-24', 0, '2026-12-22', '2026-12-26'), '2026-12-23').next, '2026-12-26');
  assert.equal(gapNote(board('2027-06-10', 1, '2027-06-08'), '2027-06-11').next, null);
});

test('no note with games the next day, or on a past date', () => {
  assert.equal(gapNote(board('2026-12-21', 5, '2026-12-20', '2026-12-22'), '2026-12-23'), null);
  assert.equal(gapNote(board('2026-12-22', 11, '2026-12-21', '2026-12-26'), '2027-01-15'), null);
});
