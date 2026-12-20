/* Page views. Songs side: home, liked, playlists. Videos side: videos home, liked videos, watch later.
   Shared: search (Songs / Videos / Playlists tabs), library, history, queue. */
import { $, ic, esc, grad, hue, debounce, ago, thumb } from './util.js';
import { plNames, plSorts } from './library.js';
import { S, isLiked, persist, songsOnly, videosOnly } from './state.js';
import { trending, searchTracks, searchPlaylists, playlistTracks } from './api.js';
import { row, vcard, rowsHtml, carHtml, vgridHtml, vcarHtml, skel, mosaic, totalDur, setTint, apiFail, moodTiles, empty, VCATS } from './render.js';
import { moveQueue } from './player.js';
import { TOPICS, channels, feed } from './learn.js';
import { dailyMixes, mixById } from './mixes.js';
import * as Anime from './anime.js';
import { LANGS, langSearch, langOpt, keep, isExplicit, inLang, mix, mixSeq, weave, artistLang, mixLabel } from './lang.js';

const cover = (cls, bg, icon) => `<div class="${cls}" style="background:${bg}">${ic(icon)}</div>`;
const LIKED_BG = 'linear-gradient(135deg,#6d28d9,#22d3ee)', VLIKED_BG = 'linear-gradient(135deg,#e11d48,#f59e0b)', LATER_BG = 'linear-gradient(135deg,#0ea5e9,#10b981)';
const topPlayed = v => Object.values(S.plays).filter(p => p.n >= 2 && !!p.t.v === v).sort((a, b) => b.n - a.n || b.at - a.at).map(p => p.t);
let sortables = [];
const killSortables = () => { sortables.forEach(s => s.destroy()); sortables = []; };

