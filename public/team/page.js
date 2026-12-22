// Team page: team.html?t=VAN&tab=overview|roster|lines|deficiencies|games. Layout and numbers come from src/teamPage.js (built here in the browser
// from the season file, def file, last-10 lines, standings and schedule the site already saves); nothing new to backfill.
import { getStatic } from '../data.js';
import { loadSeason, currentSeason } from '../player/store.js';
import { recentFile } from '../src/seasonStats.js';
import { buildTeamPages } from '../src/teamPage.js';
import { lineShares, rankOf } from '../src/teamLines.js';
import { installPlayerLinks, playerLink } from '../player/link.js';
import { esc, logo, teamColor, deepen, readable, TEAM_COLORS } from '../game/core.js';
import '../horn.js';
import { openTeamPicker } from '../teamPicker.js';

installPlayerLinks();
const root = document.getElementById('team');
let DATA = null;
let LINES = null; // seasons/<season>-lines.json (src/teamLines.js), null until built

const q = new URLSearchParams(location.search);
const TABS = ['overview', 'roster', 'lines', 'deficiencies', 'games'];
let st = { t: (q.get('t') || '').toUpperCase(), tab: TABS.includes(q.get('tab')) ? q.get('tab') : 'overview', win: q.get('win') === 'l10' ? 'l10' : 'season' };
const T = () => DATA.teams[st.t];
/** A team tricode or name as a link to its team page. */
const tl = (a, text = a) => (DATA.teams[a] ? `<a class="t-tl" href="team.html?t=${esc(a)}">${esc(text)}</a>` : esc(text));
const nm = (p) => playerLink(p.id, p.n);
let ALL = [];
const ord = (n) => { const s = ['th','st','nd','rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
const rkTxt = (r, sfx = 'NHL') => r ? `${r.t ? 'T' : ''}${ord(r.r ?? r)} ${sfx}` : '';
const pct = (v, d = 1) => v == null ? '–' : (v * 100).toFixed(d) + '%';
const sgn = (v, d = 1) => v == null ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(d);
const f1 = (v, d = 1) => v == null ? '–' : v.toFixed(d);
const mean = (a) => { a = a.filter((x) => x != null); return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; };
const rcls = (r) => r == null ? '' : r <= 8 ? 't-good' : r >= 25 ? 't-bad' : '';
const scls = (v) => v == null ? 't-s2' : v >= 7.5 ? 't-s5' : v >= 6.8 ? 't-s4' : v >= 6.0 ? 't-s3' : v >= 5.4 ? 't-s2' : 't-s1';
const dcol = (v) => v == null ? null : v >= 7.5 ? '#22c55e' : v >= 6.8 ? '#86efac' : v >= 6.0 ? '#94a3b8' : v >= 5.0 ? '#64748b' : '#475569';
const ini = (n) => n.split(' ').map((w) => w[0]).slice(0, 2).join('');
const posName = { C: 'C', L: 'LW', R: 'RW', D: 'D' };
const dateTxt = (d) => d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }) : '';
const resTxt = (g) => g.gf > g.ga ? (g.end === 'REG' ? 'W' : g.end === 'OT' ? 'OTW' : 'SOW') : (g.end === 'REG' ? 'L' : g.end === 'OT' ? 'OTL' : 'SOL');
const dots = (arr) => `<span class="t-dots" title="Last 10 team games: bar height = game score; empty = did not play">${arr.map((v) => v == null ? '<i></i>' : `<i><span style="height:${Math.max(15, Math.min(100, (v - 2) / 8 * 100))}%;background:${dcol(v)}"></span></i>`).join('')}</span>`;
const mug = (p) => `<div class="t-av"><img src="https://assets.nhle.com/mugs/nhl/${DATA.season}/${esc(p.team ?? st.t)}/${p.id}.png" alt="" loading="lazy" onerror="this.replaceWith(document.createTextNode('${esc(ini(p.n))}'))"></div>`;
const l10avg = (p) => mean(p.l10);

function hero(t) {
  const conf = t.conf === 'W' ? 'West' : 'East';
  const nx = t.next[0];
  return `<header class="t-hero">
    ${logo(t, 't-logo-img', true)}
    <div style="z-index:1"><h1>${esc(t.name)}</h1><div class="t-sub">${t.divName} Division · ${conf === 'West' ? 'Western' : 'Eastern'} Conference</div></div>
    <div class="t-rec"><b>${t.w}-${t.l}-${t.otl}</b><span>${t.pts} PTS · ${pct(t.pct, 1)} of points · GD ${sgn(t.diff, 0)}</span></div>
    <div class="t-chips">
      <span class="t-chip"><b>${ord(t.divSeq)}</b> ${t.divName}</span>
      <span class="t-chip"><b>${ord(t.confSeq)}</b> ${conf}</span>
      <span class="t-chip"><b>${ord(t.leagueSeq)}</b> NHL</span>
      <span class="t-chip">L10 <b>${t.l10}</b></span>
      <span class="t-chip">Streak <b>${t.strk}</b></span>
      <span class="t-chip">Playoff odds <b>${t.po >= 0.995 ? '>99%' : t.po < 0.005 ? '<1%' : Math.round(t.po * 100) + '%'}</b></span>
      <span class="t-chip">Projected <b>${t.med} pts</b> (${t.p10}-${t.p90})</span>
      ${nx ? `<span class="t-chip t-next">Next: ${dateTxt(nx.date)} ${nx.home ? 'vs' : 'at'} ${tl(nx.opp)} ›</span>` : ''}
    </div></header>`;
}

function tabs() {
  const t = T();
  const pick = `<button type="button" class="t-pick" data-pick aria-haspopup="dialog" aria-label="Choose a team, now ${esc(t.a)}">${logo(t, 't-pk-logo', true)}<b>${esc(t.a)}</b><i aria-hidden="true">&#9662;</i></button>`;
  // The tab buttons scroll sideways on their own; the team picker sits outside that scroller so it never slides off a phone screen.
  return `<nav class="t-tabs"><div class="t-tabsc">${[['overview','Overview'],['roster','Roster'],['lines','Lines'],['deficiencies','Deficiencies'],['games','Games']].map(([k,l]) => `<button data-tab="${k}" aria-pressed="${st.tab === k}">${l}</button>`).join('')}</div>${pick}</nav>`;
}

