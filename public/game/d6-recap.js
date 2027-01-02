// The recap: a written account of a finished game and a ranked "What decided it" list, made from the
// box score by rules and sentence templates (see src/gameStory.js for the voice rules). Every line carries
// the numbers it rests on, shown as chips and a trace. The preview lives in src/gameStory.js.
import { allSkaters, allGoalies, elapsed, byRating } from './core.js';
import { decisivePenalties } from './d6-penalties.js';
import { shotSummary } from './d4-analytics.js';
import { wonNumbers } from './d6-won.js';

// The wording helpers live in src/gameStory.js. This file stays free of src imports so Node tests can load it
// (public/game/ and src/ sit side by side only on the deployed site); d6-story.js hands them in.
let spin; let seeded; let numWord; let pickOne; let goalsWords; let poss; let goalSentence;
export function initRecap(words) { ({ spin, seeded, numWord, pickOne, goalsWords, poss } = words); if (words.goalSentence) goalSentence = words.goalSentence; }

const other = (s) => (s === 'away' ? 'home' : 'away');
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const pct = (v) => `${Math.round(v * 100)}%`;
const lastName = (n) => String(n ?? '').trim().split(/\s+/).slice(1).join(' ') || String(n ?? '');
const PERIOD = { 1: 'first', 2: 'second', 3: 'third' };
const inPeriod = (p) => (PERIOD[p] ? `in the ${PERIOD[p]}` : 'in overtime');
const plural = (n, one, many) => (n === 1 ? one : many);
const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${numWord(n)} times`);
const list = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const gapWords = (secs) => (secs < 60 ? `${secs} ${plural(secs, 'second', 'seconds')} later` : secs < 100 ? 'about a minute later' : `${numWord(Math.round(secs / 60))} minutes later`);
const timeInto = (g) => `${g.time} into overtime`;

/** Goals in order with the running score, who led and how big the lead was. */
function goalFlow(game) {
  let a = 0; let h = 0;
  return (game.scoring ?? []).filter((g) => g.period !== 'SO').map((g) => {
    const side = g.team === game.away.abbrev ? 'away' : 'home';
    if (side === 'away') a++; else h++;
    return { ...g, side, t: elapsed(g.period, g.time), after: { away: a, home: h }, lead: a === h ? null : a > h ? 'away' : 'home' };
  });
}

/** One sentence for what the best player did: first goal, the winner, assists on the big goals. */
function starClauses(game, best, flow, winner, so) {
  if (best.position === 'G') {
    const shut = best.goalsAgainst === 0;
    return shut ? [`shut out ${game[other(sideOfPlayer(game, best))].commonName.replace(/^/, 'the ')}`] : [`stopped ${best.saves} of ${best.shotsAgainst} shots`];
  }
  const mine = flow.filter((g) => g.scorer?.id === best.id);
  const t = game.linescore.totals;
  let gwg = null;
  if (winner && !so) { let n = 0; const need = t[other(winner)] + 1; gwg = flow.find((g) => g.side === winner && ++n === need) ?? null; }
  const out = [];
  let used = 0;
  if (flow[0] && mine.includes(flow[0])) { out.push('scored the first goal'); used++; }
  if (gwg && mine.includes(gwg) && gwg !== flow[0]) {
    out.push(/OT$/.test(String(gwg.period)) ? `won it ${timeInto(gwg)}` : `scored the winner at ${gwg.time} of the ${PERIOD[gwg.period] ?? 'game'}`);
    used++;
  } else if (gwg && mine.includes(gwg)) used++;
  const rest = mine.length - used;
  if (rest > 0) out.push(rest === 1 ? (used ? 'added another goal' : 'scored a goal') : used ? `scored ${numWord(rest)} more` : `scored ${numWord(rest)} goals`);
  const assisted = flow.filter((g) => (g.assists ?? []).some((x) => x.id === best.id));
  const key = assisted.find((g, i) => { const before = flow[flow.indexOf(g) - 1]?.lead ?? null; return g.lead === null || (g.lead === g.side && before !== g.side); });
  let left = assisted.length;
  if (key) {
    out.push(`set up ${lastName(key.scorer.fullName)}’s ${key.lead === null ? 'tying' : 'go-ahead'} goal`);
    left--;
  }
  if (left > 0) out.push(`had ${key ? 'another ' : ''}${left === 1 ? 'an assist' : `${numWord(left)} assists`}`);
  return out;
}
const sideOfPlayer = (game, p) => (game.players.away.forwards.concat(game.players.away.defense, game.players.away.goalies).some((x) => x.id === p.id) ? 'away' : 'home');

/**
 * The recap for a finished game: { paragraphs, cards } or null. Cards are { kind, label, text, chips, trace }.
 */
export function recapStory(game) {
  // A story that fails must never take the page down: the Story page falls back to its plain sections.
  try {
    const story = buildRecap(game);
    if (!story) return null;
    const seen = new Map();
    const sp = (t) => spin(t, game.id ?? '', seen);
    return { paragraphs: story.paragraphs.map(sp), cards: story.cards.map((c) => ({ ...c, label: sp(c.label), text: sp(c.text) })) };
  } catch (err) { console.warn('Recap failed', err); return null; }
}

function buildRecap(game) {
  if (game?.status?.state !== 'final' || !game.scoring || !game.linescore) return null;
  const id = game.id ?? '';
  const flow = goalFlow(game);
  const t = game.linescore.totals;
  const sa = game.away.score ?? t.away;
  const sh = game.home.score ?? t.home;
  const wSide = (sa === sh ? (t.away === t.home ? null : t.away > t.home ? 'away' : 'home') : sa > sh ? 'away' : 'home');
  if (!wSide) return null;
  const W = wSide; const L = other(W);
  const nick = (s) => game[s].commonName;
  const The = (s) => `The ${nick(s)}`;
  const the = (s) => `the ${nick(s)}`;
  const label = String(game.status.label ?? '');
  const so = /\/SO$/.test(label);
  const ot = /\/OT$/.test(label) || /OT$/.test(flow.at(-1)?.period ?? '');
  const players = [...allSkaters(game), ...allGoalies(game)].filter((p) => p.rating != null).sort(byRating);
  const cands = [];
  const add = (c) => cands.push({ ...c, score: +c.score.toFixed(3) });
  const won = wonNumbers(game);
  const sat = game.shots?.length ? shotSummary(game) : null;

  // How it flowed: ties, lead changes, comebacks.
  let leader = null; let changes = 0; let ties = 0;
  const deficit = { away: 0, home: 0 };
  for (const g of flow) {
    deficit.away = Math.max(deficit.away, g.after.home - g.after.away);
    deficit.home = Math.max(deficit.home, g.after.away - g.after.home);
    if (g.lead === null) ties++;
    if (g.lead && leader && g.lead !== leader) changes++;
    if (g.lead) leader = g.lead;
  }
  let flowSentence = '';
  if (deficit[W] >= 2) flowSentence = pickOne(id, 'back', [`${The(W)} {trailed|were down} by ${numWord(deficit[W])} and came all the way back.`, `{Down|Behind} by ${numWord(deficit[W])}, ${the(W)} {stormed|roared|clawed} back to win.`, `A ${numWord(deficit[W])}-goal hole did not {stop|bother|sink} ${the(W)}.`, `${The(W)} {erased|wiped out|climbed out of} a ${numWord(deficit[W])}-goal deficit.`]);
  else if (changes >= 2 || (ties >= 2 && changes >= 1)) flowSentence = pickOne(id, 'flow', [
`It was a {back-and-forth|seesaw|swinging} {game|affair|contest}: tied ${times(ties)}, with the lead changing hands ${times(changes)}.`,
    `Neither {side|team} could {pull away|break free}. The game was tied ${times(ties)} and the lead changed hands ${times(changes)}.`,
    `{Momentum|Control} {swung|shifted} {all night|throughout}, with the score tied ${times(ties)} and the lead flipping ${times(changes)}.`,
    `{Nothing|Little} came easy: the {teams|sides} were level ${times(ties)} and traded the lead ${times(changes)}.`
]);
  else if (flow.length && flow[0].side === W && changes === 0 && ties === 0) flowSentence = pickOne(id, 'wire', [`${The(W)} scored first and never {trailed|looked back|gave it up}.`, `${The(W)} {led|were in front} from the first goal {on|onwards|to the last}.`, `Once ${the(W)} {got ahead|struck first}, they {never let go|stayed there|were never caught}.`, `${The(W)} {grabbed|took} the lead early in the scoring and {kept it|held on to it}.`]);
  if (deficit[W] >= 2) {
    add({ kind: 'comeback', score: 0.7, label: 'The comeback', text: `${The(W)} trailed by ${numWord(deficit[W])} and came all the way back.`, chips: [`down ${deficit[W]}`, `final ${t.away}-${t.home}`], trace: 'scoring plays, running score' });
  }

  // 1. The best player.
  const best = players[0];
  if (best) {
    const bs = sideOfPlayer(game, best);
    const clauses = starClauses(game, best, flow, W, so);
    const text = clauses.length ? `${best.fullName} ${list(clauses)}.` : `${best.fullName} was the most influential player on the ice, even without a point.`;
    const ln = lastName(best.fullName);
    add({
      kind: 'star', score: 1 + (clauses.length > 1 ? 0.1 : 0) + best.rating / 100, label: pickOne(id, 'star', [`${ln} led the way`, `${ln} stood out`, `${ln} did the most`]),
      text: clauses.length ? `${cap(list(clauses))}.` : text,
      sentence: text, chips: [best.position === 'G' ? `${best.saves} saves` : `${best.goals}G ${best.assists}A`, ...(best.momentum != null ? [`momentum ${best.momentum > 0 ? '+' : ''}${best.momentum.toFixed(1)}`] : [])],
      trace: 'scoring plays, momentum', side: bs,
    });
  }

  // 2. Penalties that turned into goals.
  const pens = [...decisivePenalties(game)].flatMap(([x, why]) => why.filter((w) => w.kind === 'pp-goal').map((w) => ({ x, g: w.goal }))).filter((q) => q.g);
  if (pens.length) {
    const byTeam = new Map();
    for (const q of pens) (byTeam.get(q.x.team) ?? byTeam.set(q.x.team, []).get(q.x.team)).push(q);
    const parts = [];
    for (const [abbrev, qs] of byTeam) {
      const side = abbrev === game.away.abbrev ? 'away' : 'home';
      const bits = qs.map(({ x, g }) => {
        const gap = Math.round(g.t - (elapsed(x.period, x.time)));
        return `${lastName(x.player)}’s ${String(x.infraction ?? 'penalty').toLowerCase()} call ${inPeriod(x.period)} led to ${lastName(g.scorer.fullName)}’s goal ${gapWords(gap)}`;
      });
      const one = qs.length === 1;
      const head = pickOne(id, `pens${side}`, one
        ? [`One ${nick(side)} penalty turned {directly|straight} into a goal`, `The ${nick(side)} paid for a trip to the box`, `A ${nick(side)} penalty {proved|turned out} costly`, `Discipline {hurt|bit} the ${nick(side)}`, `The ${nick(side)} were {punished|made to pay} for a penalty`, `{One|A single} infraction {cost|stung} the ${nick(side)}`]
        : [`${cap(numWord(qs.length))} ${nick(side)} penalties turned {directly|straight} into goals`, `The ${nick(side)} paid {repeatedly|more than once} for penalties`, `Trips to the box cost the ${nick(side)} ${numWord(qs.length)} goals`, `Discipline {cost|stung} the ${nick(side)} again and again`]);
      let t2 = `${head}: ${list(bits)}.`;
      if (side === W && won && won[W].evGoals > won[L].evGoals) t2 += ` Even so, ${the(W)} scored ${numWord(won[W].evGoals)} ${won[W].evGoals === 1 ? 'goal' : 'goals'} at even strength to ${won[L].evGoals ? numWord(won[L].evGoals) : 'none'}.`;
      parts.push({ side, qs, text: t2 });
    }
    const n = pens.length;
    const short = parts.map((p) => `${p.qs.length === 1 ? 'One' : cap(numWord(p.qs.length))} ${nick(p.side)} ${plural(p.qs.length, 'penalty', 'penalties')} became ${poss(the(other(p.side)))} power-play ${plural(p.qs.length, 'goal', 'goals')}${p.side === W && won && won[W].evGoals > won[L].evGoals ? `; ${the(W)} still won even strength ${won[W].evGoals}-${won[L].evGoals}` : ''}.`).join(' ');
    const opps = won ? [won.away.ppOpps, won.home.ppOpps] : [null, null];
    add({
      kind: 'penalties', score: 0.6 + 0.1 * n, label: pickOne(id, 'pen', ['Penalties turned into goals', 'The penalties mattered']),
      text: short, sentence: parts.map((p) => p.text).join(' '),
      chips: [...(won ? [`${game.away.abbrev} PP ${won.away.ppGoals}/${opps[0] ?? '?'}`, `${game.home.abbrev} PP ${won.home.ppGoals}/${opps[1] ?? '?'}`, `even strength ${won.away.evGoals}-${won.home.evGoals}`] : [])],
      trace: 'penalties that led to goals, power play, goals by strength',
    });
  }

  // 3. A power play that went nowhere.
  const ppRow = (game.teamStats ?? []).find((r) => r.key === 'powerPlay');
  const ppTime = (game.teamStats ?? []).find((r) => r.key === 'ppTime');
  for (const s of ['away', 'home']) {
    const [g, o] = String(ppRow?.[s] ?? '').split('/').map(Number);
    if (!Number.isFinite(o) || o < 2 || g !== 0) continue;
    const secs = ppTime?.[`${s}Num`];
    const time = secs ? mmss(secs) : null;
    const chances = o === 2 ? 'either chance' : 'any of them';
    const text = pickOne(id, `dry${s}`, [
`${The(s)} had ${time ? `${time} of power-play time` : `${numWord(o)} power plays`} and did not score on ${chances}.`,
      `${poss(The(s))} power play went 0 for ${o}.`,
      `${The(s)} got {nothing|no return} from ${numWord(o)} tries with the extra skater.`,
      `${numWord(o).replace(/^./, (c) => c.toUpperCase())} power plays came and went for ${the(s)} without a goal.`,
      `${The(s)} {could not|failed to} make ${numWord(o)} power plays count.`,
      `The man advantage {did little for|let down} ${the(s)}, who went 0 for ${o}.`
]);
    add({ kind: 'ppdry', score: 0.35 + 0.06 * o + (s === L ? 0.1 : 0), label: `${nick(s)} power play came up empty`, text: `${time ? `${time} of power-play time` : `${numWord(o)} power plays`}, no goals.`, sentence: text, chips: [`PP 0/${o}`, ...(time ? [`${time} PP time`] : [])], trace: 'team stats: power play, power-play time' });
  }

  // 4. Play and finishing.
  if (won) {
    const w = won[W]; const l = won[L];
    const satW = sat ? sat[W].attempts / (sat.away.attempts + sat.home.attempts || 1) : null;
    const momW = w.momShare;
    let text = null; let short = null; let chips = []; let score = 0;
    if (satW != null && (satW < 0.5 || (momW != null && momW < 0.5)) && w.shooters >= 0.6) {
      const lessPlay = satW < 0.5 ? `${the(L)} had a little more of the puck (${pct(1 - satW)} of shot attempts)` : `${the(L)} had more of the play (${pct(1 - momW)} of the momentum)`;
      text = `${cap(lessPlay)}, but ${poss(the(W))} shooters were {sharper|more clinical|deadlier}, scoring ${goalsWords(w.shooters)} more than {an average|a typical} shooter would have on those chances.`;
      short = `${cap(lessPlay)}, but ${the(W)} finished better.`;
      chips = [`shot attempts ${sat.away.attempts}-${sat.home.attempts}`, ...(momW != null ? [`${game[W].abbrev} momentum ${pct(momW)}`] : []), `shooters ${w.shooters > 0 ? '+' : ''}${w.shooters.toFixed(1)}`];
      score = 0.45 + Math.min(w.shooters, 3) / 10;
    } else if (satW != null && satW >= 0.58 && (momW == null || momW >= 0.55)) {
      text = `${The(W)} {earned it|deserved it|had it coming their way}: ${pct(satW)} of the shot attempts${momW != null ? ` and ${pct(momW)} of the momentum` : ''}.`;
      chips = [`shot attempts ${sat.away.attempts}-${sat.home.attempts}`, ...(momW != null ? [`${game[W].abbrev} momentum ${pct(momW)}`] : [])];
      score = 0.4 + (satW - 0.58);
    } else if (satW != null && Math.abs(satW - 0.5) < 0.08 && w.shooters >= 1) {
      text = `The play was even (${sat.away.attempts}-${sat.home.attempts} in shot attempts), but ${poss(the(W))} shooters finished much better, scoring ${goalsWords(w.shooters)} more than {an average|a typical} shooter would have.`;
      chips = [`shot attempts ${sat.away.attempts}-${sat.home.attempts}`, `shooters +${w.shooters.toFixed(1)}`];
      score = 0.45 + Math.min(w.shooters, 3) / 10;
    }
    if (text) add({ kind: 'play', score, label: satW != null && satW < 0.5 ? 'Sharper finishing' : satW >= 0.58 ? 'Controlled the game' : 'Finishing decided it', text: short ?? text, sentence: text, chips, trace: 'shot attempt share, momentum share, goals vs expected goals' });

    // 5. A goalie who made the difference.
    const gOf = (s) => (game.players?.[s]?.goalies ?? []).filter((g) => g.played).sort((a, b) => b.toiSeconds - a.toiSeconds)[0];
    // The loser's goalie falling short is the winner's shooters beating average (same goals), so it is not told twice.
    const sameAsPlay = text != null && w.shooters >= 0.6;
    if (w.goalie >= 1.2 || (l.goalie <= -1.5 && !sameAsPlay)) {
      const big = w.goalie >= -l.goalie || sameAsPlay ? W : L;
      const g = gOf(big);
      if (g) {
        const v = big === W ? w.goalie : l.goalie;
        const text2 = v > 0 ? pickOne(id, 'gkw', [`${g.fullName} was a {big|key} part of it, saving ${goalsWords(v)} more than {an average|a typical} goalie would have on the shots faced.`, `Give {credit|a nod} to ${g.fullName}, who stopped ${goalsWords(v)} more than {an average|a typical} goalie would have.`, `${g.fullName} {made the difference|stole some of the show} in net, ${goalsWords(v)} better than an average goalie.`, `{In goal|Between the pipes}, ${g.fullName} was worth ${goalsWords(v)} over an average netminder.`]) : pickOne(id, 'gkl', [`${g.fullName} gave up ${goalsWords(v)} more than {an average|a typical} goalie would have on the shots faced.`, `It was a {hard|rough} night in net for ${g.fullName}, ${goalsWords(v)} worse than an average goalie.`, `${g.fullName} {could not bail out|did not rescue} the skaters, allowing ${goalsWords(v)} more than expected.`]);
        add({ kind: 'goalie', score: 0.4 + Math.min(Math.abs(v), 4) / 8, label: v > 0 ? `${lastName(g.fullName)} stood tall` : `${lastName(g.fullName)} had a rough night`, text: text2, sentence: text2, chips: [`${g.saves}/${g.shotsAgainst} saves`, `vs avg ${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`], trace: 'goals saved above expected, this game' });
      }
    }
  }

  // 6. An upset against our own pick.
  const pick = game.pregame?.pick;
  if (pick && pick[W] < 0.4) {
    const exp = pick.parts?.goalie?.[W];
    const actual = (game.players?.[W]?.goalies ?? []).filter((g) => g.played).sort((a, b) => b.toiSeconds - a.toiSeconds)[0];
    const swap = exp?.id && actual?.id && exp.id !== actual.id ? ` ${The(W)} also went with ${lastName(actual.fullName)} in goal instead of ${lastName(exp.name)}, the goalie we had expected.` : '';
    const text = `By our numbers it was an upset: we had ${the(L)} at ${pct(pick[L])} before the game.${swap}`;
    add({ kind: 'upset', score: 0.5 + (0.4 - pick[W]), label: 'Upset against our pick', text: `We had ${the(L)} at ${pct(pick[L])} before the game.${swap ? ` ${lastName(actual.fullName)} started in goal, not the expected ${lastName(exp.name)}.` : ''}`, sentence: text, chips: [`${game[W].abbrev} ${pct(pick[W])}`, ...(swap ? [`${lastName(exp.name)} expected`] : [])], trace: 'our pregame pick (momentum share + goalies + back-to-back + home)' });
  }

  // 7. The best player on the losing side.
  const bestL = players.find((p) => sideOfPlayer(game, p) === L);
  if (bestL) {
    const line = bestL.position === 'G' ? `${bestL.saves} saves` : [bestL.goals && `${numWord(bestL.goals)} ${plural(bestL.goals, 'goal', 'goals')}`, bestL.assists && `${numWord(bestL.assists)} ${plural(bestL.assists, 'assist', 'assists')}`].filter(Boolean).join(' and ');
    const text = `For ${the(L)}, ${bestL.fullName} was the best of the night${line ? ` with ${line}` : ''}.`;
    add({ kind: 'loser', score: 0.2, label: `Best for ${nick(L)}`, text: `${bestL.fullName}${line ? `, ${line}` : ''}.`, sentence: text, chips: [`${bestL.position === 'G' ? `${bestL.saves} saves` : `${bestL.sog} shots`}`], trace: 'box score, momentum' });
  }

  if (cands.length < 2) return null;
  const body = [...cands].sort((x, y) => y.score - x.score);
  const cards = body.slice(0, 6).map(({ kind, label: lb, text, chips, trace }) => ({ kind, label: lb, text, chips, trace }));
  const by = (...k) => cands.filter((c) => k.includes(c.kind)).sort((x, y) => y.score - x.score);
  const paragraphs = [];
  const para = (items) => { const s = items.filter(Boolean).join(' '); if (s) paragraphs.push(s); };

  // The article reads in game order: the shape of it, each period, who drove play, then what settled it.
  const score = `${Math.max(sa, sh)}-${Math.min(sa, sh)}`;
  const how = so ? ' in a shootout' : ot ? ' in overtime' : '';
  const where = game.venue ? ` at ${game.venue}` : '';
  const margin = Math.abs(sa - sh);
  para([pickOne(id, 'lede', [
`${The(W)} {beat|defeated|downed|got past} ${the(L)} ${score}${how}${where}.`,
    `${The(W)} {took|claimed} this one ${score}${how} over ${the(L)}${where}.`,
    `It finished ${score}${how} {for|in favour of} ${the(W)}${where}.`,
    margin >= 3 ? `${The(W)} {ran away from|pulled clear of|rolled past} ${the(L)} for a ${score} {win|victory}${where}.` : `${The(W)} {edged|nipped|held off} ${the(L)} ${score}${how}${where}.`,
    `${cap(the(L))} {came up short|fell short}${where}, {falling|losing} ${score}${how} to ${the(W)}.`,
    `${The(W)} {came away with|walked off with|collected} a ${score} {win|victory}${how} {against|over} ${the(L)}${where}.`,
    `A ${score} {result|final}${how} went ${poss(the(W))} way {against|at the expense of} ${the(L)}${where}.`,
    `{Chalk one up|Score one} for ${the(W)}, who {beat|topped} ${the(L)} ${score}${how}${where}.`,
    `The {night|points} {belonged|went} to ${the(W)} in a ${score} {win|decision}${how} over ${the(L)}${where}.`
  ]), flowSentence]);
  const seen = new Set();
  // Teammates or opponents who share a last name are always named in full.
  const lasts = everyone(game).map((p) => lastName(p.fullName));
  const shared = new Set(lasts.filter((n, i) => lasts.indexOf(n) !== i));
  const say = (pid, name) => { if (seen.has(pid) && !shared.has(lastName(name))) return lastName(name); seen.add(pid); return name; };
  for (const p of periodStory(game, flow, { The, the, nick, say })) para([p]);
  if (so) {
    const d = game.scoring.find((g) => g.period === 'SO');
    para([pickOne(id, 'so', [`{Nobody|Neither side} {settled|decided} it in overtime, so it went to a shootout${d?.scorer ? `, where ${d.scorer.fullName} {scored the winner|had the deciding goal}` : ''}.`, `{Overtime solved nothing|The extra period changed nothing}, and the shootout decided it${d?.scorer ? ` with ${d.scorer.fullName} {supplying|scoring} the winner` : ''}.`, `It {took|needed} a shootout to {split|separate} them${d?.scorer ? `, and ${d.scorer.fullName} {ended it|won it}` : ''}.`])]);
  }
  for (const p of driverStory(game, { The, the, W, L, say, nick })) para([p]);
  const dry = by('ppdry');
  para([by('penalties')[0]?.sentence, dry.length === 2 ? pickOne(id, 'dry', [
'Neither power play could do anything with its chances.', 'Both power plays came up {empty|dry}.', 'Special teams settled nothing, with no power-play goals either way.', 'For all the time with the extra skater, neither side cashed in.', 'The {penalty killers|kill units} won every round on both sides.', 'Every man advantage {fizzled|went to waste}.'
]) : dry[0]?.sentence]);
  para([by('play')[0]?.sentence, by('goalie')[0]?.sentence]);
  para([by('upset')[0]?.sentence]);
  return { paragraphs, cards };
}

const skatersOf = (game, s) => [...(game.players?.[s]?.forwards ?? []), ...(game.players?.[s]?.defense ?? [])];
const everyone = (game) => ['away', 'home'].flatMap((s) => [...skatersOf(game, s), ...(game.players?.[s]?.goalies ?? [])]);

/** One paragraph per period: how it went, then the goals as they happened. */
function periodStory(game, flow, { The, the, nick, say }) {
  const names = new Map(everyone(game).map((p) => [p.id, p.fullName]));
  const nameOf = (i) => names.get(i) ?? null;
  const pick = (salt, xs) => pickOne(game.id ?? '', salt, xs);
  // Period lines step through each list, so two periods of one game never open the same way.
  const turn = (salt, xs, i) => xs[(Math.floor(seeded(game.id ?? '', salt) * xs.length) + i) % xs.length];
  const labels = (game.linescore.periods ?? []).map((p) => p.label).filter((l) => l !== 'SO');
  return labels.map((label, i) => {
    const goals = flow.filter((g) => g.period === label);
    const ps = game.periodStats?.find((p) => p.label === label);
    const mom = game.momentum?.periods?.[i];
    const nth = ['first', 'second', 'third'][i];
    const out = [];
    if (ps && mom && PERIOD[label]) {
      const top = mom.away >= mom.home ? 'away' : 'home';
      const o = other(top);
      const edge = Math.max(mom.away, mom.home);
      const T = The(top); const O = the(o);
      const sh = `${ps[top].sog}-${ps[o].sog}`;
      const more = ps[top].sog > ps[o].sog;
      const open = goals.filter((g) => !g.tags?.includes('EN')).length;
      const k = 'period';
      if (label === '1') {
        if (edge >= 60) out.push(turn(k, [
`${T} came out {flying|firing|with real jump}.`, `${T} {jumped on|swarmed|went after} ${O} from the opening faceoff.`, `It was all ${nick(top)} {early|in the first}${more ? `, with shots ${sh}` : ''}.`, `${cap(O)} were {on their heels|back on their skates|chasing} from the start.`, `The first period was {one-way traffic|lopsided}, and it ran toward {one end|${poss(O)} net}.`, `${T} {set up camp|lived} in ${poss(O)} end {early on|through the first}.`, `{Right away|From the drop of the puck}, ${the(top)} {dictated|took charge of} the game.`
], i));
        else if (edge >= 54) out.push(turn(k, [
`${T} {tilted|nudged} the ${nth} their way.`, `${T} carried a bit more of the ${nth}.`, `The ${nth} leaned {toward|the way of} ${the(top)}.`, `${T} found {another gear|an extra step} in the ${nth}{| period}.`, `${T} had {a slight|the} edge in the ${nth}{| period}.`, `In the ${nth}, ${the(top)} {looked|were} the {more dangerous|livelier} side.`
], i));
        else out.push(turn(k, [
'The opening period was a {feeling-out process|cagey affair}.', 'Neither team {gave much away|took many risks} early.', 'The first was {tight|close|tidy}, with little to choose between them.', 'Both sides {traded rushes|swapped chances} through the first.', `${The('away')} and ${the('home')} started on even terms.`, '{Neither side|Nobody} {seized|grabbed} control in the opening period.', 'The early going was {a stalemate|evenly split|a push}.', 'They {spent|used} the first period {sizing each other up|probing}.'
], i));
      } else if (open >= 3) out.push(turn(k, [
`Then the game {broke open|came alive|opened up} in the ${nth}{| period}.`, `The ${nth} was where it got {wild|lively|loud}.`, `Goals came {in a hurry|in bunches|thick and fast} in the ${nth}{| period}.`, `Everything {happened|seemed to happen} in the ${nth}{| period}.`, `The ${nth} {turned into|became} a {shootout of sorts|track meet|scoring spree}.`, `{Defence|Caution} {went out the window|was forgotten} in the ${nth}{| period}.`
], i));
      else if (edge >= 60) out.push(turn(k, [
`${T} {took over|seized control} in the ${nth}{| period}.`, `The ${nth} belonged to ${the(top)}.`, `${cap(O)} could {barely|hardly} get out of their own end in the ${nth}{| period}.`, `${T} {poured it on|turned up the heat} in the ${nth}{| period}${more ? `, outshooting ${O} ${sh}` : ''}.`, `{Play|The ice} {tipped|tilted} hard toward ${poss(O)} net in the ${nth}{| period}.`, `${T} {ran|owned} the ${nth}{| period} {from start to finish|almost entirely}.`
], i));
      else if (edge >= 54) out.push(turn(k, [`${T} tilted the ${nth} their way.`, `${T} carried a bit more of the ${nth}.`, `The ${nth} leaned toward ${the(top)}.`, `${T} found another gear in the ${nth}{| period}.`], i));
      else out.push(turn(k, [
`The ${nth} went back and forth.`, `{Neither side|Neither team} could {grab hold of|take charge of} the ${nth}.`, `It stayed {tight|close} through the ${nth}.`, `The ${nth} could have gone either way.`, `{Chances|Rushes} were {traded|shared} in the ${nth}{| period}.`, `The ${nth} was {a wash|an even fight|a tug of war}.`, ''
], i));
    } else if (!PERIOD[
'That {sent it|took it} to overtime.', 'Sixty minutes {was not|proved not to be} enough.', 'They needed {overtime|extra time} to {settle|decide} it.', '{Regulation|Three periods} could not {separate|split} them.', 'On to {overtime|the extra session} they went.'
] && goals.length) out.push(pick('ot', ['That sent it to overtime.', 'Sixty minutes was not enough.', 'They needed overtime to settle it.']));
    if (!goals.length && PERIOD[label]) {
      const g = ['away', 'home'].map((s) => ({ s, k: (game.players?.[s]?.goalies ?? []).find((x) => x.played) })).find((x) => ps && x.k && ps[other(x.s)].sog >= 10);
      if (g) {
        const k = say(g.k.id, g.k.fullName);
        out.push(turn('zero', [
`${k} kept it scoreless at the ${nick(g.s)} end.`, `Nothing got {by|past} ${k}, busy as {the night|the period} was.`, `${k} {turned everything aside|stood firm|had all the answers}.`, `The score did not move, {mostly|largely} thanks to ${k}.`, `${k} {slammed the door|held the fort} for ${the(g.s)}.`
], i));
      } else out.push(turn('zero', [
'Nobody {found|could find} the net.', 'There were no goals to show for it.', 'The scoreboard did not {budge|change}.', 'It {passed|went by} without a goal.', 'Neither {goalie|side} {gave an inch|blinked}.'
], i));
    }
    const empties = [];
    let from = flow.length;
    while (from > 0 && flow[from - 1].tags?.includes('EN')) from--;
    const closing = flow.length - from > 1 ? flow.slice(from) : [];
    for (const g of goals) {
      const idx = flow.indexOf(g);
      const before = flow[idx - 1]?.lead ?? null;
      const result = { kind: 'extend', score: `${Math.max(g.after.away, g.after.home)}-${Math.min(g.after.away, g.after.home)}`, team: the(g.side) };
      if (idx === 0) result.kind = 'open';
      else if (g.lead === null) result.kind = 'tie';
      else if (before === null) result.kind = 'ahead';
      else if (g.lead !== g.side) Object.assign(result, { kind: 'cut', by: numWord(Math.abs(g.after.away - g.after.home)) });
      // Two or more empty-netters to finish a game read as one line.
      if (closing.includes(g)) { empties.push(g); continue; }
      if (goalSentence) out.push(goalSentence(game, g, game.goalFrames?.[g.replay], { result, nameOf, say }));
    }
    if (empties.length) {
      const who = list([...new Set(empties.map((g) => say(g.scorer.id, g.scorer.fullName)))]);
      out.push(pick('en2', [
`${who} added empty-net goals to {put it away|finish the job|seal it}.`, `Empty-netters from ${who} {closed the book|ended any doubt|wrapped it up}.`, `${who} scored into the {vacated|empty} net late.`, `With the goalie out, ${who} {finished things off|had the last word}.`
]));
    }
    return out.filter(Boolean).join(' ');
  }).filter(Boolean);
}

/** The skaters who tilted the ice, described by what they did, and who had a hard night. */
function driverStory(game, { The, the, W, L, say, nick }) {
  const id = game.id ?? '';
  const pick = (salt, xs) => pickOne(id, salt, xs);
  const share = (p) => {
    const o = p.onIce;
    if (!o) return null;
    const f = o.cf - (o.ppCf ?? 0) - (o.pullCf ?? 0);
    const a = o.ca - (o.pkCa ?? 0) - (o.pullCa ?? 0);
    return f + a >= 8 ? f / (f + a) : null;
  };
  // What the player did, as past-tense phrases that follow the name.
  const taken = new Set();
  const did = (p, salt) => {
    // No two players are described in the same words.
    const fresh = (key, xs) => {
      let n = Math.floor(seeded(id, key) * xs.length);
      for (let t = 0; t < xs.length && taken.has(`${key.replace(/[abc]$/, '')}${n}`); t++) n = (n + 1) % xs.length;
      taken.add(`${key.replace(/[abc]$/, '')}${n}`);
      return xs[n];
    };
    const bits = [];
    const n = numWord(p.sog);
    if (p.sog >= 4) bits.push(fresh(`sog${salt}`, [
`{put|sent} ${n} {shots on goal|shots on target}`, `tested the goalie ${n} times`, `{fired|launched} ${n} pucks on net`, `finished with ${n} shots`, `{led the charge|set the tone} with ${n} shots`, `peppered the net ${n} times`, `{got|put} ${n} shots through`, `{never stopped shooting|kept firing}, getting ${n} on target`, `{piled up|racked up|registered} ${n} shots`
]));
    else if (p.attempts >= 5) bits.push(fresh(`att${salt}`, [
`{threw|flung} ${numWord(p.attempts)} pucks toward the net`, `let fly ${numWord(p.attempts)} times`, `kept shooting {all night|all game|from start to finish}`, `{attempted|took} ${numWord(p.attempts)} shots`, `{never stopped|kept} looking for a shot`
]));
    if (p.homePlate >= 3) bits.push(fresh(`net${salt}`, [
'kept getting to the front of the net', 'made a living {around the crease|near the paint}', 'found soft ice in the slot', 'kept going to the {dirty|hard|crowded} areas', 'was a {nuisance|handful|menace} in tight', 'would not leave the goalie alone', 'kept finding room in front', 'did plenty of damage from close range', 'set up shop near the net', 'got the best looks from in close', '{crashed|attacked} the net {all night|all game|from start to finish}', 'was {always|forever} lurking around the crease'
]));
    if (p.penaltiesDrawn) {
      const c = p.penaltiesDrawn > 1 ? `${numWord(p.penaltiesDrawn)} penalties` : 'a penalty';
      bits.push(fresh(`pen${salt}`, [
`drew ${c}`, `forced {defenders|opponents} into ${c}`, `earned ${c}`, `{baited|coaxed} the other side into ${c}`, `was too much to handle, drawing ${c}`
]));
    }
    return bits.slice(0, 2);
  };
  const out = [];
  const top = (s) => skatersOf(game, s).filter((p) => p.momentum > 0).sort((x, y) => y.momentum - x.momentum);
  const [a, b] = top(W);
  if (a) {
    const name = say(a.id, a.fullName);
    const d = did(a, 'a');
    const then = d.length ? ` ${name.split(' ').at(-1)} ${list(d)}.` : '';
    const T = the(W);
    const line = pick('lead', [
`${name} was the {engine|driving force|spark} for ${T}.${then}`,
      `So much of what ${T} did well {ran|flowed} through ${name}.${then}`,
      d.length ? `${name} ${list(d)}, and was the one setting the {tone|pace} for ${T}.` : `${name} set the {tone|pace} for ${T}.`,
      d.length ? `{Nobody|No one} did more to drive ${T} than ${name}, who ${list(d)}.` : `{Nobody|No one} did more to drive ${T} than ${name}.`,
      d.length ? `For ${T}, it was ${name} leading the {charge|way}: ${name.split(' ').at(-1)} ${list(d)}.` : `For ${T}, ${name} led the {charge|way}.`,
      `${name} had a {big|large} say {in this one|on the night}.${then}`,
      `Any {account|story} of ${poss(T)} win {starts|begins} with ${name}.${then}`,
      `${name} was {everywhere|at the centre of things} for ${T}.${then}`,
      `${cap(T)} {leaned on|got a lot from|rode} ${name}.${then}`,
      `This was {one of those nights|a night} when ${name} {made things happen|kept pushing play forward}.${then}`
]);
    const tilt = (share(a) ?? 0) >= 0.6 ? ` ${pick('tilt', [
`The puck was {usually|mostly} heading the right way during those shifts.`, `${cap(T)} did their best work with that line out.`, `Those shifts were {mostly|largely} played in the other end.`, `{Good things|Chances} {tended to follow|kept coming} whenever that line hopped the boards.`, `The other side {spent|burned} a lot of {energy|time} chasing those shifts.`, ''
])}` : '';
    let second = '';
    if (b && did(b, 'b').length) {
      const bn = say(b.id, b.fullName);
      const bd = list(did(b, 'b'));
      second = ` ${pick('second', [
`${bn} helped plenty and ${bd}.`, `There was {support|backup} from ${bn}, who ${bd}.`, `${bn} ${bd} as well.`, `{Do not overlook|Do not forget} ${bn}, who ${bd}.`, `${bn} {chipped in too|pitched in} and ${bd}.`, `{Alongside|Right behind} was ${bn}, who ${bd}.`, `{Another|One more} name to mention is ${bn}, who ${bd}.`, `${bn} {was no passenger|did a share of the work} either: ${bn.split(' ').at(-1)} ${bd}.`
])}`;
    }
    out.push(`${line}${tilt}${second}`);
  }
  const [c] = top(L);
  if (c) {
    const name = say(c.id, c.fullName);
    const d = did(c, 'c');
    const who = d.length ? `, who ${list(d)}` : '';
    out.push(pick('lose', [
`${cap(the(L))} got a {strong|big|lively} night from ${name}${who}.`,
      `If ${the(L)} had a bright spot, it was ${name}${who}.`,
      `${name} did what could be done for ${the(L)}${d.length ? ` and ${list(d)}` : ''}.`,
      `It was not for {lack|want} of effort from ${name}${who}.`,
      `${name} kept ${the(L)} {hanging around|in the picture}${d.length ? `: ${name.split(' ').at(-1)} ${list(d)}` : ''}.`,
      `On the other bench, ${name} stood out${d.length ? `: ${name.split(' ').at(-1)} ${list(d)}` : ''}.`,
      `${name} {deserved better|deserved a kinder result}${d.length ? ` after a night in which ${name.split(' ').at(-1)} ${list(d)}` : ''}.`,
      `In a losing cause, ${name} {caught the eye|was hard to miss}${who}.`,
      `{The best|Most of the fight} for ${the(L)} came from ${name}${who}.`,
      `${cap(the(L))} can {point to|take something from} ${poss(name)} night${d.length ? `, in which ${name.split(' ').at(-1)} ${list(d)}` : ''}.`
]));
  }
  // Only a truly lopsided night is worth a line.
  const hard = [W, L].flatMap((s) => skatersOf(game, s).map((p) => ({ p, s, v: share(p) }))).filter((x) => x.v != null && x.v <= 0.28).sort((x, y) => x.v - y.v)[0];
  if (hard && out.length) {
    const h = say(hard.p.id, hard.p.fullName);
    const them = the(other(hard.s));
    out.push(pick('hard', [
`${h} had a {rough|tough} go, {pinned back|stuck defending} for much of the night.`, `It was a night to forget for ${h}, whose shifts mostly belonged to ${them}.`, `${h} rarely got to play offence.`, `${cap(them)} did a lot of damage to the shifts ${h} was on.`, `{Not much|Very little} went right when ${h} was {out there|on the ice}.`, `${h} {spent|passed} most of the evening chasing the puck.`
]));
  }
  return out;
}
