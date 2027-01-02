// A goal in words, for the written recap: how the play developed and where the shot came from.
// Reads the play-by-play shot list and, when the goal has one, the NHL tracking sprite (10 frames a
// second, 12 units a foot, x 0..2400, goal lines at 132 and 2268, puck under key "1"). Only says what
// the positions clearly show; anything doubtful is left out. Pure (no DOM, no fetching).
import { lineCrossing } from './shotSpeed.js';
import { seeded, poss } from './gameStory.js';

const U = 12;
const MID_Y = 510;
const NEAR = 5 * U; // puck this close to a player = on his stick
const BLUE = [900, 1500];

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const last = (n) => String(n ?? '').trim().split(/\s+/).slice(1).join(' ') || String(n ?? '');

// Ways to finish a goal, as what the scorer did (they follow the name): (goalie, " from the slot" or "").
// The wrist shot is most goals, so its lines leave the shot type out.
const FINISH = {
  wrist: [
    (k, at) => `beat ${k}${at}`,
    (k, at) => `picked a spot${at}`,
    (k, at) => `fired one past ${k}${at}`,
    (k, at) => `found the net${at}`,
    (k, at) => `let one go${at} that ${k} could not stop`,
    (k, at) => `slipped one by ${k}${at}`,
    (k, at) => `made no mistake${at}`,
    (k, at) => `scored${at}`,
  ],
  snap: [
    (k, at) => `snapped one past ${k}${at}`, (k, at) => `beat ${k} with a quick release${at}`, (k, at) => `snapped it home${at}`,
    (k, at) => `whipped a snap shot in${at}`, (k, at) => `got it off before ${k} was set${at}`, (k, at) => `ripped one by ${k}${at}`,
    (k, at) => `had a snap shot sneak past ${k}${at}`, (k, at) => `caught ${k} with a snapper${at}`,
  ],
  slap: [(k, at) => `hammered a slap shot in${at}`, (k, at) => `wound up${at} and blasted it past ${k}`],
  backhand: [(k, at) => `beat ${k} on the backhand${at}`, (k, at) => `lifted in a backhand${at}`],
  'tip-in': [(k, at) => `tipped one past ${k}${at}`, (k, at) => `got a stick on the puck${at} and steered it in`],
  deflected: [(k, at) => `deflected one past ${k}${at}`, (k, at) => `redirected the puck in${at}`],
  'wrap-around': [() => 'came around the net and tucked it in', (k) => `beat ${k} to the post on a wraparound`],
  poke: [(k, at) => `poked a loose puck home${at}`, (k, at) => `jabbed it past ${k}${at}`],
  bat: [(k, at) => `batted it out of the air and in${at}`],
  'between-legs': [(k, at) => `pulled off a between-the-legs finish${at}`],
  cradle: [(k, at) => `scooped it in lacrosse style${at}`],
};
/** "the right circle", "the slot", "the point" from shot-list coordinates (away shoots left, home right). */
export function shotSpot(shot) {
  if (!shot || shot.x == null) return null;
  const dir = shot.team === 'home' ? 1 : -1;
  const out = 89 - shot.x * dir; // feet out from the goal line
  const left = shot.y * dir; // + = shooter's left
  const side = left > 0 ? 'left' : 'right';
  const wide = Math.abs(left);
  if (out > 70) return 'long range';
  if (out < 0) return 'behind the net';
  if (out <= 9 && wide <= 9) return 'the top of the crease';
  if (out <= 28 && wide <= 10) return 'the slot';
  if (out <= 40 && wide <= 10) return 'the high slot';
  if (out > 40) return wide <= 10 ? 'the middle of the point' : `the ${side} point`;
  if (out <= 12) return `a sharp angle on the ${side} side`;
  return `the ${side} circle`;
}

/** The goal's own entry in the shot list. */
export const goalShot = (game, g) => (game.shots ?? []).find((s) => s.kind === 'goal' && s.period === g.period && s.time === g.time && s.shooterId === g.scorer?.id) ?? null;

/** Another shot by the same team in the three seconds before this one: a rebound goal. */
export function reboundFrom(game, shot) {
  if (!shot) return null;
  return (game.shots ?? []).filter((s) => s.team === shot.team && s.kind === 'sog' && s.elapsed <= shot.elapsed && shot.elapsed - s.elapsed <= 3).at(-1) ?? null;
}

