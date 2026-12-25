// Design 2 "Broadcast": a dark, bold, on-air graphics look.
// Inspired by TSN and NHL broadcast score bugs: team-color panels, condensed type, big numbers.
import { teamLink, esc, logo, teamColors, statusText, statusHtml, prettyDate, skaters, goaliesOf, pct, signed, videoButton, visualizerButton, elapsed, headshot, strengthBadge, decisionLabel, onColor } from './core.js';
import { iceKey } from './rink.js';
import { replayHead, goalLabelHtml } from './replay.js';

/** Shots on goal and shot attempts for one team, for next to the score. */
export function shotLine(game, side) {
  if (game.status.state === 'pre') return '';
  const sog = game.linescore.shots?.[side];
  const att = (game.shots ?? []).filter((x) => x.team === side).length;
  return `<span class="b-shots"><span><b>${sog ?? '-'}</b> SOG</span><i></i><span><b>${att}</b> SAT</span></span>`;
}

export function hero(game, c, { strip = true, shots = false } = {}) {
  const ls = game.linescore;
  const panel = (s) => `<div class="b-panel ${s}" style="--team:${s === 'away' ? c.panelAway : c.panelHome}">
    ${logo(game[s], 'b-logo', true)}
    <div class="b-name"><span>${esc(game[s].placeName)}</span><strong>${teamLink(game[s].abbrev, esc(game[s].commonName))}</strong></div>
    <div class="b-scorebox"><div class="b-score">${game.status.state === 'pre' ? '' : ls.totals[s]}</div>${shots ? shotLine(game, s) : ''}</div>
  </div>`;
  if (!strip) {
    return `<section class="b-hero">
    ${panel('away')}
    <div class="b-mid"><span class="b-state ${game.status.state}">${statusHtml(game)}</span>${strengthBadge(game, c)}<span class="b-date">${esc(prettyDate(game.gameDate))}</span>${game.gameType === 1 || game.gameType === 3 ? `<span class="b-type" title="${game.gameType === 1 ? 'Not counted in our season stats' : 'Kept apart from our regular-season stats'}">${game.gameType === 1 ? 'Preseason' : 'Playoffs'}</span>` : ''}<span class="b-venue">${esc(game.venue)}</span></div>
    ${panel('home')}
  </section>`;
  }
  return `<section class="b-hero">
    ${panel('away')}
    <div class="b-mid"><span class="b-state ${game.status.state}">${statusHtml(game)}</span>${strengthBadge(game, c)}<span class="b-date">${esc(prettyDate(game.gameDate))}</span>${game.gameType === 1 || game.gameType === 3 ? `<span class="b-type" title="${game.gameType === 1 ? 'Not counted in our season stats' : 'Kept apart from our regular-season stats'}">${game.gameType === 1 ? 'Preseason' : 'Playoffs'}</span>` : ''}<span class="b-venue">${esc(game.venue)}</span></div>
    ${panel('home')}
  </section>
  <div class="b-strip">${ls.periods.map((p) => `<div class="b-per"><span>${esc(p.label)}</span><b>${p.away ?? '-'}</b><b>${p.home ?? '-'}</b></div>`).join('')}
    <div class="b-per tot"><span>SOG</span><b>${ls.shots.away ?? '-'}</b><b>${ls.shots.home ?? '-'}</b></div>
  </div>`;
}

