// The site's team picker: a native <dialog> (same pattern as the other lightboxes, see modal.js) listing teams as
// logo + tricode in two columns, current team highlighted. Two ways to use it, both loaded by nav.js on every page:
//  - openTeamPicker({ teams, current, all, onPick }) for pages that build their own control (the team page).
//  - Any <select aria-label="Team"> is upgraded automatically: the select stays as the source of truth (hidden), a
//    button replaces it on screen, and choosing a team sets the select and fires its normal 'change' event, so
//    each page's existing handlers keep working. Selects added later (pages re-render) are picked up too.
const logoUrl = (a) => `https://assets.nhle.com/logos/nhl/svg/${a}_dark.svg`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Team logo with a text fallback when the image can't load. */
export const tpLogo = (a, cls = 'tp-logo') => `<img class="${cls}" src="${esc(logoUrl(a))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`;

let colorOf = null;
let float = null; // pinned copy of the team button, see the end of this file
async function colors() {
  if (!colorOf) { try { colorOf = (await import('./game/core.js')).teamColor; } catch { colorOf = () => '#64748b'; } }
  return colorOf;
}

/** teams: [{ a, sub? }] (sub = small text such as a record). all: label for an "all teams" tile (value ''). onPick(abbrev or ''). */
export async function openTeamPicker({ teams, current = '', all = null, title = 'Choose a team', onPick }) {
  const color = await colors();
  let dlg = document.getElementById('tp-dialog');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'tp-dialog';
    dlg.className = 'tp-dlg';
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) return dlg.close(); // backdrop
      const it = e.target.closest('[data-tp]');
      if (!it) return;
      e.preventDefault();
      const pick = dlg._onPick;
      dlg.close();
      pick?.(it.dataset.tp);
    });
    document.body.append(dlg);
  }
  dlg._onPick = onPick;
  // Optional t.group (e.g. conference): teams are listed A to Z inside each group, under a heading. Without it, one A to Z list.
  const sorted = [...teams].sort((x, y) => (x.group || '').localeCompare(y.group || '') || x.a.localeCompare(y.a));
  const item = (t) => `<a href="#" data-tp="${esc(t.a)}" class="tp-i${t.a === current ? ' tp-cur' : ''}" style="--team:${esc(color(t.a))}"${t.a === current ? ' aria-current="true"' : ''}>${tpLogo(t.a)}<b>${esc(t.a)}</b>${t.sub ? `<small>${esc(t.sub)}</small>` : ''}</a>`;
  dlg.innerHTML = `<div class="tp-h"><b>${esc(title)}</b><button type="button" class="tp-x" aria-label="Close">&times;</button></div>
    <div class="tp-g">${all ? `<a href="#" data-tp="" class="tp-i tp-all${current === '' ? ' tp-cur' : ''}"${current === '' ? ' aria-current="true"' : ''}><b>${esc(all)}</b></a>` : ''}${sorted.map((t, i) => (t.group && t.group !== sorted[i - 1]?.group ? `<div class="tp-gh">${esc(t.group)}</div>` : '') + item(t)).join('')}</div>`;
  dlg.querySelector('.tp-x').addEventListener('click', () => dlg.close());
  dlg.showModal();
  dlg.querySelector('.tp-cur')?.scrollIntoView({ block: 'center' });
}

function enhance(sel) {
  if (sel.dataset.tp) return;
  sel.dataset.tp = '1';
  const btn = document.createElement('button');
  sel._tpBtn = btn;
  btn.type = 'button';
  btn.className = 'tp-btn';
  btn.setAttribute('aria-haspopup', 'dialog');
  const paint = () => {
    const o = sel.selectedOptions[0];
    const v = sel.value;
    btn.innerHTML = v ? `${tpLogo(v)}<b>${esc(v)}</b><i aria-hidden="true">&#9662;</i>` : `<b>${esc(o?.textContent || 'All teams')}</b><i aria-hidden="true">&#9662;</i>`;
    btn.setAttribute('aria-label', `Team: ${v || o?.textContent || 'all'}. Choose a team`);
    btn.disabled = sel.disabled;
    if (btn === liveBtn()) paintFloat();
  };
  sel._tpPaint = paint;
  paint();
  sel.classList.add('tp-native');
  sel.tabIndex = -1;
  sel.setAttribute('aria-hidden', 'true');
  sel.after(btn);
  btn.addEventListener('click', () => {
    const opts = [...sel.options];
    const allOpt = opts.find((o) => o.value === '');
    openTeamPicker({
      teams: opts.filter((o) => o.value).map((o) => ({ a: o.value })),
      current: sel.value,
      all: allOpt ? allOpt.textContent : null,
      onPick: (v) => {
        const keep = anchor();
        sel.value = v; paint(); sel.dispatchEvent(new Event('change', { bubbles: true })); btn.focus({ preventScroll: true });
        holdPlace(keep);
      },
    });
  });
}

