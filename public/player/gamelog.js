// Game log on the Games tab: every game of a season, newest first, 10 at a time ("Load more"), for any season he has
// played and for the regular season or the playoffs. The NHL line comes from the Worker's /gamelog route; SAT, MOM,
// GSAx and rating are our own numbers, read from the saved game (this season's regular season from his plog file).
import { esc, decisionLabel } from '../game/core.js';
import { getData } from '../data.js';
import { fmt } from './store.js';
import { LOG_PAGE, logFromPlog, logSeasons, oursFromBox } from '../src/gameLog.js';
import { loadPlayerLog } from './skater.js';

const day = (d) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '-');
const sg = (n, d = 1) => (n == null ? '-' : fmt.signed(n, d));

/** Installs the game log into `host` (a section element's body). Returns { paint }. */
export function installGameLog(host, p) {
  const st = { type: 2, season: null, shown: LOG_PAGE, cache: new Map(), box: new Map() };
  const seasonsOf = (type) => logSeasons(p, type);
  const start = () => { st.season = seasonsOf(st.type)[0] ?? null; st.shown = LOG_PAGE; };
  start();
  if (st.season == null && seasonsOf(3).length) { st.type = 3; start(); }

  const load = (type, season) => {
    const key = `${type}|${season}`;
    if (!st.cache.has(key)) {
      st.cache.set(key, getData(`gamelog/${p.id}/${season}/${type}.json`).then((j) => j?.games ?? null).catch(async () => {
        // No live data service: this season's regular season still comes from his plog file.
        if (type !== 2 || season !== p.currentSeason) return null;
        const log = await loadPlayerLog(p.id, season);
        return log ? logFromPlog(log, null) : null;
      }));
    }
    return st.cache.get(key);
  };
  const ours = (g, type, season) => {
    const key = g.id;
    if (!st.box.has(key)) {
      st.box.set(key, (async () => {
        if (type === 2 && season === p.currentSeason && !p.goalie) {
          const log = await loadPlayerLog(p.id, season);
          const hit = log?.games?.find((x) => Number(x.id) === Number(g.id));
          if (hit) return { game: null, o: { sat: hit.line?.sat ?? null, mom: hit.line?.mom ?? null, rating: hit.rating ?? null } };
        }
        const game = await getData(`games/${g.id}.json`).catch(() => null);
        return { game, o: game ? oursFromBox(game, p.id) : null };
      })());
    }
    return st.box.get(key);
  };

  const controls = (seasons) => `<div class="gl-bar"><div class="pc-type" role="group" aria-label="Regular season or playoffs">${[[2, 'Regular season'], [3, 'Playoffs']].map(([k, l]) => `<button type="button" data-gl-type="${k}" aria-pressed="${st.type === k}"${seasonsOf(k).length ? '' : ' disabled'}>${l}</button>`).join('')}</div>
    ${seasons.length ? `<label class="sk-sel">Season <select data-gl-season>${seasons.map((x) => `<option value="${x}"${x === st.season ? ' selected' : ''}>${fmt.season(x)}</option>`).join('')}</select></label>` : ''}</div>`;

  const head = p.goalie
    ? '<th class="l">Date</th><th class="l">Opp</th><th title="Decision: W or L in regulation, OTW or OTL in overtime, SOW or SOL in a shootout">Dec</th><th>SA</th><th>GA</th><th>SV%</th><th>TOI</th><th class="pc-o" title="Goals saved above expected that game">GSAx</th><th>Rating</th>'
    : '<th class="l">Date</th><th class="l">Opp</th><th>G</th><th>A</th><th>P</th><th>+/-</th><th>SOG</th><th>TOI</th><th class="pc-o">SAT</th><th class="pc-o">MOM</th><th>Rating</th>';
  const row = (g, x) => {
    const link = `<a href="game.html?id=${g.id}">${day(g.date)}</a>`;
    const opp = `${g.home ? 'vs' : '@'} ${esc(g.opp)}`;
    const o = x?.o;
    const rating = o?.rating != null ? `<span class="pc-rate">${o.rating.toFixed(1)}</span>` : '-';
    if (p.goalie) {
      const dec = g.dec ? (x?.game ? decisionLabel(x.game, g.dec) : g.dec) : (g.gs ? '-' : 'Relief');
      return `<tr data-gl="${g.id}"><td class="l">${link}</td><td class="l">${opp}</td><td>${esc(dec)}</td><td>${g.sa ?? '-'}</td><td>${g.ga ?? '-'}</td><td>${g.sv != null ? fmt.sv(g.sv) : '-'}</td><td>${esc(g.toi ?? '-')}</td><td class="pc-o ${(o?.gsax ?? 0) >= 0 ? 'up' : 'down'}">${o?.gsax != null ? sg(o.gsax) : '-'}</td><td>${rating}</td></tr>`;
    }
    return `<tr data-gl="${g.id}"><td class="l">${link}</td><td class="l">${opp}</td><td>${g.g}</td><td>${g.a}</td><td><b>${g.p}</b></td><td>${g.pm ?? '-'}</td><td>${g.sog ?? 0}</td><td>${esc(g.toi ?? '-')}</td><td class="pc-o">${o?.sat ?? '-'}</td><td class="pc-o ${(o?.mom ?? 0) >= 0 ? 'up' : 'down'}">${o?.mom != null ? sg(o.mom) : '-'}</td><td>${rating}</td></tr>`;
  };

  let token = 0;
  async function paint() {
    const me = ++token;
    const seasons = seasonsOf(st.type);
    if (st.season == null) { host.innerHTML = `${controls(seasons)}<p class="pq-note">${st.type === 3 ? `${esc(p.fullName)} hasn't played an NHL playoff game yet.` : 'No NHL regular season games yet.'}</p>`; return; }
    const { type, season } = st;
    host.innerHTML = `${controls(seasons)}<p class="pq-note">Loading games…</p>`;
    const games = await load(type, season);
    if (me !== token) return;
    if (!games) { host.innerHTML = `${controls(seasons)}<p class="pq-note">Couldn't load this game log right now.</p>`; return; }
    if (!games.length) { host.innerHTML = `${controls(seasons)}<p class="pq-note">No games in this ${type === 3 ? 'playoff run' : 'season'}.</p>`; return; }
    const shown = games.slice(0, st.shown);
    const draw = (extra) => {
      const more = games.length - shown.length;
      host.innerHTML = `${controls(seasons)}<div class="pc-scroll"><table class="pc-table"><thead><tr>${head}</tr></thead><tbody>${shown.map((g) => row(g, extra.get(g.id))).join('')}</tbody></table></div>
        <div class="gl-foot"><span class="pq-note">${shown.length} of ${games.length} games, newest first. Tap a date for the box score.</span>${more > 0 ? `<button type="button" class="sk-more" data-gl-more>Load ${Math.min(LOG_PAGE, more)} more</button>` : ''}</div>`;
    };
    const have = new Map();
    draw(have);
    // Our numbers fill in as each game's saved file arrives.
    await Promise.all(shown.map((g) => ours(g, type, season).then((x) => { have.set(g.id, x); })));
    if (me === token) draw(have);
  }

  host.addEventListener('click', (e) => {
    const t = e.target.closest('[data-gl-type]');
    if (t && !t.disabled && Number(t.dataset.glType) !== st.type) { st.type = Number(t.dataset.glType); start(); return paint(); }
    if (e.target.closest('[data-gl-more]')) { st.shown += LOG_PAGE; paint(); }
  });
  host.addEventListener('change', (e) => {
    const s = e.target.closest('[data-gl-season]');
    if (!s) return;
    st.season = Number(s.value);
    st.shown = LOG_PAGE;
    paint();
  });
  return { paint };
}
