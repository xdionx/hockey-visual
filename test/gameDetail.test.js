import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeGameDetail, skaterGameScore, rating } from '../src/gameDetail.js';

const load = (k) => JSON.parse(readFileSync(new URL(`./fixtures/game-2026020312/${k}.json`, import.meta.url)));
// WPG 5 @ CHI 4, decided in a shootout.
const game = normalizeGameDetail({ box: load('box'), landing: load('landing'), rightRail: load('rightRail'), pbp: load('pbp') });

test('header, linescore and shootout', () => {
  assert.equal(game.status.label, 'Final/SO');
  assert.equal(game.away.abbrev, 'WPG');
  assert.deepEqual(game.linescore.periods.map((p) => p.label), ['1', '2', '3', 'OT', 'SO']);
  assert.deepEqual(game.linescore.totals, { away: 5, home: 4 });
  assert.deepEqual(game.linescore.shootout, { away: '2/3', home: '1/3' });
  assert.equal(game.shootout.length, 6);
});

test('scoring, penalties and three stars', () => {
  assert.equal(game.scoring.length, 9);
  assert.equal(game.scoring.at(-1).period, 'SO');
  assert.ok(game.penalties.length > 0);
  assert.equal(game.threeStars[0].star, 1);
});

test('players carry play-by-play extras and a game score', () => {
  const all = [...game.players.away.forwards, ...game.players.away.defense];
  const scheifele = all.find((p) => p.lastName === 'Scheifele');
  assert.equal(scheifele.goals, 1);
  assert.equal(scheifele.a1 + scheifele.a2, scheifele.assists);
  assert.ok(scheifele.fow + scheifele.fol > 0);
  assert.ok(scheifele.rating >= 9.5, `rating ${scheifele.rating}`); // a great night: past 9, softened but not capped
  const goalies = game.players.away.goalies;
  assert.equal(goalies.find((g) => g.decision === 'W').lastName, 'Daws');
});

test('shots exclude the shootout and face the right nets', () => {
  assert.ok(game.shots.length > 50);
  const goals = game.shots.filter((s) => s.kind === 'goal');
  assert.equal(goals.length, 8);
  for (const g of goals) assert.equal(g.team === 'away' ? g.x < 0 : g.x > 0, true);
});

test('game score math', () => {
  const gs = skaterGameScore({ goals: 1, a1: 1, a2: 0, sog: 4, blocks: 0, penaltiesDrawn: 0, penaltiesTaken: 1, fow: 0, fol: 0, plusMinus: 1 });
  assert.equal(gs.total, 0.75 + 0.7 + 0.3 - 0.15 + 0.15);
  assert.equal(rating(0), 6);
  assert.ok(rating(99) > 10); // no cap
});

test('game story headline finds the comeback and the shootout winner', async () => {
  const { storyline } = await import('../public/game/d6-story.js');
  const s = storyline(game);
  assert.equal(s.headline, 'Jets storm back from 4 down to beat the Blackhawks in a shootout');
  assert.match(s.dek[0].text, /Kyle Connor scored the shootout winner/);
});

test('on-ice weighted shot attempts from shift charts', async () => {
  const { onIceAttempts, ON_ICE_WEIGHTS, plateMult } = await import('../src/momentum.js');
  const pbp = load('pbp');
  // One WPG skater on the ice for all of period 2.
  const shifts = { data: [{ playerId: 8476460, teamId: 52, period: 2, startTime: '00:00', endTime: '20:00', typeCode: 517 }] };
  const row = onIceAttempts(pbp, shifts).get(8476460);
  const kinds = { goal: 'goal', 'shot-on-goal': 'sog', 'missed-shot': 'miss', 'blocked-shot': 'block' };
  const team = new Map(pbp.rosterSpots.map((r) => [r.playerId, r.teamId]));
  let cf = 0; let ca = 0;
  for (const p of pbp.plays) {
    const k = kinds[p.typeDescKey];
    if (!k || p.periodDescriptor.number !== 2) continue;
    const id = p.details.shootingPlayerId ?? p.details.scoringPlayerId;
    const w = ON_ICE_WEIGHTS[k] * (k !== 'goal' ? plateMult(p.details) : 1);
    if (team.get(id) === 52) cf += w; else ca += w;
  }
  assert.ok(Math.abs(row.cf - cf) < 0.01 && Math.abs(row.ca - ca) < 0.01);
  assert.equal(row.gf, 2);
  // Without shifts the box score still builds and falls back to plus/minus.
  assert.equal(onIceAttempts(pbp, null), null);
  assert.equal(game.hasShifts, false);
});

test('momentum swings and player momentum', () => {
  assert.ok(game.momentum.series.length > 300);
  assert.ok(game.momentum.swings.length >= 3 && game.momentum.swings.length <= 10);
  const all = [...game.players.away.forwards, ...game.players.away.defense];
  assert.ok(all.find((p) => p.lastName === 'Scheifele').momentum > 5);
});

test('taking a penalty costs the offender the power play it gave up', async () => {
  const { pushes } = await import('../src/momentum.js');
  const pbp = JSON.parse(readFileSync(new URL('./fixtures/game-2026020312/pbp.json', import.meta.url)));
  const plays = [...pbp.plays].sort((a, b) => a.sortOrder - b.sortOrder);
  const roster = new Map(pbp.rosterSpots.map((r) => [r.playerId, r.teamId]));
  const yager = pbp.plays.find((p) => p.typeDescKey === 'penalty').details.committedByPlayerId;
  const cost = pushes(plays, 52, roster).filter((e) => e.debit === yager).reduce((n, e) => n + (e.debitW ?? e.w), 0);
  // 1.0 for the penalty, power play pressure, and 1.5 because the power play scored.
  assert.ok(cost > 2.5, `cost ${cost}`);
});

test('home plate area', async () => {
  const { inHomePlate } = await import('../src/momentum.js');
  assert.equal(inHomePlate(80, 0), true); // low slot
  assert.equal(inHomePlate(-60, 15), true);
  const { plateMult } = await import('../src/momentum.js');
  assert.equal(plateMult({ xCoord: 85, yCoord: 0 }, 3), 2); // inner plate
  assert.equal(plateMult({ xCoord: 65, yCoord: 0 }, 3), 3.5); // outer plate
  assert.equal(plateMult({ xCoord: 60, yCoord: 30 }, 3), 0.5); // wide of the circles
  assert.equal(plateMult({ xCoord: 20, yCoord: 0 }, 3), 1); // between the dots, other end
  assert.equal(inHomePlate(85, 14), false); // wide of the plate near the goal line
  assert.equal(inHomePlate(60, 20), false); // beyond 19 ft each side
  assert.equal(inHomePlate(45, 0), false); // point
  assert.equal(inHomePlate(95, 0), false); // behind the net
  assert.ok(game.shots.some((s) => s.homePlate));
});