function openPicker() {
  const keep = anchor();
  openTeamPicker({ teams: Object.values(DATA.teams).map((x) => ({ a: x.a, sub: `${x.w}-${x.l}-${x.otl}`, group: x.conf === 'W' ? 'Western' : 'Eastern' })), current: st.t, onPick: (a) => {
    // Wait for the dialog's close to finish: modal.js puts the scroll back where it was on close, which would undo restore().
    setTimeout(() => { st.t = a; url(); render(); restore(keep); }, 0);
  } });
}

/** Section headings a switch can come back to: each section, and the Forwards/Defense/Goalies groups on the Roster tab. */
const anchors = () => [...root.querySelectorAll('section.t-sec, .t-grp')];
const keyOf = (el) => (el.querySelector(':scope > h2')?.firstChild?.textContent ?? el.firstChild?.textContent ?? '').trim();
/** The section the reader is looking at (the last one whose top has passed under the sticky bars) and where it sits on screen. */
function anchor() {
  const bar = root.querySelector('.t-tabs')?.getBoundingClientRect().bottom ?? 0;
  const list = anchors();
  let i = -1;
  list.forEach((el, k) => { if (el.getBoundingClientRect().top <= bar + 40) i = k; });
  if (i < 0 || window.scrollY < 40) return null; // still at the top of the page: leave it there
  return { key: keyOf(list[i]), i, off: list[i].getBoundingClientRect().top };
}
/** After a team switch, scroll so the same section sits where it was (by heading, else by position). */
function restore(keep) {
  if (!keep) { window.scrollTo({ top: 0 }); return; }
  const list = anchors();
  const el = list.find((x) => keyOf(x) === keep.key) ?? list[Math.min(keep.i, list.length - 1)];
  if (el) window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - keep.off });
}

function lgAvg(path) { return mean(ALL.map(path)); }
function tile(k, v, r, avg, opts = {}) {
  const rr = r?.r ?? r;
  const x = rr ? ((32 - rr) / 31) * 100 : null;
  const hue = !opts.flat; // flat: a rank that is neither good nor bad (how settled the lines are)
  return `<div class="t-tile ${hue && rr && rr <= 8 ? 't-top' : hue && rr && rr >= 25 ? 't-low' : ''}${opts.flat ? ' t-flat' : ''}" title="${opts.tip || ''}"><div class="t-k">${k}${opts.ctx ? '<em>CONTEXT</em>' : ''}</div><div class="t-v">${v}</div><div class="t-r ${hue ? rcls(rr) : ''}">${r ? rkTxt(r) : ''}</div><div class="t-avg">${avg}</div>${x != null ? `<div class="t-rk"><i style="left:calc(${x}% - 2px)"></i></div>` : ''}</div>`;
}

/** " · 1 goal per 4:22 on the PP" from seconds per goal (actual PP time, offsetting penalties excluded). */
function perGoal(sec, what) {
  if (!sec) return '';
  const s = Math.round(sec);
  return ` · 1 goal per ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} ${what}`;
}

function scorecardTiles(t) {
  const M = t.metrics;
  const ppAvg = M.pp.lg, pkAvg = M.pk.lg;
  const net = M.disc.drawn - M.disc.taken;
  const netR = { r: 1 + ALL.filter((x) => (x.metrics.disc.drawn - x.metrics.disc.taken) > net + 1e-9).length };
  return `<div class="t-tiles">
    ${tile('Momentum share', pct(M.share.v), M.share, `NHL AVG 50.0% · goals left out`, { tip: 'Share of the momentum both teams built, goals left out (MOM%).' })}
    ${tile('Shot attempts 5v5', pct(M.sat.v), M.sat, `SAT% 5v5 (as on NHL.com) · NHL AVG 50.0%`)}
    ${tile('Goals for / game', f1(M.gf.v, 2), M.gf, `NHL AVG ${f1(lgAvg((x) => x.metrics.gf.v), 2)}`)}
    ${tile('Goals against / game', f1(M.ga.v, 2), M.ga, `NHL AVG ${f1(lgAvg((x) => x.metrics.ga.v), 2)}`)}
    ${tile('Finishing', sgn(M.fin.v, 2), M.fin.r, `goals/game vs avg shooters · S% ${pct(M.fin.sh)}`)}
    ${tile('Goaltending', sgn(M.goal.v, 2), M.goal.r, 'goals/game vs an average goalie')}
    ${tile('Power play', pct(M.pp.v), M.pp.r, `NHL AVG ${pct(ppAvg)} · ${M.pp.n} chances${perGoal(M.pp.spg, 'on the PP')}`)}
    ${tile('Penalty kill', pct(M.pk.v), M.pk.r, `NHL AVG ${pct(pkAvg)} · ${M.pk.n} times short${perGoal(M.pk.spg, 'shorthanded')}`)}
    ${tile('Penalties', sgn(net, 2), netR, `drawn minus taken / game · ${f1(M.disc.taken)} taken`)}
    ${M.oz ? tile('O-zone time', pct(M.oz.v), M.oz.r, `5v5 · NHL EDGE · NHL AVG 41%`, { ctx: true, tip: 'NHL EDGE puck tracking, season total. Shown for comparison, not part of momentum or the pick.' }) : ''}
  </div>`;
}

