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
    (k, at) => `{beat|got the better of|solved|got one past} ${k}${at}`,
    (k, at) => `{picked a spot|found a gap|found room|found an opening}${at}`,
    (k, at) => `{fired|sent|drove|zipped} {one|the puck|a shot} past ${k}${at}`,
    (k, at) => `{found the net|found the twine|lit the lamp|hit the target}${at}`,
    (k, at) => `{let one go|let fly|unloaded|released a shot}${at} that ${k} {could not stop|had no answer for|never got a handle on|could only wave at}`,
    (k, at) => `{slipped|squeezed|sneaked|tucked} {one|the puck|a shot} {by|past} ${k}${at}`,
    (k, at) => `{made no mistake|did not miss|converted|delivered}${at}`,
    (k, at) => `{scored|struck|connected|cashed in}${at}`,
    (k, at) => `{put|steered|placed} it {beyond|out of reach of|where it could not be touched by} ${k}${at}`,
    (k, at) => `{left|had} ${k} {looking back into the net|fishing the puck out|beaten|frozen} after {a shot|a clean look|a strike}${at}`,
    (k, at) => `{took aim|squared up|looked up}${at} and {did the rest|beat ${k}|found the mesh}`,
    (k, at) => `{wasted|squandered} {none of|nothing from} the {chance|opportunity|opening}${at}`,
],
  snap: [
    (k, at) => `{snapped|flicked|whipped} {one|the puck|a shot} {past|by} ${k}${at}`,
    (k, at) => `{beat|fooled|surprised} ${k} with {a quick release|a fast release|a sudden snap}${at}`,
    (k, at) => `{snapped|whipped|zipped} it {home|in|into the net}${at}`,
    (k, at) => `{whipped|snapped|flung} a {snap shot|quick shot|sharp shot} in${at}`,
    (k, at) => `{got it off|let it go|had it gone} before ${k} {was set|could square up|had moved|could react}${at}`,
    (k, at) => `{ripped|rifled|zipped} one {by|past|through} ${k}${at}`,
    (k, at) => `had a {snap shot|quick one|quick release} {sneak|slip|skip} past ${k}${at}`,
    (k, at) => `{caught ${k} with|stung ${k} with|got ${k} with} {a snapper|a quick flick|a fast one}${at}`,
],
  slap: [
    (k, at) => `{hammered|crushed|pounded|blasted} a {slap shot|slapper|big drive} {in|home}${at}`,
    (k, at) => `{wound up|leaned into one|loaded up|stepped into it}${at} and {blasted|drilled|thundered} it past ${k}`,
    (k, at) => `{teed it up|let the big one go|swung hard}${at}, {too heavy|too fast|too much} for ${k}`,
    (k, at) => `sent a {rocket|missile|bomb} {past|by|through} ${k}${at}`,
],
  backhand: [
    (k, at) => `{beat|fooled|got past} ${k} {on|with} the backhand${at}`,
    (k, at) => `{lifted|roofed|flipped|scooped} {in a backhand|a backhander home}${at}`,
    (k, at) => `{went to|switched to|turned to} the backhand and {slid it past|put it by|tucked it behind} ${k}${at}`,
],
  'tip-in': [
    (k, at) => `{tipped|redirected|nudged} {one|the puck|a shot} past ${k}${at}`,
    (k, at) => `{got a stick on|got a blade on|touched} the puck${at} and {steered|guided|directed} it in`,
    (k, at) => `{changed its path|altered its course|got just enough of it}${at} to {beat|fool|wrong-foot} ${k}`,
],
  deflected: [
    (k, at) => `{deflected|tipped|redirected} one past ${k}${at}`,
    (k, at) => `{redirected|steered|bent} the puck {in|home}${at}`,
    (k, at) => `{had it glance in|got a piece of it|got a touch}${at}, {wrong-footing|leaving no chance for|leaving nothing for} ${k}`,
],
  'wrap-around': [
    () => '{came|swooped|circled|raced} around the net and {tucked|stuffed|jammed} it in',
    (k) => `{beat|raced} ${k} to the {post|far post|corner of the crease} on a wraparound`,
],
  poke: [
    (k, at) => `{poked|prodded|shovelled|swatted} a loose puck {home|in}${at}`,
    (k, at) => `{jabbed|poked|nudged|whacked} it past ${k}${at}`,
],
  bat: [
    (k, at) => `{batted|swatted|knocked} it {out of the air|down from mid-air} and {in|past ${k}}${at}`,
],
  'between-legs': [
    (k, at) => `{pulled off|produced|tried and landed} a between-the-legs {finish|move|goal}${at}`,
],
  cradle: [
    (k, at) => `{scooped it in lacrosse style|pulled the lacrosse move|cradled it up and in}${at}`,
],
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
  if (gap != null && gap <= 45) return v([
`{Just|Only|A mere} ${gap} seconds later,`, `{Only|Just} ${gap} seconds after that,`, `${gap} seconds {later|on|afterwards},`, `{The reply|The answer|The response}, if you can call ${gap} seconds a wait, was {quick|swift|immediate}:`, `With {barely|hardly|scarcely} ${gap} seconds gone since the last one,`, `The {horn|crowd|building} had {barely|hardly|only just} {settled|quieted|calmed}, and {just|only} ${gap} seconds later`
], 'quick');
  if (gap != null && gap <= 100) return v([
'{About|Roughly|Just over} a minute later,', '{Barely|Hardly|Scarcely} a minute {later|on|afterwards},', 'Before the {crowd|building} had {settled|sat back down|caught its breath},', '{Moments|Shortly|Not long} {later|after},', 'It did not take long for {more|another|the next one}:', 'The {next|following} {shift|rush} {brought more|paid off too}:', '{Soon|Quickly} {enough|after that},'
], 'soon');
  if (!/^\d$/.test(String(g.period))) return v([
`{Just|Only} ${g.time} into overtime,`, `${g.time} into the {extra session|extra period|overtime frame},`, `With ${g.time} {gone|played|run off} in overtime,`, `At ${g.time} of {overtime|the extra period|the bonus session},`, `{The extra period|Overtime} had {run|gone} ${g.time},`
], 'ot');
  if (t <= 120) return v([
'{Right out of the gate|Straight from the opening draw|Almost at once},', '{Early|Very early} in the {period|frame},', 'Before the period was two minutes old,', '{Fresh|Straight} off the {faceoff|opening draw},', 'With the {ice still fresh|period barely under way|clock hardly moving},', 'It took {hardly any|very little|no} time:', '{Wasting|Losing} no time,', 'In the {opening|first} {couple of minutes|moments},'
], 'early');
  if (t >= 1140) return v([
'In the {final|last|dying} minute of the period,', '{Just|Right} before the {horn|buzzer},', 'With {seconds|moments} {running out|left|to spare} in the period,', 'As the period {wound down|ran out|drew to a close},', 'With the clock {almost|nearly} {out|at zero},', '{Beating|Racing} the {horn|buzzer},'
], 'last');
  if (t >= 900) return v([
'{Late|Deep} in the {period|frame},', 'With the period {winding down|getting short|running down},', '{Down|Into} the stretch of the period,', `At ${g.time},`, '', '{Late on|Later on},', 'With {under|less than} five minutes left in the period,', '{Approaching|Nearing} the {break|end of the period},', 'As the period {wore on|moved along},'
], 'late');
  if (t >= 420 && t <= 780) return v([
'{Midway|Halfway} through,', '{Around|Near|Right about} the {halfway|midway} {point|mark},', '{Near|Around} the middle of the {period|frame},', `At ${g.time},`, '', 'With the period {half gone|at its midpoint},', '{Smack|Right} in the middle of the period,'
], 'mid');
  return v([`At ${g.time},`, `${g.time} into the {period|frame},`, '', '', `With ${g.time} {gone|played|off the clock},`, `At the ${g.time} mark,`], 'other');
}

