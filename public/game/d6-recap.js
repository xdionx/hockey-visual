// The recap: a written account of a finished game and a ranked "What decided it" list, made from the
// box score by rules and sentence templates (see src/gameStory.js for the voice rules). Every line carries
// the numbers it rests on, shown as chips and a trace. The preview lives in src/gameStory.js.
import { allSkaters, allGoalies, elapsed, byRating } from './core.js';
import { decisivePenalties } from './d6-penalties.js';
import { shotSummary } from './d4-analytics.js';
import { wonNumbers } from './d6-won.js';

// The wording helpers live in src/gameStory.js. This file stays free of src imports so Node tests can load it
// (public/game/ and src/ sit side by side only on the deployed site); d6-story.js hands them in.
let numWord; let pickOne; let goalsWords; let poss; let goalSentence;
export function initRecap(words) { ({ numWord, pickOne, goalsWords, poss } = words); if (words.goalSentence) goalSentence = words.goalSentence; }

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
  try { return buildRecap(game); } catch (err) { console.warn('Recap failed', err); return null; }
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
  if (deficit[W] >= 2) flowSentence = `${The(W)} trailed by ${numWord(deficit[W])} and came all the way back.`;
  else if (changes >= 2 || (ties >= 2 && changes >= 1)) flowSentence = pickOne(id, 'flow', [
    `It was a back-and-forth game: tied ${times(ties)}, with the lead changing hands ${times(changes)}.`,
    `Neither side could pull away. The game was tied ${times(ties)} and the lead changed hands ${times(changes)}.`,
  ]);
  else if (flow.length && flow[0].side === W && changes === 0 && ties === 0) flowSentence = `${The(W)} scored first and never trailed.`;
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
      const head = qs.length === 1 ? `One ${nick(side)} penalty turned directly into a goal` : `${cap(numWord(qs.length))} ${nick(side)} penalties turned directly into goals`;
      let t2 = `${head}: ${list(bits)}.`;
      if (side === W && won && won[W].evGoals > won[L].evGoals) t2 += ` Even so, ${the(W)} scored ${numWord(won[W].evGoals)} goals at even strength to ${won[L].evGoals ? numWord(won[L].evGoals) : 'none'}.`;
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
    const text = `${The(s)} had ${time ? `${time} of power-play time` : `${numWord(o)} power plays`} and did not score on ${o === 2 ? 'either chance' : 'any of them'}.`;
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
      text = `${cap(lessPlay)}, but ${poss(the(W))} shooters were sharper, scoring ${goalsWords(w.shooters)} more than an average shooter would have on those chances.`;
      short = `${cap(lessPlay)}, but ${the(W)} finished better.`;
      chips = [`shot attempts ${sat.away.attempts}-${sat.home.attempts}`, ...(momW != null ? [`${game[W].abbrev} momentum ${pct(momW)}`] : []), `shooters ${w.shooters > 0 ? '+' : ''}${w.shooters.toFixed(1)}`];
      score = 0.45 + Math.min(w.shooters, 3) / 10;
    } else if (satW != null && satW >= 0.58 && (momW == null || momW >= 0.55)) {
      text = `${The(W)} earned it: ${pct(satW)} of the shot attempts${momW != null ? ` and ${pct(momW)} of the momentum` : ''}.`;
      chips = [`shot attempts ${sat.away.attempts}-${sat.home.attempts}`, ...(momW != null ? [`${game[W].abbrev} momentum ${pct(momW)}`] : [])];
      score = 0.4 + (satW - 0.58);
    } else if (satW != null && Math.abs(satW - 0.5) < 0.08 && w.shooters >= 1) {
      text = `The play was even (${sat.away.attempts}-${sat.home.attempts} in shot attempts), but ${poss(the(W))} shooters finished much better, scoring ${goalsWords(w.shooters)} more than an average shooter would have.`;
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
        const text2 = v > 0 ? `${g.fullName} was a big part of it, saving ${goalsWords(v)} more than an average goalie would have on the shots faced.` : `${g.fullName} gave up ${goalsWords(v)} more than an average goalie would have on the shots faced.`;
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
  para([`${The(W)} beat ${the(L)} ${score}${so ? ' in a shootout' : ot ? ' in overtime' : ''}${game.venue ? ` at ${game.venue}` : ''}.`, flowSentence]);
  const seen = new Set();
  // Teammates or opponents who share a last name are always named in full.
  const lasts = everyone(game).map((p) => lastName(p.fullName));
  const shared = new Set(lasts.filter((n, i) => lasts.indexOf(n) !== i));
  const say = (pid, name) => { if (seen.has(pid) && !shared.has(lastName(name))) return lastName(name); seen.add(pid); return name; };
  for (const p of periodStory(game, flow, { The, the, nick, id, say })) para([p]);
  if (so) {
    const d = game.scoring.find((g) => g.period === 'SO');
    para([`Nobody settled it in overtime, so it went to a shootout${d?.scorer ? `, where ${d.scorer.fullName} scored the winner` : ''}.`]);
  }
  for (const p of driverStory(game, { The, the, W, L, say, nick })) para([p]);
  const dry = by('ppdry');
  para([by('penalties')[0]?.sentence, dry.length === 2 ? `Neither power play could do anything with its chances.` : dry[0]?.sentence]);
  para([by('play')[0]?.sentence, by('goalie')[0]?.sentence]);
  para([by('upset')[0]?.sentence]);
  return { paragraphs, cards };
}