function read(t) {
  const won = t.log.filter((g) => g.share > 0.5), lost = t.log.filter((g) => g.share <= 0.5);
  const rec = (gs) => { const w = gs.filter((g) => g.gf > g.ga).length, o = gs.filter((g) => g.gf < g.ga && g.end !== 'REG').length; return `${w}-${gs.length - w - o}-${o}`; };
  const lab = { play: 'Driving play', finishing: 'Finishing', goaltending: 'Goaltending' };
  const l10 = t.log.slice(-10);
  return `<div class="t-read"><div class="t-card"><p>${t.hl}</p>
    <div class="t-tagrow">${t.strengths.map((k) => `<span class="t-tag t-g">Strength: ${lab[k] ?? k}</span>`).join('')}${t.trouble.map((k) => `<span class="t-tag t-r">Trouble spot: ${lab[k] ?? k}</span>`).join('')}${t.metrics.pk.r >= 25 ? '<span class="t-tag t-r">Trouble spot: Penalty kill</span>' : ''}${t.metrics.pp.r <= 8 ? '<span class="t-tag t-g">Strength: Power play</span>' : ''}</div>
    <p class="t-foot" style="margin:10px 0 0">Strength of schedule so far: ${ord(t.sosRank)} hardest. ${t.left} games left, ${t.b2bLeft} back-to-backs.</p></div>
    <div class="t-split">
      <div><div class="t-k">When they win the play</div><div class="t-v t-good">${rec(won)}</div><div class="t-s">${won.length} games with MOM% over 50</div></div>
      <div><div class="t-k">When they lose it</div><div class="t-v ${lost.length ? 't-bad' : ''}">${rec(lost)}</div><div class="t-s">${lost.length} games</div></div>
      <div><div class="t-k">Last 10 MOM%</div><div class="t-v">${pct(mean(l10.map((g) => g.share)))}</div><div class="t-s">season ${pct(t.metrics.share.v)}</div></div>
      <div><div class="t-k">Home / road</div><div class="t-v" style="font-size:22px">${t.home} · ${t.road}</div><div class="t-s">W-L-OTL</div></div>
    </div></div>`;
}

function chart(t) {
  const g = t.log, n = g.length, PH = innerWidth < 700, W = PH ? 400 : 1000, H = PH ? 230 : 220, pad = PH ? 24 : 26, bw = (W - pad * 2) / Math.max(n, 1);
  const y = (s) => H / 2 - (s - 0.5) * (H - 40) / 0.5 * 1.4;
  const roll = g.map((_, i) => mean(g.slice(Math.max(0, i - 4), i + 1).map((x) => x.share)));
  const bars = g.map((x, i) => { const won = x.gf > x.ga; const y0 = y(0.5), y1 = y(x.share); const top = Math.min(y0, y1), h = Math.max(1.5, Math.abs(y1 - y0));
    return `<rect x="${pad + i * bw + bw * 0.15}" y="${top}" width="${bw * 0.7}" height="${h}" rx="2" fill="${won ? '#22c55e' : '#ef4444'}" opacity="${won ? .85 : .55}"><title>${dateTxt(x.date)} ${x.home ? 'vs' : 'at'} ${x.opp}: ${resTxt(x)} ${x.gf}-${x.ga}, MOM% ${pct(x.share)}</title></rect>`; }).join('');
  const line = roll.map((v, i) => `${i ? 'L' : 'M'}${pad + i * bw + bw / 2},${y(v)}`).join(' ');
  const labs = g.map((x, i) => (i % Math.ceil(n / (PH ? 6 : 10)) === 0 ? `<text x="${pad + i * bw + bw / 2}" y="${H - 4}" fill="#64748b" font-size="${PH ? 11 : 13}" text-anchor="middle">${x.opp}</text>` : '')).join('');
  return `<div class="t-card t-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Momentum share game by game">
    <line x1="${pad}" x2="${W - pad}" y1="${y(.5)}" y2="${y(.5)}" stroke="#475569" stroke-dasharray="4 4"/>
    <text x="${W - pad}" y="${y(.5) - 6}" fill="#64748b" font-size="12" text-anchor="end">50%</text>
    <text x="${pad}" y="${y(.65) }" fill="#64748b" font-size="12">65%</text><text x="${pad}" y="${y(.35)}" fill="#64748b" font-size="12">35%</text>
    ${bars}<path d="${line}" fill="none" stroke="${teamColor(t.a)}" stroke-width="3" stroke-linejoin="round"/>${labs}</svg>
    <div class="t-legend"><span><i style="background:#22c55e"></i>Win</span><span><i style="background:#ef4444;opacity:.6"></i>Loss (incl. OTL/SOL)</span><span><i style="background:${teamColor(t.a)}"></i>5-game average</span><span>Bar = how far above or below 50% of the momentum they were (goals left out)</span></div></div>`;
}

function topPeople(t) {
  const sk = t.skaters.filter((p) => p.rating != null).slice(0, 3);
  const g = t.goalies.filter((p) => p.rating != null || p.gs >= 3)[0];
  const card = (p, sub, line, sc, rk) => `<div class="t-pc">${mug(p)}<div class="t-nm">${nm(p)}</div><div class="t-sc"><b>${sc}</b><span>${rk}</span></div><div class="t-ps">${sub}</div><div class="t-ln">${line}</div></div>`;
  return `<div class="t-people">${sk.map((p) => card(p, `${posName[p.p]} · ${p.gp} GP · ${p.g}G ${p.a}A`, `MOM/GP ${sgn(p.mom)} · ${rkTxt(p.momR)}${p.def != null ? ` · Defending ${sgn(p.def)}` : ''}`, f1(p.rating), rkTxt(p.ratingR))).join('')}
    ${g ? card(g, `G · ${g.gs} starts · ${pct(g.sv, 1).replace('0.', '.')} SV`, `GSAx ${sgn(g.gsax)} · ${g.gsaxR ? rkTxt(g.gsaxR) : ''} · QS% ${pct(g.qsPct, 0)}`, f1(g.rating), g.ratingR ? rkTxt(g.ratingR) : '') : ''}</div>
    <p class="t-foot">Scorecard = average game score (0-10, 6.0 is an average night). Skater ranks are among forwards or defensemen, goalies among goalies with 5+ starts.</p>`;
}