/** What the goal did to the score, worded to follow the finish. score: "2-1"; team: "the Wild"; by: goals still behind. */
function after({ kind, score, team, by }, v) {
  const lists = {
    open: [
' to {open the scoring|get things started|start the scoring}', ` to {get ${team} on the board|put ${team} in front|give ${team} the first goal}`, ' for the {first goal|opening goal} of the {night|game|contest}', `, and ${team} had the {early edge|first word|early jump}`, ' to {break the ice|break the deadlock|end the stalemate}', '', `, {handing|giving} ${team} a 1-0 lead`, ' to draw first blood'
],
    tie: [
` to {tie it|even it|square it} ${score}`, ` to {pull even|draw level|get back even} at ${score}`, `, and it was {${score}|all square|tied again}`, ` to {level things|even things up|wipe out the deficit}`, `, {knotting|squaring|tying} it at ${score}`, `, {erasing|wiping out} the {deficit|lead}`, `, and {the game|it} was {up for grabs|anyone’s again|back to even}`
],
    ahead: [
` to {put|send|move} ${team} {ahead|in front} ${score}`, ` for a ${score} {lead|edge|advantage}`, `, and ${team} were {in front|ahead|on top}`, ` to {tip|swing|turn} the game ${team}’ way`, `, making it ${score} for ${team}`, `, {handing|giving} ${team} the {lead|advantage|upper hand}`, `, which put ${team} {up|ahead} ${score}`
],
    extend: [
` to {make it|push it to|run it to} ${score}`, `, {stretching|extending|padding} the lead to ${score}`, `, and it was ${score}`, ` for a ${score} {cushion|lead|advantage}`, '', `, {widening|opening up} the {gap|margin}`, `, {adding to|building on} the {lead|advantage}`, `, and the scoreboard read ${score}`
],
    cut: [
` to {pull|bring|drag} ${team} {back within|to within} ${by}`, ` to {cut|trim|slice} the {gap|deficit} to ${by}`, `, giving ${team} {some life|a pulse|fresh hope}`, `, and ${team} were only ${by} back`, `, {keeping|leaving} ${team} {in it|within reach|in the hunt}`, ` to {get one back|stop the slide|answer for ${team}}`
],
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

  if (inNet(g)) return `${opener} ${who} ${v(['{hit|found|filled} the empty {net|cage}', '{added|dropped|slid} one into the {empty cage|vacant net|open net}', 'scored with the {goalie pulled|net empty|other goalie on the bench}', '{cashed|banked|collected} the empty-netter', '{sealed|iced|settled} it with an empty-net goal'], 'en')}${strength}${end}.`;

  let spot = shotSpot(shot);
  const angle = /^a sharp angle on the (left|right) side$/.exec(spot ?? '');
  if (angle) spot = v([spot, `a {tight|tough|narrow} angle on the ${angle[1]}`, `down low on the ${angle[1]} side`, `near the ${angle[1]} goal line`], 'angle');
  else if (spot === 'the slot') spot = v(['the slot', '{prime ice|the heart of the slot|dead centre}', 'the middle of the ice', 'between the circles'], 'slot');
  else if (spot === 'the top of the crease') spot = v(['the top of the crease', 'right on the doorstep', 'in tight', 'in close'], 'crease');
  const at = !spot ? '' : /^(right on|in tight|in close|down low|near)/.test(spot) ? ` ${spot}` : ` from ${spot}`;
  const type = g.shotType ?? shot?.shotType ?? 'wrist';
  const keeperFull = nameOf(shot?.goalieId);
  const keeper = '~K~';
  const reb = reboundFrom(game, shot);
  const rebName = reb && reb.shooterId !== g.scorer.id ? nameOf(reb.shooterId) : null;
  const did = rebName
    ? v([`{pounced on|jumped on|snapped up} the rebound of ${poss(say(reb.shooterId, rebName))} shot${at}`,
      `{cleaned up|finished off|buried} the {loose puck|leftovers} after ${poss(say(reb.shooterId, rebName))} {try|attempt|shot}${at}`,
      `{followed up|got to the scraps of} ${poss(say(reb.shooterId, rebName))} {shot|drive}${at} and {scored|knocked it in}`], 'reb')
    : v(FINISH[type] ?? FINISH.wrist, type)(keeper, at)
      // Named only when the line uses it, so the full name lands on the first mention.
      .replaceAll(keeper, () => (keeperFull ? say(shot.goalieId, keeperFull) : 'the goalie'));
  const screener = s?.screen && nameOf(s.screen) ? say(s.screen, nameOf(s.screen)) : null;
  const screen = screener ? v([
`, with ${screener} {screening the goalie|in the goalie’s eyes|taking away the view}`, `, through a ${screener} screen`, `, while ${screener} {blocked|took away} the {view|sightline}`, `, with ${screener} {planted|parked|stationed} {at the crease|in front}`, `, as ${screener} {provided the traffic|got in the way of the goalie’s look}`
], 'screen') : '';

  const pass = helper && {
    behind: v([
`${helper} {found|picked out|located} ${who} from behind the net`, `${helper} {centred|fed|sent} it from behind the goal to ${who}`, `${helper} {worked|moved|slipped} it out from behind the net to ${who}`, `from behind the net, ${helper} {set the table for|served one up to|spotted} ${who}`
], 'behind'),
    cross: v([
`${helper} {threaded|zipped|slid} a pass across the ice to ${who}`, `${helper} {went|fired it|looked} cross-ice to ${who}`, `${helper} {swung|switched|shipped} it over to ${who}`, `${helper} {hit|found|picked out} ${who} on the far side`, `${helper} sent it {across the grain|through the middle of the zone} to ${who}`
], 'cross'),
    stretch: v([
`${helper} {sent|launched|fired} a long pass {ahead to|up to} ${who}`, `${helper} {sprang|released|freed} ${who}`, `${helper} {hit|caught|found} ${who} in stride up the ice`, `${helper} {flipped|moved} the puck {a long way|well up the ice} to ${who}`
], 'stretch'),
    point: v([
`${helper} {slid|moved|worked} the puck down from up high to ${who}`, `${helper} {dished|passed} from the blue line to ${who}`, `${helper} {fed|dropped} it down low to ${who}`, `${helper} {spotted|found} ${who} {from|with a pass from} the point`
], 'point'),
  }[s?.pass];
  const odd = s?.odd && s.odd !== 'breakaway' ? v([
`on a ${s.odd} {rush|break|chance}`, `with numbers, ${s.odd},`, `off a ${s.odd} {rush|break}`, `{skating|attacking} ${s.odd}`
], 'odd') : null;
  const rush = s?.odd === 'breakaway' ? 'on a breakaway' : odd ?? (s?.rush ? v([
'{off|on} the rush', 'in transition', 'on the {counter|counterattack}', 'coming {the other way|back the other way}', 'on a quick {break|turnaround}', 'with {speed through the neutral zone|pace off the transition}'
], 'rush') : null);

  if (pass) {
    const lead = [opener, odd && s.pass !== 'stretch' ? `${odd.replace(/,$/, '')},` : '', pass].filter(Boolean).join(' ');
    const then = s.quick && nth % 2 === 0 ? v([
', who {wasted no time|did not hesitate|needed no second look} and', ', who {quickly|instantly|immediately}', ', and in one motion the shooter', ', who {did not wait|did not dust it off} and'
], 'then') : v([
', who', ', who then', ', and the finisher', ', who {promptly|duly}', ', and from there the shooter'
], 'then2');
    return cap(`${lead}${then.replace('the shooter', last(who)).replace('the finisher', last(who)).replace('the shooter', last(who))} ${did}${strength}${end}${screen}.`);
  }
  if (rush) {
    const feed = helper && !(rebName && reb.shooterId === a1.id) ? v([
`, {set up|teed up} by ${helper},`, `, with {help|an assist} from ${helper},`, `, {taking|collecting|accepting} ${poss(helper)} {pass|feed},`, `, on a {pass|dish|feed} from ${helper},`, `, after ${helper} {moved it ahead|made the play},`
], 'rfeed') : '';
    return cap((s.odd === 'breakaway'
      ? [opener, `${who} ${v([
'{broke away alone|broke in all alone}', 'got in all alone', '{slipped|got} behind everyone', 'was {gone|off} on a breakaway', 'found {nothing but open ice|a clear path to the net}'
], 'away')}${feed} and ${did}${end}.`]
      : [opener, `${who}${feed} ${did}${strength} ${rush.replace(/,$/, '')}${end}${screen}.`]).filter(Boolean).join(' '));
  }
  const grind = s?.zoneSecs ? v([
'after a {long|sustained|heavy} shift of pressure,', 'with the defence {hemmed in|pinned|stuck},', 'after the puck would not leave the zone,', 'after {wearing down|tiring out} the defence,', 'at the end of a long {siege|spell of pressure},'
], 'grind') : '';
  const feed = helper && !(rebName && reb.shooterId === a1.id) ? v([`{took|accepted} a pass from ${helper} and `, '', `{worked|played} off ${helper} and `, '', `{collected|gathered|corralled} ${poss(helper)} {feed|pass|dish} and `], 'feed') : '';
  const credit = helper && !feed && !(rebName && reb.shooterId === a1.id) ? v([
` ${helper} {set it up|laid it on|provided the pass}.`, ` ${helper} {made|delivered|supplied} the {pass|feed}.`, ` The {helper|assist} went to ${helper}.`, ` It {started|began} with ${helper}.`, ` ${helper} did the {setup|spade} work.`, ` Credit ${helper} with the {setup|assist|playmaking}.`, ` ${helper} {had a hand in|helped build} that one.`, ''
], 'credit') : '';
  return `${cap([opener, grind, who].filter(Boolean).join(' '))} ${feed}${did}${strength}${end}${screen}.${credit}`;
}
