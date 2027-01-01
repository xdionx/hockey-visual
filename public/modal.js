// Every lightbox on the site is a <dialog> opened with showModal(). This keeps them where the reader is:
// the dialog is pinned to the visible screen (nav.css: dialog:modal), and while one is open the page
// behind it can't scroll, so it can't drift away under the dialog or open off-screen after a scroll.
// Loaded by nav.js, which every page has.
//
// Phones are handled differently from desktop. Turning the page's overflow off (the desktop lock) makes
// iPhone Safari jump the page back to the top, so a highlight opened halfway down the page showed up
// "above" where the reader was. On touch screens the page keeps its overflow and its scroll place, and the
// lock instead cancels touch scrolling outside the dialog. Nothing on touch screens scrolls the page or
// moves the dialog by script while it opens: on iPad Safari that left the dialog and its backdrop drawn
// half off-screen and cropped (Dec 2026). The CSS (fixed, inset 0, margin auto) centres it on its own.
const root = document.documentElement;
const touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
let locked = false, savedY = 0;

// Touch lock: the dialog itself can still scroll (nav.css gives it overscroll-behavior: contain).
function blockTouch(e) {
  if (e.touches && e.touches.length > 1) return; // leave pinch zoom alone
  const dlg = e.target.closest?.('dialog[open]');
  if (dlg) {
    if (e.target.closest('input, textarea, select')) return; // sliders (replay scrubber) keep working
    for (let el = e.target; el && el !== dlg.parentElement; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (el.scrollHeight > el.clientHeight + 1 && /(auto|scroll)/.test(cs.overflowY)) return; // a list inside the dialog scrolls
      if (el.scrollWidth > el.clientWidth + 1 && /(auto|scroll)/.test(cs.overflowX)) return; // so does a wide table
    }
  }
  if (e.cancelable) e.preventDefault();
}

// iPad / foldable Safari has still drawn a lightbox mostly above the screen. If the open dialog's middle is outside what is
// visible, slide it back. Does nothing when it opened where it should (and nothing while pinch-zoomed).
function rescue() {
  const vv = window.visualViewport;
  if (vv && Math.abs(vv.scale - 1) > 0.01) return;
  const top = vv?.offsetTop ?? 0, height = vv?.height ?? innerHeight;
  for (const dlg of document.querySelectorAll('dialog[open]')) {
    const was = Number(dlg.dataset.rescued) || 0, r = dlg.getBoundingClientRect();
    const mid = r.top + r.height / 2;
    if (!r.height || (mid >= top && mid <= top + height)) continue;
    const move = Math.round(was + top + height / 2 - mid);
    dlg.dataset.rescued = move;
    dlg.style.translate = `0 ${move}px`;
  }
}
function release() {
  for (const dlg of document.querySelectorAll('dialog[data-rescued]:not([open])')) { dlg.style.translate = ''; delete dlg.dataset.rescued; }
}

function sync() {
  release();
  const open = !!document.querySelector('dialog[open]');
  if (open === locked) return;
  locked = open;
  if (open) {
    if (touch) {
      document.addEventListener('touchmove', blockTouch, { passive: false });
      for (const ms of [50, 400, 1200]) setTimeout(rescue, ms); // the player and its bar load after opening
    } else {
      // Keep the layout from jumping sideways when the scrollbar goes away (desktop).
      const bar = innerWidth - root.clientWidth;
      if (bar > 0) document.body.style.paddingRight = `${bar}px`;
      savedY = window.scrollY; // put the reader back on close if the browser jumps when overflow toggles
      root.classList.add('hv-modal-open');
    }
  } else if (touch) {
    document.removeEventListener('touchmove', blockTouch, { passive: false });
  } else {
    root.classList.remove('hv-modal-open');
    document.body.style.paddingRight = '';
    if (Math.abs(window.scrollY - savedY) > 2) window.scrollTo(0, savedY);
  }
}

// showModal() and close() both flip the dialog's open attribute, whoever calls them.
new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['open'], subtree: true, childList: true });
document.addEventListener('close', sync, true);
