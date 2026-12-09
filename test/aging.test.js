import test from 'node:test';
import assert from 'node:assert/strict';
import { seasonAge, leaguePpg, agingSeasons, fitTier, projectX, agingCard, trackRecord, curveAt, CURVES, TIERS } from '../src/aging.js';

test('season age is the age on Feb 1', () => {
  assert.equal(seasonAge('1987-08-07', 20252026), 38);
  assert.equal(seasonAge('1997-01-13', 20252026), 29);
  assert.equal(seasonAge('1997-02-01', 20252026), 29);
  assert.equal(seasonAge('1997-02-02', 20252026), 28);
  assert.equal(seasonAge(null, 20252026), null);
});

test('league points per game falls back to the latest known season', () => {
  assert.equal(leaguePpg(20262027, 'C'), leaguePpg(20252026, 'L'));
  assert.ok(leaguePpg(20252026, 'D') < leaguePpg(20252026, 'C'));
  assert.ok(leaguePpg(19851986, 'C') > leaguePpg(20252026, 'C'), '80s scoring was higher');
});

test('curves: one per tier, ordered, superstars hold their peak longest', () => {
  for (const g of ['F', 'D']) {
    assert.equal(CURVES[g].length, TIERS.length);
    for (let a = 20; a <= 34; a++) for (let t = 1; t < 4; t++) assert.ok(curveAt(g, t, a) > curveAt(g, t - 1, a), `${g} ${a} ${t}`);
  }
  const keep = (t) => curveAt('F', t, 33) / Math.max(...CURVES.F[t]);
  assert.ok(keep(3) > keep(2) && keep(2) > keep(1));
});

const player = (ppgX, ages, pos = 'C') => agingSeasons(ages.map((age, i) => ({ season: Number(`${2000 + i}${2001 + i}`), gp: 82, points: Math.round(ppgX(age) * leaguePpg(Number(`${2000 + i}${2001 + i}`), pos) * 82) })), `${2000 - ages[0]}-06-01`, pos);

test('a player on the superstar line is a superstar and projects along it', () => {
  const s = player((a) => curveAt('F', 3, a), [20, 21, 22, 23, 24, 25]);
  assert.deepEqual(s.map((r) => r.age), [20, 21, 22, 23, 24, 25]);
  const f = fitTier(s, 'C');
  assert.equal(f.name, 'Superstar');
  assert.ok(Math.abs(f.off) < 0.05);
  assert.ok(Math.abs(projectX(f, 'C', 30) - curveAt('F', 3, 30)) < 0.15);
});

test('below average depth forward is Below avg; few games are pulled toward the line', () => {
  const s = player(() => 0.4, [25, 26, 27]);
  assert.equal(fitTier(s, 'C').name, 'Below avg');
  const one = agingSeasons([{ season: 20242025, gp: 12, points: 12 }], '2003-01-01', 'C');
  const f = fitTier(one, 'C');
  assert.ok(Math.abs(f.off) < 0.5, 'shrunk toward the tier line');
});

test('card: projection runs from next season, past projections only use earlier seasons', () => {
  const s = player((a) => curveAt('F', 2, a), [22, 23, 24, 25, 26]);
  const c = agingCard(s, 'C', { upTo: 36 });
  assert.equal(c.ahead[0].age, 27);
  assert.equal(c.ahead.at(-1).age, 36);
  assert.equal(c.past[0], null);
  assert.ok(c.past[1]);
  const tr = trackRecord(c, 'C');
  assert.equal(tr.n, 4);
  assert.ok(tr.mae >= 0);
  // current season in progress: shown, projection starts at his current age
  const withCur = [...s, { season: 20052006, age: 27, gp: 12, points: 4, x: 0.3 }];
  const cur = agingCard(withCur, 'C', { current: 20052006, upTo: 30 });
  assert.equal(cur.ahead[0].age, 28);
  assert.equal(trackRecord(cur, 'C', { current: 20052006 }).n, 4, 'season in progress not scored');
  assert.equal(trackRecord(cur, 'C').n, 5);
  assert.equal(agingCard([], 'C'), null);
});
