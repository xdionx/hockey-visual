import { test } from 'node:test';
import assert from 'node:assert/strict';
import { predictGame, probableStarter } from '../src/predict.js';

// Game rows in GAME_FIELDS order: n, away, home, ag, hg, am, hm, an, hn, as, hs, end, ags, hgs.
const row = (n, away, home, an, hn, ags = 1, hgs = 2) => [n, away, home, 0, 0, an, hn, an, hn, 0, 0, 'REG', ags, hgs];
const season = (rows, players = {}) => ({ g: rows, players });

test('the team with the bigger momentum share is favoured, and home ice counts a little', () => {
  const rows = [];
  for (let n = 1; n <= 10; n++) rows.push(row(n, 'AAA', 'BBB', 60, 40));
  const p = predictGame({ total: season(rows), away: 'AAA', home: 'BBB', n: 11 });
  assert.ok(p.away > 0.6 && Math.abs(p.away + p.home - 1) < 1e-9);
  const even = [];
  for (let n = 1; n <= 10; n++) even.push(row(n, 'AAA', 'BBB', 50, 50));
  assert.ok(predictGame({ total: season(even), away: 'AAA', home: 'BBB', n: 11 }).home > 0.5);
});

test('only games before this one count, and it waits for enough games', () => {
  const rows = [];
  for (let n = 1; n <= 10; n++) rows.push(row(n, 'AAA', 'BBB', 50, 50));
  assert.equal(predictGame({ total: season(rows), away: 'AAA', home: 'BBB', n: 4 }), null);
  const a = predictGame({ total: season(rows), away: 'AAA', home: 'BBB', n: 11 });
  const b = predictGame({ total: season([...rows, row(11, 'AAA', 'BBB', 90, 10)]), away: 'AAA', home: 'BBB', n: 11 });
  assert.equal(a.away, b.away);
});

test('a back-to-back and a weaker probable goalie lower a team\'s chances', () => {
  const rows = [];
  for (let n = 1; n <= 10; n++) rows.push(row(n, 'AAA', 'BBB', 50, 50, 1, 2));
  const players = { 1: { n: 'Hot', p: 'G', ga: 10, xga: 30 }, 2: { n: 'Cold', p: 'G', ga: 30, xga: 22 } };
  const base = predictGame({ total: season(rows), away: 'AAA', home: 'BBB', n: 11 });
  const goalies = predictGame({ total: season(rows, players), away: 'AAA', home: 'BBB', n: 11 });
  assert.ok(goalies.away > base.away);
  assert.equal(goalies.parts.goalie.away.name, 'Hot');
  assert.ok(predictGame({ total: season(rows), away: 'AAA', home: 'BBB', n: 11, b2b: { away: true } }).away < base.away);
});

test('probable starter is whoever started most of the last 5', () => {
  assert.equal(probableStarter([1, 1, 1, 2, 2, 1, 2]), 2); // last 5: 1,2,2,1,2
  assert.equal(probableStarter([3, 4]), 4);
  assert.equal(probableStarter([]), null);
});

test('probable starter: most starts in the last 5, but the other goalie on the second night of a back-to-back', async () => {
  const { probableStarter } = await import('../src/predict.js');
  const starts = [2, 1, 1, 2, 1, 1, 1];
  assert.equal(probableStarter(starts), 1);
  assert.equal(probableStarter(starts, true), 2, 'the starter just played, so the backup is next');
  assert.equal(probableStarter([1, 1, 1], true), 1, 'no other goalie to pick: keep the starter');
  assert.equal(probableStarter([], true), null);
});

test('expected starter model: uses history, the better teammate and the back-to-back rule', async () => {
  const { expectedStarter } = await import('../src/predict.js');
  const q = (n, sa, ga) => Array.from({ length: n }, () => [sa, ga]);
  const players = { 1: { q: q(8, 30, 3) }, 2: { q: q(4, 30, 3) } };
  // Too few starts: falls back to the simple rule.
  assert.equal(expectedStarter([1, 1, 2], false, players), 1);
  // Alternating pair, goalie 1 played last: after rest the model expects 2 (alternation) ...
  const alt = [1, 2, 1, 2, 1, 2, 1, 2, 1, 1, 2, 1];
  assert.ok([1, 2].includes(expectedStarter(alt, false, players)));
  // ... and on the second night of a back-to-back it is the other goalie.
  assert.equal(expectedStarter(alt, true, players), 2);
});

test('a chain of bad starts moves the expected starter to the backup', async () => {
  const { expectedStarter } = await import('../src/predict.js');
  const good = Array.from({ length: 6 }, () => [30, 3]);
  const bad = Array.from({ length: 3 }, () => [30, 6]);
  const seq = [2, 1, 1, 2, 1, 2, 1, 1, 2, 1, 1, 2, 1, 2, 1, 1, 2, 2, 1, 1, 2, 1];
  const fine = { 1: { q: Array.from({ length: 14 }, () => [30, 3]) }, 2: { q: Array.from({ length: 8 }, () => [30, 3]) } };
  const slump = { 1: { q: [...Array.from({ length: 11 }, () => [30, 3]), ...bad] }, 2: { q: Array.from({ length: 8 }, () => [30, 3]) } };
  assert.equal(expectedStarter(seq, false, fine), 1);
  assert.equal(expectedStarter(seq, false, slump), 2);
});

test('a confirmed starter replaces the guess in the pick', () => {
  const rows = [];
  const player = (id, gsax) => ({ n: `G${id}`, p: 'G', ga: 50, xga: 50 + gsax, gs: 10 });
  const total = { players: { 1: player(1, 20), 2: player(2, -20) }, g: [] };
  for (let n = 1; n <= 12; n++) total.g.push([n, 'AAA', 'BBB', 2, 1, 0, 0, 50, 50, 0, 0, 'REG', 1, 1, 0, 0, 0, 0, 30, 30, 0, 0, 0, 0]);
  const guess = predictGame({ total, away: 'AAA', home: 'BBB' });
  const forced = predictGame({ total, away: 'AAA', home: 'BBB', starters: { away: 2 } });
  assert.equal(forced.parts.goalie.away.confirmed, true);
  assert.equal(forced.parts.goalie.away.id, 2);
  assert.ok(forced.away < guess.away, 'the worse confirmed goalie lowers the away chance');
});
