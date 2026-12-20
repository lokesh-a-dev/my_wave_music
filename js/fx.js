/* Motion effects (Motion library, MIT) + artwork colour extraction (ColorThief, MIT).
   Everything degrades to "no animation" if a library failed to load or the user prefers reduced motion. */
import { $, ic } from './util.js';
import { S } from './state.js';

const M = window.Motion;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ok = !!M && !calm;
export const motionOn = ok;

export const SPRING = { type: 'spring', bounce: 0.32, visualDuration: 0.42 };
export const animate = (el, kf, opt = SPRING) => (ok && el ? M.animate(el, kf, opt) : null);

/** Springy press feedback for any button. */
export const press = el => animate(el, { scale: [0.82, 1] }, { type: 'spring', bounce: 0.6, visualDuration: 0.35 });

/** Heart pops + a little burst of hearts flying out of it. */
export function heartBurst(el, on) {
  if (!el) return;
  animate(el, { scale: on ? [0.6, 1.35, 1] : [1.2, 1] }, { type: 'spring', bounce: 0.55, visualDuration: 0.4 });
  if (!on || !ok) return;
  const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  for (let i = 0; i < 7; i++) {
    const p = document.createElement('i'); p.className = 'fx-heart'; p.innerHTML = ic('heartf');
    p.style.left = cx + 'px'; p.style.top = cy + 'px'; document.body.appendChild(p);
    const a = (Math.PI * 2 * i) / 7 + Math.random() * 0.5, d = 28 + Math.random() * 26;
    M.animate(p, { x: [0, Math.cos(a) * d], y: [0, Math.sin(a) * d - 10], scale: [0.4, 1, 0.2], opacity: [1, 1, 0], rotate: [0, (Math.random() - 0.5) * 60] }, { duration: 0.75, ease: [0.22, 1, 0.36, 1] })
      .then(() => p.remove());
  }
}

/** A thumbnail flies from where you tapped to the queue / player bar. */
export function flyTo(fromEl, toSel = '#barArt') {
  const to = $(toSel); if (!ok || !fromEl || !to) return;
  const img = fromEl.querySelector('img') || fromEl; if (!img.src) return;
  const a = img.getBoundingClientRect(), b = to.getBoundingClientRect(); if (!a.width || !b.width) return;
  const g = document.createElement('img'); g.src = img.src; g.className = 'fx-fly';
  Object.assign(g.style, { left: a.left + 'px', top: a.top + 'px', width: a.width + 'px', height: a.height + 'px' });
  document.body.appendChild(g);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2), s = Math.max(0.15, b.width / a.width);
  M.animate(g, { x: [0, dx * 0.5, dx], y: [0, dy - 120, dy], scale: [1, 0.8, s], opacity: [1, 1, 0.2], rotate: [0, -8, 0] }, { duration: 0.7, ease: [0.5, 0, 0.3, 1] })
    .then(() => { g.remove(); animate(to, { scale: [1.18, 1] }, { type: 'spring', bounce: 0.6, visualDuration: 0.35 }); });
}

/** Cards and rows slide in with a spring as they scroll into view. */
export function reveal(root) {
  if (!ok) return;
  const items = [...root.querySelectorAll('.card,.vcard,.tile,.qt')].filter(el => !el.dataset.rv);
  items.forEach(el => { el.dataset.rv = 1; el.style.opacity = 0; });
  M.inView(items, (el) => {
    const i = [...el.parentElement.children].indexOf(el) % 10;
    M.animate(el, { opacity: [0, 1], y: [24, 0], scale: [0.94, 1] }, { ...SPRING, delay: i * 0.035 });
  }, { root: $('#view'), margin: '0px 0px -20px 0px' });
}

/** Page transition for the main view. */
export const pageIn = el => animate(el, { opacity: [0, 1], y: [18, 0] }, { type: 'spring', bounce: 0.2, visualDuration: 0.45 });

/** Pull the dominant colour out of the artwork and tint the app with it. */
const colourCache = {};
export function artColour(id, src) {
  return new Promise(res => {
    if (!S.prefs.dynamic || !window.ColorThief) return res(null);
    if (colourCache[id]) return res(colourCache[id]);
    const im = new Image(); im.crossOrigin = 'anonymous'; im.decoding = 'async';
    im.onload = () => {
      try {
        const pal = window.ColorThief.getPaletteSync(im, { colorCount: 5, quality: 20 }) || [];
        // Prefer a colour that is not too dark / grey so the tint looks lively.
        const pick = pal.map(c => c.rgb()).sort((a, b) => score(b) - score(a))[0];
        colourCache[id] = pick ? [pick.r, pick.g, pick.b] : null; res(colourCache[id]);
      } catch { res(null); }
    };
    im.onerror = () => res(null); im.src = src + '?cors=1';   // own URL so a cached no-cors copy can't taint the canvas
  });
}
function score({ r, g, b }) { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return (mx - mn) * 1.2 + mx * 0.4 - (mx < 40 ? 200 : 0); }
export function applyColour(rgb) {
  const st = document.documentElement.style;
  if (!rgb) { st.removeProperty('--dyn'); document.body.classList.remove('dyn'); return; }
  st.setProperty('--dyn', rgb.join(' ')); document.body.classList.add('dyn');
}
