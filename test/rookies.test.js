import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHistory, rookieCandidates, rookieIds, confidence, distance, matchLabel, closest, outlook, features, buildRookies } from '../src/rookies.js';

const row = (o = {}) => ({ n: 'X', t: 'AAA', p: 'C', gp: 40, g: 10, a1: 8, a2: 4, sog: 90, sat: 130, xg: 9, pd: 5, pen: 5, mom: 200, mp: 220, mn: -20, ...o });
const S1 = 20252026, S2 = 20262027;

test('confidence follows games played', () => {
  assert.equal(confidence(5).key, 'none');
  assert.equal(confidence(20).key, 'early');
  assert.equal(confidence(40).key, 'fair');
  assert.equal(confidence(62).key, 'solid');
});

test('rookie rules: games and age', () => {
  const hist = buildHistory({
    [S1]: { a: row({ gp: 30 }), b: row({ gp: 20 }), c: row({ gp: 4 }) },
    [S2]: { a: row({ gp: 20 }), b: row({ gp: 20 }), c: row({ gp: 20 }), d: row({ gp: 20 }), e: row({ gp: 20 }) },
  });
  // a played 30 games last year: not a rookie. b (20 + 20) and c (4 + 20) still are. d and e have no earlier games.
  assert.deepEqual(rookieCandidates(hist, S2).map((r) => r.id).sort(), ['b', 'c', 'd', 'e']);
  const bio = { b: { b: '2005-05-05' }, c: { b: '2005-05-05' }, d: { b: '2000-01-01' }, e: { b: '2000-09-16' } };
  // d is 26 on Sept 15 2026; e turns 26 the day after
  assert.deepEqual(rookieIds(hist, bio, S2).map((r) => r.id).sort(), ['b', 'c', 'e']);
});

test('distance is 0 for the same season and labels follow it', () => {
  const a = { age: 20, f: { rtg: 0.5, mom: 0.1, sat: 0.2, gpg: 0.3, apg: 0.4 } };
  assert.equal(distance(a, a), 0);
  assert.equal(matchLabel(0.5), 'Close match');
  assert.equal(matchLabel(1.5), 'Loose match');
  assert.equal(matchLabel(2.5), 'No true twin');
  assert.ok(distance(a, { ...a, age: 22 }) > distance(a, { ...a, age: 21 }));
});

test('closest picks the nearest earlier rookies with a known career, ignoring draft slot', () => {
  const f = (rtg) => ({ rtg, mom: 0, sat: 0, gpg: 0.3, apg: 0.3 });
  const cand = (id, rtg, extra = {}) => ({ id, name: id, pos: 'C', age: 20, f: f(rtg), pick: 200, label: 'Average A', peak: 0.5, peakAge: 24, seasons: 5, ...extra });
  const classes = {
    20212022: [cand('near', 0.5, { pick: 1 }), cand('far', 2), cand('young', 0.5, { seasons: 1 }), cand('nolabel', 0.5, { label: null }), cand('d', 0.5, { pos: 'D' })],
    20262027: [cand('future', 0.5)],
  };
  const me = { id: 'me', pos: 'L', age: 20, f: f(0.5) };
  const out = closest(me, classes, S2, 3);
  assert.deepEqual(out.map((c) => c.id), ['near', 'far']);
  assert.equal(out[0].d, 0);
});

test('outlook is half his own rating and half his matches', () => {
  assert.equal(outlook(1, [{ peak: 0 }, { peak: 2 }]), 1);
  assert.equal(outlook(2, [{ peak: 0 }]), 1);
  assert.equal(outlook(1, []), null);
});

test('features compare with NHL AVG', () => {
  const f = features(row(), S2);
  assert.ok(Number.isFinite(f.rtg) && Number.isFinite(f.mom) && Number.isFinite(f.sat));
  assert.ok(Math.abs(f.gpg - 0.25) < 1e-9);
  assert.ok(Math.abs(f.apg - 0.3) < 1e-9);
});

test('buildRookies keeps a log of each time the closest match changes', () => {
  const edges = Array.from({ length: 12 }, (_, i) => 6 + i * 0.3);
  const aging = { ages: [18, 40], strips: { F: Array.from({ length: 23 }, () => edges), D: Array.from({ length: 23 }, () => edges), G: [] }, tiers: {}, adj: {}, glg: {} };
  const bio = { r1: { b: '2006-03-03', c: 'CAN', d: [2024, 1, 3, 'AAA'] } };
  const hist = buildHistory({ [S2]: { r1: row({ gp: 20 }) } });
  const cand = (id, rtg) => ({ id, name: id, pos: 'C', age: 19, f: { rtg, mom: 0, sat: 0, gpg: 0.25, apg: 0.3 }, pick: 5, label: 'Average A', peak: 0.4, peakAge: 24, seasons: 5 });
  const classes = { 20222023: [cand('first', 0), cand('second', 1.5)] };
  const a = buildRookies({ season: S2, hist, bio, aging, classes });
  assert.equal(a.skaters.length, 1);
  assert.equal(a.skaters[0].draft.overall, 3);
  assert.equal(a.skaters[0].conf, 'early');
  assert.deepEqual(a.log.r1, [[20, a.skaters[0].comps[0].name]]);
  // more games, a different closest match: the log gains an entry
  const hist2 = buildHistory({ [S2]: { r1: row({ gp: 40, g: 24, a1: 20, a2: 10, sat: 260, mom: 420 }) } });
  const b = buildRookies({ season: S2, hist: hist2, bio, aging, classes, prev: { log: { r1: [[20, 'first']] } } });
  const names = b.log.r1.map((x) => x[1]);
  assert.equal(names[0], 'first');
  if (b.skaters[0].comps[0].name !== 'first') assert.equal(b.log.r1.at(-1)[0], 40);
  assert.ok(b.skaters[0].proj, 'tier read for a rookie with 10+ games');
  assert.ok(b.skaters[0].proj.potential, 'provisional reads are Potential');
});

test('goalie matches use age, GSAx, workload and starts, never draft slot', async () => {
  const { goalieDistance, goalieClosest } = await import('../src/rookies.js');
  const me = { id: 'g0', age: 22, f: { gsax100: 1, spg: 28, starts: 1 } };
  const mk = (id, over, pick) => ({ id, name: id, age: 22, f: { gsax100: 1, spg: 28, starts: 1, svPct: 0.91, ...over }, pick, label: 'Average A', peak: 1, peakAge: 25, seasons: 3 });
  const cl = { 20150016: [mk('near', {}, 200), mk('far', { gsax100: 3.5 }, 1)] };
  assert.equal(goalieDistance(me, cl[20150016][0]), 0);
  const out = goalieClosest(me, cl, 20250026);
  assert.equal(out[0].id, 'near');
});

test('nhlSeasons: NHL games played fill seasons our files miss (a 4-season goalie is no rookie)', async () => {
  const { nhlSeasons, rookieIds } = await import('../src/rookies.js');
  const row = { p: 'G', gp: 15 };
  const hist = { 1: [{ season: 20212022, gp: 25, row }, { season: 20242025, gp: 5, row }, { season: 20262027, gp: 15, row }] };
  const bio = { 1: { b: '2000-12-22' } };
  assert.equal(rookieIds(hist, bio, 20262027).length, 1);
  bio[1].n = { 20212022: 25, 20232024: 21, 20242025: 6 };
  assert.equal(nhlSeasons(hist[1], bio[1].n).find((x) => x.season === 20242025).gp, 6);
  assert.equal(rookieIds(hist, bio, 20262027).length, 0);
});
