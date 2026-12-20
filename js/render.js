/* HTML builders shared by views and the player */
import { $$, ic, setIc, esc, fmt, grad, thumb, views, ago } from './util.js';
import { S, isLiked } from './state.js';
import { errMsg } from './api.js';
import { LANGS, mix, mixSeq } from './lang.js';

const isCur = t => S.cur && S.cur.id === t.id;

/** One track row. o.qi = position in the queue; o.drag = show a drag handle. */
export function row(t, ctx, i, o = {}) {
  const liked = isLiked(t);
  return `<div class="row ${isCur(t) ? 'cur' : ''} ${t.v ? 'isv' : ''}" data-id="${esc(t.id)}" ${ctx ? `data-ctx="${ctx}" data-i="${i}"` : ''} ${o.qi != null ? `data-qi="${o.qi}"` : ''} style="--i:${Math.min(i, 14)}">
    <div class="idx">${o.drag ? `<span class="dh" title="Drag to reorder">${ic('drag')}</span>` : `<span class="n">${i + 1}</span>${ic('play')}`}<span class="eq"><i></i><i></i><i></i><i></i></span></div>
    <div class="thw"><img class="th" src="${esc(t.art)}" loading="lazy" decoding="async" alt="">${t.v ? `<span class="vbadge">${ic('video')}</span>` : ''}</div>
    <div style="min-width:0"><div class="t">${esc(t.title)}</div><div class="a" data-artist="${esc(t.artist)}">${esc(t.artist)}${t.v && t.views ? ` · ${views(t.views)}` : ''}</div></div>
    <div class="du">${t.dur ? fmt(t.dur) : ''}</div>
    <button class="ib like-btn ${liked ? 'liked' : ''}" data-act="like" title="Like">${ic(liked ? 'heartf' : 'heart')}</button>
    <button class="ib pl-btn" data-act="pladd" title="Save to playlist">${ic('pladd')}</button>
    <button class="ib" data-act="menu" title="More">${ic('more')}</button>
  </div>`;
}
export const rowsHtml = (list, ctx, o) => {
  S.LISTS[ctx] = list;
  return list.length ? `<div class="rows" data-list="${ctx}">${list.map((t, i) => row(t, ctx, i, o)).join('')}</div>` : '';
};

/** Square song card. */
export const card = (t, ctx, i) => `<div class="card ${isCur(t) ? 'cur' : ''}" data-id="${esc(t.id)}" data-ctx="${ctx}" data-i="${i}"><div class="im"><img src="${thumb(t.id, 'hqdefault')}" loading="lazy" decoding="async" alt=""><span class="pb">${ic('play')}</span></div><div class="ct">${esc(t.title)}</div><div class="ca">${esc(t.artist)}</div></div>`;
export const carHtml = (list, ctx) => { S.LISTS[ctx] = list; return `<div class="car">${list.map((t, i) => card(t, ctx, i)).join('')}</div>`; };

/** 16:9 video card. */
export const vcard = (t, ctx, i) => `<div class="vcard ${isCur(t) ? 'cur' : ''}" data-id="${esc(t.id)}" data-ctx="${ctx}" data-i="${i}">
  <div class="vth"><img src="${thumb(t.id, 'mqdefault')}" loading="lazy" decoding="async" alt="">${t.dur ? `<span class="vdur">${fmt(t.dur)}</span>` : ''}<span class="vpl">${ic('play')}</span><span class="vprog"></span></div>
  <div class="vmeta"><div class="vt">${esc(t.title)}</div><div class="va">${esc(t.artist)}</div><div class="va">${[views(t.views), ago(t.at)].filter(Boolean).join(' · ')}</div></div>
  <button class="ib vmore" data-act="menu" title="More">${ic('more')}</button></div>`;
export const vgridHtml = (list, ctx) => { S.LISTS[ctx] = list; return `<div class="vgrid" data-list="${ctx}">${list.map((t, i) => vcard(t, ctx, i)).join('')}</div>`; };
export const vcarHtml = (list, ctx) => { S.LISTS[ctx] = list; return `<div class="car vcar">${list.map((t, i) => vcard(t, ctx, i)).join('')}</div>`; };