/** Slice colors for the top 3: team primary, secondary (black or same-family secondaries fall back to silver), then a dimmed primary. */
function distColors(a) {
  const [c0, c1 = '#94a3b8'] = TEAM_COLORS[a] ?? ['#64748b', '#94a3b8'];
  const one = readable(c0);
  const hex = (c) => c.replace('#', '').match(/../g).map((h) => parseInt(h, 16));
  const near = (x, y) => { const [p, q] = [hex(x), hex(y)]; return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 90; };
  let two = /^#(1[01]1[01]1[01]|000000)$/i.test(c1) ? '#cbd5e1' : readable(c1);
  if (near(one, two)) two = '#cbd5e1';
  return [one, two, `color-mix(in srgb, ${one} 50%, #111827)`, `color-mix(in srgb, ${two} 50%, #111827)`, `color-mix(in srgb, ${one} 30%, #475569)`];
}

function scoringDist(t) {
  const d = t.dist;
  if (!d?.top?.length || !d.total) return '';
  const N = d.top.length;
  const col = [...distColors(t.a).slice(0, N), '#334155'];
  const others = { n: 'Everyone else', pts: d.total - d.topPts, share: 1 - d.share, others: d.scorers - d.top.length };
  const slices = [...d.top, others];
  const R = 70, C = 2 * Math.PI * R, GAP = 2;
  let at = 0;
  const arcs = slices.map((x, i) => {
    const len = Math.max(0, x.share * C - GAP);
    const arc = `<circle r="${R}" cx="90" cy="90" fill="none" stroke="${col[i]}" stroke-width="32" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-at}" transform="rotate(-90 90 90)"><title>${esc(x.n)}: ${x.pts} PTS (${pct(x.share)})</title></circle>`;
    at += x.share * C;
    return arc;
  }).join('');
  const shares = ALL.map((x) => x.dist?.share3).filter((v) => v != null).sort((p, q) => p - q);
  const lo = shares[0], hi = shares.at(-1), x = (v) => hi > lo ? ((v - lo) / (hi - lo)) * 100 : 50;
  const row = (p, i) => `<li><i style="background:${col[i]}"></i><span class="t-dn">${p.others != null ? `Everyone else <small>${p.others} players</small>` : `${nm(p)} <small>${posName[p.p]} · ${p.g}G ${p.a}A</small>`}</span><b>${p.pts}<small> PTS</small></b><span class="t-dp">${pct(p.share)}</span></li>`;
  const r = d.rank;
  const note = r?.r <= 8 ? 'Leans on its top 3 more than most teams.' : r?.r >= 25 ? 'Scoring is spread out more than most teams.' : 'Close to a typical NHL team.';
  return `<div class="t-card t-dist">
    <div class="t-donut"><svg viewBox="0 0 180 180" role="img" aria-label="Top ${N} scorers have ${pct(d.share)} of team points">${arcs}</svg><div class="t-dc"><b>${d.total}</b><span>team points</span></div></div>
    <ul class="t-dl">${slices.map(row).join('')}</ul>
    <div class="t-dcall"><div class="t-k">Top ${N} total</div><div class="t-dbig">${pct(d.share)}</div><div class="t-ds">of team points (${d.topPts} of ${d.total})</div>
      <div class="t-dr">${N > 3 ? `${N === 4 ? '4th is within a point of 3rd, so he counts here.' : '4th and 5th are within a point of 3rd, so they count here.'} Top 3 alone: <b>${pct(d.share3)}</b>, ` : ''}<b>${rkTxt(r)}</b> in top 3 share. ${note}</div>
      <div class="t-dstrip" title="Top 3 share of team points for all 32 teams; this team is highlighted">${shares.map((v) => `<i style="left:${x(v)}%"></i>`).join('')}<em style="left:${x(d.share3)}%;background:${col[0]}"></em></div>
      <div class="t-dax"><span>${pct(lo, 0)} spread out</span><span>top-heavy ${pct(hi, 0)}</span></div></div>
  </div>
  <p class="t-foot">Regular season through ${DATA.asOf ? dateTxt(DATA.asOf) : 'today'} (${t.gp} games). Points = goals + assists by skaters for this team; a traded player's points stay with the team he scored them for.</p>`;
}

function hotCold(t) {
  const ps = [...t.skaters, ...t.goalies].filter((p) => p.rating != null && p.l10.filter((x) => x != null).length >= 4).map((p) => ({ p, d: l10avg(p) - p.rating, a: l10avg(p) }));
  const up = ps.filter((x) => x.d > 0.25).sort((a, b) => b.d - a.d).slice(0, 4), dn = ps.filter((x) => x.d < -0.25).sort((a, b) => a.d - b.d).slice(0, 4);
  const li = (x) => `<li><span><b>${nm(x.p)}</b> <span class="t-muted" style="font-size:12px">${posName[x.p.p] ?? 'G'} · last 10 ${f1(x.a)} vs season ${f1(x.p.rating)}</span></span>${dots(x.p.l10)}<span class="t-d ${x.d > 0 ? 't-good' : 't-muted'}">${sgn(x.d)}</span></li>`;
  return `<div class="t-hc"><div class="t-card"><h2 style="font-size:15px;margin-bottom:4px;color:#86efac">Above their season average</h2><ul>${up.map(li).join('') || '<li class="t-muted">Nobody well above</li>'}</ul></div>
    <div class="t-card"><h2 style="font-size:15px;margin-bottom:4px;color:#cbd5e1">Below their season average</h2><ul>${dn.map(li).join('') || '<li class="t-muted">Nobody well below</li>'}</ul></div></div>`;
}

function next5(t) {
  if (!t.next?.length) return `<p class="t-msg">${t.log.length ? 'No games left on the schedule this season.' : 'The schedule is not available right now.'}</p>`;
  return `<div class="t-next5">${t.next.map((g) => { const o = DATA.teams[g.opp]; return `<div class="t-ng"><div class="t-dt">${dateTxt(g.date)}</div><div class="t-op">${g.home ? 'vs' : '@'} ${tl(g.opp)}</div><div class="t-rr">${o.w}-${o.l}-${o.otl} · MOM% ${rkTxt(o.metrics.share)}</div></div>`; }).join('')}</div>`;
}

