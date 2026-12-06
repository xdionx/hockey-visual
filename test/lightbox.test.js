import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');

test('every page with a lightbox loads the modal lock, so it opens on the visible screen', () => {
  const pages = readdirSync(new URL('../public/', import.meta.url)).filter((f) => f.endsWith('.html'));
  const withDialog = pages.filter((f) => read(f).includes('<dialog'));
  assert.ok(withDialog.length >= 3, 'game, index and player pages have lightboxes');
  for (const f of withDialog) {
    assert.match(read(f), /nav\.js/, `${f} loads nav.js (which loads modal.js)`);
    assert.match(read(f), /nav\.css/, `${f} loads nav.css`);
  }
  assert.match(read('nav.js'), /import '\.\/modal\.js'/);
});

test('modal dialogs are pinned to the viewport, centred, and lock the page behind them', () => {
  const css = read('nav.css');
  assert.match(css, /dialog:modal\s*\{[^}]*position:\s*fixed[^}]*inset:\s*0[^}]*margin:\s*auto/);
  assert.match(css, /dialog:modal\s*\{[^}]*max-height:\s*calc\(100dvh/);
  assert.match(css, /html\.hv-modal-open,\s*html\.hv-modal-open body\s*\{\s*overflow:\s*hidden/);
  const js = read('modal.js');
  assert.match(js, /hv-modal-open/);
  assert.match(js, /scrollTo\(0, savedY\)/); // the reader's place is restored when the dialog closes
});

test('phones lock scrolling without turning the page overflow off (iPhone Safari jumps to the top)', () => {
  const js = read('modal.js');
  assert.match(js, /pointer: coarse/);
  assert.match(js, /addEventListener\('touchmove', blockTouch, \{ passive: false \}\)/);
  assert.match(js, /removeEventListener\('touchmove', blockTouch/);
  // the overflow lock is the desktop branch only
  assert.match(js, /if \(touch\) \{[\s\S]*?\} else \{[\s\S]*?hv-modal-open/);
  // nothing moves the dialog or scrolls the page by script on touch screens (iPad Safari drew it cropped)
  assert.doesNotMatch(js, /style\.setProperty\('top'/);
  const touchBranch = js.slice(js.indexOf('if (touch) {'), js.indexOf('} else {', js.indexOf('if (touch) {')));
  assert.doesNotMatch(touchBranch, /scrollTo/);
});

test('the replay lightbox is a plain dialog opened with showModal, with no positioning of its own', () => {
  const core = read('game/core.js');
  assert.match(core, /lb\.showModal\(\)/);
  for (const f of ['game/game.css', 'game/replay.js']) {
    const src = read(f);
    assert.doesNotMatch(src.split('\n').filter((l) => /\.lightbox\b|#lightbox/.test(l)).join('\n'), /position\s*:\s*(absolute|relative|static)/, `${f} must not reposition the lightbox`);
  }
});
