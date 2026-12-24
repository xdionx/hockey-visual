// Plays an NHL clip in a video lightbox with Brightcove's in-page player, so the page can read and control it: the goal sprite
// overlay follows the video's clock, waits out ads, pauses with it and rewinds it without reloading (no second ad).
// If that player can't load, the clip falls back to Brightcove's iframe embed, which can't be read or controlled: its "clock"
// is then just the time since the frame loaded.
const BASE = 'https://players.brightcove.net/6415718365001/EXtG1xJ7H_default';
const LOAD_MS = 8000;

let script = null;
function loadScript() {
  script ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = `${BASE}/index.min.js`;
    s.onload = () => (window.bc ? resolve() : reject(new Error('no player')));
    s.onerror = () => { script = null; s.remove(); reject(new Error('player script failed')); };
    document.head.appendChild(s);
  });
  return script;
}

/** Stop and remove whatever clip `frame` is playing. Call it before the frame's content is replaced. */
export function stopClip(frame) {
  frame.hvClip?.dispose();
  frame.hvClip = null;
}

/**
 * Start the clip in `frame` and return its handle (also kept as frame.hvClip):
 * time() = seconds into the clip itself, null until it is showing (loading, or an ad is on); controllable; paused(), play(), pause(), restart().
 */
export function playClip(frame, videoId, title, { onEnded } = {}) {
  stopClip(frame);
  let player = null, el = null, iframe = null, dead = false, started = false, loadedAt = null, timer = 0;
  const inAd = () => !!player?.ads?.isInAdMode?.();
  const fallback = () => {
    if (dead || iframe) return;
    clearTimeout(timer);
    try { player?.dispose(); } catch { /* already gone */ }
    player = null; el?.remove();
    iframe = document.createElement('iframe');
    iframe.title = title;
    iframe.allow = 'autoplay; fullscreen; encrypted-media; picture-in-picture';
    iframe.allowFullscreen = true;
    iframe.addEventListener('load', () => { loadedAt = performance.now(); });
    iframe.src = `${BASE}/index.html?videoId=${encodeURIComponent(videoId)}&autoplay=true`;
    frame.prepend(iframe);
    clip.controllable = false;
  };
  const clip = {
    controllable: true,
    time() {
      if (iframe) return loadedAt == null ? null : (performance.now() - loadedAt) / 1000;
      if (!player || inAd()) return null;
      if (!player.paused() && player.currentTime() > 0) started = true;
      return started ? player.currentTime() : null;
    },
    paused: () => !!player?.paused(),
    play: () => { player?.play()?.catch(() => {}); },
    pause: () => { player?.pause(); },
    restart() {
      if (iframe) { loadedAt = null; iframe.src = `${iframe.src}`; return; }
      if (!player || inAd()) return;
      player.currentTime(0);
      clip.play();
    },
    dispose() {
      dead = true;
      clearTimeout(timer);
      try { player?.dispose(); } catch { /* already gone */ }
      player = null; el?.remove(); iframe?.remove();
    },
  };
  frame.hvClip = clip;
  loadScript().then(() => {
    if (dead) return;
    el = document.createElement('video-js');
    for (const [k, v] of Object.entries({ 'data-account': '6415718365001', 'data-player': 'EXtG1xJ7H', 'data-embed': 'default', 'data-video-id': videoId, class: 'video-js', controls: '', playsinline: '', 'aria-label': title })) el.setAttribute(k, v);
    frame.prepend(el);
    player = window.bc(el);
    player.autoplay('any'); // with sound if the browser allows it, else muted
    // Only a player that never got the clip's details falls back: any later playback error would hit the iframe too.
    const giveUp = () => { if (!player?.mediainfo) fallback(); };
    if (onEnded) player.on('ended', () => { if (!dead && !inAd()) onEnded(); });
    player.on('error', giveUp);
    player.on('loadedmetadata', () => clearTimeout(timer));
    timer = setTimeout(giveUp, LOAD_MS);
  }).catch(fallback);
  return clip;
}
