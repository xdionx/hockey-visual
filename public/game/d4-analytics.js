// Design 4 "Analytics": shot map, shot-attempt flow and heat-mapped player stats.
// Inspired by HockeyStats and NHL EDGE style analytics pages.
import { goalLabelHtml } from './replay.js';
import { iceKey, ICE_CREDIT } from './rink.js';
import { spreadMarks } from './markSpread.js';
import { hero, statBars, stars } from './d2-broadcast.js';
import { scoringTimeline } from './d4-timeline.js';
import { colors, header as secHeader, lineScore } from './d6-story.js';
import { ZONES, faceoffLine, esc, logo, teamColors, statusText, statusHtml, prettyDate, allSkaters, allGoalies, pct, signed, rinkMarkup, shotMark, elapsed, headshot, on, morphInner, goalieXg, fold, onColor, decisionLabel } from './core.js';

function header(game, c) {
  const ls = game.linescore;
  return `<section class="a-head">
    <div class="a-side" style="--team:${c.away}">${logo(game.away, 'a-logo', true)}<b>${esc(game.away.abbrev)}</b><span class="a-sc">${ls.totals.away}</span></div>
    <div class="a-mid"><span class="a-st ${game.status.state}">${statusHtml(game)}</span><span>${esc(prettyDate(game.gameDate))}</span></div>
    <div class="a-side r" style="--team:${c.home}"><span class="a-sc">${ls.totals.home}</span><b>${esc(game.home.abbrev)}</b>${logo(game.home, 'a-logo', true)}</div>
  </section>`;
}

export function shotSummary(game) {
  const by = (side) => {
    const s = game.shots.filter((x) => x.team === side);
    const n = (k) => s.filter((x) => x.kind === k).length;
    const sog = n('sog') + n('goal');
    const net = s.filter((x) => x.netFront);
    const outer = s.filter((x) => x.homePlate && !x.netFront);
    const goals = (l) => l.filter((x) => x.kind === 'goal').length;
    return { attempts: s.length, sog, goals: n('goal'), miss: n('miss'), block: n('block'), shPct: sog ? (100 * n('goal')) / sog : 0, net: net.length, netGoals: goals(net), outer: outer.length, outerGoals: goals(outer) };
  };
  return { away: by('away'), home: by('home') };
}

export function kpis(game, c) {
  const s = shotSummary(game);
  const tot = s.away.attempts + s.home.attempts || 1;
  const cf = (100 * s.away.attempts) / tot;
  const pp = game.teamStats.find((x) => x.key === 'powerPlay');
  const fo = game.teamStats.find((x) => x.key === 'faceoffWinningPctg');
  const tile = (label, a, h, aw = null) => `<div class="a-kpi"><span class="a-k">${label}</span>
    <div class="a-kv"><b style="color:${c.away}">${a}</b><b style="color:${c.home}">${h}</b></div>
    ${aw != null ? `<div class="a-kbar"><i style="width:${aw}%;background:${c.away}"></i><i style="width:${100 - aw}%;background:${c.home}"></i></div>` : ''}</div>`;
  return `<section class="a-kpis">
    ${tile('SAT (shot attempts)', s.away.attempts, s.home.attempts, cf)}
    ${tile('Net front attempts', `${s.away.net}<small>${s.away.netGoals}G</small>`, `${s.home.net}<small>${s.home.netGoals}G</small>`, (100 * s.away.net) / (s.away.net + s.home.net || 1))}
    ${tile('Outer plate attempts', `${s.away.outer}<small>${s.away.outerGoals}G</small>`, `${s.home.outer}<small>${s.home.outerGoals}G</small>`, (100 * s.away.outer) / (s.away.outer + s.home.outer || 1))}
    ${tile('Shots on goal', s.away.sog, s.home.sog, (100 * s.away.sog) / (s.away.sog + s.home.sog || 1))}
    ${tile('Shooting %', `${s.away.shPct.toFixed(1)}%`, `${s.home.shPct.toFixed(1)}%`)}
    ${tile('Missed / blocked', `${s.away.miss}/${s.away.block}`, `${s.home.miss}/${s.home.block}`)}
    ${pp ? tile('Power play', pp.away, pp.home) : ''}
    ${fo ? tile('Faceoffs', fo.away, fo.home, fo.awayNum) : ''}
  </section>`;
}

/** Text on a zone tint over the full-ice artwork: dark when the tint (team color at this opacity over white ice) is light. */
function zoneTextDark(color, op) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(color).trim());
  if (!m) return false;
  const ch = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  const lin = ch.map((v) => { const x = (v * op + 255 * (1 - op)) / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2] > 0.3;
}

