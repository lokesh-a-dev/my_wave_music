/* Phone: iPhone-style navigation.
   - Swipe left / right anywhere on a main tab page to move to the next / previous tab: the page follows
     your finger and the glass tab highlight slides with it.
   - On an inner page (a playlist, a mix…), swipe right to go back.
   Horizontal scrollers (carousels, chips, sliders), the TV player and text boxes keep their own swipes. */
const TABS = ['home', 'tv', 'anime', 'search', 'library'];
const GROUP = { videos: 'home', movies: 'tv' };   // Videos lives under the Music tab, Movies under Watch
const innerAnime = () => /^#\/anime\/\d/.test(location.hash);
const hrefOf = k => tabsEl()?.querySelectorAll('a[data-nav]')[k]?.getAttribute('href') || '#/' + TABS[k];
const phone = () => matchMedia('(max-width: 860px)').matches;
const view = () => document.getElementById('view');
const tabsEl = () => document.getElementById('tabs');
const routeName = () => { const n = (location.hash.slice(2) || 'home').split(/[/?]/)[0] || 'home'; return GROUP[n] || n; };
const tabIndex = () => { const i = innerAnime() ? -1 : TABS.indexOf(routeName()); if (i >= 0) return i; const on = tabsEl()?.querySelector('a.on'); return on ? TABS.indexOf(on.dataset.nav) : -1; };

let ind = null;
function indicator() {
  const t = tabsEl(); if (!t) return null;
  if (!ind || !ind.isConnected) { ind = document.createElement('i'); ind.className = 'tabind'; ind.setAttribute('aria-hidden', 'true'); t.prepend(ind); }
  return ind;
}
/** Put the glass highlight under tab i (can be fractional while dragging). */
let placed = false;
function placeInd(i, drag) {
  const el = indicator(); if (!el || i < 0) { if (el) el.style.opacity = '0'; return; }
  el.style.opacity = '1';
  el.style.transition = drag || !placed ? 'none' : '';   // the very first placement just appears, it doesn't slide in from the left
  placed = true;
  el.style.transform = `translateX(${Math.max(0, Math.min(TABS.length - 1, i)) * 100}%)`;
}
document.addEventListener('click', e => {   // a tap on a tab: the bubble starts sliding now, not after the page has loaded
  const a = e.target.closest?.('#tabs a[data-nav]'); if (!a || !phone()) return;
  const k = TABS.indexOf(a.dataset.nav); if (k >= 0) placeInd(k);
}, true);
addEventListener('hashchange', () => setTimeout(() => placeInd(tabIndex()), 0));
addEventListener('resize', () => placeInd(tabIndex()));
setTimeout(() => placeInd(tabIndex()), 0);

/** Is this touch inside something that scrolls sideways itself (or must not be swiped)? */
function ownSwipe(t) {
  const v = view();
  for (let el = t; el && el !== v && el !== document.body; el = el.parentElement) {   // (the page itself is not a sideways scroller)
    if (el.matches?.('input,textarea,select,[contenteditable],.tvbox,#tvbox,#tvmini,#ytwrap,.np-in,.modal,.menu,#selbar,#bar,#tabs,.dh,[data-noswipe]')) return true;
    if (el.scrollWidth > el.clientWidth + 4) { const ox = getComputedStyle(el).overflowX; if (ox === 'auto' || ox === 'scroll') return true; }
  }
  return false;
}

let x0 = 0, y0 = 0, t0 = 0, dx = 0, mode = '', from = -1, inner = false;
document.addEventListener('touchstart', e => {
  mode = '';
  if (!phone() || e.touches.length !== 1 || document.body.classList.contains('selmode') || document.body.classList.contains('np-on') || document.body.classList.contains('tvland') || document.body.classList.contains('vfull')) return;
  const v = view(); if (!v || !v.contains(e.target) || ownSwipe(e.target)) return;
  const p = e.touches[0]; x0 = p.clientX; y0 = p.clientY; t0 = Date.now(); dx = 0;
  from = TABS.indexOf(routeName()); inner = from < 0 || innerAnime();
  mode = 'maybe';
}, { passive: true });
document.addEventListener('touchmove', e => {
  if (!mode) return;
  const p = e.touches[0], mx = p.clientX - x0, my = p.clientY - y0;
  if (mode === 'maybe') {
    if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { mode = ''; return; }   // scrolling the page
    if (Math.abs(mx) < 14 || Math.abs(mx) < Math.abs(my) * 1.4) return;
    if (inner ? mx < 0 : (mx < 0 ? from >= TABS.length - 1 : from <= 0)) { mode = ''; return; }   // nothing that way
    mode = 'drag'; view().classList.add('swiping');
  }
  dx = mx;
  const w = innerWidth, edge = inner ? 0.9 : (dx < 0 ? from >= TABS.length - 1 : from <= 0) ? 0.25 : 0.9;
  view().style.transform = `translateX(${dx * edge}px)`;
  view().style.opacity = String(1 - Math.min(0.35, Math.abs(dx) / w * 0.5));
  if (!inner) placeInd(from - dx / w, true);
}, { passive: true });
document.addEventListener('touchend', finish, { passive: true });
document.addEventListener('touchcancel', () => { if (mode === 'drag') snapBack(); mode = ''; }, { passive: true });

