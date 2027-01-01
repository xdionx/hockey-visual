# CLAUDE.md

Per-player NHL game scorecards that roll up into season and career numbers.
Zero-dependency Node (>= 18), no `npm install`. `npm start` runs the local server, `npm test` runs `node --test`.

## Where each feature lives

Pages are static HTML in `public/`; pure logic (no DOM, no fetching unless noted) lives in `src/` and has a test in `test/<name>.test.js`.
Browser code imports `../src/...` directly, so keep `src/` modules browser-safe (no Node built-ins).

| Feature | Page / UI | Logic (`src/`) |
|---|---|---|
| Scores page, live clock, strength | `public/index.html`, `app.js`, `clock.js`, `styles.css` | `normalize.js`, `liveClock.js`, `strength.js`, `gameDays.js` (no-games note), `goalieSteal.js`; Top performers rows under an expanded final's goals (`app.js`, ranked like the Game page) |
| "How the night went": comeback (winner trailed by 2+; "of the night" = biggest deficit, then latest) and goalie stole it, on finished Scores cards and one Last Night section | `public/app.js`, `public/lastnight/page.js` | `comeback.js`, `goalieSteal.js` |
| First NHL goal / point callouts (scores page goals, Game Stats goals; history from the player landing + game log, unmarked if unknown) | `public/firsts.js` | `firsts.js` |
| Goalie stole it (win, 30+ shots, save % 7+ above expected, team with less momentum and momentum time): goalie line on finished Scores cards, featured section on Last Night | `public/app.js`, `public/lastnight/page.js` | `goalieSteal.js` |
| Game page (box score, Game Story) | `public/game.html`, `public/game/` (`game.js` shell, `d0`..`d6-*` views, `d4-timeline.js` goals + penalties spine on Game Stats, `goalieMap.js` goalie goal map, `core.js` helpers, `rink.js`) | `gameDetail.js`, `momentum.js`, `sat.js`, `xg.js`, `impact.js`, `penalties.js`, `lineupAlert.js` |
| Pregame, prediction, odds, spread | `public/game/d0-pregame.js`, `d6-pregame.js` | `predict.js`, `matchup.js`, `modelContext.js`, `odds.js`, `spread.js` |
| Written preview and recap (article + storyline cards; two columns, phone tabs; rule-based, each card traced to its numbers, no AI calls; recap goals described from shots + tracking sprites) | `public/game/d6-storycols.js` (layout), `d6-recap.js` (recap, top of Game Story), preview on `d0-pregame.js` | `gameStory.js` (preview, wording helpers), `goalStory.js` (a goal in words) |
| Skater card | `public/player.html`, `public/player/skater.js`, `page.js`, `summary.js`, `athletic.js`, `dimpact.js`, `quick.js` | `skaterCard.js`, `player.js`, `playerLog.js`, `playerSummary.js`, `edgeSkater.js`, `dImpact.js` |
| Goalie card (3-year level, rest-of-season outlook, workload flag) | `public/player/goalie.js`, `goalieLevel.js` | `goalieCard.js`, `goalieXg.js`, `goalieLevel.js` |
| Momentum stats page (4 groups: Leaders, Compare, Weak spots, Model) | `public/stats.html`, `public/stats/` (`views.js` builds the tabs; `?sec=` picks a card on the main page) | `statsNav.js` (tab map), `seasonStats.js`, `modelLab.js`, `momentumModel.js`, `compare.js`, `comparePlayers.js`, `deficiencies.js`, `areas.js` |
| Defense rating | `public/stats/defense.js`, `public/player/dimpact.js` | `rapm.js`, `defending.js`, `stints.js`, `dImpact.js` |
| Rookies (Momentum stats > Leaders > Rookies, `stats.html?view=rookies`): class of any season, draft round/pick, aging projection, comparable earlier rookies, goalie rookies | `public/rookies/` (`page.js`; `rookies.html` redirects to it) | `rookies.js` (data written by `scripts/rookies-data.js` into `seasons/<season>-rookies.json`; draft info/birth dates in `seed/rookie-bio.json`), `aging.js`, `agingBands.js` |
| Shareable cards (Share button → image: player game card, goalie game card, game card) | `public/share.js` (canvas renderer + share lightbox), buttons in `public/game/d5-scorecards.js` | `shareCards.js` (card specs; helpers from `public/game/` are handed in with `initShareCards`) |
| Steady / Streaky tag (skater card, under Game score: same end of the league, 15%, last season and this one, spread compared at his rating level) and Quiet stars (Last Night: top 30 by rating who rated under 6) | `public/player/skater.js`, `public/lastnight/page.js` | `form.js` (data written by `scripts/update-data.js` into `seasons/<season>-form.json`; 2025-26 spread pre-built in `seed/form/`) |
| Active point / goal streaks (Players page strip; games appeared in; past the recent file's 10 games it reads `plog/<id>.json`) | `public/players/page.js` | `streaks.js` |
| Milestones (Players > Milestones view: career marks close and recently reached; career totals from NHL landing, not our 2009-10+ files) | `public/players/page.js` | `milestones.js` (data written by `scripts/milestones-data.js` into `seasons/milestones.json`, cache `milestones-cache.json`) |
| Goal finder (`goals.html`, menu "Goals"): every goal since 2023-24 by player, zone, shot type, strength, situation, period or clock; clips back to back. First NHL goal / point filters read `public/goals/firsts.json` (seed; `node scripts/goals-data.js --firsts <season>`) plus `seasons/goal-firsts.json` from the data job | `public/goals/` (`page.js`, `goals.css`) | `goalFinder.js` (data written by `scripts/goals-data.js` into `seasons/<season>-goals.json`; past seasons pre-built in `seed/goals/`, rebuild with `node scripts/goals-data.js <season>`; bump `GOALS_VERSION` when the row shape changes) |
| Team pages (Lines tab = most-used 5v5 trios/D pairs, data in `seasons/<season>-lines.json`) | `public/team.html`, `public/team/page.js` | `teamPage.js`, `teamLines.js`, `stints.js`, `edge.js`, `deficiencies.js` |
| Standings | `public/standings.html`, `public/standings/` | `standings.js` |
| Goal replay, simulator | `public/replay.html` + `replay/page.js`, `public/game/replay.js`, `public/sim.html` + `sim/picker.js`, `public/game/sim.js` | `replay.js`, `replayShare.js`, `shotSpeed.js` (estimated shot speed and confidence, kept as hidden data on replays; do not display it, Dion found it not consistent enough) |
| Horns, radio, data delay | `public/horn.js`, `goalSeen.js`, `delay.js`, `audio/horns/` | `delayBuffer.js` |
| Video lightbox | `game/videoPlayer.js` (Brightcove in-page player, iframe fallback), sprite overlay `mountVideoOverlay` in `game/replay.js` | |
| Shared UI | `nav.js`/`nav.css` (menu; its Beta / Exit Beta link to and from `/test/` is `src/betaLink.js`), `modal.js` (all lightboxes), `teamPicker.js`, `hovertip.js` (hover cards, replaces every plain title tooltip; loaded by nav.js), `player/link.js` | |
| Data access | `public/data.js`, `config.js`, `player/store.js` | `nhlApi.js`, `pbpSlim.js` |

## Data and hosting

- GitHub Pages: `main` = production (site root), `develop` = test site (`/test/`). Both deploy from one run of `.github/workflows/publish.yml` on `main` (a push to `develop` just dispatches it).
- `scripts/update-data.js` saves scores and games as JSON on the `scores-data` branch. Season files (`seasons/<season>*.json`) live on `seasons-data`, built by `seasons.yml` / `defense.yml` and `scripts/backfill-*.js`; `seed/` holds pre-built past seasons.
- Live games come from the Cloudflare Worker in `worker/` (5 s cache for live games), deployed by `worker.yml`.
- `src/rookies.js` `ROOKIES_VERSION`: bump it when the rookies file shape or comparison rules change, so past seasons' `-rookies.json` rebuild.
- `src/seasonStats.js` `SEASON_VERSION`: bump it when the season file shape or rating math changes, so saved files rebuild.
- `scripts/stamp-assets.js` adds `?v=<commit>` to imports at deploy. Offline research scripts are in `scripts/*-lab/`.
- NHL API: no CORS (browser goes through the Worker or saved files); 429 on bursts (back off); in cloud sessions Node fetch needs `NODE_USE_ENV_PROXY=1`.

## House rules (from Dion)

- Labels: "S%" (not SH%), "NHL AVG" (not lg avg), ranks like "15th NHL" / "T1st NHL". Results: W/L, OTW/OTL, SOW/SOL.
- Metrics and spider charts use model-validated stats only (no giveaways, takeaways, hits, faceoffs). Defense = 5v5 adjusted shot attempts against, not goals against.
- Contrast: never fade to white; white text on a team color goes through `deepen()` / `onColor()` in `public/game/core.js`.
- Views on a page should not repeat the same info. Big redesigns start with a mockup for review, not code.
- Lightboxes are `<dialog>` via `public/modal.js` (keeps scroll position on iPhone Safari).
- Work on a branch, PR into `develop` (test site), then ship to `main`.

Design mockups, research findings and screenshots are not in this repo: they live in the project files folder, organized by feature (see its `INDEX.md`).
