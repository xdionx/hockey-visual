import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GROUPS, resolve, hrefFor, firstOf } from '../src/statsNav.js';

test('old links land on the right sub-page', () => {
  assert.equal(resolve('').item.id, 'players');
  assert.equal(resolve('?view=compare').item.id, 'everyone');
  assert.equal(resolve('?view=players').item.id, 'pick');
  assert.equal(resolve('?view=teams').item.id, 'by-team');
  assert.equal(resolve('?view=league').group.id, 'weak');
  assert.equal(resolve('?view=defense').group.id, 'leaders');
  assert.equal(resolve('?view=rookies').item.id, 'rookies');
  assert.equal(resolve('?sec=market').group.id, 'model');
  assert.equal(resolve('?sec=nonsense').item.id, 'players');
});

test('every sub-page has a link that resolves back to itself', () => {
  for (const g of GROUPS) for (const item of g.items) {
    const href = hrefFor(item, 20262027);
    assert.equal(resolve(new URL(href, 'http://x/').searchParams).item.id, item.id, href);
    assert.match(href, /season=20262027/);
  }
  assert.equal(hrefFor(firstOf(GROUPS[0])), 'stats.html');
});