/** What the tracking frames show about a goal, or null. { rush, zoneSecs, odd, pass, quick, screen, goalieMoved } */
export function readSprite(data, { scorerId, assistId, goalieId } = {}) {
  const frames = data?.frames;
  const players = data?.players;
  if (!frames?.length || !players) return null;
  const goal = lineCrossing(frames);
  if (goal == null) return null;
  const keyOf = (id) => Object.keys(players).find((k) => players[k][2] === id);
  const puck = (i) => frames[i]?.['1'];
  const scorer = keyOf(scorerId);
  if (!scorer || !puck(goal)) return null;
  const right = puck(goal)[0] > 1200; // which net
  const net = [right ? 2268 : 132, MID_Y];
  const inZone = (p) => (right ? p[0] >= BLUE[1] : p[0] <= BLUE[0]);
  const has = (key, i) => frames[i]?.[key] && puck(i) && dist(frames[i][key], puck(i)) <= NEAR;

  // The release: the last frame the scorer had the puck before it went in.
  let rel = goal;
  while (rel > 0 && !has(scorer, rel)) rel--;
  if (!has(scorer, rel) || goal - rel > 25) return null;
  const out = {};

  // How long the puck had been in the attacking zone.
  let entry = rel;
  while (entry > 0 && puck(entry - 1) && inZone(puck(entry - 1))) entry--;
  if (inZone(puck(rel)) && entry > 0 && puck(entry - 1)) {
    const secs = (goal - entry) / 10;
    if (secs <= 5) {
      out.rush = true;
      // Skaters level with or ahead of the puck as it crossed the line.
      const team = players[scorer][0];
      const ahead = (p) => (right ? p[0] >= puck(entry)[0] - 8 * U : p[0] <= puck(entry)[0] + 8 * U);
      let a = 0; let d = 0;
      for (const [k, v] of Object.entries(players)) {
        const pos = frames[entry][k];
        if (!pos || k === '1' || !ahead(pos)) continue;
        if (v[2] === goalieId || dist(pos, net) < 4 * U) continue;
        if (v[0] === team) a++; else d++;
      }
      if (a >= 1 && a <= 3 && d < a) out.odd = d === 0 && a === 1 ? 'breakaway' : `${a}-on-${d}`;
      else if (a === 2 && d === 2) out.odd = null;
    } else if (secs >= 12) out.zoneSecs = Math.round(secs);
  }

  // The last pass: where the passer let go of it and where the scorer picked it up.
  const passer = assistId && keyOf(assistId);
  if (passer) {
    let got = rel;
    while (got > 0 && has(scorer, got - 1)) got--;
    let from = got;
    while (from > 0 && !has(passer, from)) from--;
    if (has(passer, from) && got - from <= 30) {
      const a = puck(from); const b = puck(got);
      const behind = right ? a[0] > net[0] : a[0] < net[0];
      const across = Math.abs(a[1] - b[1]) / U;
      const length = dist(a, b) / U;
      if (behind) out.pass = 'behind';
      else if (inZone(a) && across >= 25 && (a[1] - MID_Y) * (b[1] - MID_Y) < 0) out.pass = 'cross';
      else if (length >= 60 && (right ? a[0] < 1200 : a[0] > 1200)) out.pass = 'stretch';
      else if (inZone(a) && dist(a, net) / U > 45) out.pass = 'point';
      out.quick = rel - got <= 4;
    }
  }

  // Traffic: an attacker between the shooter and the net, close to the crease.
  const from = puck(rel);
  if (dist(from, net) / U >= 22) {
    const dx = net[0] - from[0]; const dy = net[1] - from[1];
    for (const [k, v] of Object.entries(players)) {
      const p = frames[rel][k];
      if (!p || k === scorer || v[0] !== players[scorer][0]) continue;
      const t = ((p[0] - from[0]) * dx + (p[1] - from[1]) * dy) / (dx * dx + dy * dy);
      if (t <= 0 || t >= 1 || dist(p, net) / U > 15) continue;
      if (dist(p, [from[0] + t * dx, from[1] + t * dy]) / U <= 3) { out.screen = v[2]; break; }
    }
  }
  return out;
}

const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const secondsIn = (t) => { const [m, sec] = String(t).split(':').map(Number); return m * 60 + sec; };
const inNet = (g) => g.tags?.includes('EN');