test('drawing a penalty earns the power play it created', async () => {
  const { pushes } = await import('../src/momentum.js');
  const pbp = load('pbp');
  const plays = [...pbp.plays].sort((a, b) => a.sortOrder - b.sortOrder);
  const roster = new Map(pbp.rosterSpots.map((r) => [r.playerId, r.teamId]));
  const pen = pbp.plays.find((p) => p.typeDescKey === 'penalty' && p.details.drawnByPlayerId);
  const drawer = pen.details.drawnByPlayerId;
  const earned = pushes(plays, 52, roster).filter((e) => e.credits.some((c) => c.id === drawer) && ['penalty', 'power-play', 'pp-goal-against'].includes(e.kind))
    .reduce((n, e) => n + (e.creditW ?? e.w) * e.credits.find((c) => c.id === drawer).share, 0);
  assert.ok(earned > 1.2, `earned ${earned}`);
});

test('shorthanded goals swing momentum 1.5x more than other goals, power-play goals less', async () => {
  const { pushes } = await import('../src/momentum.js');
  const goal = (code, owner) => ({ typeDescKey: 'goal', situationCode: code, timeInPeriod: '05:00', periodDescriptor: { number: 1, periodType: 'REG' }, details: { eventOwnerTeamId: owner, scoringPlayerId: 1 } });
  // The first goal, and goals that tie or take the lead, count more; so go two down first and score the 2-1 goal.
  const second = (code) => pushes([goal('1551', 99), goal('1551', 99), goal(code, 52)], 52, new Map()).find((x) => x.team === 'away');
  const sh = second('1451');
  const pp = second('1541');
  const ev = second('1551');
  assert.equal(sh.w, 4.5);
  assert.ok(Math.abs(pp.w - 3 * 0.35) < 1e-9, 'a power-play goal counts 0.35x');
  assert.equal(ev.w, 3);
});

test('the first goal of the game counts 1.5x', async () => {
  const { pushes } = await import('../src/momentum.js');
  const goal = (owner) => ({ typeDescKey: 'goal', situationCode: '1551', timeInPeriod: '05:00', periodDescriptor: { number: 1, periodType: 'REG' }, details: { eventOwnerTeamId: owner, scoringPlayerId: 1 } });
  const [first, next] = pushes([goal(52), goal(99)], 52, new Map());
  assert.equal(first.w, 4.5);
  assert.equal(next.w, 3.75); // 1-1: it ties the game
});

test('goals that tie the game or take the lead count 1.25x in momentum, and the game winner is a game-score bonus only', async () => {
  const { pushes } = await import('../src/momentum.js');
  const { classifyGoals, skaterGameScore } = await import('../src/gameDetail.js');
  const goal = (owner, n) => ({ eventId: n, sortOrder: n, typeDescKey: 'goal', situationCode: '1551', timeInPeriod: '05:00', periodDescriptor: { number: 1, periodType: 'REG' }, details: { eventOwnerTeamId: owner, scoringPlayerId: n } });
  // home 1-0 (opener), away ties 1-1, away leads 2-1, home ties 2-2, away leads 3-2, away extends 4-2
  const plays = [goal(99, 1), goal(52, 2), goal(52, 3), goal(99, 4), goal(52, 5), goal(52, 6)];
  const w = pushes(plays, 52, new Map()).filter((x) => x.kind === 'goal').map((x) => x.w);
  assert.deepEqual(w, [4.5, 3.75, 3.75, 3.75, 3.75, 3]);
  const kinds = classifyGoals({ awayTeam: { id: 52 }, homeTeam: { id: 99 }, plays });
  // Away wins 4-2: its 3rd goal (the 3-2 go-ahead that was never given back) is the game winner.
  assert.deepEqual([...kinds.entries()], [[1, 'lead'], [2, 'tie'], [3, 'lead'], [4, 'tie'], [5, 'winner']]);
  const base = { goals: 1, a1: 0, a2: 0, sog: 0, blocks: 0, penaltiesDrawn: 0, penaltiesTaken: 0, fow: 0, fol: 0, plusMinus: 0 };
  assert.equal(skaterGameScore({ ...base, keyGoalBonus: 0.35 }).parts.scoring, 1.1);
});

test('expected goals: close shots are worth more than long ones, and goalies get GSAx', async () => {
  const { shotXg, goalieExpected } = await import('../src/xg.js');
  const close = shotXg({ x: 82, y: 3, shotType: 'wrist' });
  const far = shotXg({ x: 45, y: 10, shotType: 'wrist' });
  const sharp = shotXg({ x: 82, y: 30, shotType: 'wrist' });
  assert.ok(close > 0.15 && close < 0.4, `close ${close}`);
  assert.ok(far < 0.06, `far ${far}`);
  assert.ok(sharp < close);
  assert.ok(shotXg({ x: 85, y: 2, shotType: 'tip-in' }) > shotXg({ x: 85, y: 2, shotType: 'wrist' }));
  const exp = goalieExpected([
    { kind: 'sog', x: 80, y: 0, shotType: 'wrist', goalieId: 7 },
    { kind: 'goal', x: 60, y: 5, shotType: 'snap', goalieId: 7 },
    { kind: 'goal', x: 70, y: 0, goalieId: null }, // empty net: no goalie, not counted
    { kind: 'miss', x: 80, y: 0, goalieId: 7 },
  ]);
  assert.equal(exp.get(7).shots, 2);
  assert.equal(exp.get(7).goals, 1);
  assert.equal(exp.size, 1);
});

test('goalie scorecard data includes expected save percentage and GSAx', () => {
  const g = [...game.players.away.goalies, ...game.players.home.goalies].find((x) => x.shotsAgainst >= 20);
  assert.ok(g.xga > 0 && g.expectedSavePct > 0.8 && g.expectedSavePct < 1);
  assert.equal(g.gsax, Math.round((g.xga - g.goalsAgainst) * 100) / 100);
  assert.ok(Math.abs(g.savePctAboveExpected - (g.saves / g.shotsAgainst - g.expectedSavePct)) < 0.002);
});

