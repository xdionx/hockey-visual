import test from 'node:test';
import assert from 'node:assert/strict';
import { goalsFromGame, expandGoals, emptyFilters, matchGoal, suggest, filterEntries, nameEntries, goalClock, zoneOfGoal } from '../src/goalFinder.js';

const spot = (id, pos, last) => ({ playerId: id, positionCode: pos, firstName: { default: 'A' }, lastName: { default: last } });
const goal = (eventId, team, t, code, extra = {}) => ({ typeDescKey: 'goal', eventId, timeInPeriod: t, situationCode: code, homeTeamDefendingSide: 'left',
  periodDescriptor: { number: 3, periodType: 'REG' }, details: { eventOwnerTeamId: team, scoringPlayerId: 1, shotType: 'wrist', highlightClip: 99, xCoord: 80, yCoord: 2, ...extra } });
const pbp = {
  gameDate: '2026-10-10',
  homeTeam: { id: 10, abbrev: 'HOM', score: 2 }, awayTeam: { id: 20, abbrev: 'AWY', score: 1 },
  rosterSpots: [spot(1, 'C', 'Forward'), spot(2, 'G', 'Keeper')],
  plays: [
    goal(1, 20, '01:00', '1541', { xCoord: -80, goalieInNetId: 2 }), // away, on a power play
    goal(2, 10, '10:00', '1551', { goalieInNetId: 2 }),
    goal(3, 10, '19:59', '0651', { scoringPlayerId: 2, xCoord: -70, shotType: 'cradle' }), // goalie, into an empty net from his own end
  ],
};
const landing = { summary: { scoring: [{ goals: [{ eventId: 1, strength: 'pp' }, { eventId: 3, goalModifier: 'empty-net' }] }] } };
const build = () => {
  const { info, rows } = goalsFromGame(pbp, landing);
  return expandGoals({ games: { 2026020001: [...info, rows] } });
};

test('goals carry strength, situation tags and a zone from the attacking side', () => {
  const [pp, ev, gg] = build();
  assert.deepEqual([pp.t, pp.st, pp.z, pp.f], ['AWY', '5v4', 'net-front', ['PPG']]);
  assert.deepEqual([ev.t, ev.st, ev.f], ['HOM', '5v5', []]);
  assert.deepEqual([gg.z, gg.f], ['outside', ['EN', 'GW', 'GG']]); // away's net is empty, so the home side scored into it
});

test('clock is time left by default, and overtime is 5 minutes only in the regular season', () => {
  assert.deepEqual(goalClock(build()[2]), [0, 1]);
  assert.deepEqual(goalClock(build()[2], false), [19, 59]);
  assert.deepEqual(goalClock({ n: 4, gt: 'R', sec: 60 }), [4, 0]);
  assert.deepEqual(goalClock({ n: 4, gt: 'P', sec: 60 }), [19, 0]);
});

test('picks inside a group are OR, groups are AND', () => {
  const goals = build();
  const F = { ...emptyFilters(20262027), y: ['wrist', 'cradle'] };
  assert.equal(goals.filter((g) => matchGoal(g, F)).length, 3);
  assert.equal(goals.filter((g) => matchGoal(g, { ...F, st: ['5v4', '5v5'] })).length, 2);
  assert.equal(goals.filter((g) => matchGoal(g, { ...F, z: ['net-front', 'outside'] })).length, 3);
  assert.equal(goals.filter((g) => matchGoal(g, { ...F, z: ['outside'] })).length, 1);
});

test('the search box only suggests: a zone phrase never turns into a player', () => {
  const names = nameEntries([{ s: 1, a: [], k: 2, o: 'AWY' }], { 1: 'Shea Theodore', 2: 'Igor Shesterkin' }, { AWY: 'Away Team' });
  const all = [...filterEntries(), ...names];
  const top = (q) => { const r = suggest(q, all); return [r.hits[0]?.label, r.hits[0]?.not, r.rest]; };
  const both = nameEntries([{ s: 1, a: [], k: 0, o: 'X' }, { s: 3, a: [1], k: 0, o: 'X' }, { s: 3, a: [1], k: 0, o: 'X' }], { 1: 'Shea Theodore', 3: 'Al Other' }, {});
  assert.deepEqual(suggest('theo', both).hits.map((h) => h.roles.map((r) => r.kind)), [['Scorer', 'Assist']]); // one row per player
  assert.ok(matchGoal({ s: 1, a: [2], f: [] }, { ...emptyFilters(), pt: 2 }));
  assert.ok(!matchGoal({ s: 1, a: [2], f: [] }, { ...emptyFilters(), pt: 3 }));
  assert.deepEqual(top('behind'), ['Behind the net', false, '']);
  assert.deepEqual(top('behind the'), ['Behind the net', false, '']);
  assert.deepEqual(top('shea pow'), ['Power play', false, 'shea']);
  assert.deepEqual(top('not empty'), ['Empty net', true, '']);
  assert.deepEqual(suggest('19:59', all).hits[0].value, ['19', '59']);
  assert.deepEqual(suggest('zzzz', all).hits, []);
  assert.equal(zoneOfGoal(95, 0), 'behind-net');
});

test('a pick turned into NOT excludes, from buttons, players or typed words', () => {
  const goals = build();
  const F = { ...emptyFilters(20262027), z: ['outside'], f: ['EN'], not: ['f:EN'] };
  assert.equal(goals.filter((g) => matchGoal(g, F)).length, 0);
  assert.equal(goals.filter((g) => matchGoal(g, { ...F, z: [] })).length, 2);
  assert.equal(goals.filter((g) => matchGoal(g, { ...emptyFilters(20262027), s: 1, not: ['s:1'] })).length, 1);
});