/** How the moment is placed: soon after the last goal, or where in the period it came. '' leaves it unsaid. */
function when(game, g, nth, v) {
  const prev = nth > 0 ? game.scoring[nth - 1] : null;
  const t = secondsIn(g.time);
  const gap = prev && prev.period === g.period ? t - secondsIn(prev.time) : null;
  if (gap != null && gap <= 45) return v([`Just ${gap} seconds later,`, `Only ${gap} seconds after that,`, `${gap} seconds later,`, `The reply, if you can call ${gap} seconds a wait, was quick:`], 'quick');
  if (gap != null && gap <= 100) return v(['About a minute later,', 'Barely a minute later,', 'Before the crowd had settled,', 'Moments later,', 'It did not take long for more:'], 'soon');
  if (!/^\d$/.test(String(g.period))) return v([`Just ${g.time} into overtime,`, `${g.time} into the extra session,`, `With ${g.time} gone in overtime,`], 'ot');
  if (t <= 120) return v(['Right out of the gate,', 'Early in the period,', 'Before the period was two minutes old,', 'Fresh off the faceoff,'], 'early');
  if (t >= 1140) return v(['In the final minute of the period,', 'Just before the horn,', 'With seconds running out in the period,'], 'last');
  if (t >= 900) return v(['Late in the period,', 'With the period winding down,', 'Down the stretch of the period,', `At ${g.time},`, ''], 'late');
  if (t >= 420 && t <= 780) return v(['Midway through,', 'Around the halfway point,', 'Near the middle of the period,', `At ${g.time},`, ''], 'mid');
  return v([`At ${g.time},`, `${g.time} into the period,`, '', ''], 'other');
}

/** What the goal did to the score, worded to follow the finish. score: "2-1"; team: "the Wild"; by: goals still behind. */
function after({ kind, score, team, by }, v) {
  const lists = {
    open: [' to open the scoring', ` to get ${team} on the board`, ' for the first goal of the night', `, and ${team} had the early edge`, ' to break the ice', ''],
    tie: [` to tie it ${score}`, ` to pull even at ${score}`, `, and it was ${score}`, ` to level things`, `, knotting it at ${score}`],
    ahead: [` to put ${team} ahead ${score}`, ` for a ${score} lead`, `, and ${team} were in front`, ` to tip the game ${team}’ way`, `, making it ${score} for ${team}`],
    extend: [` to make it ${score}`, `, stretching the lead to ${score}`, `, and it was ${score}`, ` for a ${score} cushion`, ''],
    cut: [` to pull ${team} back within ${by}`, ` to cut the gap to ${by}`, `, giving ${team} some life`, `, and ${team} were only ${by} back`],
  };
  return kind ? v(lists[kind], `after-${kind}`).replace(`${team}’ way`, `${poss(team)} way`) : '';
}

/**
 * A goal told in one or two sentences. result: what it did to the score, as "to tie it 1-1".
 * nameOf(id) gives a player's full name; say(id, name) gives the full name the first time and the last name after.
 */
