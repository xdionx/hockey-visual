import test from 'node:test';
import assert from 'node:assert/strict';
import { skaterRatings, spreadTable, formTag, quietNights, formFile } from '../src/form.js';

const game = (id, gameDate, away, home = []) => ({
  id, gameDate, away: { abbrev: 'AAA' }, home: { abbrev: 'BBB' },
  players: { away: { forwards: away, defense: [] }, home: { forwards: [], defense: home } },
});
const p = (id, rating, extra = {}) => ({ id, rating, fullName: `P${id}`, ...extra });

test('skaterRatings skips unrated and scratched players', () => {
  const rows = skaterRatings(game(1, '2026-10-07', [p(1, 7), p(2, null), p(3, 6, { played: false })], [p(4, 8)]));
  assert.deepEqual(rows.map((r) => [r.id, r.team]), [[1, 'AAA'], [4, 'BBB']]);
});

test('spreadTable ranks swing and needs 25 games', () => {
  const alt = (d, n = 30) => Array.from({ length: n }, (_, i) => 7 + (i % 2 ? d : -d));
  const t = spreadTable(new Map([...Array.from({ length: 10 }, (_, k) => [k + 1, alt((k + 1) * 0.2)]), [11, alt(1, 24)]]));
  assert.equal(t[11], undefined);
  assert.equal(t[1].pct, 0);
  assert.equal(t[10].pct, 1);
});

test('formTag needs the same end in both seasons', () => {
  assert.equal(formTag({ pct: 0.1 }, { pct: 0.05 }), 'steady');
  assert.equal(formTag({ pct: 0.9 }, { pct: 0.99 }), 'streaky');
  assert.equal(formTag({ pct: 0.9 }, { pct: 0.5 }), null);
  assert.equal(formTag({ pct: 0.9 }, undefined), null);
});

test('quietNights ranks on earlier nights only', () => {
  const stars = Array.from({ length: 30 }, (_, i) => p(i + 1, 9 - i * 0.01));
  const games = Array.from({ length: 10 }, (_, i) => game(i, `2026-10-${String(i + 1).padStart(2, '0')}`, [...stars, p(99, 6)]));
  games.push(game(20, '2026-10-20', [p(1, 4.5), p(2, 6), p(99, 3)]));
  const out = quietNights(games);
  assert.deepEqual(Object.keys(out), ['2026-10-20']);
  assert.equal(out['2026-10-20'].length, 1);
  assert.deepEqual({ ...out['2026-10-20'][0], avg: 9 }, { id: 1, name: 'P1', team: 'AAA', gameId: 20, rating: 4.5, rank: 1, avg: 9, games: 11, under: 1 });
});

test('formFile tags from last season', () => {
  const swing = (id, i) => p(id, 7 + (i % 2 ? 1 : -1) * id * 0.2);
  const games = Array.from({ length: 26 }, (_, i) => game(i, '2026-10-07', Array.from({ length: 10 }, (_, k) => swing(k + 1, i))));
  const first = formFile(20262027, games);
  assert.equal(first.spread[1].tag, undefined);
  const next = formFile(20262027, games, first);
  assert.equal(next.spread[1].tag, 'steady');
  assert.equal(next.spread[10].tag, 'streaky');
  assert.equal(next.spread[5].tag, undefined);
});
