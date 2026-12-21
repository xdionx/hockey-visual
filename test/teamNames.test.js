import test from 'node:test';
import assert from 'node:assert/strict';
import { matchTeams, TEAMS } from '../src/teamNames.js';

test('has all 32 current teams, each with a tricode and a full name', () => {
  assert.equal(TEAMS.length, 32);
  for (const [a, name] of TEAMS) { assert.match(a, /^[A-Z]{3}$/); assert.ok(name.length > 3); }
});

test('matches by tricode, by name, and by accent-insensitive partial word', () => {
  assert.deepEqual(matchTeams('EDM').map((t) => t.a), ['EDM']);
  assert.deepEqual(matchTeams('oilers').map((t) => t.a), ['EDM']);
  assert.deepEqual(matchTeams('montreal').map((t) => t.a), ['MTL']);
  assert.deepEqual(matchTeams('st louis').map((t) => t.a), ['STL']);
});

test('no match returns an empty list, and results are capped at limit', () => {
  assert.deepEqual(matchTeams('zzz'), []);
  assert.ok(matchTeams('a', 3).length <= 3);
});
