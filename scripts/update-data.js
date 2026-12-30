// Saves NHL scores as static JSON files for the GitHub Pages site.
//
//   node scripts/update-data.js <outDir> [--from YYYY-MM-DD] [--ahead N] [--seasons <dir of past season files>]
//
// Writes <outDir>/scores/<date>.json for every date from --from through N days
// after the NHL's current date, plus <outDir>/latest.json ({ date }) so the page
// knows what "today" is. Dates already saved are skipped unless they are recent
// (the last 2 days or later), so a scheduled run only re-fetches what can change.
//
// Also writes <outDir>/games/<gameId>.json (the box score) for every game that has
// started. Finished games already saved are skipped.
//
// Then rolls the current season's finished regular-season games up into
// <outDir>/seasons/<season>.json (playoff games into <season>-p.json) (SAT and momentum per player, see src/seasonStats.js). Each game's
// player lines are computed from its play-by-play with today's model and kept in
// <outDir>/lines/<gameId>.json, tagged with SEASON_VERSION: when the model changes, every game is
// recomputed, so a season never mixes old and new momentum weights.
// Past seasons come from scripts/backfill-seasons.js instead.
import { mkdir, readFile, writeFile, access, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { getScoreboard, getGameDetailRaw } from '../src/nhlApi.js';
import { formFile } from '../src/form.js';
import { normalizeGameDetail, refreshGoalies, refreshSkaters, refreshEmptyNet, refreshBlocks, refreshPulledGoalie } from '../src/gameDetail.js';
import { onIceAttempts } from '../src/momentum.js';
import { normalizeScoreboard } from '../src/normalize.js';
import { satSummary } from '../src/sat.js';
import { stintData } from '../src/stints.js';
import { teamLines } from '../src/teamLines.js';
import { attachGameDefense } from '../src/defenseGame.js';
import { fitDefense, pkTotals } from '../src/rapm.js';
import { defFile } from '../src/defending.js';
import { getShifts, getDZoneStarts } from '../src/nhlApi.js';
import { dImpact, addDefenseRatings } from '../src/dImpact.js';
import { writeRookies } from './rookies-data.js';
import { writePlayersIndex } from './players-index.js';
import { writeMilestones } from './milestones-data.js';
import { writeGoals } from './goals-data.js';
import { emptyRecent, addRecent, recentFile, emptySeason, addGame, fromPbp, officialPowerPlay, linesFromDetail, seasonOf, seasonFile, SEASON_VERSION } from '../src/seasonStats.js';
import { getPlayByPlay, getRightRail } from '../src/nhlApi.js';
import { parsePartner, mergeOdds } from '../src/odds.js';
import { predictGame } from '../src/predict.js';
import { getStandings, getClubSchedule } from '../src/nhlApi.js';
import { buildStandings } from '../src/standings.js';
import { getEdgeZoneTime } from '../src/nhlApi.js';
import { EDGE_TEAM_IDS, zoneTimeRow } from '../src/edge.js';
import { addGameToLogs, finishLogs } from '../src/playerLog.js';

const args = process.argv.slice(2);
const outDir = args.find((a) => !a.startsWith('--')) ?? 'data';
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
// Default backfill: start of the 2026-27 preseason.
const from = opt('from', '2026-09-20');
const ahead = Number(opt('ahead', 14));
// Per-player game logs for the player card (rebuilt every run from the saved games, so the publish job keeps them out of git).
const plogDir = opt('player-logs', join(outDir, 'plog'));

const shift = (iso, days) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const exists = (p) => access(p).then(() => true, () => false);

async function writeIfChanged(path, data) {
  const text = `${JSON.stringify(data)}\n`;
  const old = await readFile(path, 'utf8').catch(() => null);
  if (old === text) return false;
  await writeFile(path, text);
  return true;
}

/** Saves one finished game's player lines (SAT, momentum) for the season totals. */
async function writeLines(gameId, pbp, rightRail = undefined) {
  await mkdir(join(outDir, 'lines'), { recursive: true });
  const official = officialPowerPlay(rightRail === undefined ? await getRightRail(gameId).catch(() => null) : rightRail);
  const { lines, game } = fromPbp(pbp, official);
  const out = { v: SEASON_VERSION, gameId, lines, game };
  await writeIfChanged(join(outDir, 'lines', `${gameId}.json`), out);
  return out;
}

const now = await getScoreboard();
const today = now.currentDate;
const refreshFrom = shift(today, -2);
const until = shift(today, ahead);
await mkdir(join(outDir, 'scores'), { recursive: true });

let fetched = 0;
let changed = 0;
for (let date = from; date <= until; date = shift(date, 1)) {
  const file = join(outDir, 'scores', `${date}.json`);
  if (date < refreshFrom && (await exists(file))) continue;
  if (fetched) await new Promise((r) => setTimeout(r, 300)); // be gentle with the API
  const raw = date === today ? now : await getScoreboard(date);
  fetched++;
  if (await writeIfChanged(file, normalizeScoreboard(raw))) changed++;
}
if (await writeIfChanged(join(outDir, 'latest.json'), { date: today })) changed++;

// Box scores for every game that has started, up to today.
await mkdir(join(outDir, 'games'), { recursive: true });
await mkdir(join(outDir, 'sat'), { recursive: true });
let boxFetched = 0;
let boxFailed = 0;
const NO_SHIFT_PER_RUN = 30;
let rebuilt = 0;
for (let date = from; date <= today; date = shift(date, 1)) {
  const day = JSON.parse(await readFile(join(outDir, 'scores', `${date}.json`), 'utf8').catch(() => 'null'));
  for (const game of day?.games ?? []) {
    if (game.status.state === 'pre' || game.status.state === 'postponed') continue;
    const file = join(outDir, 'games', `${game.id}.json`);
    const saved = JSON.parse(await readFile(file, 'utf8').catch(() => 'null'));
    const satFile = join(outDir, 'sat', `${game.id}.json`);
    // Regular-season games saved without shifts get rebuilt once the shift loader can find them (HTML reports fallback), a few per run.
    const noShifts = saved?.status?.state === 'final' && saved.gameType === 2 && saved.hasShifts === false && saved.shiftsTried !== 1 && rebuilt < NO_SHIFT_PER_RUN;
    if (saved?.status?.state === 'final' && date < refreshFrom && (await exists(satFile)) && !noShifts) continue;
    if (noShifts) rebuilt++;
    await new Promise((r) => setTimeout(r, 300));
    try {
      const raw = await getGameDetailRaw(game.id);
      const detail = normalizeGameDetail(raw);
      if (noShifts && !detail.hasShifts) detail.shiftsTried = 1; // still none: don't retry every run
      boxFetched++;
      if (raw.pbp) await writeIfChanged(satFile, satSummary(raw.pbp));
      if (raw.pbp && detail.status.state === 'final' && !detail.status.settling && (detail.gameType === 2 || detail.gameType === 3)) await writeLines(game.id, raw.pbp, raw.rightRail);
      if (await writeIfChanged(file, detail)) changed++;
    } catch (err) {
      boxFailed++;
      console.warn(`Box score ${game.id} failed: ${err.message}`);
    }
  }
}

// Current season totals from every finished regular-season game's player lines, and the playoffs
// in their own file (<season>-p.json). Preseason games never count.
const season = seasonOf(today);
const totals = { 2: emptySeason(season, 2), 3: emptySeason(season, 3) };
const recent = emptyRecent(season);
let linesFetched = 0;
let stintsFetched = 0;
const PULLED_PER_RUN = 60; // saved box scores re-rated for pulled-goalie play per run (needs play-by-play + shifts)
let pulledFetched = 0;
const STINTS_PER_RUN = 120; // new games per run; the rest catch up on the next runs
const stintAll = [], pkAll = [], posAll = {}, blkAll = {}, stintGamesAll = [];
const plogs = new Map();
const formGames = []; // finished regular-season games, for the Steady / Streaky tags and Quiet stars
let stintGames = 0;
for (const f of (await readdir(join(outDir, 'games'))).filter((x) => x.endsWith('.json')).sort()) {
  const g = JSON.parse(await readFile(join(outDir, 'games', f), 'utf8').catch(() => 'null'));
  const total = totals[g?.gameType];
  if (!g || !total || g.season !== season || g.status?.state !== 'final' || g.status.settling) continue; // settling: wait for the official FINAL stats
  let saved = JSON.parse(await readFile(join(outDir, 'lines', `${g.id}.json`), 'utf8').catch(() => 'null'));
  if (saved?.v !== SEASON_VERSION) {
    await new Promise((r) => setTimeout(r, 300));
    try {
      saved = await writeLines(g.id, await getPlayByPlay(g.id));
      linesFetched++;
    } catch (err) {
      console.warn(`Player lines ${g.id} failed: ${err.message}`);
      continue;
    }
  }
  // Old box scores keep the goalie rating from game night; re-rate them with today's model so the box score, player
  // card and season average all agree.
  // Defensemen rated before the position part (GAME_SCORE_WEIGHTS.defenseman) get it added the same way.
  // Empty-net goals and assists count less in the Scoring part; saved box scores get that from the lines.
  const reRated = refreshGoalies(g, saved.lines);
  const enRated = refreshEmptyNet(g, saved.lines);
  // Blocked shots: forwards and defensemen get their measured block credit (blockWeight) instead of the old flat 0.05.
  const blkRated = refreshBlocks(g);
  // Pulled-goalie play in the On-ice part: games saved before it need the play-by-play and shifts once (pullV 2 marks them done; 1 was set by mistake for games whose shifts were gone).
  let pullRated = false;
  if (g.gameType === 2 && g.hasShifts && g.pullV !== 2) {
    const done = ['away', 'home'].some((side) => (g.players?.[side]?.forwards ?? []).some((x) => x.onIce?.pullCf != null));
    if (!done && pulledFetched < PULLED_PER_RUN) {
      pulledFetched++;
      await new Promise((r) => setTimeout(r, 300));
      try {
        const goalieIds = new Set(['away', 'home'].flatMap((side) => (g.players?.[side]?.goalies ?? []).map((x) => x.id)));
        const fresh = onIceAttempts(await getPlayByPlay(g.id), await getShifts(g.id), goalieIds);
        if (fresh) { // no shifts (API and HTML reports both empty): leave it for the next run instead of marking it done
          refreshPulledGoalie(g, fresh);
          g.pullV = 2;
          pullRated = true;
        }
      } catch (err) {
        console.warn(`Pulled-goalie re-rate ${g.id} failed: ${err.message}`);
      }
    } else if (done) { g.pullV = 2; pullRated = true; }
  }
  if ((refreshSkaters(g) || reRated || enRated || blkRated || pullRated) && (await writeIfChanged(join(outDir, 'games', f), g))) changed++;
  // 5v5 stints for the adjusted defense model (regular season only), saved once per finished game.
  if (g.gameType === 2 && g.hasShifts) {
    let st = JSON.parse(await readFile(join(outDir, 'stints', `${g.id}.json`), 'utf8').catch(() => 'null'));
    if ((!st || st.v < 3) && stintsFetched < STINTS_PER_RUN) { // v3 added goals (team Lines tab)
      stintsFetched++;
      await new Promise((r) => setTimeout(r, 300));
      try {
        st = { v: 3, ...stintData(await getPlayByPlay(g.id), await getShifts(g.id)) };
        await mkdir(join(outDir, 'stints'), { recursive: true });
        await writeFile(join(outDir, 'stints', `${g.id}.json`), JSON.stringify(st));
      } catch (err) {
        console.warn(`Stints ${g.id} failed: ${err.message}`);
      }
    }
    // Per-game Defense rating for each defenseman (share card, box score), stamped on the saved game.
    if (st?.rows?.length && attachGameDefense(g, st) && (await writeIfChanged(join(outDir, 'games', f), g))) changed++;
    if (st?.rows?.length) {
      for (const r of st.rows) stintAll.push(r);
      stintGamesAll.push({ id: g.id, date: g.gameDate, home: g.home?.abbrev, away: g.away?.abbrev, hg: g.home?.score, ag: g.away?.score, rows: st.rows, goals: st.goals ?? [], pos: st.pos ?? {} });
      for (const r of st.pk ?? []) pkAll.push(r);
      Object.assign(posAll, st.pos);
      for (const [k, n] of Object.entries(st.blk ?? {})) blkAll[k] = (blkAll[k] ?? 0) + n;
      stintGames++;
    }
  }
  // Time on ice comes from the box score (the play-by-play doesn't carry it).
  const toi = new Map(linesFromDetail(g).map((l) => [l.id, l.toi]));
  // On-ice shot attempts and goals per skater come from the box score's shift charts (when the game had them).
  const oi = new Map(g.hasShifts ? ['away', 'home'].flatMap((side) => [...(g.players?.[side]?.forwards ?? []), ...(g.players?.[side]?.defense ?? [])]).filter((s) => s.onIce).map((s) => [s.id, s.onIce]) : []);
  // Each player's rating for the game (skaters and goalies who played), from the saved box score.
  const rating = new Map(['away', 'home'].flatMap((side) => ['forwards', 'defense', 'goalies'].flatMap((k) => g.players?.[side]?.[k] ?? [])).filter((x) => x.rating != null && (x.played ?? true)).map((x) => [x.id, x.rating]));
  const merged = saved.lines.map((l) => ({ ...l, toi: toi.get(l.id) ?? null, oi: oi.get(l.id), rating: rating.get(l.id) }));
  addGame(total, merged, saved.game ?? null);
  if (g.gameType === 2) addRecent(recent, merged, Number(String(g.id).slice(-4)));
  if (g.gameType === 2) addGameToLogs(plogs, season, g, saved.lines);
  if (g.gameType === 2) formGames.push({ id: g.id, gameDate: g.gameDate, away: g.away, home: g.home, players: g.players });
}
// One small file per player, so the player card doesn't open every game one by one.
await mkdir(plogDir, { recursive: true });
for (const [pid, log] of finishLogs(plogs)) await writeIfChanged(join(plogDir, `${pid}.json`), log);
console.log(`Player logs: ${plogs.size} players`);
await mkdir(join(outDir, 'seasons'), { recursive: true });
for (const total of Object.values(totals)) {
  if (total.gameType === 3 && !total.games) continue; // no playoff games yet this season
  const file = join(outDir, 'seasons', seasonFile(season, total.gameType));
  const before = JSON.parse(await readFile(file, 'utf8').catch(() => 'null'));
  if (before?.games !== total.games || JSON.stringify(before?.players) !== JSON.stringify(total.players) || JSON.stringify(before?.g) !== JSON.stringify(total.g)) {
    total.updated = new Date().toISOString();
    total.complete = false;
    await writeFile(file, `${JSON.stringify(total)}\n`);
    changed++;
  }
}
// Steady / Streaky tags and Quiet stars (src/form.js). Last season's spread comes from its own form file, else seed/form/.
if (formGames.length) {
  const name = `${season - 10001}-form.json`;
  const prev = JSON.parse(await readFile(join(opt('seasons', 'seasons/seasons'), name), 'utf8')
    .catch(() => readFile(new URL(`../seed/form/${name}`, import.meta.url), 'utf8')).catch(() => 'null'));
  const ff = join(outDir, 'seasons', `${season}-form.json`);
  const body = `${JSON.stringify(formFile(season, formGames, prev))}\n`;
  if ((await readFile(ff, 'utf8').catch(() => null)) !== body) {
    await writeFile(ff, body);
    changed++;
  }
}
// Adjusted 5v5 defense for the whole season so far (ridge regression over every saved stint).
if (stintAll.length) {
  const fit = fitDefense(stintAll);
  const df = join(outDir, 'seasons', `${season}-def.json`);
  const body = `${JSON.stringify(defFile({ season, games: stintGames, gpa: fit.gpa, players: fit.players, pos: posAll, pk: pkTotals(pkAll), blk: blkAll }))}\n`;
  const prev = await readFile(df, 'utf8').catch(() => null);
  if (prev !== body) {
    await writeFile(df, body);
    changed++;
  }
}
// Defensive impact for defensemen (creates for his forwards, holds opponents down, endurance, break-even shift).
if (stintGamesAll.length) {
  const zs = await getDZoneStarts(season).catch((err) => { console.warn(`Zone starts failed: ${err.message}`); return {}; });
  const df = join(outDir, 'seasons', `${season}-dimpact.json`);
  // Past five seasons' files (seasons-data, else the copies shipped in seed/dimpact/) pool endurance and break-even.
  const pastDi = [];
  for (let k = 1, x = season; k <= 5; k++) {
    x -= 10001;
    const name = `${x}-dimpact.json`;
    const f = JSON.parse(await readFile(join(opt('seasons', 'seasons/seasons'), name), 'utf8').catch(() => readFile(new URL(`../seed/dimpact/${name}`, import.meta.url), 'utf8')).catch(() => 'null'));
    if (f) pastDi.push(f);
  }
  const di = { season, games: stintGamesAll.length, ...dImpact(stintGamesAll, zs, pastDi) };
  // Defense rating: needs this season's and the two before's Defending model files too.
  const readDef = async (x) => JSON.parse(await readFile(join(outDir, 'seasons', `${x}-def.json`), 'utf8')
    .catch(() => readFile(join(opt('seasons', 'seasons/seasons'), `${x}-def.json`), 'utf8'))
    .catch(() => readFile(new URL(`../seed/defense/${x}-def.json`, import.meta.url), 'utf8')).catch(() => 'null'));
  addDefenseRatings(di, [{ di, def: await readDef(season) }, { di: pastDi.find((f) => f.season === season - 10001), def: await readDef(season - 10001) }, { di: pastDi.find((f) => f.season === season - 20002), def: await readDef(season - 20002) }]);
  const body = `${JSON.stringify(di)}\n`;
  if ((await readFile(df, 'utf8').catch(() => null)) !== body) {
    await writeFile(df, body);
    changed++;
  }
}
// Team page Lines tab: each team's most-used 5v5 trios and pairs (minutes, shot attempts, goals, last 10 games).
if (stintGamesAll.length) {
  const lf = join(outDir, 'seasons', `${season}-lines.json`);
  const body = `${JSON.stringify(teamLines(stintGamesAll, totals[2].players))}\n`;
  if ((await readFile(lf, 'utf8').catch(() => null)) !== body) {
    await writeFile(lf, body);
    changed++;
  }
}
// Rookies page data (rookie classes, draft info, projections, comparable players). A failure here must not stop the publish.
try {
  changed += await writeRookies({ season, outDir, pastDir: opt('seasons', 'seasons/seasons') });
} catch (err) {
  console.warn(`Rookies failed: ${err.message}`);
}
// Past players for the Players page search (only changes when a season ends). A failure here must not stop the publish.
try {
  changed += await writePlayersIndex({ season, outDir, pastDir: opt('seasons', 'seasons/seasons') });
} catch (err) {
  console.warn(`Players index failed: ${err.message}`);
}
// Milestone watch (Players page): career totals from the NHL player landing, a few players per run. A failure must not stop the publish.
try {
  const sf = JSON.parse(await readFile(join(outDir, 'seasons', `${season}.json`), 'utf8').catch(() => 'null'));
  changed += await writeMilestones({ season, outDir, totalPlayers: sf?.players });
} catch (err) {
  console.warn(`Milestones failed: ${err.message}`);
}
// Goal finder: every goal of the season (and the seeded past seasons). A failure must not stop the publish.
try {
  changed += await writeGoals({ season, outDir, today });
} catch (err) {
  console.warn(`Goals failed: ${err.message}`);
}
// Each team's last 10 games of player lines, for the Team deficiencies "Last 10 games" view.
if (totals[2].games) {
  const rf = join(outDir, 'seasons', recentFile(season));
  const body = `${JSON.stringify(recent)}\n`;
  if ((await readFile(rf, 'utf8').catch(() => null)) !== body) {
    await writeFile(rf, body);
    changed++;
  }
}
const total = totals[2];

// Sportsbook lines (DraftKings US, FanDuel Canada) and our pre-game pick, kept for the "us vs the market" card.
// Lines and picks keep updating until puck drop, then freeze as the closing line. Results are filled in once final.
try {
  const prev = JSON.parse(await readFile(join(opt('seasons', 'seasons/seasons'), `${season - 10001}.json`), 'utf8').catch(() => 'null'));
  const snaps = [];
  for (const c of ['US', 'CA']) {
    const res = await fetch(`https://api-web.nhle.com/v1/partner-game/${c}/now`, { headers: { accept: 'application/json' } }).catch(() => null);
    if (res?.ok) snaps.push(...parsePartner(await res.json()));
    await new Promise((r) => setTimeout(r, 300));
  }
  const oddsFile = join(outDir, 'odds.json');
  const saved = JSON.parse(await readFile(oddsFile, 'utf8').catch(() => 'null'));
  const nowMs = Date.now();
  const board = JSON.parse(await readFile(join(outDir, 'scores', `${today}.json`), 'utf8').catch(() => 'null'));
  const yest = JSON.parse(await readFile(join(outDir, 'scores', `${shift(today, -1)}.json`), 'utf8').catch(() => 'null'));
  const played = new Set((yest?.games ?? []).filter((g) => g.status.state !== 'postponed').flatMap((g) => [g.away.abbrev, g.home.abbrev]));
  const picks = new Map();
  const dateOf = {};
  for (const g of board?.games ?? []) {
    dateOf[g.id] = g.gameDate;
    if (g.gameType !== 2 || Date.parse(g.startTimeUTC) <= nowMs) continue;
    const p = predictGame({ total, prev, away: g.away.abbrev, home: g.home.abbrev, n: Number(String(g.id).slice(-4)), b2b: { away: played.has(g.away.abbrev), home: played.has(g.home.abbrev) } });
    if (p) picks.set(g.id, p);
  }
  const before = JSON.stringify({ ...saved, updated: 0 }); // mergeOdds edits the saved game objects in place, so compare with a copy
  const odds = mergeOdds(saved, snaps, picks, nowMs, dateOf);
  // Results for saved games that have finished (scores files are refreshed for the last two days).
  const finals = new Map();
  for (const g of Object.values(odds.games).filter((x) => !x.result && x.date <= today)) {
    if (!finals.has(g.date)) finals.set(g.date, JSON.parse(await readFile(join(outDir, 'scores', `${g.date}.json`), 'utf8').catch(() => 'null')));
  }
  for (const [id, g] of Object.entries(odds.games)) {
    if (g.result && g.margin != null) continue;
    // A game saved before its own day was on the board got its UTC start date, which is a day late
    // for evening games in North America, so look in the day before too and fix the date.
    let f;
    for (const date of [g.date, shift(g.date, -1)]) {
      if (date > today) continue;
      if (!finals.has(date)) finals.set(date, JSON.parse(await readFile(join(outDir, 'scores', `${date}.json`), 'utf8').catch(() => 'null')));
      f = finals.get(date)?.games?.find((x) => String(x.id) === id);
      if (f) { g.date = date; break; }
    }
    if (f?.status.state === 'final') {
      const { away, home } = f.linescore.totals; // the shootout goal counts, so a shootout game is a one-goal margin
      g.result = away > home ? 'away' : 'home';
      g.margin = away - home;
      g.goals = away + home;
    }
  }
  const same = saved && JSON.stringify({ ...odds, updated: 0 }) === before;
  if (!same) { await writeFile(oddsFile, `${JSON.stringify(odds)}\n`); changed++; }
} catch (err) {
  console.warn(`Odds step failed: ${err.message}`);
}

// Standings page: the NHL standings plus our projection (playoff odds from 10,000 simulated seasons, see src/standings.js).
// Re-run only when the standings changed (a game finished); schedules are re-fetched at most every 6 hours.
try {
  const st = await getStandings();
  const sig = `${st.standings.length}:${st.standings.reduce((n, t) => n + t.gamesPlayed * 1000 + t.points, 0)}:${total.games}`;
  const stFile = join(outDir, 'standings.json');
  const old = JSON.parse(await readFile(stFile, 'utf8').catch(() => 'null'));
  if (old?.sig !== sig || old?.v !== 1) {
    const schedFile = join(outDir, 'standings-sched.json');
    let sched = JSON.parse(await readFile(schedFile, 'utf8').catch(() => 'null'));
    if (!sched || Date.now() - Date.parse(sched.fetched) > 6 * 3600_000) {
      const teams = {};
      for (const t of st.standings) {
        teams[t.teamAbbrev.default] = await getClubSchedule(t.teamAbbrev.default);
        await new Promise((r) => setTimeout(r, 300));
      }
      sched = { fetched: new Date().toISOString(), teams };
      await writeFile(schedFile, `${JSON.stringify(sched)}\n`);
    }
    const prev = JSON.parse(await readFile(join(opt('seasons', 'seasons/seasons'), `${season - 10001}.json`), 'utf8').catch(() => 'null'));
    const out = buildStandings({ standings: st, sched: sched.teams, total, prev, today, sims: 10000 });
    await writeFile(stFile, `${JSON.stringify({ v: 1, sig, updated: new Date().toISOString(), ...out })}\n`);
    changed++;
  }
} catch (err) {
  console.warn(`Standings step failed: ${err.message}`);
}

// NHL EDGE zone time per team (Momentum Stats team table). Past seasons are fetched once; the current season at most every 6 hours.
try {
  const edgeFile = join(outDir, 'edge-teams.json');
  const edge = JSON.parse(await readFile(edgeFile, 'utf8').catch(() => 'null')) ?? { v: 1, seasons: {} };
  const fresh = !edge.fetched || Date.now() - Date.parse(edge.fetched) > 6 * 3600_000;
  let edgeChanged = false;
  for (let s = season - 5 * 10001; s <= season; s += 10001) { // 2021-22 is the first EDGE season
    if (edge.seasons[s] && !(s === season && fresh)) continue;
    const rows = {};
    for (const [abbrev, id] of Object.entries(EDGE_TEAM_IDS)) {
      try { const row = zoneTimeRow(await getEdgeZoneTime(id, s)); if (row) rows[abbrev] = row; } catch { /* team did not exist that season */ }
      await new Promise((r) => setTimeout(r, 120));
    }
    if (Object.keys(rows).length >= 20) { edge.seasons[s] = rows; edgeChanged = true; }
  }
  if (edgeChanged) { edge.fetched = new Date().toISOString(); await writeFile(edgeFile, `${JSON.stringify(edge)}\n`); changed++; }
} catch (err) {
  console.warn(`EDGE step failed: ${err.message}`);
}

console.log(`NHL date ${today}: fetched ${fetched} days, ${boxFetched} box scores (${boxFailed} failed) and ${linesFetched} player-line games, ${changed} files changed`);