/** Game flow: goals placed on a horizontal 60+ minute track. */
export function flow(game, c) {
  const reg = game.linescore.periods.filter((p) => p.label !== 'SO');
  const length = reg.length > 3 ? 3 * 1200 + (reg.length - 3) * 300 : 3600; // regular-season OT is 5 minutes
  const pos = (g) => {
    const e = elapsed(g.period, g.time);
    return Math.min(100, (100 * (e > 3600 ? 3600 + (e - 3600) * (300 / 1200) : e)) / length);
  };
  const goals = game.scoring.filter((g) => g.period !== 'SO');
  const ticks = [0, 1, 2, 3].map((i) => `<span class="b-tick" style="left:${(100 * i * 1200) / length}%"></span>`).join('');
  return `<section class="b-card"><h2>Game flow</h2>
    <div class="b-flow">
      <div class="b-track"></div>${ticks}
      ${(() => {
        // Stack labels that would overlap: each side keeps the right edge of its labels per row.
        const rows = { away: [], home: [] };
        return goals.map((g) => {
          const s = g.team === game.away.abbrev ? 'away' : 'home';
          const x = pos(g);
          let row = rows[s].findIndex((end) => x - end > 9);
          if (row < 0) row = rows[s].length;
          rows[s][row] = x;
          return `<div class="b-goal ${s}" style="left:${x}%;--team:${c[s]};--on:${onColor(c[s])};--row:${row}" title="${esc(`${g.team} ${g.scorer.name} ${g.period === 'OT' ? 'OT' : `P${g.period}`} ${g.time}`)}"><span>${esc(g.scorer.name.replace(/^.*?\.\s*/, ''))}</span></div>`;
        }).join('');
      })()}
      <div class="b-flow-lbl"><span>1st</span><span>2nd</span><span>3rd</span>${reg.length > 3 ? '<span>OT</span>' : ''}</div>
    </div>
  </section>`;
}

export function scoringCards(game, c) {
  if (!game.scoring.length) return '';
  return `<section class="b-card"><h2>Scoring plays</h2><div class="b-goals">
    ${game.scoring.map((g) => goalCard(game, c, g)).join('')}
  </div></section>`;
}

// First-NHL-goal / point labels, handed in by game.js (its imports stay out of here so Node tests can load this file).
let firstLabels = null;
export function initFirsts(fn) { firstLabels = fn; }

/** One goal: scorer, assists, score after it, and the visualizer / replay and video buttons. */
export function goalCard(game, c, g) {
      const s = g.team === game.away.abbrev ? 'away' : 'home';
      const labels = firstLabels?.(game);
      const first = (id) => { const k = labels?.get(`${game.scoring.indexOf(g)}:${id}`); return k ? ` <span class="b-first">${k}</span>` : ''; };
      return `<article class="b-gc" style="--team:${c[s]}">
        ${headshot(g.scorer, 'b-mug')}
        <div class="b-gc-body">
          <div class="b-gc-top"><span class="b-tm">${esc(g.team)}</span><span>${g.period === 'SO' ? 'Shootout' : `${esc(g.period === 'OT' ? 'OT' : `P${g.period}`)} · ${esc(g.time)}`}</span>${g.tags.map((t) => `<span class="b-tag">${esc(t)}</span>`).join('')}</div>
          <strong>${esc(g.scorer.fullName)}${g.scorer.goalsToDate != null ? ` <small>(${g.scorer.goalsToDate})</small>` : ''}</strong>${first(g.scorer.id)}
          <div class="b-ast">${g.period === 'SO' ? 'Deciding goal' : g.assists.length ? g.assists.map((a) => `${esc(a.name)}${a.assistsToDate != null ? ` <small>(${a.assistsToDate})</small>` : ''}${first(a.id)}`).join(', ') : 'Unassisted'}</div>
        </div>
        <div class="b-gc-score">${g.score.away}<i>-</i>${g.score.home}</div>
        <div class="b-gc-acts">${visualizerButton(g.visualizer, `${g.team} · ${g.scorer.name} · Goal visualizer`, '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="12" r="2" fill="currentColor"/><path d="M11 12h6" stroke="currentColor" stroke-width="2" stroke-dasharray="2 2"/></svg>', 'b-viz', g.replay ? { id: g.replay, scorer: g.scorer.id, title: `${g.team} · ${g.scorer.name} · Goal replay`, head: JSON.stringify(replayHead(game, g)), fallback: g.visualizer ?? '', ice: iceKey(game) ?? '', away: game.away.abbrev, home: game.home.abbrev, 'away-color': c.away, 'home-color': c.home, names: JSON.stringify([[g.scorer.id, g.scorer.name], ...g.assists.map((a) => [a.id, `${a.name} (A)`])]), roster: JSON.stringify([...skaters(game, 'away'), ...skaters(game, 'home'), ...goaliesOf(game, 'away'), ...goaliesOf(game, 'home')].map((p) => [p.id, p.name, p.position, p.headshot ?? null])) } : null)}
        ${videoButton(g.highlightId, `${g.team} · ${g.scorer.name}`, '<span>&#9654;</span>', 'b-play', g.highlight, goalLabelHtml(game, g), g.replay ?? '')}</div>
      </article>`;
}