const skatersOf = (game, s) => [...(game.players?.[s]?.forwards ?? []), ...(game.players?.[s]?.defense ?? [])];
const everyone = (game) => ['away', 'home'].flatMap((s) => [...skatersOf(game, s), ...(game.players?.[s]?.goalies ?? [])]);

/** One paragraph per period: how it went, then the goals as they happened. */
function periodStory(game, flow, { The, the, nick, id, say }) {
  const names = new Map(everyone(game).map((p) => [p.id, p.fullName]));
  const nameOf = (i) => names.get(i) ?? null;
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
      const shots = ps[top].sog >= ps[o].sog ? ` and outshot ${the(o)} ${ps[top].sog}-${ps[o].sog}` : '';
      const open = goals.filter((g) => !g.tags?.includes('EN')).length;
      if (label === '1') {
        if (edge >= 60) out.push(`${The(top)} came out flying${shots}, spending long stretches in ${poss(the(o))} end.`);
        else if (edge >= 54) out.push(`${The(top)} had the sharper start${shots}.`);
        else out.push('The two teams spent the opening period feeling each other out, with neither able to take control.');
      } else if (open >= 3) out.push(`Then the game broke open in the ${nth}.`);
      else if (edge >= 60) out.push(`${The(top)} took over in the ${nth}, and ${the(o)} spent much of it chasing.`);
      else if (edge >= 54) out.push(`${The(top)} tilted the ${nth} their way${shots}.`);
      else out.push(pickOne(id, `p${label}`, [`The ${nth} went back and forth.`, `Neither side could grab hold of the ${nth}.`]));
    } else if (!PERIOD[label] && goals.length) out.push('That sent it to overtime.');
    if (!goals.length && PERIOD[label]) {
      const g = ['away', 'home'].map((s) => ({ s, k: (game.players?.[s]?.goalies ?? []).find((x) => x.played) })).find((x) => ps && x.k && ps[other(x.s)].sog >= 10);
      out.push(g ? `It stayed scoreless largely because ${say(g.k.id, g.k.fullName)} kept turning pucks away in the ${nick(g.s)} net.` : 'Nobody could find a goal.');
    }
    const empties = [];
    let from = flow.length;
    while (from > 0 && flow[from - 1].tags?.includes('EN')) from--;
    const closing = flow.length - from > 1 ? flow.slice(from) : [];
    for (const g of goals) {
      const idx = flow.indexOf(g);
      const before = flow[idx - 1]?.lead ?? null;
      const score = `${Math.max(g.after.away, g.after.home)}-${Math.min(g.after.away, g.after.home)}`;
      let result = `to make it ${score}`;
      if (idx === 0) result = `to open the scoring for ${the(g.side)}`;
      else if (g.lead === null) result = `to tie it ${score}`;
      else if (before === null) result = `to put ${the(g.side)} ahead ${score}`;
      else if (g.lead !== g.side) result = `to pull ${the(g.side)} back within ${numWord(Math.abs(g.after.away - g.after.home))}`;
      // Two or more empty-netters to finish a game read as one line.
      if (closing.includes(g)) { empties.push(g); continue; }
      if (goalSentence) out.push(goalSentence(game, g, game.goalFrames?.[g.replay], { result, nameOf, say }));
    }
    if (empties.length) out.push(`${list(empties.map((g) => say(g.scorer.id, g.scorer.fullName)))} added empty-net goals to put it away.`);
    return out.join(' ');
  }).filter(Boolean);
}