export function goalSentence(game, g, data, { result, nameOf, say = (id, name) => name }) {
  const shot = goalShot(game, g);
  // Step through each list by the goal's place in the game, so no wording comes back until the list runs out.
  const nth = Math.max(0, (game.scoring ?? []).findIndex((x) => x.period === g.period && x.time === g.time && x.scorer?.id === g.scorer?.id));
  const v = (list, salt = '') => list[(nth + Math.floor(seeded(game.id ?? '', salt) * list.length)) % list.length];
  const who = say(g.scorer.id, g.scorer.fullName);
  const [a1] = g.assists ?? [];
  const helper = a1 ? say(a1.id, a1.fullName) : null;
  const s = data ? readSprite(data, { scorerId: g.scorer.id, assistId: a1?.id, goalieId: shot?.goalieId }) : null;
  const opener = when(game, g, nth, v);
  const strength = g.tags?.includes('PPG') ? ' on the power play' : g.tags?.includes('SHG') ? ' while shorthanded' : '';
  const end = result ? after(result, v) : '';

  if (inNet(g)) return `${opener} ${who} ${v(['hit the empty net', 'added one into the empty cage', 'scored with the goalie pulled', 'cashed the empty-netter'], 'en')}${strength}${end}.`;

  let spot = shotSpot(shot);
  const angle = /^a sharp angle on the (left|right) side$/.exec(spot ?? '');
  if (angle) spot = v([spot, `a tight angle on the ${angle[1]}`, `down low on the ${angle[1]} side`, `near the ${angle[1]} goal line`], 'angle');
  else if (spot === 'the slot') spot = v(['the slot', 'the slot', 'the middle of the ice', 'between the circles'], 'slot');
  else if (spot === 'the top of the crease') spot = v(['the top of the crease', 'right on the doorstep', 'in tight'], 'crease');
  const at = !spot ? '' : /^(right on|in tight|down low|near)/.test(spot) ? ` ${spot}` : ` from ${spot}`;
  const type = g.shotType ?? shot?.shotType ?? 'wrist';
  const keeperFull = nameOf(shot?.goalieId);
  const keeper = '{keeper}';
  const reb = reboundFrom(game, shot);
  const rebName = reb && reb.shooterId !== g.scorer.id ? nameOf(reb.shooterId) : null;
  const did = rebName
    ? `pounced on the rebound of ${poss(say(reb.shooterId, rebName))} shot${at}`
    : v(FINISH[type] ?? FINISH.wrist, type)(keeper, at)
      // Named only when the line uses it, so the full name lands on the first mention.
      .replace(keeper, () => (keeperFull ? say(shot.goalieId, keeperFull) : 'the goalie'));
  const screener = s?.screen && nameOf(s.screen) ? say(s.screen, nameOf(s.screen)) : null;
  const screen = screener ? v([`, with ${screener} screening the goalie`, `, through a ${screener} screen`, `, while ${screener} blocked the view`, `, with ${screener} planted at the crease`], 'screen') : '';

  const pass = helper && {
    behind: v([`${helper} found ${who} from behind the net`, `${helper} centred it from behind the goal to ${who}`, `${helper} worked it out from behind the net to ${who}`], 'behind'),
    cross: v([`${helper} threaded a pass across the ice to ${who}`, `${helper} went cross-ice to ${who}`, `${helper} swung it over to ${who}`, `${helper} hit ${who} on the far side`], 'cross'),
    stretch: v([`${helper} sent a long pass ahead to ${who}`, `${helper} sprang ${who}`, `${helper} hit ${who} in stride up the ice`], 'stretch'),
    point: v([`${helper} slid the puck down from up high to ${who}`, `${helper} dished from the blue line to ${who}`, `${helper} fed it down low to ${who}`], 'point'),
  }[s?.pass];
  const odd = s?.odd && s.odd !== 'breakaway' ? v([`on a ${s.odd} rush`, `on a ${s.odd} break`, `with numbers, ${s.odd},`, `off a ${s.odd}`], 'odd') : null;
  const rush = s?.odd === 'breakaway' ? 'on a breakaway' : odd ?? (s?.rush ? v(['off the rush', 'in transition', 'on the counter', 'coming the other way'], 'rush') : null);

  if (pass) {
    const lead = [opener, odd && s.pass !== 'stretch' ? `${odd.replace(/,$/, '')},` : '', pass].filter(Boolean).join(' ');
    const then = s.quick && nth % 2 === 0 ? v([', who wasted no time and', ', who quickly', ', and in one motion the shooter', ', who did not wait and'], 'then') : v([', who', ', who then', ', and the finisher'], 'then2');
    return cap(`${lead}${then.replace('the shooter', last(who)).replace('the finisher', last(who))} ${did}${strength}${end}${screen}.`);
  }
  if (rush) {
    const feed = helper && !(rebName && reb.shooterId === a1.id) ? v([`, set up by ${helper},`, `, with help from ${helper},`, `, taking ${poss(helper)} pass,`], 'rfeed') : '';
    return cap((s.odd === 'breakaway'
      ? [opener, `${who} ${v(['broke away alone', 'got in all alone', 'slipped behind everyone', 'was gone on a breakaway'], 'away')}${feed} and ${did}${end}.`]
      : [opener, `${who}${feed} ${did}${strength} ${rush.replace(/,$/, '')}${end}${screen}.`]).filter(Boolean).join(' '));
  }
  const grind = s?.zoneSecs ? v(['after a long shift of pressure,', 'with the defence hemmed in,', 'after the puck would not leave the zone,'], 'grind') : '';
  const feed = helper && !(rebName && reb.shooterId === a1.id) ? v([`took a pass from ${helper} and `, '', `worked off ${helper} and `, '', `collected ${poss(helper)} feed and `], 'feed') : '';
  const credit = helper && !feed && !(rebName && reb.shooterId === a1.id) ? v([` ${helper} set it up.`, ` ${helper} made the pass.`, ` The helper went to ${helper}.`, ` It started with ${helper}.`, ` ${helper} did the setup work.`, ''], 'credit') : '';
  return `${cap([opener, grind, who].filter(Boolean).join(' '))} ${feed}${did}${strength}${end}${screen}.${credit}`;
}
