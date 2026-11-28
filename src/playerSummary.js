// Player card summaries (pure text, no DOM): a short written read of a skater or goalie built only from numbers the card
// already shows. Shape: { tone: 'good'|'bad'|'mid', tag, lead, body, trend, up: [{key,text}], down: [{key,text}] }.
// Rules (Dion): "S%" not "SH%", "NHL AVG", ranks as "15th NHL" / "T1st NHL", only model-validated stats (no giveaways,
// takeaways or hits), faceoffs only for centers, defensemen are led by Defending but their offense is credited.
import { ofN, ord } from './skaterCard.js';

const sgn = (v, d = 1) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(d);
const pct1 = (v) => `${(v * 100).toFixed(1)}%`;
const sv3 = (v) => (v >= 1 ? '1.000' : `.${Math.round(v * 1000).toString().padStart(3, '0')}`);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const rankNhl = (r) => ofN(r);
const rankD = (r) => `${r.tied ? 'T' : ''}${ord(r.rank)} NHL D`;
const rankAt = (g, grp, key) => (g === 'D' ? rankD(grp[key].rank) : rankNhl(grp[key].rank));
const FMT = { signed: (v) => sgn(v, 2), signed2: (v) => sgn(v, 2), dec: (v) => v.toFixed(1), dec1: (v) => v.toFixed(1), dec2: (v) => v.toFixed(2), pct: (v) => `${Math.round(v * 100)}%` };

const OFF = ['scoring', 'play', 'sat', 'xg'];