function overview(t) {
  return `<section class="t-sec"><h2>The read <small>where ${t.common} win and lose games</small></h2>${read(t)}</section>
  <section class="t-sec"><h2>Team scorecard <small>rank among 32 teams; green top 8, red bottom 8</small><a href="stats.html?view=compare">Compare teams ›</a></h2>${scorecardTiles(t)}</section>
  <section class="t-sec"><h2>Momentum, game by game <small>${t.log.length} games</small></h2>${chart(t)}</section>
  <section class="t-sec"><h2>Who's carrying them <small>best scorecards this season</small><a href="#" data-go="roster">Full roster ›</a></h2>${topPeople(t)}</section>
  ${t.dist ? `<section class="t-sec"><h2>Scoring distribution <small>how much of the team's points come from its top scorers (4 or 5 when they are within a point of 3rd)</small></h2>${scoringDist(t)}</section>` : ''}
  <section class="t-sec"><h2>Form, last 10 games <small>each player against their own season average</small></h2>${hotCold(t)}</section>
  <section class="t-sec"><h2>Coming up</h2>${next5(t)}</section>`;
}

const FLAG = { fin: ['t-f-fin', 'Finishing'], mom: ['t-f-mom', 'Driving play'], mn: ['t-f-mn', 'Giving it away'], disc: ['t-f-disc', 'Penalties'], vol: ['t-f-vol', 'Shot volume'] };
function flags(p) { return (p.tags?.k ?? []).filter((k) => FLAG[k]).map((k) => `<span class="t-flag ${FLAG[k][0]}">${FLAG[k][1]}</span>`).join(''); }

function skaterRows(list, win) {
  const sc = (p) => win === 'l10' ? l10avg(p) : p.rating;
  const sorted = [...list].sort((a, b) => (sc(b) ?? -1) - (sc(a) ?? -1) || b.gp - a.gp);
  const thin = (p) => sc(p) == null;
  const table = `<div class="t-tbl"><table class="t-ro"><thead><tr><th class="t-l">Player</th><th>GP</th><th>G</th><th>A</th><th>P</th><th class="t-l" title="Average game score, 0-10; 6.0 is an average night">Scorecard</th><th class="t-l">Last 10</th><th title="Momentum built per game">MOM/GP</th><th title="Shot attempts per game">SAT/GP</th><th title="Goals + 0.75 x assists against an average player at his position">Scoring vs avg</th><th title="Goals per 82 prevented at 5v5 vs teammates (beyond puck control)">Defending</th><th title="Share of games rated above average for his position">Big nights</th><th class="t-l">Flags</th></tr></thead><tbody>
    ${sorted.map((p) => `<tr class="${thin(p) ? 't-thin' : ''}"><td class="t-l"><span class="t-pn">${nm(p)}</span><span class="t-pp">${posName[p.p]}</span></td><td>${p.gp}</td><td>${p.g}</td><td>${p.a}</td><td><b>${p.g + p.a}</b></td>
      <td class="t-l">${sc(p) != null ? `<span class="t-score ${scls(sc(p))}">${f1(sc(p))}</span>${win === 'season' && p.ratingR ? `<span class="t-rr2">${rkTxt(p.ratingR)}</span>` : ''}` : '<span class="t-muted">not enough games</span>'}</td>
      <td class="t-l">${dots(p.l10)}</td><td class="${p.mom > 0 ? '' : ''}">${p.mom != null ? `${sgn(p.mom)}` : '–'}</td><td>${f1(p.sat)}</td><td class="${p.scoring > 0 ? 't-good' : p.scoring < 0 ? 't-bad' : ''}">${p.scoring != null ? sgn(p.scoring) : '–'}</td>
      <td class="${p.def > 0.5 ? 't-good' : p.def < -0.5 ? 't-bad' : ''}">${sgn(p.def)}</td><td>${pct(p.big, 0)}</td><td class="t-l">${flags(p)}</td></tr>`).join('')}</tbody></table></div>`;
  const cards = `<div class="t-pl">${sorted.map((p) => `<div class="t-pr ${thin(p) ? 't-thin' : ''}"><div><div class="t-nm">${nm(p)}</div><div class="t-ps">${posName[p.p]} · ${p.gp} GP · ${p.g}G ${p.a}A ${p.g + p.a}P</div></div>
      <div class="t-rt">${sc(p) != null ? `<span class="t-score ${scls(sc(p))}">${f1(sc(p))}</span><div>${win === 'season' && p.ratingR ? rkTxt(p.ratingR) : win === 'l10' ? 'last 10' : ''}</div>` : '<div>not enough games</div>'}</div>
      <div>${dots(p.l10)} ${flags(p)}</div>
      <div class="t-ms"><div><b>${sgn(p.mom)}</b>MOM/GP</div><div><b class="${p.scoring > 0 ? 't-good' : p.scoring < 0 ? 't-bad' : ''}">${p.scoring != null ? sgn(p.scoring) : '–'}</b>Scoring vs avg</div><div><b class="${p.def > 0.5 ? 't-good' : p.def < -0.5 ? 't-bad' : ''}">${sgn(p.def)}</b>Defending</div></div></div>`).join('')}</div>`;
  return table + cards;
}

function goalieRows(list, win) {
  const sc = (p) => win === 'l10' ? l10avg(p) : p.rating;
  const table = `<div class="t-tbl"><table class="t-ro"><thead><tr><th class="t-l">Goalie</th><th>GP</th><th>GS</th><th class="t-l">Scorecard</th><th class="t-l">Last 10</th><th title="Goals saved above expected">GSAx</th><th>SV%</th><th>SV% vs exp</th><th title="Quality starts">QS%</th><th title="Team points % in his starts">Team pts% in starts</th></tr></thead><tbody>
    ${list.map((p) => `<tr class="${sc(p) == null ? 't-thin' : ''}"><td class="t-l"><span class="t-pn">${nm(p)}</span><span class="t-pp">G</span></td><td>${p.gp}</td><td>${p.gs}</td><td class="t-l">${sc(p) != null ? `<span class="t-score ${scls(sc(p))}">${f1(sc(p))}</span>${win === 'season' && p.ratingR ? `<span class="t-rr2">${rkTxt(p.ratingR)}</span>` : ''}` : '<span class="t-muted">not enough starts</span>'}</td><td class="t-l">${dots(p.l10)}</td>
      <td class="${p.gsax > 0 ? 't-good' : p.gsax < 0 ? 't-bad' : ''}">${sgn(p.gsax)}${p.gsaxR ? `<span class="t-rr2">${rkTxt(p.gsaxR)}</span>` : ''}</td><td>${p.sv != null ? p.sv.toFixed(3).replace(/^0/, '') : '–'}</td><td>${p.svx != null ? sgn(p.svx * 100) + '%' : '–'}</td><td>${pct(p.qsPct, 0)}</td><td>${pct(p.withPct, 0)}</td></tr>`).join('')}</tbody></table></div>`;
  const cards = `<div class="t-pl">${list.map((p) => `<div class="t-pr ${sc(p) == null ? 't-thin' : ''}"><div><div class="t-nm">${nm(p)}</div><div class="t-ps">G · ${p.gs} starts · ${p.sv != null ? p.sv.toFixed(3).replace(/^0/, '') : '–'} SV%</div></div>
      <div class="t-rt">${sc(p) != null ? `<span class="t-score ${scls(sc(p))}">${f1(sc(p))}</span><div>${win === 'season' && p.ratingR ? rkTxt(p.ratingR) : ''}</div>` : '<div>not enough starts</div>'}</div><div>${dots(p.l10)}</div>
      <div class="t-ms"><div><b class="${p.gsax > 0 ? 't-good' : p.gsax < 0 ? 't-bad' : ''}">${sgn(p.gsax)}</b>GSAx</div><div><b>${pct(p.qsPct, 0)}</b>QS%</div><div><b>${pct(p.withPct, 0)}</b>Team pts% in starts</div></div></div>`).join('')}</div>`;
  return table + cards;
}

function roster(t) {
  const F = t.skaters.filter((p) => p.grp === 'F'), D = t.skaters.filter((p) => p.grp === 'D');
  return `<section class="t-sec"><div class="t-controls"><div class="t-seg">${[['season','Season'],['l10','Last 10']].map(([k,l]) => `<button data-win="${k}" aria-pressed="${st.win === k}">${l}</button>`).join('')}</div><span class="t-note">Sorted by scorecard. Tap a name for the player card. Grey rows have too few games to rate.</span></div>
    <div class="t-grp">Forwards <small>${F.length} players · ranks among NHL forwards</small></div>${skaterRows(F, st.win)}
    <div class="t-grp">Defense <small>${D.length} players · ranks among NHL defensemen</small></div>${skaterRows(D, st.win)}
    <div class="t-grp">Goalies <small>ranks among goalies with 5+ starts</small></div>${goalieRows(t.goalies, st.win)}
    <p class="t-foot">Last 10 bars: one per team game, height = that night's game score, empty = did not play. Flags come from Team deficiencies. Big nights = share of games above average for his position.</p></section>`;
}