export const skel = (n = 6, kind = 'card') => kind === 'card'
  ? `<div class="car">${'<div class="sk-card"></div>'.repeat(n)}</div>`
  : kind === 'video' ? `<div class="vgrid">${'<div class="sk-v"></div>'.repeat(n)}</div>`
  : '<div class="rows">' + '<div class="sk-row"></div>'.repeat(n) + '</div>';
export function mosaic(list) {
  const a = list.slice(0, 4);
  if (!a.length) return `<div class="cover" style="background:${grad('x')}">${ic('note')}</div>`;
  if (a.length < 4) return `<div class="cover one"><img src="${thumb(a[0].id, 'hqdefault')}" alt="" style="transform:scale(1.34)"></div>`;
  return `<div class="cover">${a.map(t => `<img src="${t.art}" alt="">`).join('')}</div>`;
}
export function totalDur(l) {
  const s = l.reduce((a, t) => a + (t.dur || 0), 0), h = Math.floor(s / 3600), m = Math.round(s % 3600 / 60);
  return s ? (h ? `${h} hr ${m} min` : `${m} min`) : '';
}
export const setTint = h => document.documentElement.style.setProperty('--h', h);
export const apiFail = (el, e) => { el.innerHTML = `<div class="note err">${esc(errMsg(e))}</div>`; };
export const empty = (icon, text) => `<div class="empty">${ic(icon)}<div>${text}</div></div>`;

export function refreshLikes() {
  $$('.row[data-id] .like-btn').forEach(b => {
    const on = S.likes.some(l => l.id === b.closest('.row').dataset.id);
    b.classList.toggle('liked', on); setIc(b, on ? 'heartf' : 'heart');
  });
  const on = S.cur && isLiked(S.cur);
  $$('.like-cur').forEach(b => { b.classList.toggle('liked', !!on); setIc(b, on ? 'heartf' : 'heart'); });
}
export function markCurrent() {
  $$('.row[data-id],.card[data-id],.vcard[data-id]').forEach(r => r.classList.toggle('cur', !!S.cur && r.dataset.id === S.cur.id));
}

/** "Browse all" tiles follow your music languages and favourite artists. */
const MOODS = [['Chill', 'chill'], ['Workout', 'workout'], ['Party', 'party'], ['Romance', 'love'], ['Melody', 'melody'], ['Sad', 'sad'], ['Road trip', 'road trip'], ['Dance', 'dance'], ['90s', '90s hits'], ['Acoustic', 'acoustic'], ['Focus', 'focus'], ['Devotional', 'devotional']];
export function moodTiles() {
  const L = mix().map(([l]) => l), name = l => LANGS[l] || 'English', seq = mixSeq(MOODS.length);
  const tiles = [
    ...L.map(l => [`${name(l)} hits`, `${name(l).toLowerCase()} hit songs`, '']),
    ...(S.prefs.artists || []).map(a => [a, `${a} songs`, 'Artist']),
    ...MOODS.map(([n, w], i) => { const l = seq[i] || L[0]; return [n, `${name(l).toLowerCase()} ${w} songs`, name(l)]; }),
    ['Lo-fi', 'lofi beats', ''], ['Instrumental', 'instrumental music', ''], ['Classical', L.includes('ta') ? 'carnatic classical music' : 'classical music', ''],
  ];
  return `<div class="tiles">${tiles.map(([n, q, sub]) => `<a class="tile" href="#/search/${encodeURIComponent(q)}" style="background:${grad(n + sub)}">${esc(n)}${sub ? `<small>${esc(sub)}</small>` : ''}</a>`).join('')}</div>`;
}

/** Video categories: YouTube chart category id (1 unit) with a search fallback. */
export const VCATS = [['', 'All'], ['10', 'Music videos'], ['20', 'Gaming'], ['23', 'Comedy'], ['24', 'Entertainment'], ['1', 'Film & trailers'], ['17', 'Sports'], ['25', 'News'], ['28', 'Science & tech'], ['26', 'How-to'], ['22', 'Vlogs']];
