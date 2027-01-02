import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeGameDetail } from '../src/gameDetail.js';
import { numWord, ord, goalsWords, seeded, pickOne, poss, previewStory } from '../src/gameStory.js';
import * as words from '../src/gameStory.js';
import { recapStory, initRecap } from '../public/game/d6-recap.js';
import { withFinishRate } from '../public/game/core.js';

test('words and ordinals', () => {
  assert.equal(numWord(5), 'five');
  assert.equal(numWord(12), '12');
  assert.deepEqual([1, 2, 3, 4, 11, 12, 21, 22, 32].map(ord), ['1st', '2nd', '3rd', '4th', '11th', '12th', '21st', '22nd', '32nd']);
  assert.equal(poss('Red Wings'), 'Red Wings’');
  assert.equal(poss('the Wild'), 'the Wild’s');
});

test('goals in plain words', () => {
  assert.equal(goalsWords(0.74), 'about three-quarters of a goal');
  assert.equal(goalsWords(-0.5), 'about half a goal');
  assert.equal(goalsWords(1.6), 'about 1.6 goals');
  assert.equal(goalsWords(11.2), 'about 11 goals');
});

test('phrasing is stable for a game and varies across games', () => {
  assert.equal(seeded('2026020510', 'a'), seeded('2026020510', 'a'));
  const opts = ['a', 'b', 'c', 'd'];
  assert.equal(pickOne('1', 'x', opts), pickOne('1', 'x', opts));
  const seen = new Set(Array.from({ length: 40 }, (_, i) => pickOne(String(i), 'x', opts)));
  assert.ok(seen.size > 1);
});

initRecap(words);

// A pregame game: Detroit on a five-game skid with good underlying numbers, a goalie gap, a PK mismatch.
const rank = (v, r) => ({ v, rank: r });
const pre = (over = {}) => ({
  id: 2026020510,
  status: { state: 'pre' },
  away: { abbrev: 'NYR', commonName: 'Rangers' },
  home: { abbrev: 'DET', commonName: 'Red Wings' },
  seasonSeries: { away: 1, home: 0 },
  preview: {
    away: { record: '15-14-2', pp: 0.227, ppRank: 15, pk: 0.838, pkRank: 4, gf: 2.81, gfRank: 24, last10: '3-6-1', streak: 'L2', results: [] },
    home: { record: '10-17-3', pp: 0.208, ppRank: 21, pk: 0.714, pkRank: 28, gf: 2.4, gfRank: 32, last10: '3-7-0', streak: 'L5', results: [] },
  },
  pregame: {
    pick: { away: 0.46, home: 0.54, parts: { b2b: { away: false, home: false } } },
    teams: {
      of: 32,
      away: { m: { satShare: rank(0.479, 27), xgaPg: rank(3.02, 17), satAgPg: rank(58.7, 25), finish: rank(-0.49, 30), xgPg: rank(3.04, 12), saveAbove: rank(0.15, 13) }, starter: { id: 1, name: 'Joonas Korpisalo', gs: 8, gsax: -1.4, rank: 34, of: 65 }, goalies: [{ id: 1, name: 'Joonas Korpisalo', gs: 8, gsax: -1.4, rank: 34, of: 65 }], skaters: [{ id: 9, name: 'Pavel Dorofeyev', momPg: 7.8, gax: -2.3 }] },
      home: { m: { satShare: rank(0.513, 10), xgaPg: rank(2.66, 4), satAgPg: rank(54.9, 7), finish: rank(-0.74, 32), xgPg: rank(3.01, 13), saveAbove: rank(-0.27, 27) }, starter: { id: 2, name: 'John Gibson', gs: 17, gsax: -10.7, rank: 62, of: 65 }, goalies: [{ id: 2, name: 'John Gibson', gs: 17, gsax: -10.7, rank: 62, of: 65 }, { id: 3, name: 'Daniil Tarasov', gs: 12, gsax: 8.3, rank: 9, of: 65 }], skaters: [{ id: 8, name: 'Alex DeBrincat', momPg: 8.2, gax: -0.8 }, { id: 7, name: 'Lucas Raymond', momPg: 7.5, gax: 3.5 }] },
    },
    lineup: null,
  },
  ...over,
});