export function stars(game) {
  if (!game.threeStars.length) return '';
  const order = [2, 1, 3].map((n) => game.threeStars.find((s) => s.star === n)).filter(Boolean);
  return `<section class="b-card"><h2>Three stars</h2><div class="b-stars">
    ${order.map((s) => `<div class="b-star s${s.star}">${headshot(s, 'b-star-mug')}<span class="b-star-n">${['1st', '2nd', '3rd'][s.star - 1]} Star</span><strong>${esc(s.name)}</strong><span>${esc(s.team)} · ${esc(s.line)}</span><div class="b-plinth">${s.star}</div></div>`).join('')}
  </div></section>`;
}

/** Each period's numbers for both teams, from the play-by-play split (older saved games have fewer rows). */
export function periodRows(game) {
  const periods = game.linescore.periods.filter((p) => p.label !== 'SO' && (p.away != null || p.shotsAway != null));
  if (!periods.length) return null;
  const by = new Map((game.periodStats ?? []).map((p) => [p.label, p]));
  const rate = game.finishRate ?? 1;
  const pps = game.momentum?.powerPlays ?? [];
  const idxOf = (t) => Math.min(periods.length - 1, Math.floor(t / 1200));
  const cols = periods.map((p, i) => {
    const ps = by.get(p.label);
    const sat = { away: 0, home: 0 };
    for (const s of game.shots ?? []) if (s.period === p.label) sat[s.team]++;
    const pim = { away: 0, home: 0 };
    for (const x of game.penalties ?? []) if (String(x.period) === p.label) pim[x.team === game.away.abbrev ? 'away' : 'home'] += x.minutes ?? 0;
    const pp = { away: [0, 0], home: [0, 0] };
    for (const x of pps) if (idxOf(x.start) === i) { pp[x.team][1]++; if (x.result === 'goal') pp[x.team][0]++; }
    const m = game.momentum?.periods?.[i];
    const fo = ps ? ps.away.fow + ps.home.fow : 0;
    return {
      label: p.label,
      goals: [p.away ?? 0, p.home ?? 0],
      sog: [p.shotsAway ?? ps?.away.sog ?? 0, p.shotsHome ?? ps?.home.sog ?? 0],
      sat: ps ? [ps.away.sat, ps.home.sat] : [sat.away, sat.home],
      xg: ps ? [ps.away.xg * rate, ps.home.xg * rate] : null,
      mom: m ? [m.away, m.home] : null,
      pp: pps.length ? [pp.away, pp.home] : null,
      pim: ps ? [ps.away.pim, ps.home.pim] : [pim.away, pim.home],
      fo: ps && fo ? [(100 * ps.away.fow) / fo, (100 * ps.home.fow) / fo] : null,
      hits: ps ? [ps.away.hits, ps.home.hits] : null,
      blocks: ps ? [ps.away.blocks, ps.home.blocks] : null,
      give: ps ? [ps.away.give, ps.home.give] : null,
      take: ps ? [ps.away.take, ps.home.take] : null,
    };
  });
  const ROWS = [
    ['goals', 'Goals'], ['sog', 'Shots on goal'], ['sat', 'Shot attempts'], ['xg', 'Expected goals', (v) => v.toFixed(1)],
    ['mom', 'Momentum created', (v) => `${Math.round(v)}%`], ['pp', 'Power play', (v) => `${v[0]}/${v[1]}`, (v) => v[0]],
    ['fo', 'Faceoff %', (v) => `${Math.round(v)}%`], ['pim', 'Penalty minutes'], ['hits', 'Hits'], ['blocks', 'Blocked shots'],
    ['give', 'Giveaways'], ['take', 'Takeaways'],
  ];
  const rows = ROWS.filter(([k]) => cols.some((col) => col[k])).map(([k, label, fmt = String, num = (v) => v]) => ({
    key: k, label, cells: cols.map((col) => (col[k] ? { away: fmt(col[k][0]), home: fmt(col[k][1]), a: num(col[k][0]), h: num(col[k][1]) } : null)),
  }));
  return { cols: cols.map((col) => col.label), rows };
}