function snapBack() {
  const v = view(); v.classList.remove('swiping');
  v.style.transition = 'transform .32s cubic-bezier(.2,.9,.25,1), opacity .25s'; v.style.transform = ''; v.style.opacity = '';
  setTimeout(() => { v.style.transition = ''; }, 340);
  placeInd(tabIndex());
}
function finish() {
  if (mode !== 'drag') { mode = ''; return; }
  mode = '';
  const w = innerWidth, speed = Math.abs(dx) / Math.max(1, Date.now() - t0);
  const go = Math.abs(dx) > w * 0.28 || (speed > 0.45 && Math.abs(dx) > 40);
  if (!go) return snapBack();
  const dir = dx < 0 ? 1 : -1, v = view();
  v.style.transition = 'transform .2s cubic-bezier(.4,0,1,1), opacity .2s';
  v.style.transform = `translateX(${-dir * w * 0.6}px)`; v.style.opacity = '0';
  navigator.vibrate?.(8);
  setTimeout(() => {
    v.style.transition = 'none'; v.style.transform = `translateX(${dir * w * 0.35}px)`;
    if (inner) history.back(); else location.hash = hrefOf(from + dir);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      v.style.transition = 'transform .38s cubic-bezier(.2,.9,.25,1), opacity .3s'; v.style.transform = ''; v.style.opacity = '';
      v.classList.remove('swiping');
      setTimeout(() => { v.style.transition = ''; }, 400);
    }));
  }, 190);
}

/* ---- slide your finger along the tab bar: a glass bubble follows it, lift to switch ---- */
(() => {
  const bar = () => tabsEl();
  let down = false, id = -1, moved = false, startX = 0;
  const idx = x => { const r = bar().getBoundingClientRect(), pad = 5, w = (r.width - pad * 2) / TABS.length; return Math.max(0, Math.min(TABS.length - 1, (x - r.left - pad) / w - 0.5)); };
  document.addEventListener('pointerdown', e => {
    if (!phone() || !e.target.closest('#tabs') || e.pointerType === 'mouse') return;
    down = true; moved = false; id = e.pointerId; startX = e.clientX;   // (the glass bubble only grows once you actually drag)
    const k = idx(e.clientX); placeInd(Math.round(k));   // slide under the finger right away, like iOS
  });
  document.addEventListener('pointermove', e => {
    if (!down || e.pointerId !== id) return;
    if (!moved && Math.abs(e.clientX - startX) < 6) return;
    if (!moved) bar().classList.add('glassing');
    moved = true; e.preventDefault();
    const f = idx(e.clientX); placeInd(f, true);
    const near = Math.round(f); bar().querySelectorAll('a').forEach((a, k) => a.classList.toggle('lift', k === near));
  });
  const end = e => {
    if (!down || (e.pointerId !== undefined && e.pointerId !== id)) return;
    down = false; const b = bar(); b.classList.remove('glassing'); b.querySelectorAll('a.lift').forEach(a => a.classList.remove('lift'));
    if (!moved) return;
    const k = Math.round(idx(e.clientX)); navigator.vibrate?.(8);
    placeInd(k);   // springs into place
    if (k !== TABS.indexOf(routeName())) location.hash = hrefOf(k);
    suppress = Date.now();
  };
  let suppress = 0;
  document.addEventListener('pointerup', end); document.addEventListener('pointercancel', end);
  document.addEventListener('click', e => { if (Date.now() - suppress < 400 && e.target.closest('#tabs')) { e.preventDefault(); e.stopPropagation(); } }, true);
})();
export {};