test('goalie areas split shots, goals and expected goals into net front, outer plate and perimeter', async () => {
  const g = [...game.players.away.goalies, ...game.players.home.goalies].find((x) => x.shotsAgainst >= 20);
  const areas = Object.values(g.areas);
  assert.deepEqual(Object.keys(g.areas), ['inner', 'outer', 'perim']);
  assert.ok(areas.reduce((s, a) => s + a.ga, 0) <= g.goalsAgainst);
  assert.ok(Math.abs(areas.reduce((s, a) => s + a.xga, 0) - g.xga) < 0.05, 'area xGA adds up to the game xGA');
  assert.ok(areas.reduce((s, a) => s + a.sa, 0) <= g.shotsAgainst);
  const { goalieMap, areaSplit, areaOf, shotsFaced } = await import('../public/game/goalieMap.js');
  assert.equal(areaOf(85, 2), 'inner');
  assert.equal(areaOf(-60, -10), 'outer');
  assert.equal(areaOf(40, 30), 'perim');
  const shots = shotsFaced(game, g);
  assert.ok(shots.every((s) => s.goalieId === g.id && (s.kind === 'sog' || s.kind === 'goal')));
  assert.ok(shots.filter((s) => s.x >= 25).length >= shots.length * 0.8, 'shots turned toward the right-hand net');
  const split = areaSplit(g, shots);
  assert.ok(Math.abs(Object.values(split).reduce((s, a) => s + a.gsax, 0) - g.gsax) < 0.05, 'area GSAx adds up to game GSAx');
  // Older saved games without areas still count saves by area, with no expected numbers.
  const old = areaSplit({ ...g, areas: undefined }, shots);
  assert.equal(Object.values(old).reduce((s, a) => s + a.sa, 0), shots.length);
  assert.equal(old.perim.gsax, null);
  const html = goalieMap(game, g);
  assert.match(html, /Save % by area/);
  assert.match(html, /Net front/);
  assert.match(html, /NHL AVG/);
  assert.equal(goalieMap({ ...game, shots: [] }, g), '');
});

test('the story narrative tells the arc, momentum control, the difference makers and special teams', async () => {
  const { storyBeats } = await import('../public/game/d6-narrative.js');
  const beats = storyBeats(game);
  const text = Object.fromEntries(beats.map((b) => [b.label, b.text]));
  assert.deepEqual(beats.map((b) => b.label), ['How it unfolded', 'Who controlled play', 'What decided it', 'Goaltending', 'Penalties', 'The difference', 'Special teams']);
  assert.match(text['How it unfolded'], /fought back from 4 down/);
  assert.ok(beats.every((b) => b.items.length >= 1), 'every beat has points');
  assert.match(text['Who controlled play'], /shot attempts/);
  assert.match(text['Who controlled play'], /momentum/);
  assert.match(text['The difference'], /Scheifele/);
});