export function shotMap(game, c) {
  return `<section class="a-card a-map"><div class="a-card-head"><h2>Shot map</h2>
      <div class="a-filters" id="a-filters">
        <div class="a-seg" data-filter="view"><button data-v="dots" aria-pressed="true">Shot map</button><button data-v="zones" aria-pressed="false">Zone map</button></div>
        <div class="a-seg" data-filter="team"><button data-v="all" aria-pressed="true">Both</button><button data-v="away" aria-pressed="false">${esc(game.away.abbrev)}</button><button data-v="home" aria-pressed="false">${esc(game.home.abbrev)}</button></div>
        <div class="a-seg" data-filter="period"><button data-v="all" aria-pressed="true">All</button>${[...new Set(game.shots.map((s) => s.period))].map((p) => `<button data-v="${esc(p)}" aria-pressed="false">${p === 'OT' ? 'OT' : `P${esc(p)}`}</button>`).join('')}</div>
      </div></div>
    <div class="a-rinkwrap"><span class="a-att" style="color:${c.away}">&#9664; ${esc(game.away.abbrev)} attacking</span><span class="a-att r" style="color:${c.home}">${esc(game.home.abbrev)} attacking &#9654;</span>
      <svg class="a-rink" viewBox="-101 -43.5 202 87" role="img" aria-label="Shot locations">${rinkMarkup({ abbrev: game.home.abbrev, logo: game.home.logo, color: c.home, ice: iceKey(game) })}<clipPath id="a-zone-clip"><rect x="-100" y="-42.5" width="200" height="85" rx="28" ry="28"/></clipPath><g id="a-zones" data-js clip-path="url(#a-zone-clip)"></g><g id="a-shots" data-js></g><g id="a-zone-labels" data-js></g></svg></div>
    ${iceKey(game) ? `<p class="a-credit">${ICE_CREDIT}</p>` : ''}
    <div class="a-legend" id="a-dot-legend"><span><svg viewBox="-3 -3 6 6"><circle r="2.6" fill="currentColor"/></svg>Goal</span><span><svg viewBox="-3 -3 6 6"><circle r="2" fill="none" stroke="currentColor" stroke-width=".9"/></svg>On goal</span><span><svg viewBox="-3 -3 6 6"><path d="M-1.6-1.6l3.2 3.2M1.6-1.6l-3.2 3.2" stroke="currentColor" stroke-width=".8"/></svg>Missed</span><span><svg viewBox="-3 -3 6 6"><rect x="-1.4" y="-1.4" width="2.8" height="2.8" fill="currentColor" opacity=".5"/></svg>Blocked</span><span><svg viewBox="-3 -3 6 6"><path d="M-2.5 2V-2H2.5" fill="none" stroke="#facc15" stroke-width=".6" stroke-dasharray="1 .8"/></svg>Net front / outer plate</span></div>
    ${fold('How to read the zone map', `Big number = shot attempts (SAT) in the zone, with goals in yellow. Below it: <b>SOG</b> on goal (including goals), <b>MISS</b> missed the net, <b>BLK</b> blocked. The yellow outline is the home plate, the most dangerous area to shoot from, split in two: <b>Net front</b> (within 10 ft of the goal line, 8 ft either side of the net) and the <b>Outer plate</b> (the rest, widening to 19 ft, out to the top of the circles). Attempts there count more toward momentum and on-ice shot share (more in the outer plate than right at the net), and shots from wide of the circles count half. Discs are goals, placed where each was scored and numbered with the scorer's sweater number (goals scored from the same spot are nudged apart): hover for the scorer, assists and goalie, click to watch the highlight.`, { cls: 'a-zone-key', attrs: 'id="a-zone-key" hidden' })}
    <div id="a-zone-table" data-js hidden></div>
  </section>`;
}

/** Cumulative shot attempts over game time, with goal markers. */
export function flowChart(game, c) {
  const reg = game.linescore.periods.filter((p) => p.label !== 'SO').length;
  const end = reg > 3 ? 3600 + (reg - 3) * 300 : 3600;
  const W = 600; const H = 200; const P = { l: 30, r: 10, t: 10, b: 24 };
  const series = (side) => {
    let n = 0;
    const pts = [[0, 0]];
    for (const s of game.shots.filter((x) => x.team === side).sort((a, b) => a.elapsed - b.elapsed)) {
      const e = s.elapsed > 3600 ? 3600 + (s.elapsed - 3600) : s.elapsed;
      pts.push([e, n]); n++; pts.push([e, n]);
    }
    pts.push([Math.min(end, game.status.state === 'final' ? end : Math.max(...pts.map((p) => p[0]))), n]);
    return pts;
  };
  const a = series('away'); const h = series('home');
  const max = Math.max(a.at(-1)[1], h.at(-1)[1], 10);
  const X = (e) => P.l + ((W - P.l - P.r) * e) / end;
  const Y = (v) => H - P.b - ((H - P.t - P.b) * v) / max;
  const path = (pts) => pts.map(([e, v], i) => `${i ? 'L' : 'M'}${X(e).toFixed(1)} ${Y(v).toFixed(1)}`).join('');
  const goals = game.scoring.filter((g) => g.period !== 'SO').map((g) => {
    const side = g.team === game.away.abbrev ? 'away' : 'home';
    const e = elapsed(g.period, g.time);
    const pts = side === 'away' ? a : h;
    let v = 0; for (const [pe, pv] of pts) if (pe <= e) v = pv;
    return `<circle cx="${X(e)}" cy="${Y(v)}" r="5" fill="${c[side]}" stroke="var(--a-bg)" stroke-width="2"><title>${esc(`${g.team} goal · ${g.scorer.name}`)}</title></circle>`;
  }).join('');
  const grid = [0, 1200, 2400, 3600].filter((x) => x <= end).map((x) => `<line x1="${X(x)}" x2="${X(x)}" y1="${P.t}" y2="${H - P.b}" class="a-grid"/>`).join('');
  const yt = [0, Math.round(max / 2), max].map((v) => `<text x="${P.l - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`).join('');
  const labels = ['1st', '2nd', '3rd', 'OT'].slice(0, Math.max(3, reg > 3 ? 4 : 3)).map((l, i) => `<text x="${X(i * 1200 + (i < 3 ? 600 : 150))}" y="${H - 6}" text-anchor="middle">${l}</text>`).join('');
  return `<section class="a-card"><h2>Shot attempt flow</h2>
    <svg class="a-flow" viewBox="0 0 ${W} ${H}" role="img" aria-label="Cumulative shot attempts">${grid}${yt}${labels}
      <path d="${path(a)}" fill="none" stroke="${c.away}" stroke-width="2.5"/><path d="${path(h)}" fill="none" stroke="${c.home}" stroke-width="2.5"/>${goals}
    </svg>
    <div class="a-legend"><span style="color:${c.away}">&#9632; ${esc(game.away.abbrev)}</span><span style="color:${c.home}">&#9632; ${esc(game.home.abbrev)}</span><span>&#9679; Goal</span></div>
  </section>`;
}