/** The per-period split as a table: one column per period, each cell the two teams side by side with a thin bar. */
function periodTable(game, c) {
  const t = periodRows(game);
  if (!t) return '';
  const name = (l) => (l === 'OT' ? 'OT' : /OT$/.test(l) ? l : `${['1st', '2nd', '3rd'][Number(l) - 1] ?? l}`);
  // Lower is better for these, so the "winner" tint goes to the smaller number.
  const LOWER = new Set(['pim', 'give']);
  const cell = (x, key) => {
    if (!x) return '<td class="b-pt-na">–</td>';
    const sum = Math.abs(x.a) + Math.abs(x.h);
    const share = sum ? (100 * Math.abs(x.a)) / sum : 50;
    const lead = x.a === x.h ? '' : (x.a > x.h) !== LOWER.has(key) ? 'away' : 'home';
    return `<td><span class="b-pt-v"><b class="${lead === 'away' ? 'lead' : ''}" style="--team:${c.away}">${esc(x.away)}</b><i>–</i><b class="${lead === 'home' ? 'lead' : ''}" style="--team:${c.home}">${esc(x.home)}</b></span>
      <span class="b-pt-bar"><i style="width:${share}%;background:${c.away}"></i><i style="width:${100 - share}%;background:${c.home}"></i></span></td>`;
  };
  const table = `<div class="a-scroll"><table class="b-pt">
    <thead><tr><th class="l"><span style="color:${c.away}">${esc(game.away.abbrev)}</span> – <span style="color:${c.home}">${esc(game.home.abbrev)}</span></th>${t.cols.map((l) => `<th>${esc(name(l))}</th>`).join('')}</tr></thead>
    <tbody>${t.rows.map((r) => `<tr><th class="l" scope="row">${esc(r.label)}</th>${r.cells.map((x) => cell(x, r.key)).join('')}</tr>`).join('')}</tbody>
  </table></div>${game.periodStats ? '' : '<p class="st-note">Hits, faceoffs, blocks and giveaways by period aren&#8217;t saved for this game.</p>'}`;
  return `<details class="fold b-pd"><summary>Period by period</summary><div class="fold-body">${table}</div></details>`;
}

/**
 * 5v5 shot attempts. Shots saved with their situation code count only '1551'; older saved games fall back
 * to leaving out the attempts during power plays.
 */
export function sat5v5(game) {
  const shots = game.shots ?? [];
  const pps = game.momentum?.powerPlays ?? [];
  const at5 = shots.some((x) => x.sit) ? (x) => x.sit === '1551'
    : (x) => !pps.some((p) => x.elapsed >= p.start && (p.end == null || x.elapsed < p.end));
  const n = { away: 0, home: 0 };
  for (const x of shots) if (x.team in n && at5(x)) n[x.team]++;
  return n;
}

/** Team stats rows in the order Dion set (2026-12-10); hits, giveaways and takeaways stay in Period by period. */
const STAT_ORDER = ['sog', 'sat', 'momentumControl', 'sat5', 'net', 'outer', 'xg', 'faceoffWinningPctg', 'ppTime', 'powerPlay', 'pim', 'blockedShots', 'shPct'];
const DROP = new Set(['momentum', 'xShPct', 'hits', 'giveaways', 'takeaways']);
export function teamStatRows(game) {
  const rows = [...(game.teamStats ?? [])];
  const shots = game.shots ?? [];
  const pair = (key, label, a, h, txt = String) => ({ key, label, away: txt(a), home: txt(h), awayNum: a, homeNum: h });
  if (shots.length) {
    const count = (f) => ({ away: shots.filter((x) => x.team === 'away' && f(x)).length, home: shots.filter((x) => x.team === 'home' && f(x)).length });
    const sat = count(() => true);
    const net = count((x) => x.netFront);
    const outer = count((x) => x.homePlate && !x.netFront);
    const ev = sat5v5(game);
    const tot = ev.away + ev.home;
    if (!rows.some((s) => s.key === 'sat')) rows.push(pair('sat', 'SAT (shot attempts)', sat.away, sat.home));
    if (tot) rows.push(pair('sat5', '5v5 SAT%', (100 * ev.away) / tot, (100 * ev.home) / tot, (v) => `${v.toFixed(1)}%`));
    rows.push(pair('net', 'Net front attempts', net.away, net.home));
    rows.push(pair('outer', 'Outer plate attempts', outer.away, outer.home));
  }
  // Power play conversion rides along with the time: "2:20 (2/2)".
  const ppg = rows.find((s) => s.key === 'powerPlay');
  const hasTime = rows.some((s) => s.key === 'ppTime');
  const rank = (k) => { const i = STAT_ORDER.indexOf(k); return i < 0 ? STAT_ORDER.length : i; };
  return rows
    .filter((s) => !DROP.has(s.key) && !(s.key === 'powerPlay' && hasTime))
    .map((s) => (s.key === 'ppTime' && ppg ? { ...s, away: `${s.away} (${ppg.away})`, home: `${s.home} (${ppg.home})` } : s))
    .map((s, i) => ({ s, i }))
    .sort((x, y) => rank(x.s.key) - rank(y.s.key) || x.i - y.i)
    .map((x) => x.s);
}