test('team colors stay real brand colors: valid hex, no grey fallbacks for Utah or Colorado', async () => {
  const { teamColors } = await import('../public/game/core.js');
  const ab = ['ANA', 'CHI', 'COL', 'DET', 'MTL', 'NJD', 'OTT', 'TOR', 'UTA', 'VGK', 'WPG'];
  for (const t of ['UTA', 'COL']) {
    for (const o of ab.filter((x) => x !== t)) {
      for (const g of [{ away: { abbrev: t }, home: { abbrev: o } }, { away: { abbrev: o }, home: { abbrev: t } }]) {
        const c = teamColors(g, { dark: true });
        for (const v of [c.away, c.home]) assert.match(v, /^#[0-9a-fA-F]{6}$/);
        const mine = g.away.abbrev === t ? c.away : c.home;
        const [r, gg, b] = [1, 3, 5].map((i) => parseInt(mine.slice(i, i + 2), 16));
        // A real color, or white-silver as the deliberate clash fallback, never a mid grey.
        assert.ok(Math.max(r, gg, b) - Math.min(r, gg, b) >= 40 || Math.min(r, gg, b) >= 220, `${t} vs ${o} looks grey: ${mine}`);
      }
    }
  }
});

test('away team swaps to a color from another family when both teams look alike', async () => {
  const { teamColors, colorsClash } = await import('../public/game/core.js');
  const T = 'ANA BOS BUF CGY CAR CHI COL CBJ DAL DET EDM FLA LAK MIN MTL NSH NJD NYI NYR OTT PHI PIT SJS SEA STL TBL TOR UTA VAN VGK WSH WPG'.split(' ');
  for (const x of T) {
    for (const y of T.filter((t) => t !== x)) {
      const c = teamColors({ away: { abbrev: x }, home: { abbrev: y } }, { dark: true });
      assert.ok(!colorsClash(c.away, c.home), `${x} at ${y}: ${c.away} vs ${c.home} look alike`);
      // The home team always keeps its own primary.
      assert.equal(c.home, teamColors({ away: { abbrev: 'ZZZ' }, home: { abbrev: y } }, { dark: true }).home);
    }
  }
  // Sharks vs Kraken: teal vs teal before; reds vs reds too.
  assert.ok(colorsClash('#008f99', '#68A2B9'));
  assert.ok(colorsClash('#ef3856', '#e35968'));
  const sea = teamColors({ away: { abbrev: 'SEA' }, home: { abbrev: 'SJS' } }, { dark: true });
  assert.notEqual(sea.away, '#68A2B9');
});

test('a fight is not charged to the fighters and sparks the team that was behind', async () => {
  const { computeMomentum } = await import('../src/momentum.js');
  const play = (n, type, period, time, d) => ({ sortOrder: n, typeDescKey: type, periodDescriptor: { number: period, periodType: 'REG' }, timeInPeriod: time, details: d });
  const pbp = {
    rosterSpots: [{ playerId: 1, teamId: 52 }, { playerId: 2, teamId: 53 }, { playerId: 3, teamId: 52 }],
    plays: [
      // Team 53 (home) piles on shots, then two players fight.
      ...Array.from({ length: 6 }, (_, i) => play(i + 1, 'shot-on-goal', 1, `0${i}:30`, { eventOwnerTeamId: 53, shootingPlayerId: 2, xCoord: 60, yCoord: 0 })),
      play(20, 'penalty', 1, '08:00', { eventOwnerTeamId: 52, committedByPlayerId: 1, descKey: 'fighting', typeCode: 'MAJ', duration: 5 }),
      play(21, 'penalty', 1, '08:00', { eventOwnerTeamId: 53, committedByPlayerId: 2, descKey: 'fighting', typeCode: 'MAJ', duration: 5 }),
    ],
  };
  const m = computeMomentum(pbp, 52, 600);
  assert.ok(m.players[1].impact > 0, 'fighter is not charged');
  assert.equal(m.players[1].neg, 0);
  assert.ok((m.players[1].kinds.fight ?? 0) > 0);
  const before = m.series.find(([t]) => t >= 470)[1];
  const after = m.series.find(([t]) => t >= 490)[1];
  assert.ok(after < before, 'the trailing (away) team got the lift, pulling the line toward away');
});

test('penalty kinds: majors, game misconducts and misconducts are told apart from minors and fights', async () => {
  const { penaltyKind } = await import('../src/penalties.js');
  assert.equal(penaltyKind({ typeCode: 'MIN', descKey: 'tripping', duration: 2 }), 'minor');
  assert.equal(penaltyKind({ typeCode: 'MAJ', descKey: 'fighting', duration: 5 }), 'fight');
  assert.equal(penaltyKind({ typeCode: 'MAJ', descKey: 'boarding', duration: 5 }), 'major');
  assert.equal(penaltyKind({ typeCode: 'MIS', descKey: 'misconduct', duration: 10 }), 'misconduct');
  assert.equal(penaltyKind({ typeCode: 'GAM', descKey: 'game-misconduct', duration: 10 }), 'game-misconduct');
  assert.equal(penaltyKind({ typeCode: 'BEN', descKey: 'too-many-men-on-the-ice', duration: 2 }), 'bench');
});

test('a major costs far more than a minor, a game misconduct more again, and a misconduct scales with the player', async () => {
  const { computeMomentum } = await import('../src/momentum.js');
  const play = (n, type, period, time, d) => ({ sortOrder: n, typeDescKey: type, periodDescriptor: { number: period, periodType: 'REG' }, timeInPeriod: time, details: d });
  const roster = [{ playerId: 1, teamId: 52 }, { playerId: 2, teamId: 53 }];
  const run = (extra) => computeMomentum({ rosterSpots: roster, plays: [
    // Player 1 (away) piles up momentum first, so a misconduct costs more.
    ...Array.from({ length: 8 }, (_, i) => play(i + 1, 'shot-on-goal', 1, `0${i}:30`, { eventOwnerTeamId: 52, shootingPlayerId: 1, xCoord: 60, yCoord: 0 })),
    ...extra,
  ] }, 52, 900).players[1];
  const pen = (typeCode, descKey, duration) => [play(30, 'penalty', 1, '09:00', { eventOwnerTeamId: 52, committedByPlayerId: 1, drawnByPlayerId: 2, typeCode, descKey, duration })];
  const minor = run(pen('MIN', 'tripping', 2));
  const major = run(pen('MAJ', 'boarding', 5));
  const gm = run(pen('GAM', 'game-misconduct', 10));
  const mis = run(pen('MIS', 'misconduct', 10));
  assert.ok(major.neg < minor.neg, 'a major hurts more than a minor');
  assert.ok(gm.neg < 0, 'a game misconduct dings the player');
  assert.ok(mis.neg < 0 && mis.neg > major.neg, 'a misconduct dings the player, but far less than a major');
  const calm = computeMomentum({ rosterSpots: roster, plays: pen('MIS', 'misconduct', 10) }, 52, 900).players[1];
  assert.ok(mis.neg < calm.neg, 'costs more for a player who was driving the game');
});

test('decisive penalties: a power-play goal, a swing, or a goal right after expiry', async () => {
  const { decisivePenalties } = await import('../public/game/d6-penalties.js');
  const game = {
    away: { abbrev: 'AAA', commonName: 'Aa' }, home: { abbrev: 'BBB', commonName: 'Bb' },
    penalties: [
      { team: 'AAA', period: '1', time: '5:00', player: 'X', infraction: 'Tripping', minutes: 2, kind: 'minor' },
      { team: 'AAA', period: '1', time: '12:00', player: 'Y', infraction: 'Hooking', minutes: 2, kind: 'minor' },
      { team: 'BBB', period: '2', time: '1:00', player: 'Z', infraction: 'Slashing', minutes: 2, kind: 'minor' },
    ],
    scoring: [
      { team: 'BBB', period: '1', time: '6:10', scorer: { name: 'S' }, periodName: '1st period' },
      { team: 'AAA', period: '1', time: '14:05', scorer: { name: 'T' }, periodName: '1st period' },
    ],
    momentum: { powerPlays: [{ team: 'home', start: 300, end: 370, result: 'goal' }, { team: 'home', start: 720, end: 840, result: 'killed' }], swings: [], series: [], max: 1 },
  };
  const m = [...decisivePenalties(game)];
  assert.equal(m.length, 2);
  assert.equal(m[0][1][0].kind, 'pp-goal');
  assert.equal(m[1][0].player, 'Y');
  assert.equal(m[1][1][0].kind, 'expiry'); // 12:00 + 2:00 = 14:00; goal at 14:05
});

test('shot attempts count shots, misses and blocks per team', async () => {
  const { shotAttempts } = await import('../src/sat.js');
  const play = (type, owner, shooter) => ({ typeDescKey: type, periodDescriptor: { number: 1, periodType: 'REG' }, timeInPeriod: '01:00', details: { eventOwnerTeamId: owner, shootingPlayerId: shooter, xCoord: 60, yCoord: 5 } });
  const pbp = {
    awayTeam: { id: 1 },
    rosterSpots: [{ playerId: 10, teamId: 1, firstName: { default: 'A' }, lastName: { default: 'A' } }, { playerId: 20, teamId: 2, firstName: { default: 'B' }, lastName: { default: 'B' } }],
    plays: [play('shot-on-goal', 1, 10), play('missed-shot', 1, 10), play('blocked-shot', 1, 10), play('shot-on-goal', 2, 20)],
  };
  assert.deepEqual(shotAttempts(pbp), { away: 3, home: 1 });
});

test('goal replays: the Scores page learns which goals have tracking from the play-by-play', async () => {
  const { goalReplays, satSummary } = await import('../src/sat.js');
  const list = goalReplays(load('pbp'));
  assert.ok(list.length > 0);
  assert.deepEqual(list[0], { period: list[0].period, time: list[0].time, replay: '2026020312/76' });
  assert.match(list[0].time, /^\d{1,2}:\d\d$/);
  assert.ok(!/^0\d:/.test(list[0].time));
  const so = { id: 2026020001, plays: [
    { typeDescKey: 'goal', periodDescriptor: { number: 1, periodType: 'REG' }, timeInPeriod: '04:21', pptReplayUrl: 'https://wsr.nhle.com/sprites/20262027/2026020001/ev9.json' },
    { typeDescKey: 'goal', periodDescriptor: { number: 2, periodType: 'REG' }, timeInPeriod: '11:00' }, // no tracking yet
    { typeDescKey: 'goal', periodDescriptor: { number: 5, periodType: 'SO' }, timeInPeriod: '00:00', pptReplayUrl: 'x/ev99.json' },
  ] };
  assert.deepEqual(goalReplays(so), [{ period: 1, time: '4:21', replay: '2026020001/9' }]);
  const sum = satSummary({ ...so, awayTeam: { id: 1 }, rosterSpots: [] });
  assert.deepEqual(Object.keys(sum), ['away', 'home', 'goals']);
});

test('How it unfolded lists goals period by period with the running score', async () => {
  const { storyBeats } = await import('../public/game/d6-narrative.js');
  const arc = storyBeats(game)[0];
  assert.ok(arc.periods.length >= 3);
  const goalRows = arc.periods.flatMap((p) => p.items.filter((e) => e.goal));
  assert.equal(goalRows.length, game.scoring.filter((g) => g.period !== 'SO').length);
  assert.match(goalRows[0].text, /opened the scoring/);
  assert.match(goalRows.at(-1).score, /\d – \d/);
});

test('team stats include momentum and time in control', () => {
  const m = game.teamStats.find((s) => s.key === 'momentum');
  const c = game.teamStats.find((s) => s.key === 'momentumControl');
  assert.ok(m && c);
  assert.equal(m.awayNum, game.momentum.totals.away);
  assert.match(c.away, /^\d+ min$/);
});

test('goaltending story: a starter replaced after a rough start, and a goalie with a quiet or fantastic night', async () => {
  const { goaltending } = await import('../public/game/d6-narrative.js');
  const goalie = (name, o) => ({ fullName: name, starter: false, played: true, toi: '20:00', toiSeconds: 1200, saves: 0, shotsAgainst: 0, goalsAgainst: 0, gsax: 0, ...o });
  const game = {
    status: { state: 'final', label: 'Final' },
    away: { abbrev: 'AAA', commonName: 'Aces' }, home: { abbrev: 'HHH', commonName: 'Hawks' },
    linescore: { totals: { away: 4, home: 3 }, periods: [] },
    players: {
      away: { goalies: [goalie('Pat Starter', { toiSeconds: 610, saves: 2, shotsAgainst: 5, goalsAgainst: 3, gsax: -2.5 }), goalie('Sam Backup', { toiSeconds: 3000, saves: 20, shotsAgainst: 28, goalsAgainst: 8, gsax: -1.4 })] },
      home: { goalies: [goalie('Chris Wall', { toiSeconds: 3600, saves: 30, shotsAgainst: 31, goalsAgainst: 1, gsax: 1.8 })] },
    },
    penalties: [], scoring: [], momentum: null, teamStats: [],
  };
  const text = goaltending(game, true).join(' ');
  assert.match(text, /Pat Starter was replaced by Sam Backup in the Aces' net at 10:10 of the 1st period, after allowing 3 goals on 5 shots/);
  assert.match(text, /The change did not help/);
  assert.match(text, /Chris Wall was outstanding in the Hawks' net/);
});

test('rating: linear between 4 and 9, softened (not capped) past either end', async () => {
  const { rating } = await import('../src/gameDetail.js');
  assert.equal(rating(0), 6);
  assert.equal(rating(2), 9); // 6 + 3
  assert.equal(rating(-1.3333), 4);
  assert.equal(rating(4), 10.2); // raw 12 -> 9 + 0.4 * 3
  assert.equal(rating(6.15), 11.5); // a 46-save shutout
  assert.equal(rating(-5.07), 1.8); // 7 goals against
  assert.ok(rating(3) > rating(2.9) && rating(-3) < rating(-2.9)); // still strictly ordered at the ends
});

test('goalie game score is goals saved above expected: no flat credit per save, a league-average start is 0', async () => {
  const { goalieGameScore } = await import('../src/gameDetail.js');
  assert.equal(goalieGameScore({ gsax: 0, saves: 30, goalsAgainst: 3 }), 0);
  assert.equal(goalieGameScore({ gsax: 1.234 }), 1.23);
  assert.equal(goalieGameScore({ shotsAgainst: 30, goalsAgainst: 3 }), 0); // no play-by-play: league goal rate of 10%
});

test('goalie xG: power plays, rebounds and slap shots are harder than the base model says, tips easier', async () => {
  const { goalieShotXg } = await import('../src/goalieXg.js');
  const base = { x: 70, y: 5, shotType: 'wrist', shooterSkaters: 5, goalieSkaters: 5 };
  const p0 = goalieShotXg(base, 2025);
  assert.ok(goalieShotXg({ ...base, shooterSkaters: 5, goalieSkaters: 4 }, 2025) > p0);
  assert.ok(goalieShotXg({ ...base, rebound: true }, 2025) > p0);
  assert.ok(goalieShotXg({ ...base, shotType: 'tip-in' }, 2025) < goalieShotXg({ ...base, shotType: 'wrist' }, 2025));
  assert.ok(p0 > 0 && p0 < 1);
});

test('goalie rating: a league-average start is 7.0, +1.2 per goal saved above expected, softened past 9', async () => {
  const { goalieRating, rating } = await import('../src/gameDetail.js');
  assert.equal(goalieRating(0), 7);
  assert.equal(goalieRating(0.78), 7.9); // Vejmelka 31/35 in a loss, 2026-12-05 (was 9.5)
  assert.equal(goalieRating(1), 8.2);
  assert.equal(goalieRating(2), 9.2); // 9.4 raw, 0.4 per point past 9
  assert.ok(goalieRating(2.5) > rating(2.5));
  assert.ok(goalieRating(-3) < 4); // a disaster still falls below 4
});

test('refreshGoalies re-rates a saved box score from the current lines', async () => {
  const { refreshGoalies, goalieRating } = await import('../src/gameDetail.js');
  const detail = { players: { away: { goalies: [{ id: 1, played: true, goalsAgainst: 2, shotsAgainst: 30, saves: 28, gameScore: 0, rating: 6 }] }, home: { goalies: [{ id: 2, played: false, goalsAgainst: 0, shotsAgainst: 0, saves: 0, rating: null }] } } };
  const lines = [{ id: 1, pos: 'G', xga: 3.2, ga: 2, sa: 30 }, { id: 2, pos: 'G', xga: 0, ga: 0, sa: 0 }];
  assert.equal(refreshGoalies(detail, lines), true);
  const g = detail.players.away.goalies[0];
  assert.equal(g.gsax, 1.2);
  assert.equal(g.gameScore, 1.2);
  assert.equal(g.rating, goalieRating(1.2));
  assert.equal(detail.players.home.goalies[0].rating, null); // dressed but never played
  assert.equal(refreshGoalies(detail, lines), false); // nothing left to change
});

test('goals carry the replay id and the NHL.com fallback link', () => {
  const g = game.scoring[0];
  assert.equal(g.replay, '2026020312/76');
  assert.equal(g.visualizer, 'https://www.nhl.com/ppt-replay/goal/2026020312/76');
  assert.equal(game.scoring.at(-1).replay, null);
});

test('goals carry the faceoff that started the play, with its clock and spot in tracking units', () => {
  const pbp = load('pbp');
  const goal = pbp.plays.find((e) => e.eventId === 76);
  const face = pbp.plays.filter((e) => e.typeDescKey === 'faceoff' && e.periodDescriptor.number === goal.periodDescriptor.number && e.sortOrder < goal.sortOrder).at(-1);
  const d = game.scoring[0].drop;
  assert.equal(d.time, face.timeInPeriod.replace(/^0(?=\d:)/, ''));
  assert.equal(d.x, Math.round((100 + face.details.xCoord) * 12));
  assert.equal(d.y, Math.round((42.5 - face.details.yCoord) * 12));
  assert.equal(game.scoring.at(-1).drop, null); // no replay id, no faceoff lookup
});

test('goalOnIce lists the players on the ice at the goal from the shift charts, goalies included', async () => {
  const { goalOnIce } = await import('../src/gameDetail.js');
  const mk = (id, teamId, pos, n) => ({ playerId: id, teamId, positionCode: pos, sweaterNumber: n });
  const pbp = {
    awayTeam: { id: 1, abbrev: 'AAA' }, homeTeam: { id: 2, abbrev: 'HHH' },
    rosterSpots: [mk(11, 1, 'C', 1), mk(12, 1, 'L', 2), mk(13, 1, 'D', 3), mk(14, 1, 'G', 30), mk(21, 2, 'C', 4), mk(22, 2, 'R', 5), mk(23, 2, 'D', 6), mk(24, 2, 'G', 31), mk(25, 2, 'D', 7)],
    plays: [{ eventId: 76, typeDescKey: 'goal', timeInPeriod: '10:00', periodDescriptor: { number: 2 } }],
  };
  const sh = (playerId, teamId, startTime, endTime, period = 2) => ({ playerId, teamId, period, startTime, endTime, typeCode: 517 });
  const shifts = { data: [
    sh(11, 1, '09:30', '10:20'), sh(12, 1, '09:30', '10:20'), sh(13, 1, '09:30', '10:20'), sh(14, 1, '00:00', '20:00'),
    sh(21, 2, '09:40', '10:10'), sh(22, 2, '09:40', '10:10'), sh(23, 2, '09:40', '10:10'), sh(24, 2, '00:00', '20:00'),
    sh(25, 2, '10:00', '10:40'), // starts at the goal second: not on the ice for it
    sh(25, 2, '05:00', '06:00', 1),
  ] };
  const out = goalOnIce(pbp, shifts, '2026020001/76');
  assert.deepEqual(out.map((x) => x.id).sort(), [11, 12, 13, 14, 21, 22, 23, 24]);
  assert.deepEqual(out.find((x) => x.id === 21), { id: 21, team: 'HHH', num: 4, pos: 'C' });
  assert.equal(goalOnIce(pbp, null, '2026020001/76'), null);
  assert.equal(goalOnIce(pbp, { data: shifts.data.slice(0, 4) }, '2026020001/76'), null); // one team has no shifts: look incomplete
});

test('penalty kill is reward-only: shorthanded attempts against are not charged, a better-than-average kill earns a plus', async () => {
  const { onIceAttempts } = await import('../src/momentum.js');
  const { skaterGameScore } = await import('../src/gameDetail.js');
  const play = (typeDescKey, timeInPeriod, situationCode, details = {}) => ({ typeDescKey, timeInPeriod, situationCode, periodDescriptor: { number: 1, periodType: 'REG' }, details });
  const pbp = {
    awayTeam: { id: 1 }, homeTeam: { id: 2 },
    rosterSpots: [{ playerId: 10, teamId: 1 }, { playerId: 20, teamId: 2 }],
    plays: [
      play('faceoff', '00:00', '1551'),
      play('penalty', '05:00', '1451', {}),
      play('shot-on-goal', '06:00', '1451', { shootingPlayerId: 20, eventOwnerTeamId: 2, xCoord: 60, yCoord: 30 }),
      play('faceoff', '12:00', '1551'),
    ],
  };
  const shifts = { data: [{ playerId: 10, teamId: 1, period: 1, startTime: '00:00', endTime: '20:00', typeCode: 517 }] };
  const row = onIceAttempts(pbp, shifts).get(10);
  assert.equal(row.pkSec, 420);
  assert.ok(row.pkCa > 0 && row.pkCa === row.ca);
  assert.ok(row.pkCredit > 0, 'one shot against in 7 minutes shorthanded beats the league-average kill');
  const base = { goals: 0, a1: 0, a2: 0, sog: 0, blocks: 0, penaltiesDrawn: 0, penaltiesTaken: 0, fow: 0, fol: 0, plusMinus: 0 };
  assert.ok(skaterGameScore({ ...base, onIce: row }).parts.onIce > 0);
  // A terrible kill is 0, not a minus.
  const bad = { ...row, ca: 30, pkCa: 30, ga: 3, pkGa: 3, pkCredit: 0 };
  assert.equal(skaterGameScore({ ...base, onIce: bad }).parts.onIce, 0);
  // Even-strength results still count in full.
  assert.ok(skaterGameScore({ ...base, onIce: { ...bad, ca: 40, ga: 4 } }).parts.onIce < 0);
});

test('power-play chances and goals are discounted; a shorthanded goal against on the PP costs extra; the PK plus is doubled', async () => {
  const { onIceAttempts, PP_ATTEMPT_MULT, PP_GOAL_MULT } = await import('../src/momentum.js');
  const { skaterGameScore } = await import('../src/gameDetail.js');
  const play = (typeDescKey, timeInPeriod, situationCode, details = {}) => ({ typeDescKey, timeInPeriod, situationCode, periodDescriptor: { number: 1, periodType: 'REG' }, details });
  // Away (team 1) has the power play (5 skaters v 4 = "1541"): it scores, then allows a shorthanded goal.
  const pbp = {
    awayTeam: { id: 1 }, homeTeam: { id: 2 },
    rosterSpots: [{ playerId: 10, teamId: 1 }, { playerId: 20, teamId: 2 }],
    plays: [
      play('faceoff', '00:00', '1551'),
      play('shot-on-goal', '03:00', '1541', { shootingPlayerId: 10, eventOwnerTeamId: 1, xCoord: 60, yCoord: 30 }),
      play('goal', '04:00', '1541', { scoringPlayerId: 10, eventOwnerTeamId: 1 }),
      play('goal', '06:00', '1541', { scoringPlayerId: 20, eventOwnerTeamId: 2 }),
    ],
  };
  const shifts = { data: [{ playerId: 10, teamId: 1, period: 1, startTime: '00:00', endTime: '20:00', typeCode: 517 }] };
  const row = onIceAttempts(pbp, shifts).get(10);
  assert.equal(row.ppGf, 1);
  assert.equal(row.ppGa, 1);
  assert.ok(row.ppCf > 0 && row.ppCf === row.cf);
  const base = { goals: 0, a1: 0, a2: 0, sog: 0, blocks: 0, penaltiesDrawn: 0, penaltiesTaken: 0, fow: 0, fol: 0, plusMinus: 0 };
  const plain = skaterGameScore({ ...base, onIce: { ...row, ppCf: 0, ppGf: 0, ppGa: 0 } }).parts.onIce;
  const adj = skaterGameScore({ ...base, onIce: row }).parts.onIce;
  const expected = -(row.cf * (1 - PP_ATTEMPT_MULT)) * 0.05 - (1 - PP_GOAL_MULT) * 0.15 - 0.15;
  assert.ok(Math.abs(adj - plain - expected) < 0.01, `${adj} vs ${plain} ${expected}`);
  // Scoring: a power-play goal is worth PP_GOAL_MULT of an even-strength one.
  const ev = skaterGameScore({ ...base, goals: 1 }).parts.scoring;
  const pp = skaterGameScore({ ...base, goals: 1, ppG: 1 }).parts.scoring;
  assert.ok(Math.abs(pp - ev * PP_GOAL_MULT) < 0.01);
});

test('defensemen get the position part; forwards do not', async () => {
  const { skaterGameScore, GAME_SCORE_WEIGHTS } = await import('../src/gameDetail.js');
  const base = { goals: 0, a1: 0, a2: 0, sog: 1, blocks: 0, penaltiesDrawn: 0, penaltiesTaken: 0, fow: 0, fol: 0, plusMinus: 0 };
  const f = skaterGameScore({ ...base, position: 'C' });
  const d = skaterGameScore({ ...base, position: 'D' });
  assert.equal(f.parts.position, undefined);
  assert.equal(d.parts.position, GAME_SCORE_WEIGHTS.defenseman);
  assert.equal(Math.round((d.total - f.total) * 100) / 100, GAME_SCORE_WEIGHTS.defenseman);
});

test('refreshSkaters adds the position part to old saved defensemen once', async () => {
  const { refreshSkaters, rating, GAME_SCORE_WEIGHTS } = await import('../src/gameDetail.js');
  const detail = { players: { away: { forwards: [{ id: 1, position: 'C', gameScore: 1, gameScoreParts: { scoring: 1 }, rating: 7.5 }], defense: [{ id: 2, position: 'D', gameScore: 1.02, gameScoreParts: { scoring: 1.02 }, rating: 7.5 }] }, home: {} } };
  assert.equal(refreshSkaters(detail), true);
  const d = detail.players.away.defense[0];
  assert.equal(d.gameScore, Math.round((1.02 + GAME_SCORE_WEIGHTS.defenseman) * 100) / 100);
  assert.equal(d.rating, rating(d.gameScore));
  assert.equal(detail.players.away.forwards[0].rating, 7.5);
  assert.equal(refreshSkaters(detail), false); // idempotent
  assert.equal(d.rating, rating(1.02 + GAME_SCORE_WEIGHTS.defenseman));
});

test('empty-net goals and assists count less in the Scoring part, and saved box scores are re-rated once', async () => {
  const { skaterGameScore, refreshEmptyNet, GAME_SCORE_WEIGHTS: w } = await import('../src/gameDetail.js');
  const base = { goals: 1, a1: 1, a2: 1, sog: 0, blocks: 0, penaltiesDrawn: 0, penaltiesTaken: 0, fow: 0, fol: 0, plusMinus: 0 };
  const full = skaterGameScore(base).parts.scoring;
  const en = skaterGameScore({ ...base, enG: 1, enA1: 1, enA2: 1 }).parts.scoring;
  assert.ok(Math.abs((full - en) - (0.75 * 0.6 + 0.7 * 0.9 + 0.55 * 0.9)) < 0.011);
  const sk = { id: 7, gameScore: 1, rating: 7.5, gameScoreParts: { scoring: full } };
  const detail = { players: { away: { forwards: [sk], defense: [] }, home: { forwards: [], defense: [] } } };
  const lines = [{ id: 7, pos: 'C', sat: 3, eg: 1, ea1: 0, ea2: 0 }];
  assert.equal(refreshEmptyNet(detail, lines), true);
  assert.ok(Math.abs(sk.gameScore - (1 - 0.75 * (1 - w.enGoalMult))) < 0.011);
  assert.equal(sk.enG, 1);
  assert.equal(refreshEmptyNet(detail, lines), false);
});

test('blocks use the measured credit per position, and refreshBlocks re-rates saved box scores once', async () => {
  const { skaterGameScore, refreshBlocks, blockWeight } = await import('../src/gameDetail.js');
  const base = { goals: 0, a1: 0, a2: 0, sog: 0, blocks: 4, penaltiesDrawn: 0, penaltiesTaken: 0, fow: 0, fol: 0, plusMinus: 0 };
  assert.equal(skaterGameScore({ ...base, position: 'C' }).parts.defense, 0.15);
  assert.equal(skaterGameScore({ ...base, position: 'D' }).parts.defense, 0.19);
  assert.equal(blockWeight('L'), 0.037);
  const f = { id: 1, position: 'C', blocks: 4, gameScore: 1, rating: 7.5, gameScoreParts: { defense: 0.2 } };
  const d = { id: 2, position: 'D', blocks: 10, gameScore: 2, rating: 9, gameScoreParts: { defense: 0.5 } };
  const detail = { players: { away: { forwards: [f], defense: [d] }, home: { forwards: [], defense: [] } } };
  assert.equal(refreshBlocks(detail), true);
  assert.equal(f.gameScoreParts.defense, 0.15);
  assert.equal(f.gameScore, 0.95);
  assert.equal(d.gameScore, 1.97);
  assert.equal(d.blockW, 0.047);
  assert.equal(refreshBlocks(detail), false);
  assert.equal(f.gameScore, 0.95);
});

test('pulled-goalie play: no on-ice attempt credit or charge, empty-net goals against cost 0.2, saved box scores re-rated once', async () => {
  const { skaterGameScore, refreshPulledGoalie, GAME_SCORE_WEIGHTS: w } = await import('../src/gameDetail.js');
  const { onIceAttempts } = await import('../src/momentum.js');
  const base = { goals: 0, a1: 0, a2: 0, sog: 0, blocks: 0, penaltiesDrawn: 0, penaltiesTaken: 0, fow: 0, fol: 0, plusMinus: 0 };
  const plain = { cf: 10, ca: 5, gf: 1, ga: 1 };
  const onIce = (extra) => skaterGameScore({ ...base, onIce: { ...plain, ...extra } }).parts.onIce;
  // Pulled team skater: 4 extra attempts for, 1 empty-net goal against: the attempts come out, the goal costs 0.2 of 0.15.
  const gap = onIce({}) - onIce({ pullCf: 4, pullCa: 0, enGa: 1 });
  assert.ok(Math.abs(gap - (4 * w.onIceAttempts - (1 - 0.2) * w.plusMinus)) < 0.011, `gap ${gap}`);
  // Leading team skater: facing 3 attempts, scoring 1 empty-net goal that counts enGoalMult of a goal.
  const lead = onIce({}) - onIce({ pullCf: 0.5, pullCa: 3, enGf: 1 });
  assert.ok(Math.abs(lead - ((0.5 - 3) * w.onIceAttempts + (1 - w.enGoalMult) * w.plusMinus)) < 0.011, `lead ${lead}`);
  // Re-rating a saved box score from onIceAttempts' fresh counts.
  const sk = { id: 7, onIce: { ...plain }, gameScore: 1, rating: 7.5, gameScoreParts: { onIce: onIce({}) } };
  const detail = { players: { away: { forwards: [sk], defense: [] }, home: { forwards: [], defense: [] } } };
  const fresh = new Map([[7, { pullCf: 4, pullCa: 0, enGf: 0, enGa: 1 }]]);
  assert.equal(refreshPulledGoalie(detail, fresh), true);
  assert.ok(Math.abs(sk.gameScore - (1 + onIce({ pullCf: 4, pullCa: 0, enGa: 1 }) - onIce({}))) < 0.011);
  assert.equal(sk.onIce.enGa, 1);
  assert.equal(refreshPulledGoalie(detail, fresh), false);
  // onIceAttempts splits a pull from normal play by the situation code (away goalie, away skaters, home skaters, home goalie).
  const play = (type, team, code, id, extra = {}) => ({ typeDescKey: type, periodDescriptor: { number: 3, periodType: 'REG' }, timeInPeriod: '19:00', situationCode: code, details: { eventOwnerTeamId: team, shootingPlayerId: id, scoringPlayerId: type === 'goal' ? id : undefined, ...extra } });
  const pbp = { awayTeam: { id: 1 }, homeTeam: { id: 2 }, rosterSpots: [{ playerId: 11, teamId: 1 }, { playerId: 22, teamId: 2 }], plays: [
    play('shot-on-goal', 1, '0651', 11), // away goalie out (6 skaters) shoots at the home goalie
    play('goal', 2, '0651', 22),         // home scores into the empty away net
    play('shot-on-goal', 2, '1551', 22), // normal play
  ] };
  const shifts = { data: [11, 22].map((playerId) => ({ playerId, teamId: playerId === 11 ? 1 : 2, period: 3, startTime: '18:00', endTime: '20:00', typeCode: 517 })) };
  const out = onIceAttempts(pbp, shifts, new Set());
  assert.equal(out.get(11).pullCf > 0, true);
  assert.equal(out.get(11).enGa, 1);
  assert.equal(out.get(22).enGf, 1);
  assert.equal(out.get(22).pullCa > 0, true);
});

test('a goalie penalty costs the goalie what it costs a skater in rating, a major far more than a minor', async () => {
  const { goalieGameScore, goalieRating, rating, refreshGoalies } = await import('../src/gameDetail.js');
  const { goaliePenaltyScore, penaltyScore } = await import('../src/penalties.js');
  assert.equal(goaliePenaltyScore('minor'), -0.19);
  assert.equal(goaliePenaltyScore('major'), -1.12);
  assert.equal(goaliePenaltyScore('major') + goaliePenaltyScore('game-misconduct'), -2.06);
  assert.equal(goaliePenaltyScore('bench'), 0);
  assert.equal(goaliePenaltyScore('fight'), 0);
  // Same rating drop as a skater with the same penalty (inside the 4..9 straight part of both lines).
  assert.ok(Math.abs((goalieRating(0) - goalieRating(goaliePenaltyScore('major'))) - (rating(1) - rating(1 + penaltyScore('major')))) < 0.06);
  assert.equal(goalieGameScore({ gsax: 0.5, penaltyScore: -1.12 }), -0.62);
  // Saved box score from before goalie penalties counted: the line's charge comes in on refresh.
  const detail = { players: { away: { goalies: [{ id: 1, played: true, goalsAgainst: 2, shotsAgainst: 30, saves: 28, gameScore: 1.2, rating: 8.4 }] }, home: { goalies: [] } } };
  assert.equal(refreshGoalies(detail, [{ id: 1, pos: 'G', xga: 3.2, ga: 2, sa: 30, pc: -2.06 }]), true);
  const g = detail.players.away.goalies[0];
  assert.equal(g.gsax, 1.2); // GSAx itself is unchanged
  assert.equal(g.penaltyScore, -2.06);
  assert.equal(g.gameScore, -0.86);
  assert.equal(g.rating, goalieRating(-0.86));
});

test('goalie penalties from the play-by-play land on the goalie line and the season points', async () => {
  const { fromPbp, goalieSeasonPoints } = await import('../src/seasonStats.js');
  const pbp = {
    id: 2026020548, awayTeam: { id: 2, abbrev: 'NYI' }, homeTeam: { id: 21, abbrev: 'COL' },
    rosterSpots: [{ playerId: 10, teamId: 2, positionCode: 'G', firstName: { default: 'A' }, lastName: { default: 'Goalie' } }, { playerId: 20, teamId: 21, positionCode: 'C', firstName: { default: 'B' }, lastName: { default: 'Skater' } }],
    plays: [
      { typeDescKey: 'shot-on-goal', sortOrder: 1, periodDescriptor: { number: 1, periodType: 'REG' }, details: { goalieInNetId: 10, shootingPlayerId: 20, xCoord: 80, yCoord: 0, shotType: 'wrist', eventOwnerTeamId: 21 } },
      { typeDescKey: 'penalty', sortOrder: 2, periodDescriptor: { number: 3, periodType: 'REG' }, details: { typeCode: 'MAJ', descKey: 'slashing', duration: 5, committedByPlayerId: 10, drawnByPlayerId: 20, eventOwnerTeamId: 2 } },
      { typeDescKey: 'penalty', sortOrder: 3, periodDescriptor: { number: 3, periodType: 'REG' }, details: { typeCode: 'GAM', descKey: 'game-misconduct', duration: 10, committedByPlayerId: 10, eventOwnerTeamId: 2 } },
    ],
  };
  const g = fromPbp(pbp).lines.find((l) => l.id === 10);
  assert.equal(g.pc, -2.06);
  assert.ok(Math.abs(goalieSeasonPoints(g) - (goalieSeasonPoints({ ...g, pc: 0 }) - 2 * 2.06)) < 1e-9);
});
