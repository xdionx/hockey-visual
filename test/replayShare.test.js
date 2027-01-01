import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shareMeta, shareHtml } from '../src/replayShare.js';
import { parseReplayParams, replayTitleText } from '../public/game/replay.js';

const game = {
  away: { abbrev: 'EDM' }, home: { abbrev: 'SEA' }, gameType: 2,
  scoring: [{
    team: 'EDM', period: 'OT', time: '0:20', score: { away: 3, home: 2 }, replay: '2026020427/1078',
    scorer: { name: 'L. Draisaitl', goalsToDate: 25 },
    assists: [{ name: 'E. Bouchard', assistsToDate: 32 }, { name: 'C. McDavid', assistsToDate: 46 }],
  }],
};

test('share meta describes the goal for a link preview', () => {
  const m = shareMeta(game, '2026020427/1078');
  assert.equal(m.title, 'EDM 3 - 2 SEA — L. Draisaitl (25) assisted by E. Bouchard (32), C. McDavid (46)');
  assert.match(m.description, /^OT 0:20\./);
  assert.equal(shareMeta(game, '2026020427/999'), null);
  assert.equal(shareMeta(null, '2026020427/1078'), null);
});

test('share page carries preview tags, escapes text and redirects to the standalone page', () => {
  const html = shareHtml({ title: 'A "b" <c>', description: 'd & e' }, { target: 'https://x.test/replay.html?game=1&goal=2', image: 'https://x.test/i.png' });
  assert.match(html, /<meta property="og:title" content="A &quot;b&quot; &lt;c&gt;">/);
  assert.match(html, /<meta property="og:description" content="d &amp; e">/);
  assert.match(html, /<meta property="og:image" content="https:\/\/x\.test\/i\.png">/);
  assert.match(html, /http-equiv="refresh" content="0;url=https:\/\/x\.test\/replay\.html\?game=1&amp;goal=2"/);
  assert.match(html, /location\.replace\("https:\/\/x\.test\/replay\.html\?game=1&goal=2"\)/);
});

test('replay page parameters are validated', () => {
  assert.deepEqual(parseReplayParams('?game=2026020427&goal=1078'), { game: '2026020427', goal: '1078' });
  assert.equal(parseReplayParams('?game=abc&goal=1'), null);
  assert.equal(parseReplayParams('?game=2026020427'), null);
  assert.equal(parseReplayParams(''), null);
  assert.deepEqual(parseReplayParams('?game=2026020647&goal=2561936'), { game: '2026020647', goal: '2561936' }); // long event ids happen
  assert.equal(replayTitleText({ team: 'EDM', goals: 3, other: 'SEA', otherGoals: 2, scorer: 'L. Draisaitl (25)', assists: [] }), 'EDM 3 - 2 SEA — L. Draisaitl (25) (unassisted)');
});