export function statBars(game, c, { periods = false } = {}) {
  if (!game.teamStats.length) return '';
  return `<section class="b-card"><h2>Team stats</h2>
    <div class="b-legend"><span style="--team:${c.away}">${esc(game.away.abbrev)}</span><span style="--team:${c.home}">${esc(game.home.abbrev)}</span></div>
    ${teamStatRows(game).map((s) => {
      const sum = s.awayNum + s.homeNum || 1;
      const a = (100 * s.awayNum) / sum;
      return `<div class="b-stat"><div class="b-stat-row"><b>${esc(s.away)}</b><span>${esc(s.label)}</span><b>${esc(s.home)}</b></div>
        <div class="b-bar"><i style="width:${a}%;background:${c.away}"></i><i style="width:${100 - a}%;background:${c.home}"></i></div></div>`;
    }).join('')}
    ${periods ? periodTable(game, c) : ''}
  </section>`;
}

export function roster(game, side, c) {
  const list = skaters(game, side);
  const g = goaliesOf(game, side).filter((x) => x.played);
  return `<div data-panel-group="b-team" data-panel="${side}" ${side === 'home' ? 'hidden' : ''} style="--team:${c[side]}">
    <div class="b-scroll"><table class="b-table sortable">
      <thead><tr><th class="l" data-sort>Skater</th><th data-sort>Pos</th><th data-sort>G</th><th data-sort>A</th><th data-sort>P</th><th data-sort>+/-</th><th data-sort>SOG</th><th data-sort>HIT</th><th data-sort>BLK</th><th data-sort>PIM</th><th data-sort>TOI</th></tr></thead>
      <tbody>${list.map((p) => `<tr class="${p.points ? 'hot' : ''}"><td class="l" data-v="${esc(p.lastName)}"><span class="b-num">${p.number ?? ''}</span>${esc(p.fullName)}</td><td>${esc(p.position)}</td><td>${p.goals}</td><td>${p.assists}</td><td class="b">${p.points}</td><td data-v="${p.plusMinus}">${signed(p.plusMinus)}</td><td>${p.sog}</td><td>${p.hits}</td><td>${p.blocks}</td><td>${p.pim}</td><td data-v="${p.toiSeconds}">${esc(p.toi)}</td></tr>`).join('')}</tbody>
    </table></div>
    <div class="b-scroll"><table class="b-table">
      <thead><tr><th class="l">Goalie</th><th>Dec</th><th>SA</th><th>SV</th><th>GA</th><th>SV%</th><th>TOI</th></tr></thead>
      <tbody>${g.map((x) => `<tr><td class="l"><span class="b-num">${x.number ?? ''}</span>${esc(x.fullName)}</td><td>${esc(decisionLabel(game, x.decision) ?? '')}</td><td>${x.shotsAgainst}</td><td>${x.saves}</td><td>${x.goalsAgainst}</td><td class="b">${pct(x.savePct)}</td><td>${esc(x.toi)}</td></tr>`).join('')}</tbody>
    </table></div>
  </div>`;
}
