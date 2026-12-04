// Every lightbox on the site is a <dialog> opened with showModal(). This keeps them where the reader is:
// the dialog is pinned to the visible screen (nav.css: dialog:modal), and while one is open the page
// behind it can't scroll, so it can't drift away under the dialog or open off-screen after a scroll.
// Loaded by nav.js, which every page has.
//
// Phones are handled differently from desktop. Turning the page's overflow off (the desktop lock) makes
// iPhone Safari jump the page back to the top, so a highlight opened halfway down the page showed up
// "above" where the reader was. On touch screens the page keeps its overflow and its scroll place, and the
// lock instead cancels touch scrolling outside the dialog. As a last guard, a dialog that still ends up
// outside the visible screen (iOS toolbars, pinch zoom, the radio's page frame) is moved into it.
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

/** If an open dialog is not on the visible screen, centre it in the visible part of the viewport. */
export function keepInView(dlg) {
  if (!dlg?.open) return;
  dlg.style.removeProperty('top'); dlg.style.removeProperty('bottom'); dlg.style.removeProperty('margin-top'); dlg.style.removeProperty('margin-bottom');
  const vv = window.visualViewport;
  const top = vv ? vv.offsetTop : 0, h = vv ? vv.height : window.innerHeight;
  const r = dlg.getBoundingClientRect();
  if (r.height === 0) return;
  const visible = Math.min(r.bottom, top + h) - Math.max(r.top, top);
  if (visible >= Math.min(r.height, h) - 2) return; // fully on screen (or as much as fits)
  dlg.style.setProperty('top', `${Math.round(top + Math.max(12, (h - r.height) / 2))}px`);
  dlg.style.setProperty('bottom', 'auto');
  dlg.style.setProperty('margin-top', '0');
  dlg.style.setProperty('margin-bottom', '0');
}

function placeAll() { for (const d of document.querySelectorAll('dialog[open]')) keepInView(d); }

function sync() {
  const open = !!document.querySelector('dialog[open]');
  if (open) requestAnimationFrame(placeAll);
  if (open === locked) return;
  locked = open;
  if (open) {
    savedY = window.scrollY;
    if (touch) {
      document.addEventListener('touchmove', blockTouch, { passive: false });
    } else {
      // Keep the layout from jumping sideways when the scrollbar goes away (desktop).
      const bar = innerWidth - root.clientWidth;
      if (bar > 0) document.body.style.paddingRight = `${bar}px`;
      root.classList.add('hv-modal-open');
    }
    // Some phone browsers still jump on open: put the reader back where they were.
    requestAnimationFrame(() => { if (locked && Math.abs(window.scrollY - savedY) > 2) { window.scrollTo(0, savedY); placeAll(); } });
  } else {
    document.removeEventListener('touchmove', blockTouch, { passive: false });
    root.classList.remove('hv-modal-open');
    document.body.style.paddingRight = '';
    if (Math.abs(window.scrollY - savedY) > 2) window.scrollTo(0, savedY);
  }
}

// showModal() and close() both flip the dialog's open attribute, whoever calls them.
new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['open'], subtree: true, childList: true });
document.addEventListener('close', sync, true);
// Toolbars showing/hiding, rotation, or zoom move the visible screen: keep an open dialog in it.
window.visualViewport?.addEventListener('resize', () => locked && placeAll());
window.addEventListener('orientationchange', () => locked && setTimeout(placeAll, 300));