test('preview picks storylines from the numbers and traces every card', () => {
  const s = previewStory(pre());
  assert.match(s.headline, /Red Wings .* five-game (skid|losing streak)/);
  const kinds = s.cards.map((c) => c.kind);
  for (const k of ['form', 'process', 'goalies', 'special', 'pick']) assert.ok(kinds.includes(k), k);
  assert.equal(kinds.at(-1), 'pick');
  for (const c of s.cards) { assert.ok(c.trace, c.kind); assert.ok(c.text.length > 5, c.kind); }
  const text = s.paragraphs.join(' ');
  assert.match(text, /lost five in a row|dropped five straight|five-game losing streak/);
  assert.match(text, /10th in the league in share of shot attempts/);
  assert.match(text, /about 11 more goals than an average goalie/);
  assert.match(text, /Backup Daniil Tarasov/);
  assert.match(text, /4th-best penalty kill/);
  assert.match(text, /slight favorite at 54%/);
  assert.match(text, /The Rangers won the first meeting/);
});

test('preview uses plain words, no stat shorthand or faceoffs', () => {
  const s = previewStory(pre());
  const all = `${s.paragraphs.join(' ')} ${s.cards.map((c) => c.text).join(' ')}`;
  assert.doesNotMatch(all, /GSAx|SH%|faceoff|giveaway|takeaway|undefined|NaN/i);
});

test('the same game always reads the same', () => {
  assert.deepEqual(previewStory(pre()), previewStory(pre()));
});

test('a quiet game still gets a thin preview', () => {
  const g = pre({ preview: { away: { record: '15-15-0', pp: 0.2, ppRank: 16, pk: 0.8, pkRank: 16, gf: 3, gfRank: 16, last10: '5-5-0', streak: 'W1' }, home: { record: '15-15-0', pp: 0.2, ppRank: 16, pk: 0.8, pkRank: 16, gf: 3, gfRank: 16, last10: '5-5-0', streak: 'L1' } } });
  g.pregame.teams.away.m = { satShare: rank(0.5, 16), xgaPg: rank(3, 16), satAgPg: rank(55, 16), finish: rank(0, 16) };
  g.pregame.teams.home.m = { satShare: rank(0.5, 16), xgaPg: rank(3, 16), satAgPg: rank(55, 16), finish: rank(0, 16) };
  g.pregame.teams.away.starter = { id: 1, name: 'A', gs: 8, gsax: 0, rank: 30, of: 65 };
  g.pregame.teams.home.starter = { id: 2, name: 'B', gs: 8, gsax: 1, rank: 28, of: 65 };
  g.pregame.teams.away.goalies = [g.pregame.teams.away.starter];
  g.pregame.teams.home.goalies = [g.pregame.teams.home.starter];
  g.pregame.teams.away.skaters = []; g.pregame.teams.home.skaters = [];
  const s = previewStory(g);
  assert.ok(s);
  assert.deepEqual(s.cards.map((c) => c.kind).filter((k) => k !== 'pick').sort(), ['basics', 'record']);
  assert.match(s.paragraphs[0], /The Rangers visit the Red Wings/);
  assert.match(s.paragraphs.join(' '), /15-15-0/);
  assert.equal(s.headline, 'Rangers at Red Wings: what to watch');
});

test('a game with no season data at all still gets a preview', () => {
  const s = previewStory({ id: 2026020599, status: { state: 'pre' }, away: { abbrev: 'CGY', commonName: 'Flames' }, home: { abbrev: 'PHI', commonName: 'Flyers' }, venue: 'Xfinity Mobile Arena', startTimeUTC: '2026-12-12T00:00:00Z' });
  assert.ok(s);
  assert.match(s.paragraphs[0], /The Flames visit the Flyers at .* at Xfinity Mobile Arena\./);
  assert.ok(s.cards.every((c) => c.trace && c.text));
});