/** The skaters who tilted the ice, described by what they did, and who had a hard night. */
function driverStory(game, { The, the, W, L, say, nick }) {
  const share = (p) => {
    const o = p.onIce;
    if (!o) return null;
    const f = o.cf - (o.ppCf ?? 0) - (o.pullCf ?? 0);
    const a = o.ca - (o.pkCa ?? 0) - (o.pullCa ?? 0);
    return f + a >= 8 ? f / (f + a) : null;
  };
  // What the player did, as a phrase that follows "by" or a name.
  const did = (p) => {
    const bits = [];
    if (p.sog >= 4) bits.push({ ing: `putting ${numWord(p.sog)} shots on goal`, ed: `put ${numWord(p.sog)} shots on goal` });
    else if (p.attempts >= 5) bits.push({ ing: `firing ${numWord(p.attempts)} shot attempts`, ed: `fired ${numWord(p.attempts)} shot attempts` });
    if (p.homePlate >= 3) bits.push({ ing: 'getting to the front of the net again and again', ed: 'kept getting to the front of the net' });
    if (p.penaltiesDrawn) bits.push(p.penaltiesDrawn > 1 ? { ing: `drawing ${numWord(p.penaltiesDrawn)} penalties`, ed: `drew ${numWord(p.penaltiesDrawn)} penalties` } : { ing: 'drawing a penalty', ed: 'drew a penalty' });
    return bits.slice(0, 2);
  };
  const out = [];
  for (const s of [W, L]) {
    const [a, b] = skatersOf(game, s).filter((p) => p.momentum > 0).sort((x, y) => y.momentum - x.momentum);
    if (!a) continue;
    const name = say(a.id, a.fullName);
    const d = did(a);
    const how = d.length ? `, ${list(d.map((x) => x.ing))}` : '';
    const lines = [s === W
      ? `${name} was at the heart of ${poss(the(s))} night${how}.`
      : `${The(s)} had their best moments with ${name}, who kept pushing${how ? ` by ${list(d.map((x) => x.ing))}` : ''}.`];
    if ((share(a) ?? 0) >= 0.6) lines.push(`Play seemed to move up ice every time ${say(a.id, a.fullName)} came over the boards.`);
    if (b) {
      const bd = did(b);
      const second = say(b.id, b.fullName);
      lines.push(bd.length ? `${second} was right there too: ${say(b.id, b.fullName)} ${list(bd.map((x) => x.ed))}.` : `${second} gave them a lift as well.`);
    }
    out.push(lines.join(' '));
  }
  const hard = [W, L].flatMap((s) => skatersOf(game, s).map((p) => ({ p, s, v: share(p) }))).filter((x) => x.v != null && x.v <= 0.35).sort((x, y) => x.v - y.v)[0];
  if (hard && out.length) out.push(`${say(hard.p.id, hard.p.fullName)}, on the other hand, spent most of the night defending as the ${nick(other(hard.s))} kept coming.`);
  return out;
}
