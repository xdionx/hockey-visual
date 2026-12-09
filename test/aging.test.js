import test from 'node:test';
import assert from 'node:assert/strict';
import { seasonAge, leagueAvg, relative, today, agingSeasons, fitTier, projectX, agingCard, curveAt, lineAt, seasonRating, peakAge, CURVES, TIERS } from '../src/aging.js';

test('season age is the age on Feb 1', () => {
  assert.equal(seasonAge('1987-08-07', 20252026), 38);
  assert.equal(seasonAge('1997-02-01', 20252026), 29);
  assert.equal(seasonAge('1997-02-02', 20252026), 28);
  assert.equal(seasonAge(null, 20252026), null);
});

test('NHL AVG falls back to the latest season; values convert to today and back', () => {
  assert.equal(leagueAvg('mom', 20262027, 'C'), leagueAvg('mom', 20252026, 'L'));
  assert.ok(leagueAvg('mom', 20252026, 'D') < leagueAvg('mom', 20252026, 'C'));
  const x = relative('sat', 4, 20152016, 'C');
  assert.ok(Math.abs(today('sat', x, 'C') - 4 * leagueAvg('sat', 20252026, 'C') / leagueAvg('sat', 20152016, 'C')) < 1e-9);
  assert.ok(Math.abs(relative('rtg', 7.5, 20252026, 'D') - (7.5 - leagueAvg('rtg', 20252026, 'D'))) < 1e-9);
});

test('curves: 3 stats, 4 ordered tiers; superstars hold their peak longest', () => {
  for (const m of ['mom', 'sat', 'rtg']) for (const g of ['F', 'D']) {
    assert.equal(CURVES[m][g].length, TIERS.length);
    for (let a = 22; a <= 32; a++) for (let t = 1; t < 4; t++) assert.ok(curveAt(m, g, t, a) > curveAt(m, g, t - 1, a), `${m} ${g} ${a} ${t}`);
  }
  const keep = (t) => lineAt('mom', 'C', t, 33) / lineAt('mom', 'C', t, peakAge('mom', 'C', t));
  assert.ok(keep(3) > keep(1));
});

test('season rating rebuilt from totals: an empty night is near 6, a big season well above', () => {
  assert.equal(seasonRating(null), null);
  const quiet = seasonRating({ p: 'C', gp: 10, g: 0, a1: 0, a2: 0, sog: 0, mom: 0 });
  assert.ok(Math.abs(quiet - 6) < 0.01);
  const star = seasonRating({ p: 'C', gp: 80, g: 50, a1: 40, a2: 20, sog: 300, mom: 400, ocf: 1500, oca: 1100, ogf: 120, oga: 70 });
  assert.ok(star > 8);
  assert.ok(seasonRating({ p: 'D', gp: 10, mom: 0 }) > quiet, 'defensemen get the position credit');
});

const rowsOn = (metric, tier, ages, pos = 'C') => ages.map((age, i) => {
  const season = Number(`${2010 + i}${2011 + i}`);
  const x = lineAt(metric, pos, tier, age);
  const avg = leagueAvg(metric, season, pos);
  return { season, gp: 82, row: { p: pos, gp: 82, mom: x * avg * 82, sat: x * avg * 82 } };
});

test('a player on a tier line gets that tier and projects along it', () => {
  for (const t of [0, 2, 3]) {
    const s = agingSeasons(rowsOn('mom', t, [21, 22, 23, 24, 25]), '1989-06-01', 'C', 'mom');
    assert.deepEqual(s.map((r) => r.age), [21, 22, 23, 24, 25]);
    const f = fitTier(s, 'C', 'mom');
    assert.equal(f.tier, t);
    assert.ok(Math.abs(projectX(f, 'C', 30) - lineAt('mom', 'C', t, 30)) < 0.05);
  }
});

test('card: projection starts next season; past projections use only earlier seasons; season in progress not scored', () => {
  const rows = rowsOn('sat', 2, [22, 23, 24, 25, 26]);
  const s = agingSeasons(rows, '1988-06-01', 'C', 'sat');
  const c = agingCard(s, 'C', 'sat', { upTo: 36 });
  assert.equal(c.ahead[0].age, 27);
  assert.equal(c.ahead.at(-1).age, 36);
  assert.equal(c.past[0], null);
  assert.equal(c.record.n, 4);
  const cur = agingCard(s, 'C', 'sat', { current: s.at(-1).season });
  assert.equal(cur.record.n, 3);
  assert.equal(agingCard([], 'C', 'sat'), null);
  // the real rating is used when the season file has it
  const r = agingSeasons([{ season: 20262027, gp: 20, row: { p: 'C', gp: 20, rt: 150, rn: 20, mom: 0 } }], '2000-01-01', 'C', 'rtg');
  assert.equal(r[0].v, 7.5);
});