export const Views = {
  anime: (el, tok, arg, params) => Anime.view(el, tok, arg, params),
  /* ---------------- SONGS HOME ----------------
     Rows follow your music languages + favourite artists, nothing explicit (SafeSearch strict + title filter),
     and the page keeps loading more rows from YouTube playlists as you scroll. */
  async home(el, tokCheck) {
    const hr = new Date().getHours();
    const greet = hr < 5 ? 'Late night vibes' : hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : hr < 21 ? 'Good evening' : 'Good night';
    setTint(262); shown.clear();
    const names = Object.keys(S.playlists), hist = songsOnly(S.history), top = keep(topPlayed(false));
    const quick = [
      { href: '#/liked', name: 'Liked Songs', cv: cover('cv', LIKED_BG, 'heartf') },
      ...names.slice(0, 5).map(n => ({ href: '#/playlist/' + encodeURIComponent(n), name: n, cv: S.playlists[n][0] ? `<img class="cv" src="${S.playlists[n][0].art}" alt="">` : cover('cv', grad(n), 'note') })),
      ...(names.length < 5 && hist.length ? [{ href: '#/history', name: 'Recently played', cv: `<img class="cv" src="${hist[0].art}" alt="">` }] : []),
    ];
    // One "<language> hits" row per language plus favourite-artist rows, interleaved by the language mix
    // (70/30 → about 4 English rows for every 2 Tamil ones).
    const groups = {};
    mix().forEach(([l]) => (groups[l] = [{ id: 'hl' + l, lang: l, title: `${LANGS[l]} hits`, load: () => { const x = langSearch(l); return searchTracks(x.q, { ...x.opt, safe: true, bg: true }).then(r => r.tracks); } }]));
    (S.prefs.artists || []).forEach((a, i) => {
      const l = artistLang(a);
      groups[l]?.push({ id: 'ha' + i, title: `${a} hits`, load: () => searchTracks(`${a} hit songs`, { ...langOpt(l), safe: true, bg: true }).then(r => r.tracks) });
    });
    const slots = [...weave(groups, 6), { id: 'htr', title: 'Trending now', min: 6, load: () => trending('10') }];
    const langNames = mixLabel() || 'All languages';
    const last = hist[0], likedN = songsOnly(S.likes).length;
    const hero = last
      ? `<section class="hn" style="--art:url('${thumb(last.id, 'hqdefault')}')"><div class="hn-bg"></div>
          <div class="hn-in"><img class="hn-art" src="${esc(last.art)}" alt=""><div class="hn-tx"><small>Pick up where you left off</small><b>${esc(last.title)}</b><span>${esc(last.artist)}</span></div></div>
          <div class="hn-act"><button class="hn-play" data-act="heroplay">${ic('play')}Play</button>${likedN >= 3 ? `<button class="hn-b" data-act="heroshuf">${ic('shuffle')}Shuffle liked</button>` : `<a class="hn-b" href="#/history">${ic('clock')}History</a>`}</div></section>`
      : `<section class="hn welcome"><div class="hn-bg"></div><div class="hn-in"><div class="hn-tx"><small>Welcome to Wave</small><b>Find your sound</b><span>Search any song in the world, or start from a mix below.</span></div></div>
          <div class="hn-act"><a class="hn-play" href="#/search">${ic('search')}Search</a><a class="hn-b" href="#/library">${ic('library')}Library</a></div></section>`;
    const dateLine = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
    el.innerHTML = `<div class="hello hh"><div><small class="hdate">${esc(dateLine)}</small><h1>${greet}</h1></div><button class="pill" data-act="langs" title="Change music languages & artists">${ic('note')}${esc(langNames)}${ic('edit', 'pe')}</button></div>
      ${hero}
      <div class="quick">${quick.map(q => `<a class="qt" href="${q.href}">${q.cv}<span>${esc(q.name)}</span><i class="qp">${ic('play')}</i></a>`).join('')}</div>
      <div id="hMix"><h2>Made for you</h2>${skel()}</div>
      ${slots.map(x => `<div id="${x.id}"><h2>${esc(x.title)}</h2>${skel()}</div>`).join('')}
      ${top.length >= 3 ? `<h2>Your top songs <a href="#" data-playall="htop">Play all</a></h2>${carHtml(top.slice(0, 15), 'htop')}` : ''}
      ${hist.length ? `<h2>Jump back in <a href="#/history">Show all</a></h2>${carHtml(hist.slice(0, 15), 'hj')}` : ''}
      <div id="hB"></div>
      <h2>Browse all</h2>${moodTiles()}
      <div id="feed"></div><div id="feedEnd">${skel(6)}</div>`;
    dailyMixes().then(m => {
      const box = $('#hMix'); if (!box || !tokCheck()) return;
      if (!m.length) return box.remove();
      box.innerHTML = `<h2>Made for you <small class="muted">new every day</small></h2><div class="car">${m.map(x => `<a class="card mixc" href="#/mix/${x.id}"><div class="im">${x.arts.length >= 4 ? `<div class="cover">${x.arts.map(a => `<img src="${esc(a)}" alt="" loading="lazy">`).join('')}</div>` : `<div class="cover" style="background:${x.bg}"></div>`}<b class="mixt" style="background:${x.bg}">${esc(x.title.replace(/ mix$/i, ''))}</b><span class="pb" data-mixplay="${x.id}">${ic('play')}</span></div><div class="ct">${esc(x.title)}</div><div class="ca">${esc(x.sub)}</div></a>`).join('')}</div>`;
      S.hooks.reveal(box);
    }).catch(() => $('#hMix')?.remove());
    let failShown = false;
    // Fetch every row at once, then fill them top to bottom so a song never shows up in two rows.
    const results = await Promise.all(slots.map(x => x.load().then(v => ({ v }), e => ({ e }))));
    if (!tokCheck()) return;
    slots.forEach((x, i) => {
      const box = $('#' + x.id), r = results[i]; if (!box) return;
      if (r.e) { if (failShown) box.remove(); else { failShown = true; apiFail(box, r.e); } return; }
      const tr = keep(r.v).filter(t => !shown.has(t.id) && (!x.lang || inLang(t, x.lang)));
      if (tr.length < (x.min || 3)) return box.remove();
      tr.forEach(t => shown.add(t.id));
      box.innerHTML = `<h2>${esc(x.title)} <a href="#" data-playall="${x.id}">Play all</a></h2>${carHtml(tr.slice(0, 24), x.id)}`;
      S.hooks.reveal(box);
    });
    if (!tokCheck()) return;
    const likedSongs = keep(songsOnly(S.likes));
    if (likedSongs.length) {
      const a = likedSongs[Math.floor(Date.now() / 864e5) % Math.min(likedSongs.length, 6)].artist;   // one artist per day, so it's one search a day at most
      try {
        const { tracks } = await searchTracks(a + ' songs', { safe: true, bg: true }); if (!tokCheck()) return;
        const f = keep(tracks).filter(t => !isLiked(t)).slice(0, 15);
        if (f.length >= 4) { $('#hB').innerHTML = `<h2>Because you liked ${esc(a)}</h2>${carHtml(f, 'hb')}`; S.hooks.reveal($('#hB')); }
      } catch { /* optional section */ }
    }
    if (tokCheck()) startFeed(tokCheck);
  },

  /* ---------------- VIDEOS HOME ---------------- */
  async videos(el, tokCheck, _a, params) {
    setTint(350);
    const c = params.get('c') ?? '', only = params.get('ch') || '', hist = videosOnly(S.history), tname = TOPICS.find(x => x[0] === c)?.[1] || 'For you';
    const href = (t, ch) => '#/videos' + (t || ch ? '?' + new URLSearchParams({ ...(t && { c: t }), ...(ch && { ch }) }) : '');
    el.innerHTML = `<div class="hello"><h1>Videos</h1><span class="pill">${ic('video')}Learn</span></div>
      <div class="chips scrollx">${TOPICS.map(([id, n]) => `<a class="chip ${id === c ? 'on' : ''}" href="${href(id)}">${esc(n)}</a>`).join('')}<button class="chip" data-act="vchannels">${ic('tune')}Channels</button></div>
      <div class="chrow scrollx" id="vC"></div>
      ${!c && !only && hist.length ? `<h2>Continue watching <a href="#/history?k=videos">Show all</a></h2>${vcarHtml(hist.slice(0, 12), 'vh')}` : ''}
      ${!c && !only && S.later.length ? `<h2>Watch later <a href="#/later">Show all</a></h2>${vcarHtml(S.later.slice(0, 12), 'vl')}` : ''}
      <div id="vT"><h2>New in ${esc(tname)}</h2>${skel(8, 'video')}</div>`;
    try {
      const chs = await channels(c); if (!tokCheck()) return;
      $('#vC').innerHTML = chs.map(x => `<a class="chav ${x.id === only ? 'on' : ''}" href="${href(c, x.id === only ? '' : x.id)}" title="${esc(x.title)}">${x.art ? `<img src="${esc(x.art)}" alt="" loading="lazy">` : `<span style="background:${grad(x.title)}"></span>`}<small>${esc(x.title)}</small></a>`).join('');
      const tr = (await feed(c, only)).filter(t => !isExplicit(t)); if (!tokCheck()) return;
      const name = only ? chs.find(x => x.id === only)?.title || 'Channel' : `New in ${tname}`;
      $('#vT').innerHTML = `<h2>${esc(name)} ${tr.length ? '<a href="#" data-playall="vt">Play all</a>' : ''}</h2>${tr.length ? vgridHtml(tr.slice(0, 60), 'vt') : empty('video', 'No new videos from these channels yet.')}`;
      S.hooks.reveal($('#vT'));
    } catch (e) { if (tokCheck()) apiFail($('#vT'), e); }
  },

  /* ---------------- SEARCH ---------------- */
  async search(el, tokCheck, q, params) {
    const f = params.get('f') || (S.mode === 'videos' ? 'videos' : 'songs');
    setTint(f === 'videos' ? 340 : 200);
    if (!q) {
      el.innerHTML = `<h1>Search</h1>${S.recent.length ? `<h2>Recent searches <a href="#" data-clearrecent>Clear all</a></h2><div class="chips">${S.recent.slice(0, 12).map(r => `<span class="chip rc"><a href="#/search/${encodeURIComponent(r)}${f === 'videos' ? '?f=videos' : ''}">${esc(r)}</a><button data-delrecent="${esc(r)}" title="Remove">${ic('close')}</button></span>`).join('')}</div>` : ''}
        ${f === 'videos' ? `<h2>Explore videos</h2><div class="tiles">${TOPICS.slice(1).map(([id, n]) => `<a class="tile" href="#/videos?c=${id}" style="background:${grad(n + 'v')}">${esc(n)}</a>`).join('')}</div>` : `<h2>Browse all</h2>${moodTiles()}`}`;
      if (matchMedia('(pointer:fine)').matches) $('#gq').focus();
      return;
    }
    const tab = k => `#/search/${encodeURIComponent(q)}?f=${k}`;
    el.innerHTML = `<h1 class="rq">“${esc(q)}”</h1><div class="seg">${[['songs', 'Songs', 'note'], ['videos', 'Videos', 'video'], ['playlists', 'Playlists', 'library']].map(([k, l, i]) => `<a class="${f === k ? 'on' : ''}" href="${tab(k)}">${ic(i)}${l}</a>`).join('')}<i class="seg-ind"></i></div><div id="sr">${skel(8, f === 'videos' ? 'video' : 'row')}</div>`;
    S.hooks.segInd();
    S.recent = [q, ...S.recent.filter(r => r.toLowerCase() !== q.toLowerCase())].slice(0, 15); persist(true);
    try {
      if (f === 'playlists') {
        const pls = await searchPlaylists(q); if (!tokCheck()) return;
        $('#sr').innerHTML = pls.length
          ? `<div class="grid">${pls.map(p => `<a class="card pl" href="#/ytpl/${p.id}?t=${encodeURIComponent(p.title)}"><div class="im"><img src="${esc(p.art)}" alt="" loading="lazy"></div><div class="ct">${esc(p.title)}</div><div class="ca">${esc(p.by)}</div></a>`).join('')}</div>`
          : empty('library', 'No playlists found.');
        S.hooks.reveal($('#sr')); return;
      }
      const songs = f === 'songs';
      const { tracks, next } = await searchTracks(q, { songs }); if (!tokCheck()) return;
      if (!tracks.length) { $('#sr').innerHTML = empty('search', `No playable ${songs ? 'songs' : 'videos'} for “${esc(q)}”. Try different words${songs ? ' or the Videos tab' : ''}.`); return; }
      $('#sr').innerHTML = `<div class="acts" style="margin-top:0"><button class="pbtn" data-playall="sr" title="Play all">${ic('play')}</button><button class="btn sec" data-shufall="sr">${ic('shuffle')}Shuffle</button><button class="btn sec" data-addall="sr">${ic('pladd')}Save all</button>${songs ? `<button class="btn sec" data-act="selmode">${ic('check')}Select</button>` : ''}<span class="muted">${tracks.length}${next ? '+' : ''} ${songs ? 'songs' : 'videos'}</span></div>
        <div id="srl">${songs ? rowsHtml(tracks, 'sr') : vgridHtml(tracks, 'sr')}</div>${next ? '<button class="loadmore" id="more">Load more</button>' : ''}`;
      S.hooks.reveal($('#sr'));
      let nt = next; const more = $('#more');
      if (more) {
        const load = async () => {
          if (more.dataset.busy) return; more.dataset.busy = 1; more.textContent = 'Loading…';
          try {
            const r = await searchTracks(q, { songs, token: nt }); nt = r.next;
            const start = S.LISTS.sr.length; S.LISTS.sr = S.LISTS.sr.concat(r.tracks);
            const tmp = r.tracks.map((t, i) => (songs ? row : vcard)(t, 'sr', start + i)).join('');
            $(songs ? '#srl .rows' : '#srl .vgrid').insertAdjacentHTML('beforeend', tmp);
            S.hooks.marked(); S.hooks.reveal($('#srl'));
            if (nt) { more.textContent = 'Load more'; delete more.dataset.busy; } else more.remove();
          } catch (e) { more.textContent = 'Load more'; delete more.dataset.busy; S.hooks.toastErr(e); }
        };
        more.onclick = load;   // a tap, not auto-scroll: every extra page is a full YouTube search
      }
    } catch (e) { if (tokCheck()) apiFail($('#sr'), e); }
  },

  /* ---------------- LIBRARY ---------------- */
  library(el) {
    setTint(280);
    const names = plNames(), ls = songsOnly(S.likes).length, lv = videosOnly(S.likes).length, sortName = plSorts[S.prefs.plsort || 'recent'];
    const big = (href, bg, icon, title, sub) => `<a class="card pl" href="${href}"><div class="im big-ic" style="background:${bg}">${ic(icon)}</div><div class="ct">${title}</div><div class="ca">${sub}</div></a>`;
    el.innerHTML = `<h1>Your Library</h1><div class="acts" style="margin-top:0"><button class="btn" data-act="newpl">${ic('plus')}New playlist</button><button class="btn sec" data-act="impyt">Import from YouTube</button><button class="btn sec" data-act="export">Export backup</button><label class="btn sec" style="cursor:pointer">Restore backup<input type="file" id="impf" accept=".json" hidden></label></div>
      <h2>Songs ${names.length > 1 ? `<button class="btn sec sm plsortb" data-plsort>${ic('sort')}${sortName}</button>` : ''}</h2><div class="grid">${big('#/liked', LIKED_BG, 'heartf', 'Liked Songs', ls + ' songs')}
        ${names.map(n => { const m = S.plmeta[n] || {}; return `<a class="card pl" href="#/playlist/${encodeURIComponent(n)}"><div class="im">${S.playlists[n][0] ? `<img src="${S.playlists[n][0].art}" alt="">` : `<div class="big-ic" style="background:${grad(n)}">${ic('note')}</div>`}<button class="ib plm" data-act="plmenu" data-pl="${esc(n)}" title="More">${ic('more')}</button></div><div class="ct">${esc(n)}</div><div class="ca">${S.playlists[n].length} songs${m.p ? ' · played ' + ago(new Date(m.p).toISOString()) : ''}</div></a>`; }).join('')}
        <button class="card pl newpl" data-act="newpl"><div class="im big-ic">${ic('plus')}</div><div class="ct">New playlist</div><div class="ca">Make another</div></button></div>
      <h2>Videos</h2><div class="grid">${big('#/likedv', VLIKED_BG, 'heartf', 'Liked videos', lv + ' videos')}${big('#/later', LATER_BG, 'clock', 'Watch later', S.later.length + ' videos')}${big('#/history?k=videos', grad('hist'), 'clock', 'Watch history', videosOnly(S.history).length + ' videos')}</div>
      ${S.history.length ? `<h2>Recently played <a href="#/history">Show all</a></h2>${rowsHtml(songsOnly(S.history).slice(0, 8), 'lh')}` : ''}`;
    $('#impf').onchange = e => e.target.files[0] && S.hooks.importFile(e.target.files[0]);
  },

  history(el, _t, _a, params) {
    const k = params.get('k') === 'videos' ? 'videos' : 'songs', list = k === 'videos' ? videosOnly(S.history) : songsOnly(S.history);
    setTint(30);
    el.innerHTML = `<h1>${k === 'videos' ? 'Watch history' : 'Recently played'}</h1><div class="chips"><a class="chip ${k === 'songs' ? 'on' : ''}" href="#/history">Songs</a><a class="chip ${k === 'videos' ? 'on' : ''}" href="#/history?k=videos">Videos</a></div>${list.length
      ? `<div class="acts" style="margin-top:6px"><button class="pbtn" data-playall="hh">${ic('play')}</button><button class="btn sec" data-act="clearhist">Clear history</button></div>${k === 'videos' ? vgridHtml(list, 'hh') : rowsHtml(list, 'hh')}`
      : empty(k === 'videos' ? 'video' : 'note', `${k === 'videos' ? 'Videos you watch' : 'Songs you play'} show up here.`)}`;
  },

  liked(el) { list(el, { title: 'Liked Songs', tracks: songsOnly(S.likes), label: 'Playlist', bg: LIKED_BG, emptyText: 'Tap the heart on any song to save it here.' }); },
  likedv(el) { list(el, { title: 'Liked videos', tracks: videosOnly(S.likes), label: 'Videos', bg: VLIKED_BG, grid: true, emptyText: 'Tap the heart on any video to save it here.' }); },
  later(el) { list(el, { title: 'Watch later', tracks: S.later, label: 'Videos', bg: LATER_BG, grid: true, later: true, emptyText: 'Use ⋯ → Save to Watch later on any video.' }); },
  async mix(el, tokCheck, id) {
    el.innerHTML = skel(10);
    const m = await mixById(id); if (!tokCheck()) return;
    if (!m) { el.innerHTML = empty('note', 'This mix isn’t ready today. Play and like a few songs, and it comes back tomorrow.'); return; }
    list(el, { title: m.title, tracks: m.tracks, label: 'Made for you · ' + m.sub, bg: m.bg, emptyText: '' });
  },
  playlist(el, _t, name) {
    const l = S.playlists[name];
    if (!l) { el.innerHTML = empty('library', 'Playlist not found.'); return; }
    list(el, { title: name, tracks: l, label: 'Your playlist', pl: name, emptyText: 'Empty for now. Tap “Add songs” above, or use ⋯ on any song → Add to playlist.' });
  },

  async ytpl(el, tokCheck, id, params) {
    const title = params.get('t') || 'Playlist', v = params.get('v') === '1';
    setTint(hue(id));
    el.innerHTML = `<div class="hero">${cover('cover', grad(id), 'note')}<div><small>YouTube playlist</small><h1>${esc(title)}</h1><div class="muted">Loading…</div></div></div>${skel(8, 'row')}`;
    try {
      const tr = await playlistTracks(id, v); if (!tokCheck()) return;
      el.innerHTML = `<div class="hero">${mosaic(tr)}<div><small>YouTube playlist</small><h1>${esc(title)}</h1><div class="muted">${tr.length} tracks ${totalDur(tr) ? '· ' + totalDur(tr) : ''}</div></div></div><div class="acts"><button class="pbtn" data-playall="yp">${ic('play')}</button><button class="btn sec" data-shufall="yp">${ic('shuffle')}Shuffle</button><button class="btn sec" data-savepl="${esc(title)}">${ic('plus')}Save to library</button>${v ? '' : `<a class="btn sec" href="#/ytpl/${id}?t=${encodeURIComponent(title)}&v=1">${ic('video')}Open as videos</a>`}</div>${v ? vgridHtml(tr, 'yp') : rowsHtml(tr, 'yp')}`;
      S.LISTS.__save = tr;
    } catch (e) { if (tokCheck()) apiFail(el, e); }
  },

  queue(el) {
    setTint(180); killSortables(); const up = S.queue.slice(S.idx + 1);
    el.innerHTML = `<h1>Queue</h1>${S.cur ? `<h2>Now playing</h2><div class="rows">${row(S.cur, null, 0, { qi: S.idx })}</div>` : ''}
      <h2>Next up <span class="h2acts">${up.length ? `<a href="#" data-saveq>Save as playlist</a><a href="#" data-clearq>Clear</a>` : ''}</span></h2>${up.length
      ? `<div class="rows" id="qrows">${up.map((t, i) => row(t, null, i, { qi: S.idx + 1 + i, drag: true })).join('')}</div><p class="muted hint">Drag ${ic('drag')} to reorder · long-press or right-click a track for more</p>`
      : empty('queue', 'Your queue is empty. Add tracks with ⋯ → Add to queue.')}`;
    if (up.length && window.Sortable) sortables.push(new Sortable($('#qrows'), { handle: '.dh', animation: 220, easing: 'cubic-bezier(.22,1,.36,1)', ghostClass: 'ghost', onEnd: e => { moveQueue(S.idx + 1 + e.oldIndex, S.idx + 1 + e.newIndex); S.hooks.refresh(); } }));
  },
};