test('a story that throws falls back to nothing instead of breaking the page', () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(previewStory({}), null);
    assert.equal(previewStory({ status: { state: 'pre' }, away: {}, home: {}, pregame: { teams: { away: { m: null, starter: { gsax: 'x' } }, home: {} } } }), null);
    assert.equal(recapStory({ status: { state: 'final' }, scoring: [{}], linescore: { totals: { away: 1, home: 0 } }, away: { abbrev: 'A' } }), null);
  } finally { console.warn = warn; }
});

test('sparse finished games do not throw', () => {
  const g = finished();
  for (const drop of ['shots', 'teamStats', 'momentum', 'penalties', 'pregame', 'threeStars']) {
    const copy = { ...g }; delete copy[drop];
    assert.doesNotThrow(() => recapStory(copy), drop);
  }
});

test('a posted notable scratch becomes lineup news', () => {
  const g = pre();
  g.pregame.lineup = { away: { out: [{ name: 'Artemi Panarin', rank: 1, pos: 'L' }] }, home: { out: [] } };
  const s = previewStory(g);
  assert.ok(s.cards.some((c) => c.kind === 'lineup'));
  assert.match(s.paragraphs.join(' '), /Artemi Panarin \(Rangers, #1 forward\)/);
});

// A finished game: WPG 5 at CHI 4, decided in a shootout.
const load = (k) => JSON.parse(readFileSync(new URL(`./fixtures/game-2026020312/${k}.json`, import.meta.url)));
const finished = () => withFinishRate(normalizeGameDetail({ box: load('box'), landing: load('landing'), rightRail: load('rightRail'), pbp: load('pbp') }), 1);

test('recap tells a finished game and traces every card', () => {
  const r = recapStory(finished());
  assert.ok(r);
  assert.ok(r.paragraphs.length >= 1);
  assert.ok(r.cards.length >= 2 && r.cards.length <= 6);
  for (const c of r.cards) { assert.ok(c.trace, c.kind); assert.ok(c.chips.length > 0, c.kind); }
  const all = `${r.paragraphs.join(' ')} ${r.cards.map((c) => c.text).join(' ')}`;
  assert.doesNotMatch(all, /faceoff|giveaway|takeaway|undefined|NaN|\[object/i);
  assert.equal(r.cards[0].kind, 'star');
});

test('recap needs a finished game', () => {
  const g = finished();
  assert.equal(recapStory({ ...g, status: { ...g.status, state: 'live' } }), null);
  assert.equal(recapStory({ status: { state: 'pre' } }), null);
});

test('an upset against our own pick gets a card', () => {
  const g = finished();
  const winner = g.away.score > g.home.score ? 'away' : 'home';
  const loser = winner === 'away' ? 'home' : 'away';
  g.pregame = { pick: { [winner]: 0.35, [loser]: 0.65, parts: { goalie: {} } } };
  const r = recapStory(g);
  const up = r.cards.find((c) => c.kind === 'upset');
  assert.ok(up);
  assert.match(up.text, /65% before the game/);
});

test('preview says how each team has been going and gives keys to win', () => {
  const g = pre();
  const recent = { games: 10, w: 3, l: 6, otl: 1, gf: 22, ga: 37, satShare: 0.5, last: { opp: 'TOR', home: true, f: 2, a: 5, result: 'L', end: 'REG' } };
  g.pregame.teams.away.recent = recent;
  g.pregame.teams.home.recent = recent;
  const s = previewStory(g);
  const text = s.paragraphs.join(' ');
  assert.match(text, /5-2.*Toronto Maple Leafs/);
  assert.doesNotMatch(`${text} ${s.keys.flatMap((k) => k.items).join(' ')}`, /[{}|]/);
  assert.equal(s.keys.length, 2);
  for (const k of s.keys) { assert.ok(k.items.length >= 1 && k.items.length <= 3, k.title); assert.doesNotMatch(k.items.join(' '), /undefined|NaN|faceoff/); }
  assert.notDeepEqual(s.keys[0].items, s.keys[1].items);
});
