import test from 'node:test';
import assert from 'node:assert/strict';
import { betaLink } from '../src/betaLink.js';

const BASE = 'https://xdionx.github.io/hockey-visual/';
const go = (from) => {
  const u = new URL(from, BASE);
  const l = betaLink(u);
  return [l.label, new URL(l.href, u).href.slice(BASE.length)];
};

test('production links to the same page on the test site', () => {
  assert.deepEqual(go(''), ['Beta', 'test/']);
  assert.deepEqual(go('index.html'), ['Beta', 'test/']);
  assert.deepEqual(go('game.html?id=2026020351#story'), ['Beta', 'test/game.html?id=2026020351#story']);
});

test('the test site links back to the same page on production', () => {
  assert.deepEqual(go('test/'), ['Exit Beta', '']);
  assert.deepEqual(go('test/stats.html?view=rookies'), ['Exit Beta', 'stats.html?view=rookies']);
});
