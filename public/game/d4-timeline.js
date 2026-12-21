// Game Stats "Scoring and penalties": goals and penalties on one time spine, away team on the left,
// home on the right. The spine thickens in a team's color while that team is on the power play.
// A toggle at the top hides the penalties (kept across live refreshes and visits).
import { esc, elapsed, penKind, deepen } from './core.js';
import { goalCard } from './d2-broadcast.js';

const PP_KINDS = new Set(['minor', 'bench', 'major', 'match']);
const other = (s) => (s === 'away' ? 'home' : 'away');

/** Seconds into the game; the shootout sorts after everything. */
const timeOf = (period, time) => (period === 'SO' ? Infinity : elapsed(String(period), time ?? '0:00'));

/**
 * Every penalty with what came of it:
 *   ppg     the other team scored on the power play (goal = that goal)
 *   shg     the penalized team scored shorthanded during it (goal = that goal)
 *   killed  the power play ran out without a goal
 *   active  still running in a live game
 *   offset  matched by an equal penalty to the other team at the same time, so no power play
 *   null    no power play by its nature (fight, misconduct, penalty shot)
 * Power-play windows (side = team on the power play, a..b in game seconds) come back too.
 */
export function penaltyOutcomes(game) {
  const abbr = { away: game.away.abbrev, home: game.home.abbrev };
  const sideOf = (team) => (team === abbr.away ? 'away' : 'home');
  const goals = (game.scoring ?? []).filter((g) => g.period !== 'SO')
    .map((g) => ({ g, t: timeOf(g.period, g.time), side: sideOf(g.team), tags: g.tags ?? [] }))
    .sort((a, b) => a.t - b.t);
  const list = (game.penalties ?? []).map((x) => {
    const kind = x.kind ?? penKind(x);
    return { x, kind, t: timeOf(x.period, x.time), side: sideOf(x.team), minutes: x.minutes ?? (kind === 'major' || kind === 'match' ? 5 : 2), outcome: PP_KINDS.has(kind) ? 'pp' : null, goal: null };
  });

  // Coincidental penalties: pair equal ones between the teams at the same moment (same infraction first).
  const byTime = new Map();
  for (const p of list) if (p.outcome) { if (!byTime.has(p.t)) byTime.set(p.t, []); byTime.get(p.t).push(p); }
  for (const group of byTime.values()) {
    const away = group.filter((p) => p.side === 'away');
    const home = group.filter((p) => p.side === 'home');
    for (const pass of [true, false]) {
      for (const a of away) {
        if (a.outcome === 'offset') continue;
        const h = home.find((q) => q.outcome !== 'offset' && q.minutes === a.minutes && (!pass || q.x.infraction === a.x.infraction));
        if (h) a.outcome = h.outcome = 'offset';
      }
    }
  }

  // Power plays: the earliest open one takes each power-play goal; a minor ends when it is scored on.
  const pps = list.filter((p) => p.outcome === 'pp').sort((a, b) => a.t - b.t);
  const end = (p) => p.t + p.minutes * 60;
  for (const { g, t, side, tags } of goals) {
    if (tags.includes('PPG')) {
      const p = pps.find((q) => q.side === other(side) && t > q.t && t <= end(q) && (!q.goal || q.kind === 'major' || q.kind === 'match') && q.outcome === 'pp');
      if (p && !p.goal) { p.outcome = 'ppg'; p.goal = g; p.until = p.minutes <= 2 ? t : end(p); }
    } else if (tags.includes('SHG')) {
      const p = pps.find((q) => q.side === side && t > q.t && t <= end(q) && q.outcome === 'pp');
      if (p) { p.outcome = 'shg'; p.goal = g; }
    }
  }
  const now = game.status?.state === 'live'
    ? Math.max(0, ...[...(game.shots ?? []).map((s) => s.elapsed ?? 0), ...goals.map((q) => q.t), ...list.map((p) => p.t)].filter(Number.isFinite))
    : Infinity;
  for (const p of pps) if (p.outcome === 'pp') p.outcome = end(p) > now ? 'active' : 'killed';

  const windows = pps.map((p) => ({ side: other(p.side), a: p.t, b: Math.min(p.until ?? end(p), now) }));
  return { penalties: list, windows };
}

/** Period name for a header row. */
export function periodName(p) {
  const s = String(p);
  if (s === 'SO') return 'Shootout';
  if (s === 'OT') return 'Overtime';
  if (/^\d+OT$/.test(s)) return `Overtime ${s.slice(0, -2)}`;
  const n = Number(s);
  return `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'} period`;
}

/**
 * Goals and penalties in time order, grouped by period. Penalties called at the same moment share a row;
 * at the same second a goal comes first.
 */
export function timelineRows(game) {
  const { penalties, windows } = penaltyOutcomes(game);
  const ev = [
    ...(game.scoring ?? []).map((g) => ({ type: 'goal', g, t: timeOf(g.period, g.time), period: String(g.period), side: g.team === game.away.abbrev ? 'away' : 'home' })),
    ...penalties.map((p) => ({ type: 'pen', p, t: p.t, period: String(p.x.period) })),
  ].sort((a, b) => a.t - b.t || (a.type === 'goal' ? -1 : 1));
  const periods = [];
  for (const e of ev) {
    let per = periods.at(-1);
    if (per?.period !== e.period) periods.push(per = { period: e.period, rows: [] });
    const last = per.rows.at(-1);
    if (e.type === 'pen' && last?.type === 'pen' && last.t === e.t) last.pens.push(e.p);
    else per.rows.push(e.type === 'pen' ? { type: 'pen', t: e.t, time: e.p.x.time, pens: [e.p] } : { ...e, time: e.g.period === 'SO' ? 'SO' : e.g.time });
  }
  const ppAt = (t) => windows.find((w) => t > w.a && t <= w.b)?.side ?? null;
  for (const per of periods) for (const r of per.rows) r.pp = ppAt(r.t);
  return { periods, windows };
}

