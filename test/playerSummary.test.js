import test from 'node:test';
import assert from 'node:assert/strict';
import { skaterCard } from '../src/skaterCard.js';
import { skaterSummary, goalieSummary } from '../src/playerSummary.js';

const row = (i, p, over = {}) => ({ n: `Player ${i}`, t: i % 2 ? 'AAA' : 'BBB', p, gp: 20, sat: 40 + i, sog: 20 + i, xg: 2 + i / 10, xgg: 2, g: i % 5, a1: i % 4, a2: 0, mom: i - 10, mp: i, mn: 0, tg: 20, ab: 5, bl: 5,
  ocf: 300, oca: 300 - i * 5, oto: 20000, oga: 5, ogf: 5, pen: 2, pd: 3, pim: 4, gv: 10, tk: 5, fw: 100, fl: 100, toi: 20000, rn: 10, rt: 60, ...over });
function league() {
  const players = {};
  for (let i = 1; i <= 24; i++) players[i] = row(i, i % 3 === 0 ? 'D' : i % 3 === 1 ? 'C' : 'L');
  return { season: 20262027, gameType: 2, players, g: [], v: 9 };
}

test('skater summary has text, strengths and watch lists', () => {
  const total = league();
  const sm = skaterSummary(skaterCard(total, 22));
  assert.ok(sm.lead.includes('Player 22'));
  assert.ok(sm.lead.length > 20 && sm.body.length >= 0);
  assert.ok(['good', 'bad', 'mid'].includes(sm.tone));
});

test('defensemen never get faceoff wording and have offense credited against defensemen', () => {
  const total = league();
  for (const id of [3, 6, 9, 12, 15, 18, 21, 24]) {
    const c = skaterCard(total, id);
    const sm = skaterSummary(c);
    const text = [sm.lead, sm.body, sm.trend, ...sm.up.map((x) => x.text), ...sm.down.map((x) => x.text)].join(' ');
    assert.doesNotMatch(text, /faceoff/i, `D ${id}`);
    assert.doesNotMatch(text, /giveaway|lost draws|hits?\b|SH%/i, `D ${id}`);
  }
  const top = skaterSummary(skaterCard(total, 24)); // best defenseman in the file: offense is credited
  assert.match(top.body, /creates offense for a defenseman/);
  assert.match(top.lead, /Defending/);
});

test('only centers can mention faceoffs', () => {
  const total = league();
  total.players[22] = row(22, 'L', { fw: 400, fl: 10 }); // winger with a perfect faceoff record
  const sm = skaterSummary(skaterCard(total, 22));
  assert.doesNotMatch([sm.lead, sm.body, ...sm.up.map((x) => x.text)].join(' '), /faceoff/i);
});

test('goalie summary reads the numbers and uses NHL labels', () => {
  const rank = { rank: 63, of: 63, tied: false };
  const sm = goalieSummary({ name: 'Kevin Lankinen', team: 'VAN', n: 8, gsax: -8.6, rank, sv: 0.812, expSv: 0.848, inSv: 0.711, outSv: 0.904, inAvg: 0.821, outAvg: 0.949, qs: 1, soft: 7, pts: [], last: false, l10: null });
  assert.equal(sm.tone, 'bad');
  assert.match(sm.lead, /63rd NHL of 63 goalies/);
  assert.match(sm.body, /inside the home plate/);
  assert.match(sm.body, /NHL AVG/);
  assert.match(sm.body, /Only 8 starts/);
  const good = goalieSummary({ name: 'A B', n: 20, gsax: 12, rank: { rank: 1, of: 60, tied: true }, sv: 0.92, expSv: 0.9, pts: [{ key: 'gsax', label: 'Saves vs exp', value: 0.4, pct: 99, rank: { rank: 1, of: 60, tied: true } }], fmt: {}, l10: { n: 10, gsax: 1 } });
  assert.equal(good.tone, 'good');
  assert.match(good.lead, /T1st NHL/);
  assert.equal(good.up.length, 1);
  assert.match(good.trend, /Worse than the season, still good/);
});

import { goalieLine, normalizePlayer, rookieStatus } from '../src/player.js';
test('goalieLine: NHL goalie line with saves, no OTL in playoffs', () => {
  const n = { gp: 30, gamesStarted: 28, wins: 15, losses: 10, otLosses: 3, gaa: 2.7, savePct: 0.912, shutouts: 2, shotsAgainst: 800, goalsAgainst: 70, toiPerGame: 3500 };
  const l = Object.fromEntries(goalieLine(n));
  assert.equal(l.GS, 28); assert.equal(l.SV, 730); assert.equal(l.OTL, 3); assert.equal(l.SA, 800);
  assert.ok(!goalieLine(n, true).some(([k]) => k === 'OTL'));
  assert.equal(goalieLine(null), null);
});
test('normalizePlayer keeps goalie gamesStarted', () => {
  const p = normalizePlayer({ position: 'G', featuredStats: { season: 20262027 }, seasonTotals: [{ season: 20262027, gameTypeId: 2, leagueAbbrev: 'NHL', gamesPlayed: 10, gamesStarted: 9, teamName: { default: 'X' } }] });
  assert.equal(p.now.gamesStarted, 9); assert.equal(p.nhl[0].gamesStarted, 9);
});

test('rookieStatus follows the Calder rules', () => {
  const S = 20262027;
  assert.equal(rookieStatus('2007-06-01', [{ season: S, gp: 30 }], S).eligible, true);
  assert.equal(rookieStatus('2007-06-01', [{ season: 20252026, gp: 25 }, { season: S, gp: 30 }], S).eligible, true, '25 games is still a rookie');
  assert.equal(rookieStatus('2005-06-01', [{ season: 20252026, gp: 26 }, { season: S, gp: 30 }], S).eligible, false);
  assert.equal(rookieStatus('2005-06-01', [{ season: 20242025, gp: 8 }, { season: 20252026, gp: 7 }, { season: S, gp: 30 }], S).eligible, false);
  assert.equal(rookieStatus('2000-06-01', [{ season: S, gp: 30 }], S).eligible, false, '26 on Sept 15');
  assert.equal(rookieStatus('2000-09-16', [{ season: S, gp: 30 }], S).eligible, true, 'turns 26 after Sept 15');
  assert.equal(rookieStatus(null, [], S), null);
});