/* ---------------- endless Songs home ----------------
   Each extra row is a YouTube playlist (≈2 quota units) found by a playlist search (100 units,
   shared by up to 12 rows, kept 7 days), so scrolling a long way stays cheap. */
const shown = new Set();
const FLAVOURS = {
  ta: ['tamil hits', 'tamil melody songs', 'tamil kuthu songs', 'tamil love songs', 'tamil 90s hits', 'tamil gaana songs', 'tamil sad songs', 'tamil workout songs', 'tamil 2000s hits', 'tamil party songs'],
  en: ['best english songs of all time', 'english pop hits', 'edm hits alan walker style', 'english rap hits', 'imagine dragons style rock anthems', 'english workout songs', 'english chill songs', 'english 2010s hits', 'english love songs', 'english party songs', 'english 2000s hits', 'english acoustic songs', 'english hip hop hits', 'english rock classics', 'english 90s hits'],
};
/** Playlist searches for the endless feed, one list per language, mixed by the language mix. */
function feedQueries() {
  const groups = {};
  mix().forEach(([l]) => (groups[l] = (FLAVOURS[l] || ['hits', 'melody songs', 'love songs', 'party songs', 'sad songs', '90s hits'].map(w => `${LANGS[l].toLowerCase()} ${w}`)).map(q => ({ q, l }))));
  (S.prefs.artists || []).forEach((a, i) => { const l = artistLang(a); groups[l]?.splice(1 + i * 2, 0, { q: `${a} songs`, l }); });
  return groups;
}
function startFeed(tokCheck) {
  // Every row picks its language from the mix (70/30 → en, ta, en, en, en, ta…), each language with its own playlist pool.
  const st = { g: feedQueries(), qi: {}, pls: {}, dead: new Set(), seq: mixSeq(10), k: 0, seen: new Set(), n: 0, busy: false, done: false };
  const end = $('#feedEnd'), view = $('#view');
  const near = () => end.isConnected && end.getBoundingClientRect().top < view.getBoundingClientRect().bottom + 900;
  /** Make sure language l has playlists waiting; false once its searches are used up. */
  async function fill(l) {
    while (!st.pls[l]?.length) {
      const qs = st.g[l] || [], i = st.qi[l] || 0;
      if (i >= qs.length) return false;
      st.qi[l] = i + 1;
      const pls = await searchPlaylists(qs[i].q + ' playlist', { ...langOpt(l), safe: true, bg: true });
      (st.pls[l] ||= []).push(...pls.filter(p => !st.seen.has(p.id) && !isExplicit(p)).slice(0, 12));   // one search feeds up to 12 rows
    }
    return true;
  }
  const nextLang = () => {
    for (let j = 0; j < st.seq.length; j++) { const l = st.seq[(st.k + j) % st.seq.length]; if (!st.dead.has(l)) { st.k += j + 1; return l; } }
    return null;
  };
  async function nextRow() {
    let l = nextLang();
    for (let tries = 0; tries < 6 && l; tries++) {
      if (!(await fill(l))) { st.dead.add(l); l = nextLang(); continue; }
      const p = st.pls[l].shift(); st.seen.add(p.id);
      const tr = keep(await playlistTracks(p.id, false, 1)).filter(t => (!t.dur || (t.dur >= 60 && t.dur <= 600)) && !shown.has(t.id));
      if (!tokCheck()) return false;
      if (tr.length < 6) continue;
      tr.forEach(t => shown.add(t.id));
      const id = 'f' + st.n++, d = document.createElement('div'); d.className = 'feedrow';
      d.innerHTML = `<h2><span class="ft">${esc(p.title)}</span><span class="h2acts"><a href="#" data-playall="${id}">Play all</a><a href="#/ytpl/${p.id}?t=${encodeURIComponent(p.title)}">Open</a></span></h2>${carHtml(tr.slice(0, 20), id)}`;
      $('#feed').appendChild(d); S.hooks.reveal(d); S.hooks.marked();
      return true;
    }
    return !!l;   // false only when every language has run out of playlists
  }
  async function pump() {
    if (st.busy || st.done) return; st.busy = true;
    try {
      while (tokCheck() && near()) { if (!(await nextRow())) { st.done = true; break; } }
    } catch (e) { if (tokCheck()) { end.innerHTML = `<div class="feed-msg">${esc(S.hooks.errText(e))}</div>`; st.done = true; } }
    st.busy = false;
    if (st.done && tokCheck()) { if (!end.querySelector('.feed-msg')) end.innerHTML = `<div class="feed-msg">${ic('check')} You’re all caught up. Search for more, or change your languages above.</div>`; io.disconnect(); }
  }
  const io = new IntersectionObserver(es => { if (es[0].isIntersecting) pump(); }, { root: view, rootMargin: '900px' });
  io.observe(end);
}

