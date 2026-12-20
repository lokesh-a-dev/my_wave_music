/* Toasts (with Undo), popup menus / phone bottom sheets, modal dialogs */
import { $, ic, esc } from './util.js';
import { animate } from './fx.js';

/** toast('Saved') or toast('Removed', { label: 'Undo', fn }) */
export function toast(msg, action) {
  const d = document.createElement('div'); d.className = 'toast';
  d.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}`;
  if (action) d.querySelector('button').onclick = () => { action.fn(); kill(); };
  $('#toasts').appendChild(d);
  while ($('#toasts').children.length > 3) $('#toasts').firstElementChild.remove();
  let gone = false;
  const kill = () => { if (gone) return; gone = true; d.classList.add('out'); setTimeout(() => d.remove(), 300); };
  setTimeout(kill, action ? 5000 : 2400);
}

const isPhone = () => innerWidth <= 860;
export function closeMenu() {
  const m = $('#layer .menu'), sh = $('#layer .mshield');
  if (m && m.classList.contains('sheet')) {
    sh?.classList.add('out');
    const a = animate(m, { y: [0, m.offsetHeight + 20] }, { duration: 0.22, ease: 'easeIn' });
    if (a) { a.then(() => { m.remove(); sh?.remove(); }); return; }
  }
  m?.remove(); sh?.remove();
}
/** items: [{icon,label,fn,cur}] or '-' for a divider. head: optional {art,title,sub} shown at the top of phone sheets. */
export function openMenu(anchor, items, head) {
  closeMenu();
  const sheet = isPhone();
  const shield = document.createElement('div'); shield.className = 'mshield' + (sheet ? ' dim' : ''); shield.onclick = closeMenu;
  $('#layer').appendChild(shield);
  const m = document.createElement('div'); m.className = 'menu' + (sheet ? ' sheet' : '');
  m.innerHTML = (sheet ? '<div class="grab"></div>' : '') +
    (sheet && head ? `<div class="mhead">${head.art ? `<img src="${esc(head.art)}" alt="">` : ''}<div><b>${esc(head.title)}</b><span>${esc(head.sub || '')}</span></div></div>` : '') +
    items.map((it, i) => it === '-' ? '<hr>' : `<button data-i="${i}" class="${it.cur ? 'cur' : ''}">${it.icon ? ic(it.icon) : ''}<span>${esc(it.label)}</span>${it.cur ? ic('check', 'tick') : ''}</button>`).join('');
  m.onclick = e => { const b = e.target.closest('button'); if (!b) return; closeMenu(); items[+b.dataset.i].fn(); };
  $('#layer').appendChild(m);
  if (sheet) {
    animate(m, { y: [m.offsetHeight, 0] }, { type: 'spring', bounce: 0.18, visualDuration: 0.4 });
    swipeDown(m, closeMenu);
    return;
  }
  const r = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  const x = Math.min(r.left, innerWidth - w - 10); let y = r.bottom + 6;
  if (y + h > innerHeight - 10) y = Math.max(10, r.top - h - 6);
  m.style.left = Math.max(10, x) + 'px'; m.style.top = y + 'px';
  animate(m, { opacity: [0, 1], scale: [0.92, 1], y: [-6, 0] }, { type: 'spring', bounce: 0.25, visualDuration: 0.28 });
}

/** Drag a sheet down to dismiss it. */
export function swipeDown(el, done) {
  let y0 = null, dy = 0;
  el.addEventListener('touchstart', e => { if (el.scrollTop > 0) return; y0 = e.touches[0].clientY; dy = 0; el.style.transition = 'none'; }, { passive: true });
  el.addEventListener('touchmove', e => { if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0); el.style.transform = `translateY(${dy}px)`; }, { passive: true });
  el.addEventListener('touchend', () => {
    if (y0 == null) return; y0 = null; el.style.transition = '';
    if (dy > 90) done(); else { el.style.transform = ''; animate(el, { y: [dy, 0] }); }
  });
}

export const closeModal = () => {
  const b = $('#modalbd'); if (!b) return;
  b.classList.add('out'); const a = animate(b.firstElementChild, { scale: [1, 0.94], opacity: [1, 0] }, { duration: 0.16 });
  a ? a.then(() => b.remove()) : b.remove();
};
export function modal(html, onMount) {
  $('#modalbd')?.remove();
  const b = document.createElement('div'); b.className = 'backdrop'; b.id = 'modalbd'; b.innerHTML = `<div class="modal">${html}</div>`;
  b.addEventListener('mousedown', e => { if (e.target === b) closeModal(); });
  $('#layer').appendChild(b);
  animate(b.firstElementChild, { opacity: [0, 1], scale: [0.9, 1], y: [20, 0] }, { type: 'spring', bounce: 0.3, visualDuration: 0.4 });
  onMount?.(b); return b;
}
export function askText(title, placeholder, ok, initial = '') {
  modal(`<h3>${esc(title)}</h3><input type="text" id="askin" placeholder="${esc(placeholder)}" value="${esc(initial)}" maxlength="60"><div class="btns"><button class="btn sec" data-x>Cancel</button><button class="btn" data-ok>OK</button></div>`, b => {
    const i = $('#askin', b); i.focus(); i.select();
    const go = () => { const v = i.value.trim(); if (v) { closeModal(); ok(v); } };
    i.onkeydown = e => { if (e.key === 'Enter') go(); };
    $('[data-ok]', b).onclick = go; $('[data-x]', b).onclick = closeModal;
  });
}
export function confirmBox(title, text, ok, okLabel = 'Delete') {
  modal(`<h3>${esc(title)}</h3><p class="muted">${esc(text)}</p><div class="btns"><button class="btn sec" data-x>Cancel</button><button class="btn danger" data-ok>${esc(okLabel)}</button></div>`, b => {
    $('[data-ok]', b).onclick = () => { closeModal(); ok(); }; $('[data-x]', b).onclick = closeModal;
  });
}
