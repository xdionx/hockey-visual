// Every lightbox on the site is a <dialog> opened with showModal(). This keeps them where the reader is:
// the dialog is pinned to the visible screen (nav.css: dialog:modal), and while one is open the page
// behind it can't scroll, so it can't drift away under the dialog or open off-screen after a scroll.
// Loaded by nav.js, which every page has.
const root = document.documentElement;
let locked = false, savedY = 0;

function sync() {
  const open = !!document.querySelector('dialog[open]');
  if (open === locked) return;
  locked = open;
  if (open) {
    savedY = window.scrollY; // some phone browsers jump to the top when the page's overflow toggles; put the reader back on close
    // Keep the layout from jumping sideways when the scrollbar goes away (desktop).
    const bar = innerWidth - root.clientWidth;
    if (bar > 0) document.body.style.paddingRight = `${bar}px`;
    root.classList.add('hv-modal-open');
  } else {
    root.classList.remove('hv-modal-open');
    document.body.style.paddingRight = '';
    if (Math.abs(window.scrollY - savedY) > 2) window.scrollTo(0, savedY);
  }
}

// showModal() and close() both flip the dialog's open attribute, whoever calls them.
new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['open'], subtree: true, childList: true });
document.addEventListener('close', sync, true);
