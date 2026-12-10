// Goalie goal map for the in-game goalie scorecard: the shots a goalie faced on a half rink, shaded by goals saved
// above expected in three areas (net front = inner home plate, outer plate, perimeter), with a table of save %,
// expected save % and GSAx by area and a bar showing where the game's GSAx came from.
import { esc, rinkMarkup, inHomePlate } from './core.js';

// NHL save % by area: same numbers as AREA_SV_AVG in src/goalieXg.js (2026-27, plain saves / shots).
export const AREA_SV_AVG = { inner: 0.803, outer: 0.832, perim: 0.950 };
export const AREA_NAMES = { inner: 'Net front', outer: 'Outer plate', perim: 'Perimeter' };
const ORDER = ['inner', 'outer', 'perim'];

/** inner (within 10 ft of the goal line inside the plate), outer (rest of the plate) or perim. Same rules as goalieArea in src/goalieXg.js. */
export function areaOf(x, y) {
  if (!inHomePlate(x, y)) return 'perim';
  return Math.abs(x) >= 79 ? 'inner' : 'outer';
}

/** Shots on goal and goals this goalie faced, turned so they all come at the right-hand net. */
export function shotsFaced(game, g) {
  return (game.shots ?? [])
    .filter((s) => (s.kind === 'sog' || s.kind === 'goal') && s.goalieId === g.id)
    .map((s) => (s.team === 'away' ? { ...s, x: -s.x, y: -s.y } : { ...s }));
}

/**
 * Per-area numbers: { inner, outer, perim } each { sa, ga, sv, xga, xsv, gsax }. Saved counts and expected goals
 * come from the box score (g.areas, built from play-by-play); older games without it count the saved shots and
 * leave the expected numbers empty.
 */
export function areaSplit(g, shots) {
  const base = g.areas ?? Object.fromEntries(ORDER.map((k) => [k, { sa: 0, ga: 0, xga: null }]));
  if (!g.areas) for (const s of shots) { const a = base[areaOf(s.x, s.y)]; a.sa++; if (s.kind === 'goal') a.ga++; }
  return Object.fromEntries(ORDER.map((k) => {
    const a = base[k] ?? { sa: 0, ga: 0, xga: null };
    const has = a.xga != null && a.sa > 0;
    return [k, { sa: a.sa, ga: a.ga, sv: a.sa ? 1 - a.ga / a.sa : null, xga: a.xga ?? null, xsv: has ? 1 - a.xga / a.sa : null, gsax: a.xga != null ? a.xga - a.ga : null }];
  }));
}

const sv3 = (n) => (n == null ? '—' : n >= 0.9995 ? '1.000' : n.toFixed(3).replace(/^0/, ''));
const sg = (n) => (n == null ? '—' : `${n > 0.005 ? '+' : n < -0.005 ? '−' : ''}${Math.abs(n).toFixed(2)}`);
const cls = (n) => (n == null ? '' : n > 0.005 ? 'up' : n < -0.005 ? 'dn' : '');
// Green for saved more than expected, red for fewer; stronger with the size of the gap.
const heat = (n) => (n == null || Math.abs(n) < 0.05 ? 'rgba(148,163,184,.08)'
  : n > 0 ? `rgba(74,222,128,${Math.min(0.3, 0.08 + n * 0.12).toFixed(2)})` : `rgba(248,113,113,${Math.min(0.3, 0.12 - n * 0.2).toFixed(2)})`);

const INNER = 'M79 -13.5 L89 -8 L89 8 L79 13.5 Z';
const OUTER = 'M54 -19 L69 -19 L79 -13.5 L79 13.5 L69 19 L54 19 Z';

function scorerNumber(game, id) {
  for (const side of ['away', 'home']) {
    for (const k of ['forwards', 'defense']) {
      const p = (game.players?.[side]?.[k] ?? []).find((x) => x.id === id);
      if (p) return { num: p.number ?? '', name: p.fullName ?? p.name ?? '' };
    }
  }
  return { num: '', name: '' };
}

/** Goal discs, nudged apart when two goals came from nearly the same spot so both numbers read. */
function goalMarks(game, goals) {
  const placed = [];
  return goals.map((s) => {
    let { x, y } = s;
    for (let i = 0; i < 4 && placed.some((p) => Math.hypot(p.x - x, p.y - y) < 6.4); i++) y += y >= 0 ? -3.4 : 3.4;
    for (const p of placed) if (Math.hypot(p.x - x, p.y - y) < 6.4) x -= 5;
    placed.push({ x, y });
    const who = scorerNumber(game, s.shooterId);
    const tip = `Goal · ${who.name} · ${s.period === 'OT' ? 'OT' : `P${s.period}`} ${s.time}${s.shotType ? ` · ${s.shotType}` : ''}`;
    return `<g class="gm-goal"><circle cx="${x}" cy="${-y}" r="3.2"/><text x="${x}" y="${-y + 1.2}">${esc(String(who.num))}</text><title>${esc(tip)}</title></g>`;
  }).join('');
}