const isTeamSelect = (n) => n.matches?.('select[aria-label="Team"]');

// Pages re-render after a pick and then call .focus() on the (new) team select to keep keyboard focus in place.
// On iPhone, focusing a <select> opens the native wheel/list picker, so the old list popped up right after choosing
// a team. Send that focus to the picker button instead (enhancing the select first if the observer hasn't yet).
const nativeFocus = HTMLSelectElement.prototype.focus;
HTMLSelectElement.prototype.focus = function focus(opts) {
  if (isTeamSelect(this) && this.isConnected) {
    enhance(this);
    if (this._tpBtn) return this._tpBtn.focus(opts);
  }
  return nativeFocus.call(this, opts);
};
function scan(root) {
  if (isTeamSelect(root)) enhance(root);
  root.querySelectorAll?.('select[aria-label="Team"]').forEach(enhance);
}
scan(document);
new MutationObserver((muts) => {
  for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) scan(n);
}).observe(document.body ?? document.documentElement, { childList: true, subtree: true });

// ---- Pinned switcher and keeping the reader's place (Dion, 2026-12-05: on every page with a team selector) ----
// When the page's team button scrolls up out of view, a copy of it stays pinned under the site menu. Picking a team
// (from either) keeps the section the reader was looking at in the same spot on screen after the page re-renders.
const NAV_H = 54;
/** The team button the reader is using: the first one on the page that is shown. */
function liveBtn() { return [...document.querySelectorAll('.tp-btn')].find((b) => b.isConnected && b.offsetParent && !b.closest('dialog')) ?? null; }
function paintFloat() {
  const b = liveBtn();
  if (!float || !b) return;
  float.innerHTML = `<span>Team</span>${b.innerHTML}`;
  float.disabled = b.disabled;
}
function updateFloat() {
  const b = liveBtn();
  const hide = !b || b.getBoundingClientRect().bottom > NAV_H + 4 || !!document.querySelector('dialog[open]');
  if (hide) { float?.classList.remove('tp-on'); return; }
  if (!float) {
    float = document.createElement('button');
    float.type = 'button';
    float.className = 'tp-btn tp-float';
    float.setAttribute('aria-label', 'Choose a team');
    float.addEventListener('click', () => liveBtn()?.click());
    document.body.append(float);
  }
  paintFloat();
  float.classList.add('tp-on');
}
let ticking = false;
const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(() => { ticking = false; updateFloat(); }); } };
addEventListener('scroll', onScroll, { passive: true });
addEventListener('resize', onScroll);
new MutationObserver(onScroll).observe(document.body ?? document.documentElement, { childList: true, subtree: true });

/** Headings a page can be scrolled back to. */
const marks = () => [...document.querySelectorAll('main h2, main h3, section h2, section h3, [data-anchor]')].filter((el) => el.offsetParent && !el.closest('dialog, .hv-nav'));
const tidy = (t) => t.replace(/\s+/g, ' ').trim();
/** The heading the reader is on: the last one whose top has passed just under the menu, and where it sits. */
export function anchor() {
  if (window.scrollY < 40) return null;
  const list = marks();
  let i = -1;
  list.forEach((el, k) => { if (el.getBoundingClientRect().top <= NAV_H + 80) i = k; });
  if (i < 0) return null;
  return { text: tidy(list[i].textContent), i, n: list.length, off: list[i].getBoundingClientRect().top };
}
function goBack(keep) {
  const list = marks();
  const el = list.find((x) => tidy(x.textContent) === keep.text) ?? list[Math.min(keep.i, list.length - 1)];
  if (!el) return;
  const dy = el.getBoundingClientRect().top - keep.off;
  if (Math.abs(dy) > 1) window.scrollTo({ top: window.scrollY + dy });
}
/** Pages re-render on 'change' (some after loading data), so keep putting the heading back for a moment, until the reader scrolls. */
export function holdPlace(keep) {
  if (!keep) return;
  let stop = false;
  const end = () => { stop = true; removeEventListener('wheel', end); removeEventListener('touchstart', end); };
  addEventListener('wheel', end, { passive: true, once: true });
  addEventListener('touchstart', end, { passive: true, once: true });
  // modal.js restores the old scroll position when the dialog closes; run after it.
  const t0 = performance.now();
  const step = () => { if (stop) return; goBack(keep); if (performance.now() - t0 < 1500) requestAnimationFrame(step); else end(); };
  setTimeout(step, 0);
}