function deficienciesTab(t) {
  const M = t.metrics;
  const area = (k, label, v, r) => tile(label, sgn(v, 2), r, 'goals / game vs an average team');
  const holders = t.skaters.filter((p) => p.tags && p.tags.cost < 0).sort((a, b) => a.tags.cost - b.tags.cost).slice(0, 6);
  const gl = t.goalies.filter((g) => g.gsax != null && g.gs >= 3).sort((a, b) => a.gsax - b.gsax);
  return `<section class="t-sec"><h2>Where the team loses ground <small>goals per game against an average team</small><a href="stats.html?view=teams&tteam=${esc(t.a)}">Full Team deficiencies ›</a></h2>
    <div class="t-dfx">${area('play', 'Driving play', M.play.v, M.play.r)}${area('fin', 'Finishing', M.fin.v, M.fin.r)}${area('goal', 'Goaltending', M.goal.v, M.goal.r)}</div></section>
    <section class="t-sec"><h2>Holding them back <small>goals below average so far (momentum plus scoring); tags show what is wrong</small></h2>
    <div class="t-card"><ul class="t-lst">${[...gl.filter((g) => g.gsax < -1.5).map((g) => `<li><span><b>${nm(g)}</b> <span class="t-muted">G · ${g.gs} starts</span><br><span class="t-flag t-f-mn" style="margin:0">Goaltending</span></span><span class="t-cost">${sgn(g.gsax)} goals</span></li>`), ...holders.map((p) => `<li><span><b>${nm(p)}</b> <span class="t-muted">${posName[p.p]} · ${p.gp} GP</span><br>${flags(p).replace('margin-left:3px', '')}</span><span class="t-cost">${sgn(p.tags.cost)} goals</span></li>`)].join('')}</ul></div>
    <p class="t-foot">The full view has special teams, the goalie home-plate split, the on-ice list and every reason in words.</p></section>`;
}