const HEAT_COLS = [
  ['gameScore', 'GS', (p) => p.gameScore.toFixed(2)], ['momentum', 'MOM', (p) => `${(p.momentum ?? 0) > 0 ? '+' : ''}${(p.momentum ?? 0).toFixed(1)}`], ['points', 'P'], ['goals', 'G'], ['assists', 'A'], ['sog', 'SOG'], ['attempts', 'SAT'], ['xg', 'xG', (p) => (p.xg == null ? '' : (p.avgGoals ?? p.xg).toFixed(2))], ['gaa', 'G vs avg', (p) => (p.gaa == null ? '' : signed(Math.round(p.gaa * 100) / 100))],
  ['plusMinus', '+/-', (p) => signed(p.plusMinus)], ['foPct', 'FO%', (p) => { const fo = faceoffLine(p); return fo ? `${fo.pct}<small class="a-fo">${fo.won}/${fo.total}</small>` : ''; }, true], ['hits', 'HIT'], ['blocks', 'BLK'], ['takeaways', 'TK'], ['giveaways', 'GV'], ['toiSeconds', 'TOI', (p) => p.toi],
];

// Skater table filters. Kept outside the render so live refreshes keep them; rows are hidden with CSS
// (see .a-heat in game.css), so sorting by a heading keeps working on the filtered rows.
const heatFilter = { team: 'all', pos: 'all' };
globalThis.document?.addEventListener('click', (e) => {
  const b = e.target.closest?.('.a-heat [data-hf] button[data-v]');
  if (!b) return;
  const key = b.closest('[data-hf]').dataset.hf;
  heatFilter[key] = b.dataset.v;
  document.querySelectorAll('.a-heat').forEach((sec) => {
    sec.dataset[key] = b.dataset.v;
    sec.querySelectorAll(`[data-hf="${key}"] button`).forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === b.dataset.v)));
  });
});

