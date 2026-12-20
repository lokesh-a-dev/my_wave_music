/* Likes, Watch later, playlists, backup/restore, YouTube playlist import, track context menu */
import { $, $$, ic, esc, buzz, views, grad } from './util.js';
import { S, persist, isLiked } from './state.js';
import { toast, modal, closeModal, openMenu, askText, confirmBox } from './ui.js';
import { playlistTracks, searchTracks, errMsg, tracksById, idsInText } from './api.js';
import { queueNext, queueAdd, removeQueue, toggleVideoView } from './player.js';
import { refreshLikes } from './render.js';
import { heartBurst, flyTo } from './fx.js';

const kind = t => (t.v ? 'videos' : 'songs');

export function toggleLike(t, el) {
  const was = isLiked(t);
  S.likes = was ? S.likes.filter(l => l.id !== t.id) : [{ ...t }, ...S.likes];
  persist(); refreshLikes(); S.hooks.side(); buzz(was ? 6 : 14);
  heartBurst(el || document.querySelector(`.row[data-id="${CSS.escape(t.id)}"] .like-btn`) || document.querySelector('.like-cur'), !was);
  if (was) toast(`Removed from Liked ${kind(t)}`, { label: 'Undo', fn: () => toggleLike(t) });
  else toast(`Added to Liked ${kind(t)}`);
  if (/^#\/liked/.test(location.hash)) S.hooks.refresh();
}
export const inLater = t => S.later.some(x => x.id === t.id);
export function toggleLater(t) {
  const was = inLater(t);
  S.later = was ? S.later.filter(x => x.id !== t.id) : [{ ...t, v: 1 }, ...S.later];
  persist(); S.hooks.side(); toast(was ? 'Removed from Watch later' : 'Saved to Watch later', was ? { label: 'Undo', fn: () => toggleLater(t) } : null);
  if (/^#\/later/.test(location.hash)) S.hooks.refresh();
}
/* ---------- playlists ---------- */
const meta = n => (S.plmeta[n] ||= { c: Date.now(), u: 0, p: 0 });
export const touchPl = (n, k = 'u') => { if (S.playlists[n]) { meta(n)[k] = Date.now(); persist(true); } };
const PL_SORT = { recent: 'Recently used', az: 'A–Z', size: 'Most songs', new: 'Newest' };
/** Playlist names, recently used first (or the order you picked). */
export function plNames(sort = S.prefs.plsort || 'recent') {
  const n = Object.keys(S.playlists), m = x => S.plmeta[x] || {}, used = x => Math.max(m(x).u || 0, m(x).p || 0, m(x).c || 0);
  return n.sort({ recent: (a, b) => used(b) - used(a), az: (a, b) => a.localeCompare(b), size: (a, b) => S.playlists[b].length - S.playlists[a].length, new: (a, b) => (m(b).c || 0) - (m(a).c || 0) }[sort] || (() => 0));
}
export const plSorts = PL_SORT;
const plCover = (n, cls = 'cv') => S.playlists[n]?.[0] ? `<img class="${cls}" src="${esc(S.playlists[n][0].art)}" alt="" loading="lazy">` : `<div class="${cls}" style="background:${grad(n)}">${ic('note')}</div>`;

export function addToPlaylist(name, t) {
  (S.playlists[name] ||= []); meta(name);
  if (S.playlists[name].some(x => x.id === t.id)) return false;
  S.playlists[name].push({ ...t }); S.plmeta[name].u = Date.now(); S.prefs.lastpl = name; persist(); S.hooks.side(); return true;
}
function takeOut(name, id) {
  const l = S.playlists[name]; if (!l) return -1;
  const at = l.findIndex(x => x.id === id); if (at >= 0) { l.splice(at, 1); meta(name).u = Date.now(); persist(); S.hooks.side(); }
  return at;
}
export function removeFromPlaylist(n, t) {
  const at = takeOut(n, t.id); if (at < 0) return;
  S.hooks.refresh();
  toast('Removed from ' + n, { label: 'Undo', fn: () => { S.playlists[n]?.splice(at, 0, t); persist(); S.hooks.side(); S.hooks.refresh(); } });
}
export function newPlaylist(then, initial) {
  askText('New playlist', 'My playlist', n => {
    n = n.trim(); if (!n) return;
    if (S.playlists[n]) return toast('That name already exists');
    S.playlists[n] = []; meta(n); persist(); S.hooks.side(); toast('Playlist created'); then?.(n);
  }, initial);
}

/** The playlist picker: tick as many playlists as you like (adds / removes at once), make a new one, find one.
    t = one track, or many = a list (adds the missing ones). */
export function pickPlaylist(t, many) {
  const list = many || [t];
  const state = n => { const ids = new Set(S.playlists[n].map(x => x.id)), c = list.filter(x => ids.has(x.id)).length; return c === list.length ? 'all' : c ? 'some' : 'none'; };
  let names = plNames(), q = '';
  modal(`<h3>${many ? `Add ${list.length} songs to…` : 'Save to playlist'}</h3>
    ${many ? '' : `<div class="pp-song"><img src="${esc(t.art)}" alt=""><div><b>${esc(t.title)}</b><span>${esc(t.artist)}</span></div></div>`}
    <form class="pp-new"><input id="ppn" placeholder="New playlist name" autocomplete="off" maxlength="60" enterkeyhint="done"><button class="btn sm" type="submit">${ic('plus')}Create</button></form>
    ${names.length > 6 ? `<input type="search" id="ppq" class="pp-q" placeholder="Find a playlist" autocomplete="off">` : ''}
    <div class="pp-list" id="ppl"></div>
    <div class="btns"><button class="btn" data-x>Done</button></div>`, b => {
    const draw = () => {
      const f = q.toLowerCase(), shown = names.filter(n => !f || n.toLowerCase().includes(f));
      $('#ppl', b).innerHTML = shown.length ? shown.map(n => { const st = state(n); return `<button class="ppr ${st}" data-p="${esc(n)}">${plCover(n)}<span class="tx"><b>${esc(n)}</b><small>${S.playlists[n].length} songs${n === S.prefs.lastpl ? ' · last used' : ''}</small></span><i class="ppc">${st === 'all' ? ic('check') : st === 'some' ? '<b>–</b>' : ic('plus')}</i></button>`; }).join('')
        : `<p class="muted" style="padding:10px 4px">${names.length ? 'No playlist with that name.' : 'No playlists yet: type a name above and tap Create.'}</p>`;
    };
    draw();
    const qi = $('#ppq', b); if (qi) qi.oninput = () => { q = qi.value; draw(); };
    $('.pp-new', b).onsubmit = e => {
      e.preventDefault(); const n = $('#ppn', b).value.trim(); if (!n) return $('#ppn', b).focus();
      if (S.playlists[n]) { toast('That name already exists'); return; }
      S.playlists[n] = []; meta(n); list.forEach(x => addToPlaylist(n, x));
      names = plNames(); $('#ppn', b).value = ''; draw(); buzz(10); toast(`Created “${n}” · added ${list.length === 1 ? 'the song' : list.length + ' songs'}`);
    };
    $('#ppl', b).onclick = e => {
      const r = e.target.closest('[data-p]'); if (!r) return;
      const n = r.dataset.p, st = state(n);
      if (st === 'all') { list.forEach(x => takeOut(n, x.id)); toast(`Removed from ${n}`); }
      else { const c = list.filter(x => addToPlaylist(n, x)).length; toast(`Added ${c === 1 && !many ? '' : c + ' '}to ${n}`.replace('Added to', 'Added to')); buzz(10); }
      draw();
    };
    $('[data-x]', b).onclick = () => { closeModal(); if (/^#\/(playlist|library)/.test(location.hash)) S.hooks.refresh(); };
  });
}
/** One tap: add to the playlist you used last. */
export function quickAdd(t) {
  const n = S.prefs.lastpl; if (!n || !S.playlists[n]) return pickPlaylist(t);
  if (addToPlaylist(n, t)) toast(`Added to ${n}`, { label: 'Change', fn: () => { takeOut(n, t.id); pickPlaylist(t); } }); else toast(`Already in ${n}`, { label: 'Other playlist', fn: () => pickPlaylist(t) });
}

/* ---------- managing playlists ---------- */
export function renamePl(n) {
  askText('Rename playlist', 'Name', v => {
    v = v.trim(); if (!v || v === n) return; if (S.playlists[v]) return toast('Name already exists');
    const rebuilt = {}; for (const k of Object.keys(S.playlists)) rebuilt[k === n ? v : k] = S.playlists[k];   // keep the order
    S.playlists = rebuilt; S.plmeta[v] = { ...meta(n), u: Date.now() }; delete S.plmeta[n]; if (S.prefs.lastpl === n) S.prefs.lastpl = v;
    persist(); S.hooks.side(); toast('Renamed');
    if (location.hash.startsWith('#/playlist/')) location.hash = '#/playlist/' + encodeURIComponent(v); else S.hooks.refresh();
  }, n);
}
export function deletePl(n) {
  confirmBox('Delete playlist?', `“${n}” (${S.playlists[n].length} songs) will be removed from this device.`, () => {
    const l = S.playlists[n], m = S.plmeta[n]; delete S.playlists[n]; delete S.plmeta[n]; persist(); S.hooks.side();
    if (location.hash.startsWith('#/playlist/')) location.hash = '#/library'; else S.hooks.refresh();
    toast('Playlist deleted', { label: 'Undo', fn: () => { S.playlists[n] = l; S.plmeta[n] = m; persist(); S.hooks.side(); S.hooks.refresh(); } });
  }, 'Delete');
}
export function duplicatePl(n) {
  let c = `${n} (copy)`; for (let i = 2; S.playlists[c]; i++) c = `${n} (copy ${i})`;
  S.playlists[c] = S.playlists[n].map(t => ({ ...t })); meta(c); persist(); S.hooks.side(); toast(`Made “${c}”`, { label: 'Open', fn: () => { location.hash = '#/playlist/' + encodeURIComponent(c); } });
  if (location.hash.startsWith('#/library')) S.hooks.refresh();
}
export function mergePl(n, anchor) {
  const others = plNames().filter(x => x !== n); if (!others.length) return toast('Make another playlist first');
  openMenu(anchor, others.map(o => ({ icon: 'pladd', label: `Into “${o}”`, fn: () => {
    const c = S.playlists[n].filter(t => addToPlaylist(o, t)).length;
    toast(`${c} new songs added to ${o}`, { label: 'Open', fn: () => { location.hash = '#/playlist/' + encodeURIComponent(o); } });
  } })), { title: `Copy “${n}” into…`, sub: 'Songs already there are skipped' });
}
/** ⋯ on a playlist (Library card or the playlist page). */
export function plMenu(n, anchor) {
  const l = S.playlists[n]; if (!l) return;
  openMenu(anchor, [
    ...(l.length ? [{ icon: 'play', label: 'Play', fn: () => { touchPl(n, 'p'); S.hooks.playList?.(l, false); } }, { icon: 'shuffle', label: 'Shuffle play', fn: () => { touchPl(n, 'p'); S.hooks.playList?.(l, true); } },
      { icon: 'queue', label: 'Add to queue', fn: () => S.hooks.queueAll?.(l) }] : []),
    { icon: 'plus', label: 'Add songs…', fn: () => addSongsDialog(n) }, '-',
    { icon: 'edit', label: 'Rename', fn: () => renamePl(n) },
    { icon: 'pladd', label: 'Duplicate', fn: () => duplicatePl(n) },
    ...(l.length ? [{ icon: 'library', label: 'Copy into another playlist…', fn: () => mergePl(n, anchor) }] : []),
    { icon: 'trash', label: 'Delete', fn: () => deletePl(n) },
  ], { title: n, sub: `${l.length} songs`, art: l[0]?.art });
}

/** "Add songs" panel on a playlist: your songs (free), suggestions from its artists, a YouTube search, pasted links. */
export function addSongsDialog(name) {
  const inPl = () => new Set((S.playlists[name] || []).map(t => t.id));
  const local = () => { const seen = new Set(), out = [];
    for (const t of [...S.likes, ...S.history, ...Object.values(S.playlists).flat(), ...S.queue]) if (!t.v && !seen.has(t.id)) { seen.add(t.id); out.push(t); }
    return out; };
  const topArtists = () => { const c = {}; for (const t of S.playlists[name] || []) c[t.artist] = (c[t.artist] || 0) + 1; return Object.entries(c).sort((a, b) => b[1] - a[1]).map(x => x[0]).slice(0, 2); };
  let shown = [], mode = 'local';
  const rowH = (t, i, has) => `<div class="asr"><img src="${esc(t.art)}" alt="" loading="lazy"><div class="tx"><b>${esc(t.title)}</b><span>${esc(t.artist)}${t.dur ? ' · ' + Math.floor(t.dur / 60) + ':' + String(t.dur % 60).padStart(2, '0') : ''}</span></div><button class="ib ${has ? 'on' : ''}" data-add="${i}" title="${has ? 'Added' : 'Add'}">${ic(has ? 'check' : 'plus')}</button></div>`;
  modal(`<h3>Add songs to “${esc(name)}”</h3>
    <form class="asf" id="asf"><input type="search" id="asq" placeholder="Search YouTube, filter your songs or paste links" autocomplete="off" enterkeyhint="search"><button class="btn sm" type="submit">Search</button></form>
    <div class="chips as-tabs"><button class="chip on" data-m="local">Your songs</button><button class="chip" data-m="sug">✨ Suggested</button></div>
    <div class="as-bar"><span class="muted ash" id="ash"></span><button class="btn sm sec" id="asall" hidden>${ic('plus')}Add all</button></div><div class="asl" id="asl"></div>
    <div class="btns"><button class="btn" data-x>Done</button></div>`, b => {
    const box = $('#asl', b), hint = $('#ash', b), q = $('#asq', b), all = $('#asall', b);
    const setTab = m => $$('.as-tabs .chip', b).forEach(c => c.classList.toggle('on', c.dataset.m === m));
    const draw = list => {
      shown = list; const has = inPl(), missing = list.filter(t => !has.has(t.id)).length;
      box.innerHTML = list.length ? list.map((t, i) => rowH(t, i, has.has(t.id))).join('') : `<p class="muted" style="padding:14px 4px">${mode === 'local' ? 'Nothing here yet. Search YouTube above.' : 'No songs found.'}</p>`;
      all.hidden = missing < 2; all.innerHTML = `${ic('plus')}Add all ${missing}`;
    };
    const showLocal = () => { mode = 'local'; setTab('local'); const f = q.value.trim().toLowerCase(); hint.textContent = f ? 'From your songs. Tap Search to look on YouTube.' : 'Your liked, played and queued songs'; draw(local().filter(t => !f || (t.title + ' ' + t.artist).toLowerCase().includes(f)).slice(0, 80)); };
    const showSug = async () => {
      mode = 'sug'; setTab('sug'); const a = topArtists();
      if (!a.length) { hint.textContent = 'Add a few songs first: suggestions follow the artists in this playlist.'; draw([]); return; }
      hint.textContent = `Songs like ${a.join(' & ')}…`;
      try { const { tracks } = await searchTracks(`${a.join(' ')} songs`, { bg: false }); if (mode !== 'sug') return; const has = inPl(); hint.textContent = `Like ${a.join(' & ')}`; draw(tracks.filter(t => !has.has(t.id))); }
      catch (err) { hint.textContent = errMsg(err); }
    };
    showLocal();
    q.oninput = () => { if (!idsInText(q.value).length) showLocal(); };
    $$('.as-tabs .chip', b).forEach(c => c.onclick = () => (c.dataset.m === 'sug' ? showSug() : showLocal()));
    $('#asf', b).onsubmit = async e => {
      e.preventDefault(); const v = q.value.trim(); if (!v) return;
      q.blur(); const ids = idsInText(v);
      try {
        if (ids.length) { mode = 'links'; hint.textContent = `Looking up ${ids.length} link${ids.length > 1 ? 's' : ''}…`; const tr = await tracksById(ids); hint.textContent = `${tr.length} song${tr.length === 1 ? '' : 's'} from your link${ids.length > 1 ? 's' : ''}`; draw(tr); return; }
        mode = 'yt'; setTab(''); hint.textContent = 'Searching YouTube…';
        const { tracks } = await searchTracks(v); hint.textContent = `YouTube results for “${v}”`; draw(tracks);
      } catch (err) { hint.textContent = errMsg(err); }
    };
    q.addEventListener('paste', () => setTimeout(() => { if (idsInText(q.value).length) $('#asf', b).requestSubmit(); }, 0));
    all.onclick = () => { const c = shown.filter(t => addToPlaylist(name, t)).length; toast(`Added ${c} songs to ${name}`); buzz(12); draw(shown); };
    box.onclick = e => {
      const btn = e.target.closest('[data-add]'); if (!btn) return;
      const t = shown[+btn.dataset.add];
      if (addToPlaylist(name, t)) { btn.classList.add('on'); btn.innerHTML = ic('check'); buzz(10); toast(`Added to ${name}`); }
      else { takeOut(name, t.id); btn.classList.remove('on'); btn.innerHTML = ic('plus'); toast(`Removed from ${name}`); }
      const missing = shown.filter(x => !inPl().has(x.id)).length; all.hidden = missing < 2; all.innerHTML = `${ic('plus')}Add all ${missing}`;
    };
    $('[data-x]', b).onclick = () => { closeModal(); S.hooks.refresh(); };
    b.addEventListener('mousedown', e => { if (e.target === b) S.hooks.refresh(); });   // closed by tapping outside
  });
}

/* ---------- select several songs: long-press a song (or "Select"), tap more, then act on all of them ---------- */
const sel = new Map();   // id → track
let selOn = false;
export const selecting = () => selOn;
export function selStart(first) {
  if (!selOn) {
    selOn = true; document.body.classList.add('selmode');
    let bar = $('#selbar');
    if (!bar) { bar = document.createElement('div'); bar.id = 'selbar'; document.body.appendChild(bar); bar.addEventListener('click', selBarClick); }
  }
  if (first) selToggle(first);
  selPaint();
}
export function selExit() {
  if (!selOn) return; selOn = false; sel.clear(); document.body.classList.remove('selmode');
  document.querySelectorAll('.row.sel').forEach(r => r.classList.remove('sel')); $('#selbar')?.remove();
}
export function selToggle(r) {
  const t = rowTrack(r); if (!t) return;
  if (sel.has(t.id)) sel.delete(t.id); else sel.set(t.id, t);
  r.classList.toggle('sel', sel.has(t.id)); buzz(6); selPaint();
}
const rowTrack = r => (S.LISTS[r.dataset.ctx] || [])[+r.dataset.i] || null;
function selPaint() {
  const bar = $('#selbar'); if (!bar) return;
  const pl = S.LISTS.__pl && location.hash.startsWith('#/playlist/') ? S.LISTS.__pl : '', n = sel.size;
  bar.innerHTML = `<button class="ib" data-sel="x" title="Cancel">${ic('close')}</button><b>${n ? `${n} selected` : 'Tap songs to select'}</b><span class="grow"></span>
    <button class="btn sm sec" data-sel="all">${innerWidth <= 860 ? 'All' : 'Select all'}</button>
    <button class="btn sm" data-sel="pl" ${n ? '' : 'disabled'}>${ic('pladd')}<span>Playlist</span></button>
    <button class="btn sm sec" data-sel="play" ${n ? '' : 'disabled'}>${ic('play')}<span>Play</span></button>
    <button class="btn sm sec" data-sel="queue" ${n ? '' : 'disabled'}>${ic('queue')}<span>Queue</span></button>
    ${pl ? `<button class="btn sm sec danger" data-sel="rm" ${n ? '' : 'disabled'}>${ic('trash')}<span>Remove</span></button>` : ''}`;
}
function selBarClick(e) {
  const k = e.target.closest('[data-sel]')?.dataset.sel; if (!k) return;
  const list = [...sel.values()];
  if (k === 'x') return selExit();
  if (k === 'all') { document.querySelectorAll('#view .row[data-ctx]').forEach(r => { const t = rowTrack(r); if (t) { sel.set(t.id, t); r.classList.add('sel'); } }); return selPaint(); }
  if (!list.length) return;
  if (k === 'pl') { pickPlaylist(null, list); return; }
  if (k === 'play') { S.hooks.playList?.(list, false); selExit(); return; }
  if (k === 'queue') { S.hooks.queueAll?.(list); selExit(); return; }
  if (k === 'rm') {
    const n = S.LISTS.__pl, before = S.playlists[n].slice();
    S.playlists[n] = S.playlists[n].filter(t => !sel.has(t.id)); meta(n).u = Date.now(); persist(); S.hooks.side(); selExit(); S.hooks.refresh();
    toast(`Removed ${list.length} from ${n}`, { label: 'Undo', fn: () => { S.playlists[n] = before; persist(); S.hooks.side(); S.hooks.refresh(); } });
  }
}
// long-press a song row (phones) → select mode
(() => {
  let t0 = 0, timer = 0, x = 0, y = 0;
  document.addEventListener('touchstart', e => {
    const r = e.target.closest('#view .row[data-ctx]'); if (!r || e.target.closest('button,.dh')) return;
    x = e.touches[0].clientX; y = e.touches[0].clientY; t0 = Date.now();
    timer = setTimeout(() => { timer = 0; if (!selOn) { selStart(r); r.dataset.lp = '1'; } }, 520);
  }, { passive: true });
  const cancel = e => { if (!timer) return; const p = e.touches?.[0]; if (!p || Math.hypot(p.clientX - x, p.clientY - y) > 10) { clearTimeout(timer); timer = 0; } };
  document.addEventListener('touchmove', cancel, { passive: true });
  document.addEventListener('touchend', () => { clearTimeout(timer); timer = 0; }, { passive: true });
  document.addEventListener('contextmenu', e => { if (e.target.closest('#view .row[data-ctx]') && Date.now() - t0 < 1500) e.preventDefault(); });
})();

export function exportData() {
  const blob = new Blob([JSON.stringify({ app: 'wave', v: 2, likes: S.likes, playlists: S.playlists, history: S.history, recent: S.recent, later: S.later }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `wave-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click(); toast('Backup saved');
}
export function importData(file) {
  file.text().then(txt => {
    const d = JSON.parse(txt), merge = (a, b) => [...a, ...b.filter(x => !a.some(y => y.id === x.id))];
    if (Array.isArray(d.likes)) S.likes = merge(d.likes, S.likes);
    if (Array.isArray(d.later)) S.later = merge(d.later, S.later);
    if (d.playlists && typeof d.playlists === 'object') {
      for (const [n, arr] of Object.entries(d.playlists)) S.playlists[n] = merge(S.playlists[n] || [], arr);
    }
    persist(); S.hooks.side(); S.hooks.refresh(); toast('Backup restored');
  }).catch(() => toast('That file is not a valid backup'));
}
export function importYT() {
  modal(`<h3>Import YouTube playlist</h3><p class="muted" style="margin-bottom:12px">Paste a YouTube playlist link. Up to 200 tracks are copied into your library.</p><input type="text" id="impin" placeholder="https://www.youtube.com/playlist?list=…"><label class="chk"><input type="checkbox" id="impv"> These are videos (show in the Videos section)</label><div class="btns"><button class="btn sec" data-x>Cancel</button><button class="btn" data-ok>Import</button></div>`, b => {
    $('[data-x]', b).onclick = closeModal;
    $('[data-ok]', b).onclick = async () => {
      const v = $('#impin', b).value, m = /[?&]list=([\w-]+)/.exec(v) || /^([\w-]{12,})$/.exec(v.trim());
      if (!m) return toast('No playlist id found in that link');
      try {
        toast('Importing…'); const tr = await playlistTracks(m[1], $('#impv', b).checked); if (!tr.length) return toast('No playable tracks found');
        let n = 'Imported playlist'; for (let i = 2; S.playlists[n]; i++) n = 'Imported playlist ' + i;
        S.playlists[n] = tr.map(t => ({ ...t })); persist(); S.hooks.side(); closeModal(); toast(`Imported ${tr.length} tracks`);
        location.hash = '#/playlist/' + encodeURIComponent(n);
      } catch (e) { toast(errMsg(e)); }
    };
  });
}

export async function share(t) {
  const url = 'https://www.youtube.com/watch?v=' + t.id;
  try { if (navigator.share) return await navigator.share({ title: t.title, text: `${t.title} · ${t.artist}`, url }); } catch { return; }
  navigator.clipboard?.writeText(url); toast('Link copied');
}

/** ⋯ menu for a track. ctx: { pl: playlist name, qi: queue index, el: element to fly from } */
export function trackMenu(t, anchor, ctx = {}) {
  const liked = isLiked(t), isCur = S.cur && S.cur.id === t.id;
  openMenu(anchor, [
    ...(!isCur ? [{ icon: 'next1', label: 'Play next', fn: () => { flyTo(ctx.el); queueNext(t); } },
      { icon: 'queue', label: 'Add to queue', fn: () => { flyTo(ctx.el); queueAdd(t); } }] : []),
    ...(ctx.qi != null && !isCur ? [{ icon: 'close', label: 'Remove from queue', fn: () => removeQueue(ctx.qi) }] : []), '-',
    { icon: liked ? 'heartf' : 'heart', label: liked ? `Remove from Liked ${kind(t)}` : `Save to Liked ${kind(t)}`, fn: () => toggleLike(t) },
    ...(t.v ? [{ icon: 'clock', label: inLater(t) ? 'Remove from Watch later' : 'Save to Watch later', fn: () => toggleLater(t) }] : []),
    ...(S.prefs.lastpl && S.playlists[S.prefs.lastpl] && !S.playlists[S.prefs.lastpl].some(x => x.id === t.id) && S.prefs.lastpl !== ctx.pl ? [{ icon: 'plus', label: `Add to “${S.prefs.lastpl}”`, fn: () => quickAdd(t) }] : []),
    { icon: 'pladd', label: 'Save to playlist…', fn: () => pickPlaylist(t) },
    { icon: 'check', label: 'Select songs…', fn: () => { const r = ctx.el?.closest?.('.row[data-ctx]'); selStart(r || null); } },
    ...(ctx.pl ? [{ icon: 'trash', label: 'Remove from this playlist', fn: () => removeFromPlaylist(ctx.pl, t) }] : []), '-',
    ...(isCur && !t.v ? [{ icon: 'video', label: 'Watch / hide the video', fn: toggleVideoView }] : []),
    { icon: 'search', label: `More from ${t.artist}`, fn: () => { S.hooks.closeNP?.(); location.hash = '#/search/' + encodeURIComponent(t.v ? t.artist : t.artist + ' songs') + (t.v ? '?f=videos' : ''); } },
    { icon: 'share', label: 'Share', fn: () => share(t) },
    { icon: 'ext', label: 'Open on YouTube', fn: () => window.open('https://www.youtube.com/watch?v=' + t.id, '_blank', 'noopener') },
  ], { art: t.art, title: t.title, sub: t.artist + (t.views ? ' · ' + views(t.views) : '') });
}