// ── Lines tab: most-used 5v5 forward trios and defense pairs (seasons/<season>-lines.json from src/teamLines.js) ──
const LINE_ORDER = { L: 0, C: 1, R: 2, D: 3 };
function linesTab(t) {
  const L = LINES, T = L?.teams?.[t.a];
  if (!T?.sec) return `<p class="t-msg">Lines need this season's 5v5 shift data, which has not been built yet.</p>`;
  const people = Object.fromEntries(t.skaters.map((p) => [p.id, [p.n, p.p]]));
  const who = (ids) => ids.map((id) => ({ id, n: L.names[id]?.[0] ?? people[id]?.[0] ?? String(id), p: L.names[id]?.[1] ?? people[id]?.[1] }))
    .sort((a, b) => (LINE_ORDER[a.p] ?? 1) - (LINE_ORDER[b.p] ?? 1));
  const satOf = (x) => (x.cf + x.ca ? x.cf / (x.cf + x.ca) : null);
  const teamSat = satOf(T);
  const all = Object.values(L.teams).filter((x) => x.sec);
  const sh = lineShares(T), shAll = all.map(lineShares), avg = (k) => mean(shAll.map((x) => x[k]));
  const top4 = shAll.map((x) => x.top4).sort((a, b) => a - b);
  const r4 = rankOf(sh.top4, top4);
  const read = r4.r <= 8 ? 'Set lines: the coach keeps his trios together more than most teams.' : r4.r >= 25 ? 'Lots of churn: few trios stay together for long.' : 'About as settled as a typical NHL team.';
  const lo = top4[0], hi = top4.at(-1), xx = (v) => (hi > lo ? ((v - lo) / (hi - lo)) * 100 : 50);
  const head = `<div class="t-tiles t-ln-tiles">
      ${tile("Top line's share", pct(sh.top), rankOf(sh.top, shAll.map((x) => x.top)), `of team 5v5 time · NHL AVG ${pct(avg('top'))}`, { flat: true })}
      ${tile('Top 4 trios', pct(sh.top4), r4, `together · NHL AVG ${pct(avg('top4'))}`, { flat: true })}
      ${tile('Top D pair', pct(sh.pair), rankOf(sh.pair, shAll.map((x) => x.pair)), `of team 5v5 time · NHL AVG ${pct(avg('pair'))}`, { flat: true })}
      ${tile('5v5 shot attempts', pct(teamSat), rankOf(teamSat, all.map(satOf)), `SAT% · NHL AVG 50.0% · 5v5 goals ${T.gf}-${T.ga}`)}
    </div>
    <div class="t-card t-ln-read"><div>${read}</div>
      <div class="t-dstrip" title="Share of 5v5 time played by each team's 4 most-used forward trios; this team is highlighted">${top4.map((v) => `<i style="left:${xx(v)}%"></i>`).join('')}<em style="left:${xx(sh.top4)}%;background:var(--team)"></em></div>
      <div class="t-dax"><span>${pct(lo, 0)} lots of churn</span><span>set lines ${pct(hi, 0)}</span></div></div>`;
  const games = T.last;
  const maxShare = Math.max(...[...T.trios, ...T.pairs].map((x) => x.sec)) / T.sec;
  const strip = (x) => { const k = x.ids.join('-'); return `<span class="t-ln-strip" title="Last ${games.length} games, oldest left">${games.map((g) => { const m = (g.u[k] ?? 0) / 60; return `<i class="${m >= 6 ? 't-ln-on' : m >= 2 ? 't-ln-mid' : m > 0 ? 't-ln-lo' : ''}" title="${dateTxt(g.date)} ${g.home ? 'vs' : '@'} ${esc(g.opp)} ${g.gf}-${g.ga}: ${m ? `${m.toFixed(1)} min together` : 'not together'}"></i>`; }).join('')}</span>`; };
  const vs = (x) => { const d = satOf(x) - teamSat; return { d, c: d > 0.02 ? 't-good' : d < -0.02 ? 't-bad' : '' }; };
  const gd = (x) => `<b class="${x.gf > x.ga ? 't-good' : x.gf < x.ga ? 't-bad' : ''}">${x.gf}-${x.ga}</b>`;
  const names = (x) => who(x.ids).map((p) => nm(p)).join(' · ');
  const bar = (x) => `<span class="t-ln-bar"><i style="width:${(x.sec / T.sec / maxShare) * 100}%"></i></span>`;
  const block = (list, label) => list.length ? `<div class="t-tbl"><table class="t-ro t-ln"><thead><tr><th class="t-l">${label}</th><th>5v5 MIN</th><th class="t-l">Share of team 5v5</th><th>GP</th><th title="Share of 5v5 shot attempts while they were on the ice">SAT%</th><th title="Their SAT% minus the team's 5v5 SAT%">vs team</th><th title="5v5 goals for and against while they were on the ice">5v5 GF-GA</th><th class="t-l" title="Bright = 6+ minutes together, dim = 2-6, faint = under 2, empty = not together">Last ${games.length} games</th></tr></thead><tbody>
      ${list.map((x) => { const v = vs(x); return `<tr><td class="t-l">${names(x)}</td><td><b>${Math.round(x.sec / 60)}</b></td><td class="t-l">${bar(x)}${pct(x.sec / T.sec)}</td><td>${x.gp}</td><td>${pct(satOf(x))}</td><td class="${v.c}">${sgn(v.d * 100)}</td><td>${gd(x)}</td><td class="t-l">${strip(x)}</td></tr>`; }).join('')}</tbody></table></div>
    <div class="t-pl">${list.map((x) => { const v = vs(x); return `<div class="t-ln-row"><div class="t-ln-nm">${names(x)}</div><div class="t-ln-s">${Math.round(x.sec / 60)} MIN · ${pct(x.sec / T.sec)} of team · ${x.gp} GP · SAT% ${pct(satOf(x))} <span class="${v.c}">(${sgn(v.d * 100)})</span> · ${gd(x)}</div>${strip(x)}</div>`; }).join('')}</div>`
    : `<p class="t-msg">No ${label === 'Trio' ? 'trio' : 'pair'} has 60 minutes together yet.</p>`;
  return `<section class="t-sec"><h2>How set are the lines <small>share of 5v5 time, rank among 32 teams</small></h2>${head}</section>
    <section class="t-sec"><h2>Forward lines <small>most-used trios at 5v5</small></h2>${block(T.trios.slice(0, 6), 'Trio')}</section>
    <section class="t-sec"><h2>Defense pairs <small>most-used pairs at 5v5</small></h2>${block(T.pairs.slice(0, 4), 'Pair')}</section>
    <p class="t-foot">5v5 in regulation, from the shift charts. A trio is the three forwards of a five with two defensemen; trios and pairs need 60 minutes together to show. SAT% = share of shot attempts while they were on the ice. Last ${games.length} games: each square is a game, oldest left; bright = 6+ minutes together, dim = 2-6, faint = under 2, empty = split up or someone out. Regular season through ${DATA.asOf ? dateTxt(DATA.asOf) : 'today'} (${L.games} NHL games).</p>`;
}