export function heatTable(game, c) {
  // Box scores saved before finishing numbers existed have no xG: leave those columns out.
  const cols = allSkaters(game).some((p) => p.xg != null) ? HEAT_COLS : HEAT_COLS.filter(([k]) => k !== 'xg' && k !== 'gaa');
  // Players with no faceoffs get -1 so they sort last and stay blank.
  const list = allSkaters(game).map((p) => ({ ...p, foPct: p.foPct ?? -1, xg: p.avgGoals ?? p.xg ?? 0, gaa: p.gaa ?? 0 })).sort((a, b) => b.gameScore - a.gameScore);
  const range = Object.fromEntries(cols.map(([k]) => [k, [Math.min(...list.map((p) => p[k])), Math.max(...list.map((p) => p[k]))]]));
  const heat = (k, v) => {
    const [lo, hi] = range[k];
    if (hi === lo) return 0;
    const t = (v - lo) / (hi - lo);
    return k === 'giveaways' ? -t : t;
  };
  const cell = ([k, , f, raw]) => (p) => {
    const t = heat(k, p[k]);
    const bg = t >= 0 ? `rgba(56, 189, 248, ${(t * 0.55).toFixed(2)})` : `rgba(248, 113, 113, ${(-t * 0.5).toFixed(2)})`;
    return `<td data-v="${p[k]}" style="background:${bg}">${f ? (raw ? f(p) : esc(f(p))) : p[k]}</td>`;
  };
  const seg = (key, opts) => `<div class="a-seg" data-hf="${key}" role="group" aria-label="${key === 'team' ? 'Team' : 'Skaters'}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${heatFilter[key] === v}">${l}</button>`).join('')}</div>`;
  return `<section class="a-card a-heat" data-team="${heatFilter.team}" data-pos="${heatFilter.pos}"><div class="a-card-head"><h2>Skaters <small>sorted by game score; click a heading to re-sort</small></h2>
    <div class="a-filters">${seg('team', [['all', 'All'], ['away', esc(game.away.abbrev)], ['home', esc(game.home.abbrev)]])}${seg('pos', [['all', 'All'], ['F', 'Forwards'], ['D', 'Defense']])}</div></div>
    <div class="a-scroll"><table class="a-table sortable">
      <thead><tr><th class="l" data-sort>Player</th><th data-sort>Tm</th><th data-sort>Pos</th>${cols.map(([, l]) => `<th data-sort>${l}</th>`).join('')}</tr></thead>
      <tbody>${list.map((p) => `<tr data-side="${p.side}" data-pos="${p.position === 'D' ? 'D' : 'F'}"><td class="l" data-v="${esc(p.lastName)}">${esc(p.name)}</td><td><span class="a-tm" style="background:${c[p.side]}">${esc(p.team)}</span></td><td>${esc(p.position)}</td>${cols.map((col) => cell(col)(p)).join('')}</tr>`).join('')}</tbody>
    </table></div>
    ${fold('What GS and SAT mean', `GS = Game Score (goals, primary and secondary assists, shots, blocks, penalties drawn and taken, faceoffs and on-ice +/-). SAT = the player's own shot attempts (on goal, missed or blocked). xG = expected goals: what an average NHL shooter would score from the player's shots on a goalie (our own estimate from distance, angle and shot type). G vs avg = goals on a goalie minus that.`, { cls: 'a-note' })}
  </section>`;
}

/** Goalie box score: the usual lines plus our expected-goals numbers. Sortable like the skater table. */
export function goalieTable(game, c) {
  const list = allGoalies(game).filter((g) => g.played);
  if (!list.length) return '';
  const f1 = (n, d = 1) => (n == null ? '-' : `${n > 0 ? '+' : ''}${n.toFixed(d)}`);
  const sv3 = (n) => (n == null ? '-' : n.toFixed(3).replace(/^0/, ''));
  const heat = (v, scale) => (v == null ? '' : ` style="background:${v >= 0 ? `rgba(56, 189, 248, ${Math.min(0.55, (v / scale) * 0.55).toFixed(2)})` : `rgba(248, 113, 113, ${Math.min(0.5, (-v / scale) * 0.5).toFixed(2)})`}"`);
  const rows = list.sort((a, b) => b.toiSeconds - a.toiSeconds).map((g) => `<tr>
    <td class="l" data-v="${esc(g.lastName ?? g.name)}">${esc(g.name)}${g.decision ? ` <small class="a-muted">(${esc(decisionLabel(game, g.decision))})</small>` : ''}</td>
    <td><span class="a-tm" style="background:${c[g.side]};color:${onColor(c[g.side])}">${esc(g.team)}</span></td>
    <td data-v="${g.toiSeconds}">${esc(g.toi)}</td>
    <td>${g.shotsAgainst}</td><td>${g.goalsAgainst}</td><td>${g.saves}</td>
    <td data-v="${g.savePct ?? 0}"><b>${sv3(g.savePct)}</b></td>
    <td data-v="${g.xga ?? 0}">${g.xga == null ? '-' : g.xga.toFixed(1)}</td>
    <td data-v="${g.gsax ?? 0}"${heat(g.gsax, 2)}>${f1(g.gsax)}</td>
    <td data-v="${g.expectedSavePct ?? 0}">${sv3(g.expectedSavePct)}</td>
    <td data-v="${g.savePctAboveExpected ?? 0}"${heat(g.savePctAboveExpected, 0.1)}>${g.savePctAboveExpected == null ? '-' : f1(g.savePctAboveExpected * 100)}%</td>
    <td data-v="0">${esc(g.evenStrength ?? '')}</td><td data-v="0">${esc(g.powerPlay ?? '')}</td><td data-v="0">${esc(g.shorthanded ?? '')}</td>
    <td data-v="${g.gameScore}">${g.gameScore.toFixed(2)}</td></tr>`).join('');
  return `<section class="a-card"><h2>Goalies <small>click a heading to re-sort</small></h2>
    <div class="a-scroll"><table class="a-table sortable">
      <thead><tr><th class="l" data-sort>Goalie</th><th data-sort>Tm</th><th data-sort>TOI</th><th data-sort>SA</th><th data-sort>GA</th><th data-sort>SV</th><th data-sort>SV%</th><th data-sort>xGA</th><th data-sort>GSAx</th><th data-sort>xSV%</th><th data-sort>SV% vs exp</th><th data-sort>EV</th><th data-sort>PP</th><th data-sort>SH</th><th data-sort>GS</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    ${fold('What the goalie columns mean', 'xGA = expected goals against, from the distance, angle and type of each shot faced. GSAx = goals saved above expected (xGA minus goals allowed). xSV% = the save % those shots would be expected to produce. SV% vs exp = actual save % minus expected. EV, PP and SH are saves/shots at even strength, on the power play and shorthanded. These are our own estimates, not official NHL stats.', { cls: 'a-note' })}
  </section>`;
}

export function goalies(game, c) {
  const list = allGoalies(game);
  if (!list.length) return '';
  return `<section class="a-card"><h2>Goaltending</h2><div class="a-goalies">${list.map((g) => {
    const sv = g.shotsAgainst ? g.saves / g.shotsAgainst : 0;
    return `<div class="a-g" style="--team:${c[g.side]}">
      <svg viewBox="0 0 36 36" class="a-ring"><circle cx="18" cy="18" r="15.9" class="bgc"/><circle cx="18" cy="18" r="15.9" class="fg" stroke-dasharray="${(sv * 100).toFixed(1)} 100"/></svg>
      <div><strong>${esc(g.fullName)}</strong> <span class="a-muted">${esc(g.team)}${g.decision ? ` · ${esc(decisionLabel(game, g.decision))}` : ''}</span>
        <div class="a-big">${pct(g.savePct)}</div>
        <div class="a-muted">${g.saves}/${g.shotsAgainst} saves · EV ${esc(g.evenStrength)} · PP ${esc(g.powerPlay)} · SH ${esc(g.shorthanded)} · GS ${g.gameScore.toFixed(2)}</div>${goalieXg(g)}</div>
    </div>`;
  }).join('')}</div></section>`;
}

/** Draws the shot map dots and wires its team/period filters. */
// Kept outside the render so live refreshes don't reset the filters.
const shotFilter = { view: 'zones', team: 'all', period: 'all' };
const ZONE_GOAL_R = 1.9;

/** Zone rectangles shaded by attempts, with "attempts · goals" labels, for one team's attacking end. */
function zoneLayer(game, shots, team, color, spots = []) {
  const flip = team === 'away' ? -1 : 1;
  const counts = {};
  for (const s of shots) {
    const z = (counts[s.zone] ??= { att: 0, goals: 0, sog: 0, miss: 0, block: 0 });
    z.att++;
    if (s.kind === 'goal') z.goals++;
    if (s.kind === 'goal' || s.kind === 'sog') z.sog++;
    else z[s.kind]++;
  }
  const drawn = ZONES.filter((z) => z[2]);
  const max = Math.max(1, ...drawn.map(([k]) => counts[k]?.att ?? 0));
  const out = { rects: '', labels: '', avoid: null };
  const P = ([x, y]) => [x * flip, -y * flip]; // svg y is flipped
  for (const [k, label, pts, anchor, tall] of drawn) {
    const n = counts[k] ?? { att: 0, goals: 0, sog: 0, miss: 0, block: 0 };
    const op = n.att ? 0.12 + 0.7 * (n.att / max) : 0.03;
    // Home plate's label block goes to whichever spot inside the plate has the fewest goal discs on it.
    const plate = k === 'outer-plate';
    const platey = k === 'outer-plate' || k === 'net-front';
    let [cx, cy] = P(anchor);
    if (plate) {
      const poly = pts.map(P);
      const inside = (x, y) => { // point in polygon
        let c = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const [xi, yi] = poly[i];
          const [xj, yj] = poly[j];
          if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
        }
        return c;
      };
      // Score a spot: the label block must sit fully inside the plate (light text on a team color, never on the ice), then clear of goal discs.
      const hit = (x, y, hw, y0, y1) => spots.filter(([gx, gy]) => gx > x - hw - 1.5 && gx < x + hw + 1.5 && gy > y + y0 - 1.5 && gy < y + y1 + 1.5).length;
      const fits = (x, y, hw, y0, y1) => [[-hw, y0], [hw, y0], [-hw, y1], [hw, y1], [0, y0], [0, y1]].every(([ox, oy]) => inside(x + ox, y + oy));
      const search = (dxs, hw, y0, y1) => {
        let best = [Infinity];
        for (const dx of dxs) {
          for (let dy = -14; dy <= 14; dy += 1) {
            const [x, y] = P([anchor[0] + dx, anchor[1] + dy]);
            const score = (fits(x, y, hw, y0, y1) ? 0 : 1000) + hit(x, y, hw, y0, y1) * 100 + Math.hypot(dx - 2, dy - 13.8) * 0.1;
            if (score < best[0]) best = [score, x, y];
          }
        }
        return best;
      };
      const full = search([-3, -2, -1, 0, 1, 2, 3, 4], 11.5, -8, 6.5);
      [, cx, cy] = full;
      out.avoid = [cx - 13.5, cy - 9.5, cx + 13.5, cy + 8]; // label box: goal discs are nudged out of it
    }
    out.rects += `<polygon class="a-zone${platey ? ' plate-zone' : ''}" points="${pts.map(P).map((p) => p.join(',')).join(' ')}" fill="${color}" fill-opacity="${op.toFixed(2)}" stroke="${platey ? '#facc15' : 'rgba(255,255,255,.25)'}" stroke-width="${plate ? 0.7 : 0.4}"><title>${esc(`${label}: ${n.att} attempts, ${n.goals} goals${plate ? ` (${n.sog} on goal, ${n.miss} missed, ${n.block} blocked)` : ''}`)}</title></polygon>`;
    // Label block: zone name, attempts (with goals), then the attempt types. Goal discs sit where they were scored.
    const zero = (n.att ? '' : ' zero') + (iceKey(game) && zoneTextDark(color, op) ? ' dk' : '');
    if (tall) {
      const top = cy - 5;
      out.labels += `<text x="${cx}" y="${top}" text-anchor="middle" class="a-zone-l${zero}">${esc(label.toUpperCase())}</text>`;
      out.labels += `<text x="${cx}" y="${top + 6.4}" text-anchor="middle" class="a-zone-n${zero}">${n.att}${n.goals ? `<tspan class="a-zone-g" dx="1.2">${n.goals}G</tspan>` : ''}</text>`;
      if (n.att) out.labels += `<text x="${cx}" y="${top + 10.2}" text-anchor="middle" class="a-zone-k${zero.includes(' dk') ? ' dk' : ''}">${n.sog}<tspan> SOG</tspan><tspan class="sep"> · </tspan>${n.miss}<tspan> MISS</tspan><tspan class="sep"> · </tspan>${n.block}<tspan> BLK</tspan></text>`;
    } else {
      // The narrow net front zone has no room for the full label block: name it in two short lines above the count.
      if (k === 'net-front') label.toUpperCase().split(' ').forEach((w, i) => { out.labels += `<text x="${cx}" y="${cy - 7.4 + i * 2.6}" text-anchor="middle" class="a-zone-l${zero}">${esc(w)}</text>`; });
      out.labels += `<text x="${cx}" y="${cy + 2}" text-anchor="middle" class="a-zone-n sm${zero}">${n.att}${n.goals ? `<tspan class="a-zone-g" dx="0.8">${n.goals}G</tspan>` : ''}</text>`;
    }
  }
  return out;
}

function zoneTable(game, shots, c, teams) {
  return `<div class="a-zone-tables">${teams.map((team) => {
    const mine = shots.filter((s) => s.team === team);
    const rows = ZONES.map(([k, label]) => {
      const z = mine.filter((s) => s.zone === k);
      const sog = z.filter((s) => s.kind === 'sog' || s.kind === 'goal').length;
      const g = z.filter((s) => s.kind === 'goal').length;
      return { label, att: z.length, sog, g, miss: z.filter((s) => s.kind === 'miss').length, block: z.filter((s) => s.kind === 'block').length };
    }).sort((a, b) => b.att - a.att);
    return `<table class="a-table a-zt"><caption style="color:${c[team]}">${esc(game[team].abbrev)} SAT by zone</caption>
      <thead><tr><th class="l">Zone</th><th title="Shot attempts (SAT)">SAT</th><th title="Shots on goal">SOG</th><th title="Missed the net">Miss</th><th title="Blocked">Blk</th><th title="Goals">G</th><th title="Shooting percentage">S%</th></tr></thead>
      <tbody>${rows.map((r) => `<tr><td class="l">${esc(r.label)}</td><td>${r.att}</td><td>${r.sog}</td><td>${r.miss}</td><td>${r.block}</td><td>${r.g}</td><td>${r.sog ? `${Math.round((100 * r.g) / r.sog)}%` : '-'}</td></tr>`).join('')}</tbody></table>`;
  }).join('')}</div>`;
}

const players = new WeakMap();
/** Every player in the game by id (skaters and goalies). */
function playerIndex(game) {
  if (!players.has(game)) {
    const m = new Map();
    for (const side of ['away', 'home']) for (const g of ['forwards', 'defense', 'goalies']) for (const p of game.players[side][g]) m.set(p.id, { ...p, side });
    players.set(game, m);
  }
  return players.get(game);
}

const scoringFor = (game, s) => game.scoring.find((g) => g.period === s.period && g.time === s.time && g.team === game[s.team].abbrev);

/** Goal marker: team-color disc with the scorer's sweater number. Click opens the visualizer or highlight. */
function goalMark(game, s, color, r, at = null) {
  const scorer = playerIndex(game).get(s.shooterId);
  const g = scoringFor(game, s);
  const title = `${game[s.team].abbrev} · ${scorer?.name ?? 'Goal'} · ${s.period === 'OT' ? 'OT' : `P${s.period}`} ${s.time}`;
  const open = g?.highlightId ? `data-video-id="${esc(g.highlightId)}" data-video-title="${esc(title)}" data-video-label="${esc(goalLabelHtml(game, g))}"${g.replay ? ` data-ov-replay="${esc(g.replay)}"` : ''}` : '';
  const x = at ? at[0] : s.x;
  const y = at ? at[1] : -s.y;
  const num = scorer?.number ?? '';
  return `<g class="shot goal goal-mark" data-goal="${game.shots.indexOf(s)}" tabindex="0" role="button" aria-label="${esc(title)}" ${open}>
    <circle cx="${x}" cy="${y}" r="${r}" fill="${color}" stroke="#fff" stroke-width="0.6"/>
    <text x="${x}" y="${y + 0.1}" text-anchor="middle" dominant-baseline="middle" font-size="${r * (String(num).length > 1 ? 1.05 : 1.25)}">${esc(num)}</text></g>`;
}

/** Hover or focus a goal to see the scorer, assists and the goalie scored on. */
function mountGoalTips(root, game, c) {
  const wrap = root.querySelector('.a-rinkwrap');
  if (!wrap || wrap.querySelector('.a-goal-tip')) return;
  const tip = document.createElement('div');
  tip.className = 'a-goal-tip';
  tip.hidden = true;
  wrap.append(tip);
  const idx = playerIndex(game);
  const person = (p, role, extra = '') => p ? `<div class="gt-p">${headshot(p, 'gt-mug')}<div><span class="gt-role">${role}</span><b>${p.number != null ? `#${p.number} ` : ''}${esc(p.fullName)}</b>${extra ? `<small>${extra}</small>` : ''}</div></div>` : '';
  const show = (el) => {
    const s = game.shots[+el.dataset.goal];
    if (!s) return;
    document.querySelectorAll('.ht-tip').forEach((t) => { t.hidden = true; }); // the goal card replaces the zone hover card under it
    const g = scoringFor(game, s);
    const scorer = idx.get(s.shooterId);
    const assists = (s.assistIds ?? []).map((id) => idx.get(id)).filter(Boolean);
    const aToDate = new Map((g?.assists ?? []).map((a) => [a.id, a.assistsToDate]));
    const goalie = idx.get(s.goalieId);
    tip.style.setProperty('--team', c[s.team]);
    tip.innerHTML = `<div class="gt-head"><b>${esc(game[s.team].abbrev)} goal</b><span>${s.period === 'OT' ? 'OT' : `P${esc(s.period)}`} ${esc(s.time)}${s.shotType ? ` · ${esc(s.shotType)}` : ''}${g ? ` · ${g.score.away}-${g.score.home}` : ''}</span>${(g?.tags ?? []).map((t) => `<i>${esc(t)}</i>`).join('')}</div>
      ${person(scorer, 'Goal', g?.scorer?.goalsToDate != null ? `${g.scorer.goalsToDate} this season` : '')}
      ${assists.length ? assists.map((a, i) => person(a, i ? 'Secondary assist' : 'Primary assist', aToDate.get(a.id) != null ? `${aToDate.get(a.id)} this season` : '')).join('') : '<div class="gt-none">Unassisted</div>'}
      ${goalie ? `<div class="gt-sep"></div>${person(goalie, 'Scored on', esc(game[goalie.side].abbrev))}` : g?.tags?.includes('EN') ? '<div class="gt-sep"></div><div class="gt-none">Empty net</div>' : ''}
      ${el.dataset.videoId ? '<div class="gt-foot">Click to watch the highlight</div>' : ''}`;
    tip.hidden = false;
    // Fixed to the viewport so the card is never clipped; it goes where there is more room.
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    tip.style.left = `${Math.min(Math.max(8, x - tip.offsetWidth / 2), innerWidth - tip.offsetWidth - 8)}px`;
    const above = r.top - tip.offsetHeight - 10;
    tip.style.top = `${above >= 70 || r.top > innerHeight - r.bottom ? Math.max(8, above) : r.bottom + 10}px`;
  };
  const hide = () => { tip.hidden = true; };
  on(wrap, 'pointerover', (e) => { const el = e.target.closest('.goal-mark'); if (el) show(el); });
  on(wrap, 'pointerout', (e) => { if (e.target.closest('.goal-mark') && !e.relatedTarget?.closest?.('.goal-mark')) hide(); });
  on(wrap, 'focusin', (e) => { const el = e.target.closest('.goal-mark'); if (el) show(el); });
  on(wrap, 'focusout', hide);
  on(window, 'scroll', hide, { passive: true });
}

export function mountShotMap(root, game, c) {
  const state = shotFilter;
  root.querySelectorAll('#a-filters [data-filter]').forEach((seg) => {
    const want = seg.querySelector(`button[data-v="${state[seg.dataset.filter]}"]`) ? state[seg.dataset.filter] : seg.querySelector('button').dataset.v;
    state[seg.dataset.filter] = want;
    seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === want)));
  });
  const draw = () => {
    const shots = game.shots.filter((s) => (state.team === 'all' || s.team === state.team) && (state.period === 'all' || s.period === state.period));
    const zones = state.view === 'zones';
    const teams = state.team === 'all' ? ['away', 'home'] : [state.team];
    const goals = zones ? shots.filter((s) => s.kind === 'goal') : [];
    const gap = 2 * ZONE_GOAL_R + 0.4;
    const spread = (pts) => spreadMarks(pts.map(([x, y]) => ({ x, y })), gap, { xMax: 97.5, yMax: 40.5 });
    let spot = spread(goals.map((s) => [s.x, -s.y]));
    const layers = zones ? teams.map((t) => zoneLayer(game, shots.filter((s) => s.team === t), t, c[t], spot.filter((_, i) => goals[i].team === t))) : [];
    // The home plate label always shows in full; goal discs that would sit on it are pushed to its nearest edge, then re-spaced.
    const boxes = layers.map((l) => l.avoid).filter(Boolean);
    if (boxes.length) {
      const r = ZONE_GOAL_R + 0.3;
      spot = spot.map(([x, y]) => {
        for (const [x0, y0, x1, y1] of boxes) {
          if (x > x0 - r && x < x1 + r && y > y0 - r && y < y1 + r) {
            const d = [[x - (x0 - r), -1, 0], [x1 + r - x, 1, 0], [y - (y0 - r), 0, -1], [y1 + r - y, 0, 1]].sort((a, b) => a[0] - b[0])[0];
            return [d[1] ? (d[1] < 0 ? x0 - r : x1 + r) : x, d[2] ? (d[2] < 0 ? y0 - r : y1 + r) : y];
          }
        }
        return [x, y];
      });
      spot = spread(spot);
    }
    morphInner(root.querySelector('#a-zones'), layers.map((l) => l.rects).join(''));
    // Zone view: every goal sits where it was scored (x,y), drawn above the labels; overlapping discs get nudged apart.
    morphInner(root.querySelector('#a-zone-labels'), layers.map((l) => l.labels).join('') + `<g pointer-events="all">${goals.map((s, i) => goalMark(game, s, c[s.team], ZONE_GOAL_R, spot[i])).join('')}</g>`);
    // Shot map view: every attempt, goals drawn last so they sit on top.
    const order = { block: 0, miss: 1, sog: 2, goal: 3 };
    const dots = zones ? [] : shots;
    morphInner(root.querySelector('#a-shots'), dots.sort((a, b) => order[a.kind] - order[b.kind]).map((s) => (s.kind === 'goal' ? goalMark(game, s, c[s.team], 2.9) : shotMark(s, c[s.team], 2.2))).join(''));
    root.querySelector('#a-dot-legend').hidden = zones;
    root.querySelector('#a-zone-key').hidden = !zones;
    const table = root.querySelector('#a-zone-table');
    table.hidden = !zones;
    morphInner(table, zones ? zoneTable(game, shots, c, teams) : '');
  };
  mountGoalTips(root, game, c);
  on(root.querySelector('#a-filters'), 'click', (e) => {
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    const seg = b.closest('[data-filter]');
    seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    state[seg.dataset.filter] = b.dataset.v;
    draw();
  });
  draw();
}

/** Sections in order, numbered 01, 02... skipping any with nothing to show (no three stars until it's final). */
function numbered(list) {
  let n = 0;
  return list.filter(([, , html]) => html).map(([id, title, html, sub]) => `<section class="st-sec" id="st-${id}">${secHeader(++n, id, title, sub)}${html}</section>`).join('');
}

export default {
  id: 'analytics',
  name: 'Game Stats',
  inspiration: 'Three stars, scoring and penalties, team stats, shot map and the skater and goalie box score',
  classes: 'd-story d-broadcast d-analytics d-scorecards',
  render(game) {
    const c = colors(game);
    const started = game.status.state === 'live' || game.status.state === 'final';
    return `<div class="b-wrap st-wrap">
      ${hero(game, c, { strip: false, shots: true })}
      ${started ? `
      ${numbered([
        ['stars', 'Three stars', stars(game)],
        ['scoring', 'Scoring and penalties', scoringTimeline(game, c)],
        ['team', 'Team stats', statBars(game, c, { periods: true })],
        ['shots', 'Shot map', shotMap(game, c), 'Switch between every attempt and the zone map.'],
        ['box', 'Box score', `${lineScore(game, c)}${heatTable(game, c)}${goalieTable(game, c)}`],
      ])}` : '<p class="st-empty">Stats appear once the game starts.</p>'}
    </div>`;
  },
  mount(root, game) {
    if (root.querySelector('#a-shots')) mountShotMap(root, game, colors(game));
  },
};
