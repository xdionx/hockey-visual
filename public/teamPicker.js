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
  const sorted = [...teams].sort((x, y) => x.a.localeCompare(y.a));
  const item = (t) => `<a href="#" data-tp="${esc(t.a)}" class="tp-i${t.a === current ? ' tp-cur' : ''}" style="--team:${esc(color(t.a))}"${t.a === current ? ' aria-current="true"' : ''}>${tpLogo(t.a)}<b>${esc(t.a)}</b>${t.sub ? `<small>${esc(t.sub)}</small>` : ''}</a>`;
  dlg.innerHTML = `<div class="tp-h"><b>${esc(title)}</b><button type="button" class="tp-x" aria-label="Close">&times;</button></div>
    <div class="tp-g">${all ? `<a href="#" data-tp="" class="tp-i tp-all${current === '' ? ' tp-cur' : ''}"${current === '' ? ' aria-current="true"' : ''}><b>${esc(all)}</b></a>` : ''}${sorted.map(item).join('')}</div>`;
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
  };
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
      onPick: (v) => { sel.value = v; paint(); sel.dispatchEvent(new Event('change', { bubbles: true })); btn.focus(); },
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
