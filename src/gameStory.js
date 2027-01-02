// Written game previews and recaps, made from our own numbers by rules and sentence templates (no AI
// call). Each story is a list of candidate storylines; every candidate has a strength score, a plain
// sentence for the article, a short line for the card and the exact numbers it rests on (chips + trace).
// Pure (no DOM, no fetching): the Pregame view uses previewStory(), the Game Story page uses the helpers
// here through public/game/d6-recap.js.
//
// Voice rules: plain words (the exact stat stays in the trace), round numbers, at most two per sentence,
// say what it means, several phrasings per storyline picked by game id so no two games read the same.

import { TEAMS } from './teamNames.js';

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
export const numWord = (n) => WORDS[n] ?? String(n);
export const ord = (n) => {
  const v = n % 100;
  return `${n}${['th', 'st', 'nd', 'rd'][(v - 20) % 10] || ['th', 'st', 'nd', 'rd'][v] || 'th'}`;
};
const pct = (v) => `${Math.round(v * 100)}%`;
const signed = (v, d = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const poss = (n) => (/s$/.test(n) ? `${n}’` : `${n}’s`);

/** Same game, same phrasing every time; different games pick different variants. */
export function seeded(id, salt = '') {
  let h = 2166136261;
  for (const ch of `${id}|${salt}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0) / 4294967296;
}
export const pickOne = (id, salt, list) => list[Math.floor(seeded(id, salt) * list.length) % list.length];

/**
 * Resolve "{beat|downed}" choices in a finished sentence. Same game, same choice; a repeated group in one story moves
 * on to its next option. Sentence starts are capitalised afterwards.
 */
export function spin(text, id, seen = new Map()) {
  return String(text).replace(/\{([^{}]*\|[^{}]*)\}/g, (all, body) => {
    const opts = body.split('|');
    const n = seen.get(body) ?? 0;
    seen.set(body, n + 1);
    return opts[(Math.floor(seeded(id, body) * opts.length) + n) % opts.length];
  }).replace(/(^|[.!?:] )([a-z])/g, (all, a, c) => (a === ': ' ? all : a + c.toUpperCase()));
}

/** "about three-quarters of a goal", "about half a goal", "about 1.3 goals" */
export function goalsWords(v) {
  const a = Math.abs(v);
  if (a >= 0.65 && a <= 0.85) return 'about three-quarters of a goal';
  if (a >= 0.4 && a <= 0.6) return 'about half a goal';
  if (a >= 0.2 && a < 0.4) return 'about a quarter of a goal';
  if (a >= 0.95 && a < 1.05) return 'about a goal';
  return `about ${a < 10 ? a.toFixed(1) : Math.round(a)} goals`;
}
/** "about 11 more goals", "about half a goal more" */
const moreGoals = (v) => {
  const a = Math.abs(v);
  return a >= 3 ? `about ${Math.round(a)} more goals` : `${goalsWords(a)} more`;
};

// ───────────────────────────── Preview ─────────────────────────────

/** [wins, losses, overtime losses] from "3-6-1" */
const parseRecord = (r) => String(r ?? '').split('-').map(Number);
const ptsPct = (rec) => {
  const [w, l, o] = parseRecord(rec);
  const gp = w + l + (o || 0);
  return gp ? (2 * w + (o || 0)) / (2 * gp) : null;
};

const bad = (rank, of, n = 6) => rank != null && rank > of - n;
const good = (rank, n = 6) => rank != null && rank <= n;

/**
 * The preview: { headline, paragraphs, cards } or null when there is nothing to say.
 * game: away/home { abbrev, commonName }, preview (NHL right rail: record, pp/pk ranks, last10, streak),
 * seasonSeries, pregame { pick, teams { away, home, of }, lineup }.
 */
export function previewStory(game) {
  // A story that fails must never take the page down: fall back to the plain Pregame.
  try {
    const story = buildPreview(game);
    if (!story) return null;
    const seen = new Map();
    const sp = (t) => spin(t, game.id ?? '', seen);
    return {
      headline: sp(story.headline),
      paragraphs: story.paragraphs.map(sp),
      keys: story.keys.map((k) => ({ ...k, items: k.items.map(sp) })),
      cards: story.cards.map((c) => ({ ...c, label: sp(c.label), text: sp(c.text) })),
    };
  } catch (err) { console.warn('Preview failed', err); return null; }
}

function buildPreview(game) {
  const pg = game.pregame ?? {};
  const pv = game.preview ?? {};
  const id = game.id ?? '';
  const of = pg.teams?.of ?? 32;
  const sides = ['away', 'home'];
  const name = (s) => game[s].commonName;
  const the = (s) => `the ${name(s)}`;
  const The = (s) => `The ${name(s)}`;
  const opp = (s) => (s === 'away' ? 'home' : 'away');
  const cands = [];
  const add = (c) => cands.push({ ...c, score: +c.score.toFixed(3) });
  const T = (s) => pg.teams?.[s]?.m;
  const used = { away: new Set(), home: new Set() };
  // Said once per side: the home side steps one along the list, so the two teams are never worded alike.
  const turn = (s, salt, xs) => xs[(Math.floor(seeded(id, salt) * xs.length) + (s === 'home' ? 1 : 0)) % xs.length];

  // 1. Form: a streak, or a hot / cold last ten.
  for (const s of sides) {
    const p = pv[s];
    if (!p) continue;
    const m = /^([WLO])(\d+)$/.exec(p.streak ?? '');
    const run = m ? Number(m[2]) : 0;
    const [w, l] = parseRecord(p.last10);
    const cold = w <= 3 && (w + l) >= 8;
    const hot = w >= 7;
    const losing = m?.[1] === 'L' || m?.[1] === 'O';
    const streak = run >= 3 && m[1] !== 'O' ? (losing ? 'L' : 'W') : null;
    if (!streak && !cold && !hot) continue;
    const gfBad = bad(p.gfRank, of, 5);
    if (gfBad) used[s].add('gf');
    const lastTen = `${p.last10}`;
    let sentence;
    let short;
    if (streak === 'L') {
      const v = pickOne(id, `form${s}`, [
`${The(s)} have {lost|now lost} ${numWord(run)} in a row`, `${The(s)} have {dropped|given up} ${numWord(run)} straight`, `${The(s)} are on a ${numWord(run)}-game {losing streak|skid|slide}`, `${The(s)} {have not won|are without a win} in ${numWord(run)} games`
]);
      sentence = `${v}, and only ${numWord(w)} of their last ten have gone their way.${gfBad ? ` They score ${p.gf} goals a game, ${p.gfRank === of ? 'the lowest in the NHL' : `${ord(p.gfRank)} in the {league|NHL}`}, so there is not much room for an off night anywhere else.` : ''}`;
      short = `${cap(numWord(run))} straight losses${gfBad ? p.gfRank === of ? ', lowest-scoring offense in the {league|NHL}.' : `, ${ord(p.gfRank)} in goals a game.` : '.'}`;
    } else if (streak === 'W') {
      sentence = `${The(s)} have won ${numWord(run)} in a row and are ${lastTen} in their last ten.`;
      short = `${cap(numWord(run))} straight wins, ${lastTen} in the last ten.`;
    } else if (cold) {
      sentence = `${The(s)} are ${lastTen} in their last ten, a cold stretch for a team that is ${p.record}.`;
      short = `Only ${numWord(w)} wins in the last ten (${lastTen}).`;
    } else {
      sentence = `${The(s)} come in hot: ${lastTen} in their last ten.`;
      short = `${lastTen} in the last ten.`;
    }
    add({
      kind: 'form', side: s, score: 0.3 + run / 12 + (cold || hot ? 0.12 : 0) + (gfBad ? 0.1 : 0),
      label: streak === 'L' ? `${name(s)} slump` : streak === 'W' ? `${name(s)} on a roll` : cold ? `${name(s)} cold stretch` : `${name(s)} hot stretch`,
      sentence, short, streakRun: streak ? run : 0, streakKind: streak,
      chips: [...(streak ? [`${streak}${run}`] : []), `last 10 ${lastTen}`, ...(gfBad ? [`${p.gf} goals/gm, ${ord(p.gfRank)}`] : [])],
      trace: 'NHL right rail: streak, last 10, goals a game rank',
    });
  }

  // 2. Process vs results: good numbers, bad record (or the reverse).
  for (const s of sides) {
    const m = T(s);
    const pts = ptsPct(pv[s]?.record);
    if (!m || pts == null) continue;
    const ranks = [m.satShare?.rank, m.xgaPg?.rank, m.satAgPg?.rank].filter(Boolean);
    if (!ranks.length) continue;
    const upside = good(m.satShare?.rank, 10) && (good(m.xgaPg?.rank, 10) || good(m.satAgPg?.rank, 10)) && pts < 0.45;
    const downside = bad(m.satShare?.rank, of, 10) && (bad(m.xgaPg?.rank, of, 10) || bad(m.satAgPg?.rank, of, 10)) && pts > 0.55;
    if (!upside && !downside) continue;
    ['satShare', 'xgaPg', 'satAgPg', 'finish'].forEach((k) => used[s].add(k));
    const fin = m.finish;
    const finBad = fin && bad(fin.rank, of, 6) && fin.v < 0;
    let sentence;
    if (upside) {
      sentence = `But the numbers underneath are kinder than the record. ${The(s)} are ${ord(m.satShare.rank)} in the {league|NHL} in share of shot attempts${m.satAgPg?.rank <= 10 ? `, ${ord(m.satAgPg.rank)} in fewest allowed` : ''}${m.xgaPg?.rank <= 10 ? ` and ${ord(m.xgaPg.rank)} in the quality of chances against` : ''}.${finBad ? ` The problem is finishing: they score ${goalsWords(fin.v)} a game fewer than an average shooter would on their chances, ${fin.rank === of ? 'the worst in the {league|NHL}' : `${ord(fin.rank)} from the top`}.` : ''}`;
    } else {
      sentence = `${The(s)} have the record (${pv[s].record}) but not the numbers behind it: ${ord(m.satShare.rank)} in share of shot attempts${m.xgaPg?.rank ? ` and ${ord(m.xgaPg.rank)} in the quality of chances they allow` : ''}.`;
    }
    add({
      kind: 'process', side: s, score: 0.55 + (upside ? 0.1 : 0) + (finBad ? 0.1 : 0),
      label: upside ? 'Better than their record' : 'Worse than their record',
      sentence,
      short: upside ? `${ord(m.satShare.rank)} in shot share${m.xgaPg?.rank <= 10 ? `, ${ord(m.xgaPg.rank)} in chances against` : ''}${finBad ? `, ${fin.rank === of ? 'last' : ord(fin.rank)} in finishing.` : '.'}` : `${ord(m.satShare.rank)} in shot share despite ${pv[s].record}.`,
      chips: [pv[s].record, `shot share ${ord(m.satShare.rank)}`, ...(m.xgaPg?.rank ? [`chances against ${ord(m.xgaPg.rank)}`] : []), ...(finBad ? [`finishing ${ord(fin.rank)}`] : [])],
      trace: 'season file ranks: shot attempt share, expected goals against, finishing; NHL record',
    });
  }

  // 3. Team extremes not already told above.
  const EXT = { satShare: 'share of shot attempts', xgPg: 'quality of chances created', xgaPg: 'quality of chances allowed', satAgPg: 'fewest shot attempts allowed', finish: 'finishing', saveAbove: 'goaltending' };
  for (const s of sides) {
    const m = T(s);
    if (!m) continue;
    const hits = Object.keys(EXT).filter((k) => !used[s].has(k) && m[k] && (good(m[k].rank, 5) || bad(m[k].rank, of, 6)))
      .sort((a, b) => Math.abs(m[b].rank - (of + 1) / 2) - Math.abs(m[a].rank - (of + 1) / 2)).slice(0, 2);
    if (!hits.length) continue;
    const phr = hits.map((k) => `${ord(m[k].rank)} in ${EXT[k]}`);
    const worst = Math.max(...hits.map((k) => Math.abs(m[k].rank - (of + 1) / 2))) / ((of - 1) / 2);
    add({
      kind: 'extreme', side: s, score: 0.25 + worst * 0.35, label: `${name(s)} by the numbers`,
      sentence: `${The(s)} are ${phr.join(' and ')}.`, short: `${cap(phr.join(' and '))}.`,
      chips: hits.map((k) => `${EXT[k]} ${ord(m[k].rank)}`), trace: 'season file ranks',
    });
  }

  // 4. Goalies.
  const st = (s) => pg.teams?.[s]?.starter;
  const others = (s) => (pg.teams?.[s]?.goalies ?? []).filter((g) => g.id !== st(s)?.id && g.gsax != null && g.gs >= 5);
  const gDesc = (g) => {
    if (g.gsax == null) return null;
    const v = Math.abs(g.gsax);
    const place = g.rank && g.rank >= g.of - 6 ? ', near the bottom of the league' : g.rank && g.rank <= 6 ? ', among the best in the {league|NHL}' : '';
    if (v < 2.5) return `${g.name} has been about average this season`;
    const s = g === st('home') ? 'home' : 'away';
    return g.gsax < 0
      ? turn(s, 'gk', [`${g.name} has {let in|allowed|given up} ${moreGoals(v)} than {an average|a typical} goalie would have on the shots faced${place}`, `It has been a {struggle|grind|hard year} for ${g.name}, beaten ${moreGoals(v)} than expected${place}`, `{The numbers|Results} have not been kind to ${g.name}, who has surrendered ${moreGoals(v)} than expected${place}`, `${g.name} is still {searching for form|looking to settle in}, having allowed ${moreGoals(v)} than expected${place}`])
      : turn(s, 'gk', [`${g.name} has {saved|stopped} ${moreGoals(v)} than {an average|a typical} goalie would have${place}`, `Shooters have had {trouble|a hard time} with ${g.name}, with ${moreGoals(v)} saved than expected${place}`, `${g.name} has been stopping pucks that usually go in, ${moreGoals(v)} saved than expected${place}`, `The crease has been a strength with ${g.name}, who has turned away ${moreGoals(v)} than expected${place}`]);
  };
  {
    const a = st('away');
    const h = st('home');
    const parts = [];
    const chips = [];
    let strength = 0;
    let headS = null;
    for (const s of sides) {
      const g = st(s);
      if (!g || g.gsax == null) continue;
      const alt = others(s).filter((x) => x.gsax - g.gsax >= 8).sort((x, y) => y.gsax - x.gsax)[0];
      const extreme = (g.rank && (g.rank >= g.of - 6 || g.rank <= 6)) || Math.abs(g.gsax) >= 8;
      if (extreme || alt) { strength = Math.max(strength, 0.4 + Math.min(Math.abs(g.gsax), 14) / 20 + (alt ? 0.2 : 0)); headS ??= s; }
      chips.push(`${g.name.split(' ').slice(-1)[0]} ${signed(g.gsax)}`);
    }
    if (a?.gsax != null && h?.gsax != null && Math.abs(a.gsax - h.gsax) >= 5) strength = Math.max(strength, 0.4 + Math.abs(a.gsax - h.gsax) / 25);
    if (strength > 0) {
      const lead = headS ?? 'away';
      const order = [lead, opp(lead)];
      let altCard = null;
      for (const s of order) {
        const g = st(s);
        const d = g && gDesc(g);
        if (!d) continue;
        const alt = others(s).filter((x) => x.gsax - (g.gsax ?? 0) >= 8).sort((x, y) => y.gsax - x.gsax)[0];
        const more = !g.confirmed && (pg.teams?.[s]?.goalies ?? []).find((x) => x.id !== g.id && x.gs > g.gs);
        const exp = g.confirmed
          ? turn(s, 'start', [`${g.name} is confirmed to start`, `${g.name} gets the confirmed start`, `It is {confirmed|official}: ${g.name} {starts|is in}`, `${g.name} {has the net|gets the call}`])
          : turn(s, 'start', [`We expect ${g.name} to {start|be in goal}`, `${g.name} looks like the {likely|probable} starter`, `The guess here is that ${g.name} gets the {net|call}`, `${g.name} {should|figures to} be between the pipes`, `{All signs point|The signs point} to ${g.name} in net`]);
        let t = s === lead ? `${d}.` : `At the other end, ${d}.`;
        if (alt) {
          t += ` Backup ${alt.name} has saved ${moreGoals(alt.gsax)} than average${alt.rank && alt.rank <= 12 ? ` (${ord(alt.rank)} of ${alt.of} goalies)` : ''}. ${exp} for ${the(s)}${g.confirmed ? '' : ', but the starter is only confirmed around warmups'}.`;
          chips.push(`${alt.name.split(' ').slice(-1)[0]} ${signed(alt.gsax)}`);
          altCard ??= `${g.name.split(' ').slice(-1)[0]}${g.rank && g.rank >= g.of - 6 ? ' is near the bottom of the league' : ' has struggled'}; backup ${alt.name.split(' ').slice(-1)[0]} is ${alt.rank ? `${ord(alt.rank)} of ${alt.of}` : 'well above average'}.`;
        } else if (!g.confirmed) {
          t += ` ${exp} for ${the(s)}${more ? `, though ${more.name} has more starts` : ''}.`;
        }
        parts.push(t);
      }
      const sa = st('away');
      const sh = st('home');
      add({
        kind: 'goalies', side: lead, score: strength, label: 'In goal',
        sentence: parts.join(' '),
        short: altCard ?? (sa && sh ? `${sa.name.split(' ').slice(-1)[0]} (${signed(sa.gsax ?? 0)}) against ${sh.name.split(' ').slice(-1)[0]} (${signed(sh.gsax ?? 0)}) in goals saved above expected.` : 'Goalie matchup.'),
        chips, trace: 'goals saved above expected this season, expected-starter model',
      });
    }
  }

  // 5. Special teams.
  {
    const lines = [];
    const shorts = [];
    const chips = [];
    let score = 0;
    for (const s of sides) {
      const o = opp(s);
      const pk = pv[s]?.pkRank; const pp = pv[o]?.ppRank;
      if (pk && pp && good(pk, 10) && pp >= of - 11) {
        lines.push(`${The(s)} have the ${ord(pk)}-best penalty kill in the {league|NHL} (${pct(pv[s].pk)}), which is bad news for ${poss(the(o))} power play at ${ord(pp)} (${pct(pv[o].pp)})`);
        chips.push(`${game[s].abbrev} PK ${pct(pv[s].pk)}`, `${game[o].abbrev} PP ${pct(pv[o].pp)}`);
        shorts.push(`${poss(The(s))} penalty kill is ${ord(pk)} in the {league|NHL}, ${poss(the(o))} power play ${ord(pp)}.`);
        score = Math.max(score, 0.45 + (of - pp + 1 > 0 ? (pp - 16) / 60 : 0) + (11 - pk) / 60);
      }
      const pp2 = pv[s]?.ppRank; const pk2 = pv[o]?.pkRank;
      if (pp2 && pk2 && good(pp2, 10) && pk2 >= of - 11) {
        lines.push(`${The(s)} have a top-${pp2 <= 5 ? 5 : 10} power play (${pct(pv[s].pp)}) against ${poss(the(o))} penalty kill, which is ${ord(pk2)}`);
        chips.push(`${game[s].abbrev} PP ${pct(pv[s].pp)}`, `${game[o].abbrev} PK ${pct(pv[o].pk)}`);
        shorts.push(`${poss(The(s))} power play is ${ord(pp2)} in the {league|NHL}, ${poss(the(o))} penalty kill ${ord(pk2)}.`);
        score = Math.max(score, 0.5 + (pk2 - 16) / 60);
      }
    }
    if (lines.length) {
      const weak = sides.filter((s) => bad(pv[s]?.pkRank, of, 8) && !lines.join(' ').includes(`${ord(pv[s].pkRank)}`));
      const extra = weak.map((s) => `${poss(The(s))} penalty kill is ${ord(pv[s].pkRank)} (${pct(pv[s].pk)}), so any penalty is a real chance for the other side`);
      const all = [...lines, ...extra];
      add({
        kind: 'special', side: null, score, label: 'Special teams',
        sentence: `${all.join('. ')}.`, short: shorts.join(' '),
        chips: [...new Set(chips)], trace: 'NHL power play and penalty kill percentages and ranks',
      });
    }
  }

  // 6. Who to watch: who drives play for each team, who is finishing and who is due.
  {
    const bits = [];
    const chips = [];
    const shorts = [];
    for (const s of sides) {
      const sk = pg.teams?.[s]?.skaters ?? [];
      if (!sk.length) continue;
      const [top, second] = sk;
      const fin = sk.find((p) => p.gax != null && p.gax >= 3 && p.id !== top.id);
      const cold = [...sk].sort((x, y) => (x.gax ?? 0) - (y.gax ?? 0)).find((p) => p.gax != null && p.gax <= -4);
      let t = turn(s, 'drive', [
`For ${the(s)}, {a lot|much} of the game runs through ${top.name}${second ? `, with ${second.name} close behind` : ''}.`,
        `${top.name}${second ? ` and ${second.name}` : ''} are the {ones|players} most likely to keep ${poss(the(s))} play in the other end.`,
        `Watch ${top.name} when ${the(s)} {are looking for|need} a push${second ? `, and ${second.name} right alongside` : ''}.`,
        `{Nobody|No one} has moved play forward more for ${the(s)} than ${top.name}${second ? `, though ${second.name} is not far off` : ''}.`,
        `${top.name} {sets the pace|drives the bus} for ${the(s)}${second ? `, with help from ${second.name}` : ''}.`,
        `The {engine|heartbeat} of ${poss(the(s))} attack is ${top.name}${second ? `, and ${second.name} is next in line` : ''}.`,
        `When ${the(s)} {are rolling|are at their best}, ${top.name} is usually in the middle of it${second ? ` with ${second.name} nearby` : ''}.`
]);
      if (fin) {
        const n = Math.round(fin.gax);
        t += ` ${turn(s, 'fin', [
`${fin.name} has been the {sharp|clinical} finisher, {about|roughly|around} ${n} goals better than an average shooter.`,
          `Give ${fin.name} a look and it tends to go in: {about|roughly|around} ${n} goals more than expected so far.`,
          `${fin.name} has been {burying|cashing} chances, roughly ${n} more than {an average|a typical} shooter would have.`,
          `{Few|Not many} chances get wasted by ${fin.name}, who is {about|roughly|around} ${n} goals ahead of expectation.`,
          `${fin.name} has a {hot|dangerous} stick, sitting {about|roughly|around} ${n} goals above what the looks were worth.`,
          `The finishing touch has {often|regularly} come from ${fin.name}, ${n} goals over expected.`
])}`;
      }
      if (cold) {
        const n = Math.round(Math.abs(cold.gax));
        t += ` ${turn(s, 'cold', [
`${cold.name} is {due|overdue}, sitting ${n} goals below expected.`,
          `The puck has not gone in for ${cold.name}, ${n} goals short of what the chances were worth.`,
          `${cold.name} keeps getting looks without the reward, ${n} goals under expected.`,
          `{Luck|The finish} has {deserted|escaped} ${cold.name}, who is ${n} goals behind the chances.`,
          `${cold.name} could {use a bounce|stand to see one go in}, trailing expectation by ${n} goals.`
])}`;
      }
      bits.push(t);
      shorts.push(`${top.name}${second ? ` and ${second.name}` : ''} drive play for ${the(s)}.`);
      chips.push(`${top.name.split(' ').slice(-1)[0]} ${top.momPg.toFixed(1)}/gm`);
      if (fin) chips.push(`${fin.name.split(' ').slice(-1)[0]} ${signed(fin.gax)}`);
      if (cold) chips.push(`${cold.name.split(' ').slice(-1)[0]} ${signed(cold.gax)}`);
    }
    if (bits.length) {
      add({
        kind: 'stars', side: null, score: 0.3 + (chips.length > 2 ? 0.06 : 0), label: 'Who to watch',
        sentence: bits.join(' '), short: shorts.join(' '), parts: bits,
        chips, trace: 'momentum per game, last five games and goals above an average shooter this season',
      });
    }
  }

  // 7. Notable scratches, once posted.
  {
    const out = [];
    for (const s of sides) for (const x of pg.lineup?.[s]?.out ?? []) out.push(`${x.name} (${name(s)}, #${x.rank} ${x.pos === 'D' ? 'defenseman' : 'forward'})`);
    if (out.length) {
      add({
        kind: 'lineup', side: null, score: 0.7, label: 'Lineup news',
        sentence: `Lineup news: ${out.join(' and ')} ${out.length === 1 ? 'is' : 'are'} out of the lineup.`, short: `${out.join(', ')} out.`,
        chips: out.map((o) => o.split(' (')[0]), trace: 'posted scratches vs top skaters by momentum',
      });
    }
  }

  // 8. Our pick, one line, plus the season series.
  const p = pg.pick;
  if (p) {
    const fav = p.away >= p.home ? 'away' : 'home';
    const prob = Math.max(p.away, p.home);
    const level = prob < 0.55 ? 'a slight favorite' : prob < 0.62 ? 'the favorite' : 'a clear favorite';
    const b2b = sides.filter((s) => p.parts?.b2b?.[s]);
    const ser = game.seasonSeries;
    let series = '';
    if (ser && ser.away + ser.home > 0 && ser.away !== ser.home) {
      const lead = ser.away > ser.home ? 'away' : 'home';
      series = ser.away + ser.home === 1 ? ` ${cap(the(lead))} won the first meeting this season.` : ` ${cap(the(lead))} lead the season series ${Math.max(ser.away, ser.home)}-${Math.min(ser.away, ser.home)}.`;
    }
    const why = prob < 0.55 ? `We {make|rate} ${the(fav)} ${level} at ${pct(prob)}, which says more about how {even|close} this looks than how well ${the(fav)} are playing.` : pickOne(id, 'why', [`We {make|rate} ${the(fav)} ${level} at ${pct(prob)}.`, `Our {numbers|model} {have|see} ${the(fav)} as ${level} at ${pct(prob)}.`, `${The(fav)} are ${level} by our count, at ${pct(prob)}.`]);
    add({
      kind: 'pick', side: fav, score: 0, label: 'Our pick',
      sentence: `${why}${b2b.length ? ` ${b2b.length === 2 ? 'Both teams' : cap(the(b2b[0]))} played yesterday.` : ''}${series}`,
      short: `${The(fav)} ${prob < 0.55 ? 'by a hair' : prob < 0.62 ? 'by a bit' : 'by a lot'}.${series}`.trim(),
      chips: [`${game[fav].abbrev} ${pct(prob)}`, ...(ser && ser.away + ser.home ? [`series ${ser.away}-${ser.home}`] : [])],
      trace: 'our pregame pick: momentum share + goalies + back-to-back + home; NHL season series',
    });
  }

  if (cands.filter((c) => c.kind !== 'pick').length < 2) addBasics(game, cands, pv, name, The, sides);
  if (!cands.length) return null;

  const keys = keysToWin(game, pg, pv, of);

  // Cards: strongest first, at most 6 plus the pick, never two cards of one kind for one side.
  const body = cands.filter((c) => c.kind !== 'pick').sort((x, y) => y.score - x.score);
  const cards = body.slice(0, 6);
  const pickC = cands.find((c) => c.kind === 'pick');
  const cardList = [...cards, ...(pickC ? [pickC] : [])].map((c) => ({ kind: c.kind, side: c.side, label: c.label, text: c.short, chips: c.chips, trace: c.trace }));

  // Article: one paragraph per slot, in story order, using the same candidates.
  const by = (k) => cards.concat(pickC ? [pickC] : []).filter((c) => c.kind === k);
  const paragraphs = [];
  const para = (...kinds) => {
    const text = kinds.flatMap(by).map((c) => c.sentence).filter(Boolean).join(' ');
    if (text) paragraphs.push(text);
  };
  para('basics', 'record');
  if (!sides.some((s) => pg.teams?.[s]?.recent)) para('form');
  for (const s of sides) {
    const text = latelyOf(game, s, pg.teams?.[s], pv[s], The(s));
    if (text) paragraphs.push(text);
  }
  for (const s of sides) {
    const text = styleOf(id, s, pg.teams?.[s], The(s), of, turn);
    if (text) paragraphs.push(text);
  }
  para('process', 'extreme');
  // Who to watch is always in the article, one paragraph a team, even when the cards are full.
  for (const t of cands.find((c) => c.kind === 'stars')?.parts ?? []) paragraphs.push(t);
  para('goalies');
  para('special');
  para('lineup');
  para('pick');

  return { headline: previewHeadline(game, body), paragraphs, keys, cards: cardList };
}

/** How a team has been going: last ten, the scoring in that stretch, the latest result and who is hot. */
function latelyOf(game, s, team, pv, The) {
  const r = team?.recent;
  if (!r) return null;
  const id = game.id ?? '';
  const say = (salt, xs) => pickOne(id, `${salt}${s}`, xs);
  // The second team's sentences step one along, so the two paragraphs never match.
  const turn = (salt, xs) => xs[(Math.floor(seeded(id, salt) * xs.length) + (s === 'home' ? 1 : 0)) % xs.length];
  const rec = `${r.w}-${r.l}-${r.otl}`;
  const span = `last ${numWord(r.games)}`;
  const m = /^([WL])(\d+)$/.exec(pv?.streak ?? '');
  const run = m && Number(m[2]) >= 3 ? Number(m[2]) : 0;
  const out = [];
  if (run) out.push(m[1] === 'W'
    ? turn('lw', [
`${The} are {rolling|humming|flying}, with ${numWord(run)} straight wins and a ${rec} mark {over|across|through} their ${span}.`, `Things are going well for ${The.replace(/^The/, 'the')}: ${numWord(run)} wins in a row, ${rec} {in|over|across} their ${span}.`, `{Winning|Victory} has become a habit for ${The.replace(/^The/, 'the')}, ${numWord(run)} in a row and ${rec} across their ${span}.`, `${The} {bring|carry} a ${numWord(run)}-game winning streak and a ${rec} record {from|over} their ${span}.`
])
    : turn('ll', [
`${The} are {stuck|mired|caught} in a ${numWord(run)}-game losing streak and are ${rec} {over|across|through} their ${span}.`, `It has been {rough|bleak|painful} for ${The.replace(/^The/, 'the')} lately: ${numWord(run)} straight losses, ${rec} {in|over|across} their ${span}.`, `${The} {need|badly need} a win after ${numWord(run)} defeats in a row, part of a ${rec} run {over|across|through} their ${span}.`, `Nothing has gone right of late for ${The.replace(/^The/, 'the')}, ${rec} {in|over|across} their ${span} with ${numWord(run)} straight losses.`
]));
  else if (r.w >= r.games * 0.6) out.push(turn('hot', [
`${The} have been in {good|fine|strong} form, going ${rec} {over|across|through} their ${span}.`, `${The} arrive having gone ${rec} {in|over|across} their ${span}.`, `{Confidence|Spirits} should be high for ${The.replace(/^The/, 'the')} after a ${rec} stretch {over|across|through} their ${span}.`, `${The} have been {hard to beat|piling up points}, ${rec} {in|over|across} their ${span}.`, `Few complaints for ${The.replace(/^The/, 'the')}, who are ${rec} across their ${span}.`
]));
  else if (r.w <= r.games * 0.35) out.push(turn('cold', [
`Wins have been hard to come by for ${The.replace(/^The/, 'the')}, who are ${rec} {over|across|through} their ${span}.`, `${The} are {searching|looking} for answers at ${rec} {in|over|across} their ${span}.`, `It has been a {slump|slog} for ${The.replace(/^The/, 'the')}, ${rec} across their ${span}.`, `${The} {limp in|come in struggling} at ${rec} {from|over} their ${span}.`
]));
  else out.push(turn('mid', [
`${The} have been up and down, ${rec} {in|over|across} their ${span}.`, `It has been a mixed {stretch|bag} for ${The.replace(/^The/, 'the')} at ${rec} {over|across|through} their ${span}.`, `${The} have {alternated|traded} good nights and bad, going ${rec} {in|over|across} their ${span}.`, `{Consistency|A steady run} has {been elusive|not arrived} for ${The.replace(/^The/, 'the')}, ${rec} {in|over|across} their ${span}.`
]));
  const gf = r.gf / r.games; const ga = r.ga / r.games;
  const avg = `${gf.toFixed(1)} goals a game and allowed ${ga.toFixed(1)}`;
  if (gf >= 3.5 && ga >= 3.5) out.push(turn('g1', [
`Their games have been {wild|high-scoring} in that time: they have {scored|put up} ${avg}.`, `There has been no shortage of goals, as they have {scored|put up} ${avg}.`, `They have served up {fireworks|plenty of action}, having {scored|put up} ${avg}.`
]));
  else if (gf <= 2.4) out.push(turn('g2', [
`{Offence|Scoring} has been the problem, as they have scored only ${avg}.`, `Goals have {dried up|been scarce}: they have managed ${avg}.`, `The attack has {stalled|sputtered}, with the team having {scored|put up} ${avg}.`
]));
  else if (ga >= 3.5) out.push(turn('g3', [
`Keeping the puck out has been the {issue|trouble}; they have {scored|put up} ${avg}.`, `The defending has {leaked|sprung holes}, with the team having {scored|put up} ${avg}.`, `Too much has {gone|been going} in at the wrong end: they have {scored|put up} ${avg}.`
]));
  else if (ga <= 2.4) out.push(turn('g4', [
`They have been {stingy|miserly|tight}, having {scored|put up} ${avg}.`, `Defence has {carried|led} them: they have {scored|put up} ${avg}.`, `Opponents have {found little|had a hard time}, as they have {scored|put up} ${avg}.`
]));
  else out.push(turn('g5', [
`Over that stretch they have {scored|put up} ${avg}.`, `In those games they have {scored|put up} ${avg}.`, `Across that run, they have {scored|put up} ${avg}.`, `For the {stretch|span}, they have {scored|put up} ${avg}.`
]));
  const l = r.last;
  if (l) {
    const opp = TEAMS.find(([a]) => a === l.opp)?.[1] ?? l.opp;
    const score = `${Math.max(l.f, l.a)}-${Math.min(l.f, l.a)}`;
    const how = /SO/.test(l.end ?? '') ? ' in a shootout' : /OT/.test(l.end ?? '') ? ' in overtime' : '';
    out.push(l.result === 'W'
      ? turn('lastw', [
`{Last time out|Their last time out|In their last outing} they {beat|defeated|got past} the ${opp} ${score}${how}.`, `They are coming off a ${score} {win over|victory against} the ${opp}${how}.`, `Their {latest|last} game was a ${score} {win|victory} over the ${opp}${how}.`, `They {most recently|last} {knocked off|topped} the ${opp} ${score}${how}.`
])
      : turn('lastl', [
`{Last time out|Their last time out|In their last outing} they {lost|fell} ${score} to the ${opp}${how}.`, `They are coming off a ${score} {loss|defeat} to the ${opp}${how}.`, `Their {latest|last} game was a ${score} {loss|defeat} to the ${opp}${how}.`, `They were {last|most recently} {beaten|edged out} ${score} by the ${opp}${how}.`
]));
  }
  const season = team.m?.satShare?.v;
  if (r.satShare != null && season != null && Math.abs(r.satShare - season) >= 0.025) {
    out.push(r.satShare > season
      ? turn('up', [
'They have also been {controlling|holding} the puck more than they did earlier in the year.', 'The play itself has been trending their way, too.', 'Underneath, they have been {getting|claiming} a bigger share of the {chances|play}.'
])
      : turn('down', [
'They have also been spending more time without the puck than usual.', 'The underlying play has {slipped|sagged} as well.', 'Underneath, they have been {getting|claiming} a smaller share of the play.'
]));
  }
  const hot = (team.watch ?? []).filter((p) => p.why === 'hot').slice(0, 2);
  if (hot.length) {
    const who = hot.map((p) => p.name).join(' and ');
    out.push(hot.length > 1 ? turn('h2', [
`${who} have been the ones {carrying|lifting} them.`, `Keep an eye on ${who}, who are both playing above their usual level.`, `${who} arrive {in form|on a heater}.`, `{Much|A lot} of the spark has come from ${who}.`
]) : turn('h1', [
`${who} has been playing some of the best hockey on the roster.`, `${who} in particular has found another gear.`, `{Watch for|Keep an eye on} ${who}, who is {in a groove|on a heater}.`, `${who} arrives {in fine form|playing above the usual level}.`
]));
  }
  return out.join(' ');
}

/** Up to three things each team needs to do tonight, from where the two teams' strengths and weak spots meet. */
export function keysToWin(game, pg, pv = {}, of = 32) {
  if (!pg?.teams?.away || !pg?.teams?.home) return [];
  const id = game.id ?? '';
  return ['away', 'home'].map((s) => {
    const o = s === 'away' ? 'home' : 'away';
    const me = pg.teams[s]; const them = pg.teams[o];
    const m = me.m ?? {}; const t = them.m ?? {};
    const opp = `the ${game[o].commonName}`;
    const Opp = `The ${game[o].commonName}`;
    const turn = (salt, xs) => xs[(Math.floor(seeded(id, salt) * xs.length) + (s === 'home' ? 1 : 0)) % xs.length];
    const keys = [];
    const add = (score, text) => keys.push({ score, text });
    const pp = pv[s]?.ppRank; const pk = pv[o]?.pkRank; const theirPp = pv[o]?.ppRank; const myPk = pv[s]?.pkRank;
    if (pp && pk && pk > of - 10) add(0.6 + (pk - of + 10) / 40 + (pp <= 10 ? 0.15 : 0), turn('pp', [
`Make the power play count. ${poss(Opp)} penalty kill ranks ${ord(pk)}.`, `Draw penalties: ${opp} are ${ord(pk)} at killing them.`, `{Get to|Use} the man advantage against a penalty kill sitting ${ord(pk)}.`, `{Keep moving|Keep the feet going} to force penalties, because ${poss(opp)} kill is ${ord(pk)}.`
]));
    if (theirPp && theirPp <= 10) add(0.55 + (10 - theirPp) / 40 + (myPk > of - 10 ? 0.2 : 0), turn('box', [
`{Stay out of|Keep out of} the box against a power play that ranks ${ord(theirPp)}.`, `Discipline matters, since ${poss(opp)} power play is ${ord(theirPp)} in the {league|NHL}.`, `{Avoid|Cut out} the {lazy|needless} penalties; that power play is ${ord(theirPp)}.`, `Do not give ${opp} free chances, with their power play ranked ${ord(theirPp)}.`
]));
    const top = them.skaters?.[0];
    if (top) add(0.5, turn('stop', [
`{Keep|Hold} ${top.name} quiet. {Nobody|No one} does more to move ${opp} up the ice.`, `Get the right matchup on ${top.name}, the engine of ${poss(opp)} attack.`, `{Deny|Take away} ${top.name} {time and space|room to work}.`, `{Finish checks on|Stay close to} ${top.name}, who makes ${opp} go.`, `Make someone other than ${top.name} drive the play.`
]));
    if (t.xgaPg?.rank > of - 12) add(0.5 + (t.xgaPg.rank - of + 12) / 40, turn('slot', [
`Get to the slot. ${Opp} have been giving up good looks.`, `Attack the middle of the ice, where ${opp} have been easy to get at.`, `{Drive|Crash} the net; ${opp} have allowed {quality|dangerous} chances.`, `{Work|Move} the puck inside, where there is room to be had against ${opp}.`
]));
    if (t.xgPg?.rank <= 10) add(0.48 + (10 - t.xgPg.rank) / 40, turn('front', [
`Protect the front of the net against a team that creates plenty of chances.`, `Clear out the slot, because ${opp} get there often.`, `{Box out|Tie up sticks} in front; ${opp} are {dangerous|at their best} in close.`, `Keep ${opp} to the outside.`
]));
    if (t.satShare?.rank <= 10) add(0.46 + (10 - t.satShare.rank) / 40, turn('puck', [
`Win the puck back quickly and do not let ${opp} settle in.`, `Match them for possession, or it could be a long night in their own end.`, `{Pressure|Hound} the puck carrier, because ${opp} like to keep it.`, `{Manage|Protect} the puck and do not feed a team that thrives on having it.`
]));
    else if (m.satShare?.rank <= 10) add(0.46 + (10 - m.satShare.rank) / 40, turn('lean', [
`Lean on the puck game and keep ${opp} chasing.`, `Play it in ${poss(opp)} end, which is where this team is at its best.`, `{Hang on to|Own} the puck and make ${opp} defend.`, `{Roll|Send} lines {over|out} and {grind|wear} ${opp} down with possession.`
]));
    const g = them.starter;
    if (g?.gsax != null && g.gsax <= -3) add(0.5 + Math.min(-g.gsax, 14) / 40, turn('test', [
`Shoot early and often on ${g.name}, who has had a hard season.`, `Test ${g.name} early. The numbers say there are goals to be had.`, `{Put|Throw} pucks at ${g.name} from {anywhere|all over}.`, `Do not pass up shots on ${g.name}.`
]));
    else if (g?.gsax != null && g.gsax >= 5) add(0.47 + Math.min(g.gsax, 14) / 50, turn('beat', [
`Make ${g.name} move: traffic, rebounds and passes across the crease.`, `Crowd ${g.name}, who has been hard to beat on clean looks.`, `{Get bodies|Park someone} in front of ${g.name}.`, `{Look past the easy shot|Forget the long-range shots} and make ${g.name} work side to side.`
]));
    const mine = me.starter;
    if (mine?.gsax != null && mine.gsax >= 5) add(0.25 + Math.min(mine.gsax, 14) / 50, turn('own', [
`Lean on ${mine.name} to get through the rough patches.`, `Let ${mine.name} see the puck and keep second chances to a minimum.`, `{Give|Offer} ${mine.name} {some|a bit of} run support.`, `Clear the rebounds so ${mine.name} only has to stop the first one.`
]));
    if (m.finish?.rank > of - 8) add(0.47, turn('fin', [
`Finish the chances. This team has scored less than its looks deserve.`, `Bury the good ones when they come, something that has not happened enough this season.`, `{Convert|Cash in} when the openings {come|appear}.`, `Keep shooting and trust that the {goals|bounces} will come.`
]));
    if (me.recent && me.recent.ga / me.recent.games >= 3.5) add(0.52, turn('tight', [
`Tighten up at the back after a stretch of leaking goals.`, `Keep the score down early and rebuild some confidence defensively.`, `{Simplify|Clean up} the defensive zone play.`, `{Stop|Cut off} the easy goals that have {hurt|sunk} them lately.`
]));
    return { side: s, title: `Keys for the ${game[s].commonName}`, items: keys.sort((a, b) => b.score - a.score).slice(0, 3).map((k) => k.text) };
  }).filter((k) => k.items.length);
}

/** A picture of how a team tends to play: who has the puck, what it creates and gives up, and its last ten games. */
function styleOf(id, s, team, The, of, turn) {
  const m = team?.m;
  if (!m?.satShare) return null;
  const out = [];
  const share = m.satShare.v;
  const theTeam = The.replace(/^The/, 'the');
  if (share >= 0.52) out.push(turn(s, 'sty', [`${The} like to {have|hold} the puck and play in the other end, with ${pct(share)} of the shot attempts in their games.`, `{Possession|Control of the puck} is a strength for ${theTeam}, who take ${pct(share)} of the shot attempts.`, `Expect ${theTeam} to carry the play for stretches; ${pct(share)} of the shot attempts in their games have been theirs.`]));
  else if (share <= 0.48) out.push(turn(s, 'sty', [`${The} {often|regularly} find themselves defending, with just ${pct(share)} of the shot attempts.`, `${The} spend a lot of nights chasing the puck, getting only ${pct(share)} of the shot attempts.`, `Possession has not been a strength for ${theTeam}, at ${pct(share)} of the shot attempts.`]));
  else out.push(turn(s, 'sty', [`${The} tend to play even games, trading shot attempts about one for one.`, `There is not much tilt to the way ${theTeam} play, who give about as much as they get.`, `${The} usually split the puck with whoever they face.`, `{Nobody|Neither side} tends to dominate when ${theTeam} play.`, `Games involving ${theTeam} are usually {a fair fight|close to even} in possession.`]));
  if (m.xgPg?.rank <= 10 && m.xgaPg?.rank > of - 10) out.push('Their games {open up|turn into trades}: {plenty of|lots of} good chances at both ends.');
  else if (m.xgPg?.rank > of - 10 && m.xgaPg?.rank <= 10) out.push('They {keep it tight|play it close to the vest}, giving up little and not creating much.');
  else if (m.xgPg?.rank <= 10) out.push('{They create dangerous chances more often than most teams.|Their attack gets to good areas more than most.|Quality chances come readily for them.}');
  else if (m.xgPg?.rank > of - 10) out.push('{Dangerous chances have been hard for them to come by.|They have struggled to get to the good areas.|Quality looks have been scarce for them.}');
  else if (m.xgaPg?.rank <= 10) out.push('{They do a good job keeping opponents away from the dangerous areas.|They are hard to get to the middle against.|Opponents rarely get clean looks against them.}');
  else if (m.xgaPg?.rank > of - 10) out.push('{Opponents have been able to get good looks against them.|They have been giving up the middle too often.|Teams have found room in the slot against them.}');
  const l = team.l;
  if (l?.satShare && Math.abs(l.satShare.v - share) >= 0.025) out.push(l.satShare.v > share ? 'Over the last ten games they have been getting more of the puck than that.' : 'Over the last ten games that has slipped.');
  return out.join(' ');
}

/** When there is little to say (early in the season, thin data): who plays where, how each team comes in. Never empty. */
function addBasics(game, cands, pv, name, The, sides) {
  const when = game.startTimeUTC && Number.isFinite(Date.parse(game.startTimeUTC))
    ? new Date(game.startTimeUTC).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) : null;
  const where = game.venue ? ` at ${game.venue}` : '';
  cands.push({
    kind: 'basics', side: null, score: 0.05, label: 'The matchup',
    sentence: `${The('away')} visit the ${name('home')}${when ? ` at ${when}` : ''}${where}.`,
    short: `${The('away')} at the ${name('home')}${when ? `, ${when}` : ''}.`,
    chips: [game.away.abbrev, game.home.abbrev], trace: 'NHL schedule',
  });
  const lines = sides.filter((s) => pv[s]?.record).map((s) => `${The(s)} are ${pv[s].record}${pv[s].last10 ? ` and ${pv[s].last10} in their last ten` : ''}`);
  if (lines.length) {
    cands.push({
      kind: 'record', side: null, score: 0.04, label: 'How they come in',
      sentence: `${lines.join('. ')}.`, short: `${lines.join('. ')}.`,
      chips: sides.filter((s) => pv[s]?.record).map((s) => `${game[s].abbrev} ${pv[s].record}`), trace: 'NHL standings and last 10',
    });
  }
}

function previewHeadline(game, body) {
  const id = game.id ?? '';
  const A = game.away.commonName;
  const H = game.home.commonName;
  const nm = (s) => game[s].commonName;
  const opp = (s) => (s === 'away' ? 'home' : 'away');
  const first = (f) => body.find(f);
  const skid = first((c) => c.kind === 'form' && c.streakKind === 'L' && c.streakRun >= 4);
  if (skid) return pickOne(id, 'hl', [`${nm(skid.side)} try to snap a ${numWord(skid.streakRun)}-game skid against the ${nm(opp(skid.side))}`, `${nm(skid.side)} look to end a ${numWord(skid.streakRun)}-game losing streak against the ${nm(opp(skid.side))}`]);
  const run = first((c) => c.kind === 'form' && c.streakKind === 'W' && c.streakRun >= 4);
  if (run) return `${nm(run.side)} put a ${numWord(run.streakRun)}-game winning streak on the line against the ${nm(opp(run.side))}`;
  const proc = first((c) => c.kind === 'process');
  if (proc) return `${nm(proc.side)} are better than their record. Can they show it against the ${nm(opp(proc.side))}?`;
  const top = body[0];
  if (top?.kind === 'goalies') return `A goalie matchup to watch as the ${A} visit the ${H}`;
  if (top?.kind === 'special') return `Special teams could decide ${A} at ${H}`;
  return `${A} at ${H}: what to watch`;
}
