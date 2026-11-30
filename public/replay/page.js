// Standalone goal replay: replay.html?game=<gameId>&goal=<eventId>. The page people land on from a shared link.
import { getData } from '../data.js';
import { teamColors } from '../game/core.js';
import { iceKey } from '../game/rink.js';
import { loadReplay, mountReplay, replayHead, replayTitleHtml, replayTitleText, shareReplay, parseReplayParams } from '../game/replay.js';

const q = (s) => document.querySelector(s);
const frame = q('#rpp-frame');
const fail = (text) => { q('#rpp-title').textContent = 'Goal replay'; frame.innerHTML = `<p class="rp-msg">${text}</p>`; };

const ids = parseReplayParams(location.search);
if (!ids) fail('This replay link is missing the game or goal.');
else {
  const replayId = `${ids.game}/${ids.goal}`;
  try {
    const game = await getData(`games/${ids.game}.json`);
    const g = game?.scoring?.find((x) => x.replay === replayId);
    if (!g) throw new Error('goal not found');
    const head = replayHead(game, g), c = teamColors(game, { dark: true });
    q('#rpp-title').innerHTML = replayTitleHtml(head);
    document.title = replayTitleText(head);
    q('#rpp-box').href = `game.html?id=${ids.game}`; q('#rpp-box').hidden = false;
    q('#rpp-share').hidden = false; q('#rpp-share').addEventListener('click', () => shareReplay(replayId, head));
    const roster = [...game.players.away.forwards, ...game.players.away.defense, ...game.players.away.goalies, ...game.players.home.forwards, ...game.players.home.defense, ...game.players.home.goalies].map((p) => [p.id, p.name, p.position, p.headshot ?? null]);
    const data = await loadReplay(replayId);
    frame.innerHTML = '';
    mountReplay(frame, data, {
      ice: iceKey(game), scorerId: g.scorer.id, colors: { [game.away.abbrev]: c.away, [game.home.abbrev]: c.home },
      names: [[g.scorer.id, g.scorer.name], ...g.assists.map((a) => [a.id, `${a.name} (A)`])], roster, head,
    });
  } catch {
    fail(`The replay isn't available here.${ids ? ` <a href="game.html?id=${ids.game}">Open the box score</a>` : ''}`);
  }
}