/** Skater summary. `l10` = the same skater's card over the last 10 games (or null). */
export function skaterSummary(card, l10 = null) {
  const { m, grp, group, summary: s } = card;
  const D = group === 'D';
  const name = card.name;
  // Percentile for the offense numbers: defensemen are measured against defensemen.
  const pctOf = (k) => (D && grp?.[k] ? grp[k].pct : m[k]?.pct ?? null);
  const rk = (k) => (D && grp?.[k] ? rankD(grp[k].rank) : m[k] ? rankNhl(m[k].rank) : '');
  const tone = s.headline.startsWith('Struggling') ? 'bad' : /Two-way|Offensive driver|Defensive anchor/.test(s.headline) ? 'good' : 'mid';
  const sc = m.scoring, pl = m.play, df = m.def;
  const g = card.row.g ?? 0, a = (card.row.a1 ?? 0) + (card.row.a2 ?? 0);

  // Lead: forwards by scoring, defensemen by Defending (their offense follows in the body).
  let lead;
  const offD = D ? ['play', 'xg', 'scoring'].filter((k) => grp?.[k]) : [];
  const offAvg = offD.length ? offD.reduce((x, k) => x + grp[k].pct, 0) / offD.length : null;
  const dDesc = df ? (df.pct >= 0.7 ? 'strong' : df.pct <= 0.2 ? 'poor' : df.pct <= 0.4 ? 'a little below average' : 'about average') : '';
  let offLed = false;
  if (D && df && offAvg != null && offAvg >= 0.85 && df.pct < 0.7) {
    // A high-end offensive defenseman: say so, but Defending is still stated in the same breath.
    offLed = true;
    lead = `${name} is a high-end offensive defenseman${pl && grp.play ? `: momentum ${pl.value.toFixed(1)} a game against an NHL AVG of ${pl.mean.toFixed(1)} for all skaters, ${rankD(grp.play.rank)}` : ''}. In his own end he is ${dDesc}: Defending ${sgn(df.value)} goals per 82 games against other defensemen, ${rankNhl(df.rank)}.`;
  } else if (D && df) {
    const p = df.pct;
    lead = p >= 0.9 ? `${name} is one of the best defensive defensemen in the league: Defending ${sgn(df.value)} goals per 82 games against other defensemen, ${rankNhl(df.rank)}.`
      : p >= 0.7 ? `${name} is strong in his own end: Defending ${sgn(df.value)} goals per 82 games against other defensemen, ${rankNhl(df.rank)}.`
      : p <= 0.2 ? `${name} is giving up more than other defensemen in his own end: Defending ${sgn(df.value)} goals per 82 games, ${rankNhl(df.rank)}.`
      : p <= 0.4 ? `${name} is a little below average in his own end: Defending ${sgn(df.value)} goals per 82 games, ${rankNhl(df.rank)}.`
      : `${name} is about average in his own end: Defending ${sgn(df.value)} goals per 82 games against other defensemen, ${rankNhl(df.rank)}.`;
  } else if (sc) {
    const p = pctOf('scoring');
    const line = `${sgn(sc.value, 2)} goals a game against an average ${D ? 'defenseman' : 'player'}, ${rk('scoring')}, with ${plural(g, 'goal')} and ${plural(a, 'assist')}`;
    lead = p >= 0.97 ? `${name} is one of the league's best scorers: ${line}.`
      : p >= 0.7 ? `${name} is producing well: ${line}.`
      : p <= 0.15 ? `${name} has struggled to produce: ${line} in ${card.gp} games.`
      : p <= 0.4 ? `${name} is scoring a little below average: ${line}.`
      : `${name} is scoring about as expected: ${line}.`;
  } else lead = `${name} has played ${card.gp} games; the ranked numbers need a few more.`;
  if (D && !df && sc) lead = `${name} has ${plural(g, 'goal')} and ${plural(a, 'assist')} so far, ${sgn(sc.value, 2)} goals a game against an average defenseman (${rk('scoring')}).`;

  const body = [];
  // Offense creation: always credited for defensemen when it is above their position's norm.
  if (D) {
    const ks = ['play', 'xg', 'scoring'].filter((k) => grp?.[k]);
    if (ks.length && offLed) {
      if (m.xg && grp.xg && grp.xg.pct >= 0.6) body.push(`His chances are worth ${m.xg.value.toFixed(2)} goals a game (${rankD(grp.xg.rank)}).`);
    } else if (ks.length) {
      const avg = ks.reduce((x, k) => x + grp[k].pct, 0) / ks.length;
      const top = ks.reduce((b, k) => (grp[k].pct > grp[b].pct ? k : b), ks[0]);
      if (avg >= 0.6) body.push(`He also creates offense for a defenseman${pl && grp.play ? `: momentum ${pl.value.toFixed(1)} a game against an NHL AVG of ${pl.mean.toFixed(1)} for all skaters, ${rankD(grp.play.rank)}` : ''}${m.xg && grp.xg && grp.xg.pct >= 0.6 ? `, chances worth ${m.xg.value.toFixed(2)} goals a game (${rankD(grp.xg.rank)})` : ''}.`);
      else if (avg <= 0.25) body.push(`He adds little going the other way: momentum ${pl ? pl.value.toFixed(1) : '-'} a game and ${m.sat ? m.sat.value.toFixed(1) : '-'} shot attempts a game${m.sat ? ` (NHL AVG ${m.sat.mean.toFixed(1)})` : ''}.`);
      else if (grp[top].pct >= 0.7) body.push(`He chips in offensively too (${top === 'play' ? 'momentum' : top === 'xg' ? 'chances' : 'scoring'} ${rankD(grp[top].rank)}).`);
    }
  } else {
    if (pl && pl.pct >= 0.7) body.push(`He drives play: momentum ${pl.value.toFixed(1)} a game against an NHL AVG of ${pl.mean.toFixed(1)}, ${rankNhl(pl.rank)}.`);
    else if (pl && pl.pct <= 0.25) body.push(`His team does not gain momentum with him on the ice: ${pl.value.toFixed(1)} a game against an NHL AVG of ${pl.mean.toFixed(1)}, ${rankNhl(pl.rank)}.`);
    if (m.sat && m.sat.pct <= 0.2) body.push(`He generates only ${m.sat.value.toFixed(1)} shot attempts a game (NHL AVG ${m.sat.mean.toFixed(1)}).`);
    if (df && df.pct >= 0.8) body.push(`He also defends well: ${rankNhl(df.rank)} in Defending among forwards.`);
    else if (df && df.pct <= 0.2) body.push(`He gives it back at the other end: Defending ${sgn(df.value)} goals per 82 games, ${rankNhl(df.rank)}.`);
  }
  if (m.pen && m.pen.pct <= 0.1) body.push(`He takes more penalties than he draws (${sgn(m.pen.value, 2)} a game, ${rankNhl(m.pen.rank)}).`);
  else if (m.pen && m.pen.pct >= 0.9) body.push(`He draws more penalties than he takes (${sgn(m.pen.value, 2)} a game, ${rankNhl(m.pen.rank)}).`);
  if (card.pos === 'C' && m.fo && (m.fo.pct >= 0.9 || m.fo.pct <= 0.1)) body.push(`On faceoffs he wins ${FMT.pct(m.fo.value)}, ${rankNhl(m.fo.rank)} among centers.`);
  // Finishing luck: S% against what the shots were worth.
  const { shPct, xShPct } = card.pg ?? {};
  const shots = card.row.sog ?? 0;
  if (shPct != null && xShPct != null && shots >= 10) {
    const gap = shPct - xShPct;
    if (gap >= 0.05) body.push(`His S% is ${pct1(shPct)} on shots worth ${pct1(xShPct)}, so some of the scoring is hot finishing.`);
    else if (gap <= -0.05) body.push(`His S% is ${pct1(shPct)} on shots worth ${pct1(xShPct)}, so some of the drought is bad finishing luck.`);
  }
  if (card.gp < 15) body.push(`Only ${card.gp} games so far, so this can still change.`);

  // Trend: last 10 against the season.
  let trend = '';
  const t = l10?.m?.scoring ?? null;
  if (t && !card.isWin) {
    const dSc = t.value - (sc?.value ?? t.value); // goals a game against an average player, last 10 vs season
    const verdict = dSc >= 0.25 ? 'Heating up compared with the season.' : dSc <= -0.25 ? `Cooler than the season${t.pct >= 0.7 ? ', still strong' : ''}.` : 'About the same as the season.';
    trend = `Last 10: ${sgn(t.value, 2)} a game in scoring, ${rk('scoring') ? (D && l10.grp?.scoring ? rankD(l10.grp.scoring.rank) : rankNhl(t.rank)) : rankNhl(t.rank)}. ${verdict}`;
  }

  // Strengths / Watch: each ranked stat, offense for defensemen against defensemen. Faceoffs only for centers.
  const items = Object.values(m).filter((x) => !x.ctx && (x.key !== 'fo' || card.pos === 'C')).map((x) => {
    const own = D && OFF.includes(x.key) && grp?.[x.key];
    const pct = own ? grp[x.key].pct : x.pct;
    const r = own ? rankD(grp[x.key].rank) : rankNhl(x.rank);
    return { key: x.key, pct, text: `${x.label} ${(FMT[x.kind] ?? FMT.dec)(x.value)} · ${r}` };
  });
  const up = items.filter((x) => x.pct >= 0.7).sort((x, y) => y.pct - x.pct).slice(0, 4);
  const down = items.filter((x) => x.pct <= 0.3).sort((x, y) => x.pct - y.pct).slice(0, 4);
  return { tone, tag: s.headline, lead, body: body.join(' '), trend, up, down };
}