/* A list page: liked songs/videos, watch later, or one of your playlists (sortable, filterable, drag to reorder). */
const SORTS = [['custom', 'Custom order'], ['recent', 'Recently added'], ['title', 'Title'], ['artist', 'Artist']];
let plView = { key: '', sort: 'custom', q: '' };
function list(el, o) {
  killSortables(); setTint(hue(o.title));
  if (plView.key !== o.title) plView = { key: o.title, sort: 'custom', q: '' };
  const tracks = o.tracks;
  el.innerHTML = `<div class="hero">${o.bg ? `<div class="cover big-ic" style="background:${o.bg}">${ic(o.later ? 'clock' : 'heartf')}</div>` : mosaic(tracks)}<div><small>${o.label}</small><h1>${esc(o.title)}</h1><div class="muted">${tracks.length} ${o.grid ? 'videos' : 'songs'} ${totalDur(tracks) ? '· ' + totalDur(tracks) : ''}${o.pl && S.plmeta[o.pl]?.u ? ` · updated ${ago(new Date(S.plmeta[o.pl].u).toISOString())}` : ''}</div></div></div>
    <div class="acts"><button class="pbtn" data-playall="pl" ${tracks.length ? '' : 'disabled'}>${ic('play')}</button>${o.pl ? `<button class="btn" data-addsongs="${esc(o.pl)}">${ic('plus')}Add songs</button>` : ''}<button class="btn sec" data-shufall="pl">${ic('shuffle')}Shuffle</button><button class="btn sec" data-queueall="pl" title="Add all to queue">${ic('queue')}Queue all</button>${!o.grid && tracks.length > 1 ? `<button class="btn sec" data-act="selmode" title="Select songs">${ic('check')}Select</button>` : ''}${o.pl ? `<button class="ib wide-only" data-act="renamepl" title="Rename">${ic('edit')}</button><button class="ib wide-only" data-act="delpl" title="Delete playlist">${ic('trash')}</button><button class="ib" data-act="plmenu" title="More">${ic('more')}</button>` : ''}
      ${tracks.length > 3 ? `<span class="grow"></span><label class="find">${ic('search')}<input id="plq" placeholder="Find in ${o.grid ? 'list' : 'playlist'}" value="${esc(plView.q)}"></label><button class="btn sec sm" id="plsort">${ic('tune')}${SORTS.find(s => s[0] === plView.sort)[1]}</button>` : ''}</div>
    <div id="pll"></div>`;
  S.LISTS.__pl = o.pl;
  const draw = () => {
    killSortables();
    let l = tracks.slice(); const q = plView.q.toLowerCase();
    if (plView.sort === 'recent') l.reverse();
    if (plView.sort === 'title') l.sort((a, b) => a.title.localeCompare(b.title));
    if (plView.sort === 'artist') l.sort((a, b) => a.artist.localeCompare(b.artist));
    if (q) l = l.filter(t => (t.title + ' ' + t.artist).toLowerCase().includes(q));
    const canDrag = !!o.pl && plView.sort === 'custom' && !q;
    $('#pll').innerHTML = !tracks.length ? empty(o.grid ? 'video' : 'note', o.emptyText) : !l.length ? empty('search', 'No matches.') : o.grid ? vgridHtml(l, 'pl') : rowsHtml(l, 'pl', { drag: canDrag });
    S.hooks.marked(); S.hooks.reveal($('#pll'));
    if (canDrag && window.Sortable && $('#pll .rows')) sortables.push(new Sortable($('#pll .rows'), { handle: '.dh', animation: 220, easing: 'cubic-bezier(.22,1,.36,1)', ghostClass: 'ghost', onEnd: e => {
      const arr = S.playlists[o.pl], [t] = arr.splice(e.oldIndex, 1); arr.splice(e.newIndex, 0, t); persist(); S.hooks.side(); draw();
    } }));
  };
  draw();
  const qi = $('#plq'); if (qi) qi.oninput = debounce(() => { plView.q = qi.value; draw(); }, 120);
  const sb = $('#plsort'); if (sb) sb.onclick = () => S.hooks.menu(sb, SORTS.map(([k, n]) => ({ label: n, cur: plView.sort === k, fn: () => { plView.sort = k; sb.innerHTML = ic('tune') + n; draw(); } })));
}