const WHISTLE = '<svg class="pt-whistle" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M8 8h13v5h-6.3A6 6 0 1 1 8 8zm0 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4z"/><rect fill="currentColor" x="16" y="5" width="2" height="4"/></svg>';

function outcomeHtml(game, c, p) {
  const badge = (g, label) => {
    const s = g.team === game.away.abbrev ? 'away' : 'home';
    return `<span class="pt-out pt-badge" style="background:${deepen(c[s], 4.5)}">${label} ${g.score.away}-${g.score.home}</span>`;
  };
  switch (p.outcome) {
    case 'ppg': return badge(p.goal, 'PPG');
    case 'shg': return badge(p.goal, 'SHG');
    case 'killed': return '<span class="pt-out pt-kill">Killed</span>';
    case 'active': return '<span class="pt-out pt-live">Power play</span>';
    case 'offset': return '<span class="pt-out">Offsetting</span>';
    default: return ''; // fights, misconducts: the infraction already says it
  }
}

function penPill(game, c, p) {
  const x = p.x;
  const bench = p.kind === 'bench' || !x.player || x.player === 'Bench';
  const who = bench ? 'Bench minor' : x.player;
  const tip = [`${x.infraction ?? 'Penalty'}, ${p.minutes} min`, x.drawnBy ? `drawn by ${x.drawnBy}` : '', x.servedBy ? `served by ${x.servedBy}` : ''].filter(Boolean).join(', ');
  const drawn = x.drawnBy && !bench ? `<i class="pt-drawn">drawn by ${esc(x.drawnBy)}</i>` : '';
  return `<div class="pt-pill" style="--team:${c[p.side]}" title="${esc(`${x.team} · ${tip}`)}">${WHISTLE}<b>${esc(who)}</b><span>${esc(x.infraction ?? '')} · ${p.minutes} PIM</span>${outcomeHtml(game, c, p)}${drawn}</div>`;
}

// Shown or hidden, kept for the session's later visits and across live refreshes.
const KEY = 'gameStats.penalties';
let showPens = (() => { try { return globalThis.localStorage?.getItem(KEY) !== 'off'; } catch { return true; } })();
globalThis.document?.addEventListener('click', (e) => {
  const b = e.target.closest?.('.pt-toggle button[data-v]');
  if (!b) return;
  showPens = b.dataset.v === 'on';
  try { localStorage.setItem(KEY, showPens ? 'on' : 'off'); } catch { /* private mode */ }
  document.querySelectorAll('.pt-card').forEach((card) => {
    card.dataset.pens = showPens ? 'on' : 'off';
    card.querySelectorAll('.pt-toggle button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === b.dataset.v)));
  });
});

/** The whole section card. Empty string when there is nothing yet. */
export function scoringTimeline(game, c) {
  if (!(game.scoring ?? []).length && !(game.penalties ?? []).length) return '';
  const { periods, windows } = timelineRows(game);
  const nPens = (game.penalties ?? []).length;
  const side = (s, html) => `<div class="pt-side pt-${s}">${html}</div>`;
  const rows = periods.map((per) => {
    const goals = per.rows.some((r) => r.type === 'goal');
    return `<div class="pt-per${goals ? '' : ' pt-pens-only'}"><span>${esc(periodName(per.period))}</span></div>${per.rows.map((r) => {
      const spine = `<div class="pt-spine${r.pp ? ` pp-${r.pp}` : ''}"${r.pp ? ` style="--pp:${c[r.pp]}"` : ''}><span class="pt-time">${esc(r.time)}</span></div>`;
      if (r.type === 'goal') return `<div class="pt-row pt-goal">${side('away', r.side === 'away' ? goalCard(game, c, r.g) : '')}${spine}${side('home', r.side === 'home' ? goalCard(game, c, r.g) : '')}</div>`;
      const pills = (s) => r.pens.filter((p) => p.side === s).map((p) => penPill(game, c, p)).join('');
      return `<div class="pt-row pt-pen">${side('away', pills('away'))}${spine}${side('home', pills('home'))}</div>`;
    }).join('')}`;
  }).join('');
  const legend = ['away', 'home'].filter((s) => windows.some((w) => w.side === s))
    .map((s) => `<span><i style="background:${c[s]}"></i>${esc(game[s].abbrev)} power play</span>`).join('');
  const toggle = nPens ? `<div class="a-seg pt-toggle" role="group" aria-label="Penalties">${[['on', `With penalties (${nPens})`], ['off', 'Goals only']].map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${(v === 'on') === showPens}">${l}</button>`).join('')}</div>` : '';
  return `<section class="b-card pt-card" data-pens="${showPens ? 'on' : 'off'}">
    ${toggle ? `<div class="pt-bar">${toggle}</div>` : ''}
    <div class="pt-row pt-teams"><div class="pt-side pt-away" style="color:${c.away}">${esc(game.away.commonName ?? game.away.abbrev)}</div><div class="pt-spine"></div><div class="pt-side pt-home" style="color:${c.home}">${esc(game.home.commonName ?? game.home.abbrev)}</div></div>
    <div class="pt-tl">${rows}</div>
    ${legend ? `<div class="pt-legend">${legend}</div>` : ''}
  </section>`;
}