/** The goal map block for an expanded goalie card, or '' when the game has no shot locations. */
export function goalieMap(game, g) {
  const shots = shotsFaced(game, g);
  if (!shots.length) return '';
  const a = areaSplit(g, shots);
  const inZone = shots.filter((s) => s.x >= 25);
  const away = shots.length - inZone.length;
  const saves = inZone.filter((s) => s.kind === 'sog').map((s) => `<circle class="gm-save" cx="${s.x}" cy="${-s.y}" r="2"><title>${esc(`Save · ${s.period === 'OT' ? 'OT' : `P${s.period}`} ${s.time}${s.shotType ? ` · ${s.shotType}` : ''}`)}</title></circle>`).join('');
  const label = (x, y, z) => (z.sa ? `<g class="gm-lab"><text x="${x}" y="${y}" class="v">${sv3(z.sv)}</text><text x="${x}" y="${y + 4.2}" class="s">${z.sa - z.ga}/${z.sa}${z.gsax != null ? ` · ${sg(z.gsax)}` : ''}</text></g>` : '');
  const svg = `<svg class="gm-rink" viewBox="24 -43.5 77 87" role="img" aria-label="${esc(`Shots ${g.fullName ?? ''} faced`)}">${rinkMarkup()}
    <rect x="-100" y="-42.5" width="200" height="85" rx="28" fill="${heat(a.perim.gsax)}"/>
    <path class="gm-zone" d="${OUTER}" fill="${heat(a.outer.gsax)}"/><path class="gm-zone" d="${INNER}" fill="${heat(a.inner.gsax)}"/>
    ${saves}${goalMarks(game, inZone.filter((s) => s.kind === 'goal'))}
    ${label(38, -34, a.perim)}${label(63, -6, a.outer)}${label(88, -22, a.inner)}</svg>`;
  const hasX = ORDER.some((k) => a[k].gsax != null);
  const rows = ORDER.map((k) => `<div class="n">${AREA_NAMES[k]}<small>${a[k].sa - a[k].ga}/${a[k].sa}</small></div><div class="v">${sv3(a[k].sv)}</div><div class="v m">${sv3(a[k].xsv)}</div><div class="v m">${sv3(AREA_SV_AVG[k])}</div><div class="v ${cls(a[k].gsax)}">${sg(a[k].gsax)}</div>`).join('');
  const total = ORDER.reduce((s, k) => s + (a[k].gsax ?? 0), 0);
  const parts = ['perim', 'outer', 'inner'].filter((k) => a[k].gsax != null && Math.abs(a[k].gsax) >= 0.005);
  const shade = { perim: 1, outer: 0.7, inner: 0.85 };
  const bar = hasX && parts.length ? `<div class="gm-h gm-h2"><span>Where the ${sg(total)} GSAx came from</span></div>
    <div class="gm-bar">${parts.map((k) => `<i title="${esc(`${AREA_NAMES[k]} ${sg(a[k].gsax)}`)}" style="flex:${Math.abs(a[k].gsax).toFixed(3)};background:${a[k].gsax > 0 ? '#4ade80' : '#f87171'};opacity:${shade[k]}"></i>`).join('')}</div>
    <div class="gm-leg">${parts.map((k) => `<span><i style="background:${a[k].gsax > 0 ? '#4ade80' : '#f87171'};opacity:${shade[k]}"></i>${AREA_NAMES[k]} ${sg(a[k].gsax)}</span>`).join('')}</div>` : '';
  return `<div class="gm">
    <div><div class="gm-h"><span>Shots faced${hasX ? ', shaded by GSAx' : ''}</span><span>${g.goalsAgainst} GA · ${g.shotsAgainst} SA</span></div>${svg}
      <div class="gm-leg"><span><i class="goal"></i>Goal (scorer #)</span><span><i class="save"></i>Save</span><span><i class="plate"></i>Home plate</span></div></div>
    <div><div class="gm-h"><span>Save % by area</span></div>
      <div class="gm-z"><div class="hd">Area</div><div class="hd">SV%</div><div class="hd">xSV%</div><div class="hd">NHL AVG</div><div class="hd">GSAx</div>${rows}</div>
      ${bar}
      <p class="gm-note">Net front: inside the home plate within 10 ft of the goal line. Outer plate: the rest of the plate, out to the top of the circles. Perimeter: everything else${away ? ` (${away} shot${away > 1 ? 's' : ''} from outside the zone not drawn)` : ''}. Green areas saved more than expected, red fewer. Expected save % already prices where each shot came from, so these areas split the game's GSAx rather than add to it.</p>
    </div>
  </div>`;
}
