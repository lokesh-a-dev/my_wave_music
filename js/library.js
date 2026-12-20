/* Likes, Watch later, playlists, backup/restore, YouTube playlist import, track context menu */
import { $, ic, esc, buzz, views } from './util.js';
import { S, persist, isLiked } from './state.js';
import { toast, modal, closeModal, openMenu, askText } from './ui.js';
import { playlistTracks, searchTracks, errMsg } from './api.js';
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
export function addToPlaylist(name, t) {
  (S.playlists[name] ||= []);
  if (S.playlists[name].some(x => x.id === t.id)) return false;
  S.playlists[name].push({ ...t }); persist(); S.hooks.side(); return true;
}
/** "Add songs" panel on a playlist: your liked + recently played songs (free) and a YouTube search. */
export function addSongsDialog(name) {
  const inPl = () => new Set((S.playlists[name] || []).map(t => t.id));
  const local = () => { const seen = new Set(), out = [];
    for (const t of [...S.likes, ...S.history, ...Object.values(S.playlists).flat()]) if (!t.v && !seen.has(t.id)) { seen.add(t.id); out.push(t); }
    return out; };
  let shown = [], mode = 'local';
  const rowH = (t, i, has) => `<div class="asr"><img src="${esc(t.art)}" alt="" loading="lazy"><div class="tx"><b>${esc(t.title)}</b><span>${esc(t.artist)}</span></div><button class="ib ${has ? 'on' : ''}" data-add="${i}" title="${has ? 'Added' : 'Add'}">${ic(has ? 'check' : 'plus')}</button></div>`;
  modal(`<h3>Add songs to “${esc(name)}”</h3>
    <form class="asf" id="asf"><input type="search" id="asq" placeholder="Search YouTube or filter your songs" autocomplete="off" enterkeyhint="search"><button class="btn sm" type="submit">Search</button></form>
    <div class="muted ash" id="ash"></div><div class="asl" id="asl"></div>
    <div class="btns"><button class="btn" data-x>Done</button></div>`, b => {
    const box = $('#asl', b), hint = $('#ash', b), q = $('#asq', b);
    const draw = list => { shown = list; const has = inPl(); box.innerHTML = list.length ? list.map((t, i) => rowH(t, i, has.has(t.id))).join('') : `<p class="muted" style="padding:14px 4px">${mode === 'local' ? 'Nothing here yet. Search YouTube above.' : 'No songs found.'}</p>`; };
    const showLocal = () => { mode = 'local'; const f = q.value.trim().toLowerCase(); hint.textContent = f ? 'From your songs. Tap Search to look on YouTube.' : 'Your liked & recently played songs'; draw(local().filter(t => !f || (t.title + ' ' + t.artist).toLowerCase().includes(f)).slice(0, 60)); };
    showLocal();
    q.oninput = showLocal;
    $('#asf', b).onsubmit = async e => {
      e.preventDefault(); const v = q.value.trim(); if (!v) return;
      mode = 'yt'; hint.textContent = 'Searching YouTube…'; q.blur();
      try { const { tracks } = await searchTracks(v); hint.textContent = `YouTube results for “${v}”`; draw(tracks); }
      catch (err) { hint.textContent = errMsg(err); }
    };
    box.onclick = e => {
      const btn = e.target.closest('[data-add]'); if (!btn) return;
      const t = shown[+btn.dataset.add];
      if (addToPlaylist(name, t)) { btn.classList.add('on'); btn.innerHTML = ic('check'); buzz(10); toast(`Added to ${name}`); }
      else { S.playlists[name] = S.playlists[name].filter(x => x.id !== t.id); persist(); S.hooks.side(); btn.classList.remove('on'); btn.innerHTML = ic('plus'); toast(`Removed from ${name}`); }
    };
    $('[data-x]', b).onclick = () => { closeModal(); S.hooks.refresh(); };
    b.addEventListener('mousedown', e => { if (e.target === b) S.hooks.refresh(); });   // closed by tapping outside
  });
}
export function newPlaylist(then, initial) {
  askText('New playlist', 'My playlist', n => {
    if (S.playlists[n]) return toast('That name already exists');
    S.playlists[n] = []; persist(); S.hooks.side(); toast('Playlist created'); then?.(n);
  }, initial);
}
/** Add one track (or a whole list) to a playlist picked in a dialog. */
export function pickPlaylist(t, many) {
  const list = many || [t], names = Object.keys(S.playlists);
  const has = n => !many && S.playlists[n].some(x => x.id === t.id);
  modal(`<h3>${many ? `Add ${many.length} tracks to…` : 'Add to playlist'}</h3><button class="mpl" data-new>${ic('plus')}<b>New playlist</b></button>${names.map(n => `<button class="mpl" data-p="${esc(n)}"><span style="flex:1">${esc(n)} <span class="muted">· ${S.playlists[n].length}</span></span>${has(n) ? ic('check') : ''}</button>`).join('')}<div class="btns"><button class="btn sec" data-x>Done</button></div>`, b => {
    $('[data-x]', b).onclick = closeModal;
    const addAll = n => { const c = list.filter(x => addToPlaylist(n, x)).length; toast(c ? `Added ${c} to ${n}` : `Already in ${n}`); };
    $('[data-new]', b).onclick = () => newPlaylist(addAll);
    b.querySelectorAll('[data-p]').forEach(el => el.onclick = () => {
      const n = el.dataset.p;
      if (has(n)) { removeFromPlaylist(n, t); } else addAll(n);
      closeModal();
    });
  });
}
export function removeFromPlaylist(n, t) {
  const at = S.playlists[n].findIndex(x => x.id === t.id); if (at < 0) return;
  S.playlists[n].splice(at, 1); persist(); S.hooks.side(); S.hooks.refresh();
  toast('Removed from ' + n, { label: 'Undo', fn: () => { S.playlists[n]?.splice(at, 0, t); persist(); S.hooks.side(); S.hooks.refresh(); } });
}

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
    { icon: 'pladd', label: 'Add to playlist…', fn: () => pickPlaylist(t) },
    ...(ctx.pl ? [{ icon: 'trash', label: 'Remove from this playlist', fn: () => removeFromPlaylist(ctx.pl, t) }] : []), '-',
    ...(isCur && !t.v ? [{ icon: 'video', label: 'Watch / hide the video', fn: toggleVideoView }] : []),
    { icon: 'search', label: `More from ${t.artist}`, fn: () => { S.hooks.closeNP?.(); location.hash = '#/search/' + encodeURIComponent(t.v ? t.artist : t.artist + ' songs') + (t.v ? '?f=videos' : ''); } },
    { icon: 'share', label: 'Share', fn: () => share(t) },
    { icon: 'ext', label: 'Open on YouTube', fn: () => window.open('https://www.youtube.com/watch?v=' + t.id, '_blank', 'noopener') },
  ], { art: t.art, title: t.title, sub: t.artist + (t.views ? ' · ' + views(t.views) : '') });
}