/**
 * Goalie summary. Input is plain numbers so it works for the season and the last-10 views:
 * { name, team, n (starts), gsax, rank (NHL rank of GSAx or null), sv, expSv, inSv, outSv, inAvg, outAvg, qs, soft,
 *   pts (spider points [{key,label,value,pct,rank}]), fmt: {key: fn}, last (true for a last-N view), l10: {n, gsax} | null }
 */
export function goalieSummary(x) {
  const { name, team, n, gsax, rank } = x;
  const tone = gsax <= -3 ? 'bad' : gsax >= 3 ? 'good' : 'mid';
  const tag = gsax <= -3 ? (x.last ? 'Costing his team goals lately' : 'Costing his team goals') : gsax >= 3 ? (x.last ? 'Saving goals for his team lately' : 'Saving goals for his team') : 'About an average goalie';
  const rk = !x.last && rank ? `, ${rankNhl(rank)}${rank.of ? ` of ${rank.of} goalies` : ''}` : '';
  const span = x.last ? ` over his last ${n} starts` : '';
  const lead = gsax >= 3 ? `${name} has kept out more than an average goalie would: ${sgn(gsax)} goals on the same shots${span}${rk}.`
    : gsax <= -3 ? `${name} has cost${team ? ` ${team}` : ' his team'} goals: ${sgn(gsax)} against an average goalie on the same shots${span}${rk}.`
    : `${name} has been about an average goalie: ${sgn(gsax)} goals against an average goalie on the same shots${span}${rk}.`;
  const body = [];
  if (x.sv != null && x.expSv != null) body.push(`His save percentage is ${sv3(x.sv)} against an expected ${sv3(x.expSv)}.`);
  if (x.inSv != null && x.outSv != null && x.inAvg != null) {
    const dIn = x.inSv - x.inAvg, dOut = x.outSv - x.outAvg;
    if (dIn <= -0.03 && dIn < dOut) body.push(`The damage is inside the home plate, where he stops ${pct1(x.inSv)} (NHL AVG ${pct1(x.inAvg)}).`);
    else if (dOut <= -0.015 && dOut < dIn) body.push(`The damage is from outside the home plate, where he stops ${pct1(x.outSv)} (NHL AVG ${pct1(x.outAvg)}).`);
    else if (dIn >= 0.03) body.push(`He is strongest on the dangerous shots: ${pct1(x.inSv)} inside the home plate (NHL AVG ${pct1(x.inAvg)}).`);
    else if (dOut >= 0.015) body.push(`He stops ${pct1(x.outSv)} from outside the home plate (NHL AVG ${pct1(x.outAvg)}).`);
  }
  if (x.qs != null && n) {
    const q = x.qs / n;
    if (q >= 0.7) body.push(`He has had a quality start in ${Math.round(q * 100)}% of his starts.`);
    else if (q <= 0.3) body.push(`He has had a quality start in only ${Math.round(q * 100)}% of his starts.`);
  }
  if (x.soft != null && n && x.soft / n >= 0.5) body.push(`${plural(x.soft, 'perimeter goal')} allowed in ${plural(n, 'start')}.`);
  if (n < 10) body.push(`Only ${plural(n, 'start')}, so this can still turn.`);
  let trend = '';
  if (x.l10 && !x.last && x.l10.n >= 3) {
    const per = n ? gsax / n : 0, per10 = x.l10.gsax / x.l10.n;
    const verdict = per10 - per >= 0.4 ? 'Better than the season.' : per10 - per <= -0.4 ? `Worse than the season${gsax >= 3 ? ', still good' : ''}.` : 'About the same as the season.';
    trend = `Last ${x.l10.n} starts: ${sgn(x.l10.gsax)} goals against an average goalie. ${verdict}`;
  }
  const items = (x.pts ?? []).map((q) => ({ key: q.key, pct: q.pct, text: `${q.label} ${x.fmt?.[q.key] ? x.fmt[q.key](q.value) : q.value.toFixed(2)} · ${rankNhl(q.rank)}` }));
  const up = items.filter((i) => i.pct >= 70).sort((a, b) => b.pct - a.pct).slice(0, 4);
  const down = items.filter((i) => i.pct <= 30).sort((a, b) => a.pct - b.pct).slice(0, 4);
  return { tone, tag, lead, body: body.join(' '), trend, up, down };
}
