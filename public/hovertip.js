// Site-wide hover card (installed by nav.js on every page; design: project files hot-hand/ mockup). It takes over every plain
// browser tooltip: HTML title="..." and SVG <title> children are moved into data-tip the first time the mouse reaches them, so the
// browser's slow unstyled tooltip never shows. New code can set data-tip directly.
// Text format, one line each: the first line is bold; "~text" is small and muted; "Label¦value" rows (after a heading and a
// definition line) are listed as a table; everything else is plain. Shows after a short hold on hover and on keyboard focus;
// on touch a tap toggles it (links keep working), a tap elsewhere or scrolling closes it.
import { esc } from './game/core.js';

let box = null, cur = null, timer = null;

function html(text) {
  const lines = String(text).split('\n');
  if (lines.some((l) => l.includes('¦'))) {
    const rows = lines.filter((l) => l.includes('¦')).map((l) => l.split('¦'));
    const head = lines.filter((l) => !l.includes('¦'));
    return `<b>${esc(head[0] ?? '')}</b>${head.slice(1).map((l) => `<div>${esc(l)}</div>`).join('')}<dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v ?? '')}</dd>`).join('')}</dl>`;
  }
  return lines.map((l, i) => (lines.length > 1 && i === 0 ? `<b>${esc(l)}</b>` : l.startsWith('~') ? `<div class="ht-m">${esc(l.slice(1).trim())}</div>` : `<div>${esc(l)}</div>`)).join('');
}

function hide() { clearTimeout(timer); timer = null; if (box) box.hidden = true; cur = null; }
function show(el) {
  const text = el.dataset.tip;
  if (!text && !el.dataset.tipHtml) return;
  if (!box) { box = document.createElement('div'); box.className = 'ht-tip'; box.setAttribute('role', 'tooltip'); box.hidden = true; }
  const host = document.querySelector('dialog[open]') ?? document.body; // a lightbox (dialog) is above everything else
  if (box.parentNode !== host) host.append(box);
  cur = el;
  box.innerHTML = html(text) + (el.dataset.tipHtml ?? ''); // tipHtml: trusted markup built by our own code (hothand.js graph)
  box.hidden = false;
  const r = el.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight;
  const left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
  const above = r.top - 8 - h >= 8;
  box.style.left = `${left}px`;
  box.style.top = `${above ? r.top - 8 - h : r.bottom + 8}px`;
}

/** The element under the pointer that carries a tooltip, after moving native titles (its own and its ancestors') into data-tip. */
function target(e) {
  const start = e.target;
  if (!(start instanceof Element)) return null;
  let found = null;
  for (let n = start, i = 0; n && n !== document.body && i < 6; n = n.parentElement, i++) {
    if (n.hasAttribute('title')) { const t = n.getAttribute('title'); n.removeAttribute('title'); if (t.trim() && !n.dataset.tip) n.dataset.tip = t; }
    const svgTitle = n.namespaceURI === 'http://www.w3.org/2000/svg' ? [...n.children].find((c) => c.localName === 'title') : null;
    if (svgTitle) { if (svgTitle.textContent.trim() && !n.dataset.tip) n.dataset.tip = svgTitle.textContent.trim(); svgTitle.remove(); }
    if (!found && (n.dataset.tip || n.dataset.tipHtml)) found = n; // the closest tooltip wins, but keep stripping ancestors' titles so the browser's own never shows
  }
  return found;
}

if (typeof document !== 'undefined' && !window.__hovertip) {
  window.__hovertip = true;
  const canHover = () => matchMedia('(hover: hover)').matches;
  document.addEventListener('mouseover', (e) => {
    if (!canHover()) return;
    if (e.target instanceof Element && e.target.closest('.goal-mark')) { hide(); return; } // goals have their own card (d4-analytics.js)
    const el = target(e);
    if (el === cur) return;
    hide();
    if (el) timer = setTimeout(() => show(el), 250);
  });
  document.addEventListener('mouseout', (e) => { if (cur && !cur.contains(e.relatedTarget)) hide(); else if (timer && !e.relatedTarget) hide(); });
  document.addEventListener('focusin', (e) => { const el = target(e); if (el) show(el); });
  document.addEventListener('focusout', hide);
  document.addEventListener('click', (e) => {
    if (canHover()) return;
    const el = target(e);
    if (!el) { hide(); return; }
    if (el.closest('a, button') && !el.matches('.hh, .hform')) return; // taps on links and buttons do their job
    e.preventDefault();
    cur === el ? hide() : show(el);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  addEventListener('scroll', hide, { passive: true, capture: true });
}