function games(t) {
  const rows = [...t.log].reverse();
  const share = (s) => { const l = s >= .5 ? 50 : s * 100, w = Math.abs(s - .5) * 100; return `<span class="t-bar50"><i style="left:${s >= .5 ? 50 : 50 - w}%;width:${w}%;background:${s >= .5 ? '#22c55e' : '#ef4444'}"></i></span>`; };
  return `<section class="t-sec"><h2>Coming up</h2>${next5(t)}</section>
    <section class="t-sec"><h2>Game log <small>tap a game for its box score</small></h2>
    <table class="t-ro t-gl"><thead><tr><th class="t-l">Date</th><th class="t-l">Opp</th><th class="t-l">Result</th><th class="t-l">MOM%</th><th>SAT%</th></tr></thead><tbody>
    ${rows.map((g) => { const r = resTxt(g); return `<tr><td class="t-l">${dateTxt(g.date)}</td><td class="t-l">${g.home ? 'vs' : '@'} ${tl(g.opp)}</td><td class="t-l t-res ${r.includes('W') ? 't-good' : r === 'L' ? 't-bad' : 't-muted'}"><a href="game.html?id=${g.id}">${r} ${g.gf}-${g.ga}</a></td><td class="t-l">${pct(g.share, 0)}${share(g.share)}</td><td>${pct(g.sat, 0)}</td></tr>`; }).join('')}</tbody></table></section>`;
}

/** team.html without ?t=: all 32 teams, A to Z by conference. */
function index() {
  const byName = (a, b) => a.name.localeCompare(b.name);
  const all = Object.values(DATA.teams);
  document.title = 'Teams · NHL Scores';
  root.style.setProperty('--team', '#e11d48');
  const sgn = (n) => (n > 0 ? `+${n}` : `${n}`);
  const stat = (k, v, cls = '', x = '') => `<span class="${x}"><i>${k}</i><b class="${cls}">${esc(v ?? '–')}</b></span>`;
  const tile = (t) => `<a class="t-ic" href="team.html?t=${esc(t.a)}" style="--team:${teamColor(t.a)}">${logo(t, 't-ic-logo', true)}<span><b><span class="t-ic-n">${esc(t.name)}</span><span class="t-ic-ab">${esc(t.a)}</span></b><small>${t.w}-${t.l}-${t.otl} · ${t.pts} pts<span class="t-ic-x"> · ${ord(t.confSeq)} in conf</span></small><span class="t-ic-st">${stat('Streak', t.strk, /^W/.test(t.strk || '') ? 't-good' : /^[LO]/.test(t.strk || '') ? 't-bad' : '')}${stat('L10', t.l10)}${stat('Diff', t.diff == null ? null : sgn(t.diff), t.diff > 0 ? 't-good' : t.diff < 0 ? 't-bad' : '', 't-ic-x')}${stat('MOM%', t.metrics.share.r ? ordinal(t.metrics.share.r) : null, '', 't-ic-x')}</span></span></a>`;
  root.innerHTML = `<h2 class="t-ih">Teams <small>A to Z by conference, tap one for its page</small></h2><div class="t-conf">${[['E', 'Eastern'], ['W', 'Western']].map(([c, n]) => `<div><h3 class="t-ch">${n} Conference</h3><div class="t-index">${all.filter((t) => t.conf === c).sort(byName).map(tile).join('')}</div></div>`).join('')}</div>`;
}
const ordinal = (n) => ord(n);

function render() {
  if (!st.t) return index();
  const t = T();
  root.style.setProperty('--team', teamColor(t.a));
  root.style.setProperty('--deep', deepen((TEAM_COLORS[t.a] ?? ['#334155'])[0], 3));
  root.style.setProperty('--raw2', (TEAM_COLORS[t.a] ?? ['#334155', '#64748b'])[1]);
  document.title = `${t.name} · NHL Scores`;
  const body = { overview, roster, lines: linesTab, deficiencies: deficienciesTab, games }[st.tab](t);
  root.innerHTML = hero(t) + tabs() + body;
}
function url() {
  const p = new URLSearchParams({ t: st.t });
  if (st.tab !== 'overview') p.set('tab', st.tab);
  if (st.win === 'l10') p.set('win', 'l10');
  history.replaceState(null, '', `?${p}`);
}
document.addEventListener('click', (e) => {
  const pk = e.target.closest('[data-pick]');
  if (pk) { e.preventDefault(); openPicker(); return; }
  const b = e.target.closest('[data-tab],[data-win],[data-go]');
  if (!b) return;
  e.preventDefault();
  if (b.dataset.tab) st.tab = b.dataset.tab;
  if (b.dataset.win) st.win = b.dataset.win;
  if (b.dataset.go) st.tab = b.dataset.go;
  url(); render();
  if (b.dataset.go || b.dataset.tab) window.scrollTo({ top: 0 });
});

async function load() {
  const season = currentSeason();
  const [total, def, recent, standings, sched, edge, lines] = await Promise.all([loadSeason(season), getStatic(`seasons/${season}-def.json`).catch(() => null), getStatic(`seasons/${recentFile(season)}`).catch(() => null), getStatic('standings.json').catch(() => null), getStatic('standings-sched.json').catch(() => null), getStatic('edge-teams.json').catch(() => null), getStatic(`seasons/${season}-lines.json`).catch(() => null)]);
  DATA = buildTeamPages({ total, def, recent, standings, sched, edge });
  if (!DATA) { root.innerHTML = '<p class="t-msg">Team pages need this season\'s numbers, which have not been built yet.</p>'; return; }
  ALL = Object.values(DATA.teams);
  LINES = lines;
  if (st.t && !DATA.teams[st.t]) st.t = '';
  render();
}
load().catch((err) => { root.innerHTML = `<p class="t-msg">Couldn’t load the team page (${esc(err.message)}).</p>`; });
