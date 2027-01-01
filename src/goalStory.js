// A goal in words, for the written recap: how the play developed and where the shot came from.
// Reads the play-by-play shot list and, when the goal has one, the NHL tracking sprite (10 frames a
// second, 12 units a foot, x 0..2400, goal lines at 132 and 2268, puck under key "1"). Only says what
// the positions clearly show; anything doubtful is left out. Pure (no DOM, no fetching).
import { lineCrossing } from './shotSpeed.js';
import { pickOne } from './gameStory.js';

const U = 12;
const MID_Y = 510;
const NEAR = 5 * U; // puck this close to a player = on his stick
const BLUE = [900, 1500];

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const last = (n) => String(n ?? '').trim().split(/\s+/).slice(1).join(' ') || String(n ?? '');
const ARTICLE = { wrist: 'a wrist shot', snap: 'a snap shot', slap: 'a slap shot', backhand: 'a backhand', 'tip-in': 'a tip', deflected: 'a deflection', 'wrap-around': 'a wraparound', poke: 'a poke at a loose puck', bat: 'a bat out of the air', 'between-legs': 'a between-the-legs move', cradle: 'a lacrosse-style scoop' };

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

/**
 * One or two sentences about a goal. lead: how it changed the score ("opened the scoring" etc.).
 * nameOf(id) gives a player's full name.
 */
export function goalSentence(game, g, data, { lead, nameOf }) {
  const shot = goalShot(game, g);
  const who = g.scorer.fullName;
  const ln = last(who);
  const [a1] = g.assists ?? [];
  const s = data ? readSprite(data, { scorerId: g.scorer.id, assistId: a1?.id, goalieId: shot?.goalieId }) : null;
  const empty = g.tags?.includes('EN');
  const reb = reboundFrom(game, shot);
  const spot = shotSpot(shot);
  const type = ARTICLE[g.shotType ?? shot?.shotType] ?? 'a shot';

  const keeper = last(nameOf(shot?.goalieId) ?? '') || 'the goalie';
  let setup = '';
  const key = `${g.period}${g.time}`;
  const v = (list) => pickOne(game.id ?? '', key, list);
  if (s?.odd === 'breakaway') setup = `${ln} got loose on a breakaway`;
  else if (s?.odd) setup = v([`It came on a ${s.odd} rush`, `The chance started as a ${s.odd} break`, `They attacked ${s.odd}`]);
  else if (s?.rush) setup = v(['It came off the rush', 'The play came straight up the ice', 'It was a quick strike in transition']);
  else if (s?.zoneSecs) setup = `It came after about ${s.zoneSecs} seconds of pressure in the attacking zone`;
  const feed = a1 && {
    behind: `${last(a1.fullName)} found ${ln} from behind the net`,
    cross: `${last(a1.fullName)} sent a pass across the ice to ${ln}`,
    stretch: `${last(a1.fullName)} sprang ${ln} with a long pass`,
    point: `${last(a1.fullName)} moved it down from up high to ${ln}`,
  }[s?.pass];

  const finish = reb && reb.shooterId !== g.scorer.id
    ? `${ln} was there for the rebound of ${last(nameOf(reb.shooterId) ?? 'a')}’s shot and put it in from ${spot ?? 'in close'}`
    : /tip|deflect/.test(g.shotType ?? '')
      ? `${ln} got a stick on it with ${type}${spot ? ` from ${spot}` : ''}`
      : v([
        `${ln} beat ${keeper} with ${type}${spot ? ` from ${spot}` : ''}`,
        `${ln} buried ${type}${spot ? ` from ${spot}` : ''}`,
        `${ln} found the net with ${type}${spot ? ` from ${spot}` : ''}`,
        `The finish was ${type}${spot ? ` from ${spot}` : ''}`,
      ]);
  const extras = [];
  if (s?.quick && feed) extras.push('getting it off almost as soon as it arrived');
  if (s?.screen && nameOf(s.screen)) extras.push(`with ${last(nameOf(s.screen))} parked in front`);

  const strength = g.tags?.includes('PPG') ? ' on the power play' : g.tags?.includes('SHG') ? ' shorthanded' : '';
  const open = `${who} ${lead}${strength} at ${g.time}.`;
  if (empty) return `${open} It went into an empty net.`;
  const build = [setup, feed].filter(Boolean).join(', and ');
  const credit = !feed && a1 ? v([` ${last(a1.fullName)} set it up.`, ` The pass came from ${last(a1.fullName)}.`, ` ${last(a1.fullName)} had the primary assist.`]) : '';
  return `${open} ${build ? `${build}. ` : ''}${finish}${extras.length ? `, ${extras.join(', ')}` : ''}.${credit}`;
}
