/* Entry point: router, Songs/Videos mode, global events, search box, options, gestures, keyboard shortcuts */
import { $, $$, hydrate, setIc, esc, debounce, ic, grad, buzz, LS } from './util.js';
import { S, persist, songsOnly, videosOnly } from './state.js';
import { toast, openMenu, closeMenu, modal, closeModal, askText, confirmBox } from './ui.js';
import { suggest, errMsg, usage } from './api.js';
import { markCurrent, refreshLikes } from './render.js';
import * as P from './player.js';
import * as Lib from './library.js';
import { Views } from './views.js';
import { reveal, pageIn, press, flyTo, motionOn, applyColour, animate } from './fx.js';
import Sync from './sync.js';
import { LANGS, mix } from './lang.js';
import * as TV from './tv.js';
import './gestures.js'
if (P.canPop()) document.querySelectorAll('.js-pop').forEach(b => { b.hidden = false; });
Views.tv = TV.view;
Views.movies = TV.moviesView;

if (motionOn) document.body.classList.add('mo');

/* ---------- sidebar library list ---------- */
function renderSide() {
  const names = Object.keys(S.playlists), h = location.hash;
  const item = (href, cv, nm, sb) => `<a class="spl ${h === href ? 'on' : ''}" href="${href}">${cv}<div class="tx"><div class="nm">${esc(nm)}</div><div class="sb">${sb}</div></div></a>`;
  const box = (bg, i) => `<div class="cv" style="background:${bg}">${ic(i)}</div>`;
  $('#sidepl').innerHTML =
    item('#/liked', box('linear-gradient(135deg,#6d28d9,#22d3ee)', 'heartf'), 'Liked Songs', `Playlist · ${songsOnly(S.likes).length} songs`) +
    item('#/likedv', box('linear-gradient(135deg,#e11d48,#f59e0b)', 'heartf'), 'Liked videos', `Videos · ${videosOnly(S.likes).length}`) +
    item('#/later', box('linear-gradient(135deg,#0ea5e9,#10b981)', 'clock'), 'Watch later', `Videos · ${S.later.length}`) +
    Lib.plNames().map(n => item('#/playlist/' + encodeURIComponent(n), S.playlists[n][0] ? `<img class="cv" src="${S.playlists[n][0].art}" alt="" loading="lazy">` : box(grad(n), 'note'), n, `Playlist · ${S.playlists[n].length}`)).join('');
}

/* ---------- Songs / Videos mode ---------- */
const VIDEO_ROUTES = ['videos', 'likedv', 'later'];
function setMode(m) {
  if (S.mode === m && document.body.dataset.mode === m) return;
  S.mode = m; document.body.dataset.mode = m;
  $('#gq').placeholder = { tv: 'Find a TV channel', videos: 'Search videos on YouTube', anime: 'Search anime' }[m] || 'Search songs, artists, albums';
}
/* Music (Songs / Videos) and Watch (TV / Movies) are one tab each with a small dropdown; Anime is its own tab. */
const SUBS = { music: [['songs', 'Songs', '#/home', 'headph'], ['videos', 'Videos', '#/videos', 'video']], watch: [['tv', 'Live TV', '#/tv', 'tv'], ['movies', 'Movies', '#/movies', 'movie']] };
const lastSub = { music: LS.get('subm', 'songs'), watch: LS.get('subw', 'tv') };
const grpOf = () => S.mode === 'anime' ? 'anime' : S.mode === 'tv' ? 'watch' : 'music';
let navSig = '', navGrp = '';
function navGroups(name) {
  const g = grpOf();
  if (g === 'music') lastSub.music = S.mode === 'videos' ? 'videos' : 'songs';
  if (g === 'watch' && name) lastSub.watch = name === 'movies' ? 'movies' : 'tv';
  const sig = lastSub.music + '|' + lastSub.watch;
  if (sig !== navSig) {   // labels / icons only change when you switch Songs↔Videos or TV↔Movies
    navSig = sig; LS.set('subm', lastSub.music); LS.set('subw', lastSub.watch);
    for (const k of ['music', 'watch']) {
      const s = SUBS[k].find(x => x[0] === lastSub[k]);
      $$(`[data-grp="${k}"]`).forEach(a => { a.setAttribute('href', s[2]); $('.gl', a).textContent = s[1] === 'Live TV' ? 'TV' : s[1]; $('.gi', a).innerHTML = ic(s[3]); });
    }
    $$('[data-grp="anime"] .gi').forEach(x => { x.innerHTML = ic('anime'); });
  }
  if (g !== navGrp) { navGrp = g; $$('#modesw a').forEach(a => a.classList.toggle('on', a.dataset.grp === g)); moveInd($('#modesw'), $(`#modesw a[data-grp="${g}"]`)); }
}
document.addEventListener('click', e => {   // tapping the tab you are already on (or its arrow) opens the dropdown
  const a = e.target.closest('#modesw a[data-grp],#tabs a[data-grp]'); if (!a || a.dataset.grp === 'anime') return;
  const g = a.dataset.grp;
  if (grpOf() === g || e.target.closest('.gc')) {
    e.preventDefault(); e.stopPropagation(); buzz(6);
    openMenu(a, SUBS[g].map(([k, n, href, icon]) => ({ label: n, icon, cur: lastSub[g] === k, fn: () => { location.hash = href; } })), { title: g === 'music' ? 'Music' : 'Watch', sub: 'Switch' });
  }
}, true);
/** Slide a pill indicator under the active segment. */
const lastInd = new WeakMap();
function moveInd(wrap, on) {
  const ind = wrap && $('.seg-ind', wrap); if (!ind || !on) return;
  const prev = lastInd.get(wrap) || null;
  const to = { x: on.offsetLeft, w: on.offsetWidth };
  if (prev && motionOn) animate(ind, { x: [prev.x, to.x], width: [prev.w + 'px', to.w + 'px'] }, { type: 'spring', bounce: 0.25, visualDuration: 0.4 });
  else { ind.style.transform = `translateX(${to.x}px)`; ind.style.width = to.w + 'px'; }
  lastInd.set(wrap, to);
}
let segLast = null;
function segInd() {
  const wrap = $('#view .seg'), on = wrap && $('a.on', wrap); if (!on) return;
  if (segLast) lastInd.set(wrap, segLast);
  requestAnimationFrame(() => { moveInd(wrap, on); segLast = { x: on.offsetLeft, w: on.offsetWidth }; });
}

/* ---------- router ---------- */
let routeTok = 0;
function route(refresh) {
  const full = location.hash.slice(2) || 'home', [pathRaw, qs] = full.split('?');
  const parts = pathRaw.split('/'), name = Views[parts[0]] ? parts[0] : 'home', arg = decodeURIComponent(parts.slice(1).join('/') || ''), params = new URLSearchParams(qs || '');
  const tok = ++routeTok, el = $('#view'), top = el.scrollTop;
  closeMenu(); closeModal(); S.LISTS = {};
  TV.beforeRoute();   // live TV keeps playing in the mini player while the page changes
  Lib.selExit(); $('#top').classList.toggle('scrolled', false);
  if (name === 'anime') setMode('anime');
  else if (name === 'tv' || name === 'movies') setMode('tv');
  else if (VIDEO_ROUTES.includes(name) || (name === 'search' && params.get('f') === 'videos') || (name === 'history' && params.get('k') === 'videos') || (name === 'ytpl' && params.get('v') === '1')) setMode('videos');
  else if (['home', 'liked', 'playlist', 'mix'].includes(name) || (name === 'search' && params.get('f') && params.get('f') !== 'videos') || name === 'history') setMode('songs');
  navGroups(name);
  const group = { videos: 'home', movies: 'tv', liked: 'library', likedv: 'library', later: 'library', playlist: 'library', history: 'library', ytpl: 'library', mix: 'home' }[name] || name;
  $$('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === group));
  if (name !== 'search') { $('#gq').value = ''; $('#gqx').hidden = true; } else if (arg) { $('#gq').value = arg; $('#gqx').hidden = false; }
  if (name !== 'search') segLast = null;
  const holder = document.createElement('div'); holder.className = 'page'; el.replaceChildren(holder);
  Promise.resolve(Views[name](holder, () => tok === routeTok, arg, params)).then(() => { if (tok === routeTok) { markCurrent(); refreshLikes(); reveal(holder); } });
  reveal(holder);
  if (!refresh) pageIn(holder);
  el.scrollTop = refresh ? top : 0;
  renderSide();
}
addEventListener('hashchange', () => route());
Object.assign(S.hooks, {
  pauseYT: P.pauseForTV, tvStopped: P.resync, ytPlaying: () => TV.active() && TV.stop(), bgStopped: () => { if (LS.get('bgtip', 0) > Date.now() - 864e5) return; LS.set('bgtip', Date.now()); toast(isBrave() ? 'Music stopped when the screen went off: turn on Brave’s Background play' : 'Music stopped when the screen went off', { label: 'Fix this', fn: bgHelp }); }, ytStarting: () => TV.active() && TV.stop(), playList: (l, shuf) => { if (shuf) P.forceShuffle(); P.playFrom(l, shuf ? Math.floor(Math.random() * l.length) : 0); }, queueAll: l => P.queueAddAll(l), tvActive: () => TV.active(),
  refresh: () => route(true), side: renderSide, marked: markCurrent, toastErr: e => toast(errMsg(e)), importFile: f => Lib.importData(f),
  reveal, segInd, closeNP: P.closeNP, menu: openMenu, errText: e => errMsg(e),
});

/* ---------- finding the track behind a clicked row / card ---------- */
function findTrack(r) {
  if (r.dataset.ctx && S.LISTS[r.dataset.ctx]) return S.LISTS[r.dataset.ctx][+r.dataset.i];
  if (r.dataset.qi != null) return S.queue[+r.dataset.qi];
  return [S.cur, ...S.queue, ...S.likes, ...S.history, ...S.later].find(t => t && t.id === r.dataset.id);
}
const trackEl = t => t.closest('.row,.card[data-ctx],.vcard');
function menuFor(r, anchor) {
  const t = findTrack(r); if (!t) return;
  Lib.trackMenu(t, anchor, { pl: S.LISTS.__pl, qi: r.dataset.qi != null ? +r.dataset.qi : null, el: r });
}

function sleepMenu(act) {
  const left = P.sleepLeft();
  openMenu(act, [{ label: left ? `Turn off (${left} min left)` : P.sleepAtEnd() ? 'Turn off (end of track)' : 'Off', cur: !left && !P.sleepAtEnd(), fn: () => P.setSleep(0) }, ...[5, 15, 30, 45, 60, 90].map(m => ({ label: m + ' minutes', fn: () => P.setSleep(m) })), { label: 'End of this track', cur: P.sleepAtEnd(), fn: () => P.setSleep('end') }], { title: 'Sleep timer', sub: 'Fades out gently, then pauses' });
}
/* ---------- options menu ---------- */
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
function optionsMenu(btn) {
  const tg = (k, label, after) => ({ icon: S.prefs[k] ? 'check' : 'close', label: `${label}: ${S.prefs[k] ? 'on' : 'off'}`, fn: () => { S.prefs[k] = !S.prefs[k]; persist(true); after?.(); toast(`${label} ${S.prefs[k] ? 'on' : 'off'}`); } });
  openMenu(btn, [
    { icon: S.prefs.theme === 'dark' ? 'sun' : 'moon', label: S.prefs.theme === 'dark' ? 'Light theme' : 'Dark theme', fn: toggleTheme },
    tg('dynamic', 'Colours from artwork', () => { if (!S.prefs.dynamic) applyColour(null); }),
    tg('bg', 'Keep playing in background'),
    tg('autoplay', 'Autoplay similar tracks'), '-',
    { icon: 'note', label: 'Music languages & artists…', fn: langsDialog },
    { icon: 'headph', label: `Play with the screen off${isBrave() ? '' : ' (set up)'}…`, fn: bgHelp },
    ...(installEvt ? [{ icon: 'plus', label: 'Install Wave as an app', fn: () => { installEvt.prompt(); installEvt = null; } }] : []),
    { icon: 'user', label: 'Sync across devices…', fn: () => Sync.click() },
    { icon: 'timer', label: P.sleepLeft() ? `Sleep timer: ${P.sleepLeft()} min left` : P.sleepAtEnd() ? 'Sleep timer: end of track' : 'Sleep timer…', fn: () => sleepMenu(btn) },
    { icon: 'tune', label: 'Keyboard shortcuts', fn: shortcuts }, '-',
    { icon: 'info', label: `YouTube searches today: ${usage().searches} of ~${usage().max}`, fn: () => toast('Home and the feed reuse saved results for days, so most of your daily searches stay free for you. It resets at midnight Pacific time.') },
  ], { title: 'Options', sub: 'Wave' });
}
/** Pick the languages and favourite artists that recommendations follow. */
function langsDialog() {
  let pick = [...(S.prefs.langs || [])];
  const w = { ...Object.fromEntries(mix()) };     // current share per language, in percent
  const mixHtml = () => pick.length < 2 ? '' : `<h3 style="margin-top:18px">Mix</h3>${pick.map(l => `<label class="mixrow"><span>${LANGS[l]}</span><input type="range" min="0" max="100" step="5" data-w="${l}" value="${w[l] ?? 50}"><b data-wv="${l}"></b></label>`).join('')}`;
  const showPct = b => {
    const tot = pick.reduce((a, l) => a + (+w[l] || 0), 0) || 1;
    pick.forEach(l => { const e = $(`[data-wv="${l}"]`, b); if (e) e.textContent = Math.round((+w[l] || 0) * 100 / tot) + '%'; });
  };
  modal(`<h3>Music languages</h3><p class="muted" style="margin-bottom:12px">Home, Browse and Autoplay show songs in these languages. Your own searches are never filtered.</p>
    <div class="chips" id="lchips">${Object.entries(LANGS).map(([k, n]) => `<button class="chip ${pick.includes(k) ? 'on' : ''}" data-l="${k}">${n}</button>`).join('')}</div>
    <div id="lmix"></div>
    <h3 style="margin-top:18px">Favourite artists</h3><input type="text" id="artin" placeholder="e.g. Alan Walker, Eminem, Thalapathy Vijay" value="${esc((S.prefs.artists || []).join(', '))}">
    <p class="muted" style="font-size:12px;margin:-4px 0 10px">Separate names with commas. They get their own rows on Home, following the mix.</p>
    <div class="btns"><button class="btn sec" data-x>Cancel</button><button class="btn" data-ok>Save</button></div>`, b => {
    const drawMix = () => { $('#lmix', b).innerHTML = mixHtml(); showPct(b); };
    drawMix();
    $('#lmix', b).oninput = e => { const r = e.target.closest('[data-w]'); if (r) { w[r.dataset.w] = +r.value; showPct(b); } };
    $('#lchips', b).onclick = e => {
      const c = e.target.closest('[data-l]'); if (!c) return;
      pick = pick.includes(c.dataset.l) ? pick.filter(x => x !== c.dataset.l) : [...pick, c.dataset.l];
      if (w[c.dataset.l] == null) w[c.dataset.l] = 30;
      c.classList.toggle('on', pick.includes(c.dataset.l)); press(c); drawMix();
    };
    $('[data-x]', b).onclick = closeModal;
    $('[data-ok]', b).onclick = () => {
      S.prefs.langs = pick; S.prefs.weights = Object.fromEntries(pick.map(l => [l, +w[l] || 0]));
      S.prefs.artists = $('#artin', b).value.split(',').map(x => x.trim()).filter(Boolean).slice(0, 10);
      persist(true); closeModal(); toast('Recommendations updated');
      if (/^#\/(home)?$|^$/.test(location.hash) || location.hash.startsWith('#/search')) route(true);
    };
  });
}
/* ---------- background play helper ----------
   YouTube's player stops when the screen turns off, and a web page can't change that. Brave can (Settings → Media →
   Background play), so Wave checks which browser you're in and gets you there in one tap. */
const isAndroid = /Android/i.test(navigator.userAgent);
const isBrave = () => !!navigator.brave;
const isApp = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const braveLink = () => `intent://${location.host}${location.pathname}#Intent;scheme=https;package=com.brave.browser;S.browser_fallback_url=${encodeURIComponent('https://play.google.com/store/apps/details?id=com.brave.browser')};end`;
export function bgHelp() {
  const brave = isBrave(), app = isApp();
  const row = (ok, t, s) => `<div class="bgrow ${ok ? 'ok' : ''}"><i>${ok ? '✓' : '•'}</i><div><b>${t}</b><span>${s}</span></div></div>`;
  modal(`<h3>Play with the screen off</h3>
    <p class="muted help">Live TV and movies already keep playing with the screen off. Songs and videos use YouTube’s official player, which stops when the screen turns off; in Brave, one setting keeps it going.</p>
    <div class="bgsteps">
      ${row(brave, brave ? 'You’re using Brave' : 'Open Wave in Brave', brave ? 'Good: Brave can keep YouTube playing in the background.' : isAndroid ? 'Tap the button below: Wave opens in Brave (or the Play Store, to install it).' : 'On your phone, open Wave in the Brave browser.')}
      ${row(false, 'Turn on Background play', 'In Brave: ⋮ menu → Settings → <b>Media</b> → <b>Background play</b> → on.')}
      ${row(false, 'Battery: Unrestricted', 'Android Settings → Apps → <b>Brave</b> → Battery → <b>Unrestricted</b>, so the phone doesn’t stop it to save power.')}
      ${row(app, app ? 'Installed as an app' : 'Install Wave (optional)', app ? 'Wave opens from your home screen.' : 'In Brave: ⋮ menu → <b>Add to Home screen</b>, so Wave opens like an app.')}
      ${row(false, 'Play and lock the phone', 'Music keeps going. Pause / next are on the lock screen and in the notification.')}
    </div>
    <div class="btns">${isAndroid && !brave ? `<a class="btn" href="${braveLink()}">Open Wave in Brave</a>` : ''}${installEvt ? '<button class="btn sec" data-inst>Install Wave</button>' : ''}<button class="btn ${isAndroid && !brave ? 'sec' : ''}" data-x>Got it</button></div>`, b => {
    $('[data-x]', b).onclick = closeModal;
    const ib = $('[data-inst]', b); if (ib) ib.onclick = () => { installEvt?.prompt(); installEvt = null; closeModal(); };
  });
}
function shortcuts() {
  modal(`<h3>Keyboard shortcuts</h3><div class="muted" style="line-height:2"><b>Space</b> or <b>K</b> play / pause<br><b>← →</b> or <b>J / L</b> back / forward 10 s<br><b>0 – 9</b> jump to 0 % – 90 % of the track<br><b>Shift + ← →</b> or <b>P / N</b> previous / next<br><b>↑ ↓</b> volume · <b>M</b> mute<br><b>H</b> like · <b>S</b> shuffle · <b>R</b> repeat<br><b>F</b> full-screen player · <b>V</b> video on / off · <b>X</b> close player<br><b>Q</b> queue · <b>/</b> search · <b>G</b> switch Songs / Videos</div><div class="btns"><button class="btn" data-x>Close</button></div>`, b => { $('[data-x]', b).onclick = closeModal; });
}

/* ---------- one delegated click handler ---------- */
const ACTIONS = {
  play: P.toggle, next: () => P.next(false), prev: P.prev, shuffle: P.toggleShuffle, repeat: P.cycleRepeat,
  refresh: () => S.hooks.refresh(), 'np-open': () => P.openNP(), 'np-close': P.closeNP, 'np-lyrics': () => P.openNP('lyrics'), 'np-video': () => P.toggleVideoView(), vfs: () => P.videoFullscreen(), popout: () => P.popOut(), langs: () => langsDialog(), stop: P.stopPlayer, skipb: () => P.seekBy(-10), skipf: () => P.seekBy(10), 'np-queue': () => { P.closeNP(); location.hash = '#/queue'; },
  heroplay: () => S.hooks.playList?.(songsOnly(S.history).slice(0, 30), false),
  heroshuf: () => S.hooks.playList?.(songsOnly(S.likes), true),
  vchannels: () => import('./learn.js').then(m => m.manageChannels(() => S.hooks.refresh())),
  mute: P.toggleMute, newpl: () => Lib.newPlaylist(n => { location.hash = '#/playlist/' + encodeURIComponent(n); setTimeout(() => Lib.addSongsDialog(n), 350); }), impyt: Lib.importYT, export: Lib.exportData, theme: toggleTheme,
  clearhist: () => confirmBox('Clear history?', 'Your play history on this device will be removed.', () => { S.history = []; persist(); route(true); }, 'Clear'),
  delpl: () => Lib.deletePl(S.LISTS.__pl),
  renamepl: () => Lib.renamePl(S.LISTS.__pl),
};
document.addEventListener('click', e => {
  const act = e.target.closest('[data-act]'), r = e.target.closest('.row'), c = e.target.closest('.card[data-ctx],.vcard[data-ctx]');
  if (Lib.selecting() && r && r.closest('#view') && !e.target.closest('[data-act=menu]')) {   // select mode: taps pick songs
    e.preventDefault(); if (r.dataset.lp) { delete r.dataset.lp; return; } Lib.selToggle(r); return;
  }
  if (act) {
    const a = act.dataset.act;
    if (/^(play|next|prev|skipb|skipf)$/.test(a)) press(act);
    if (a === 'like' && r) { const t = findTrack(r); if (t) Lib.toggleLike(t, act); return; }
    if (a === 'like-cur') { if (S.cur) Lib.toggleLike(S.cur, act); return; }
    if (a === 'pladd' && (r || c)) { const t = findTrack(r || c); if (t) Lib.pickPlaylist(t); return; }
    if (a === 'pladd-cur') { if (S.cur) Lib.pickPlaylist(S.cur); else toast('Play a song first'); return; }
    if (a === 'selmode') { Lib.selStart(); return; }
    if (a === 'plmenu') { e.preventDefault(); e.stopPropagation(); Lib.plMenu(act.dataset.pl || S.LISTS.__pl, act); return; }
    if (a === 'menu' && (r || c)) { menuFor(r || c, act); return; }
    if (a === 'menu-cur') { if (S.cur) Lib.trackMenu(S.cur, act); return; }
    if (a === 'sync') { Sync.click(act); return; }
    if (a === 'options') { optionsMenu(act); return; }
    if (a === 'speed') { openMenu(act, [0.5, 0.75, 1, 1.25, 1.5, 2].map(v => ({ label: v === 1 ? 'Normal' : v + 'x', cur: v === P.getSpeed(), fn: () => P.setSpeed(v) })), { title: 'Playback speed' }); return; }
    if (a === 'sleep') { sleepMenu(act); return; }
    if (ACTIONS[a]) { e.preventDefault(); ACTIONS[a](); }
    return;
  }
  const mp = e.target.closest('[data-mixplay]');
  if (mp) { e.preventDefault(); e.stopPropagation(); import('./mixes.js').then(M => M.mixById(mp.dataset.mixplay)).then(m => m && S.hooks.playList?.(m.tracks, false)); return; }
  const pa = e.target.closest('[data-playall]');
  if (pa) { e.preventDefault(); press(pa); const l = S.LISTS[pa.dataset.playall]; if (l?.length) { P.playFrom(l, 0); if (pa.dataset.playall === 'pl' && S.LISTS.__pl) Lib.touchPl(S.LISTS.__pl, 'p'); } return; }
  const sa = e.target.closest('[data-shufall]');
  if (sa) { const l = S.LISTS[sa.dataset.shufall]; if (l?.length) { P.forceShuffle(); P.playFrom(l, Math.floor(Math.random() * l.length)); } return; }
  const qa = e.target.closest('[data-queueall]');
  if (qa) { const l = S.LISTS[qa.dataset.queueall]; if (l?.length) { flyTo($('#pll img') ? $('#pll .row,#pll .vcard') : null); P.queueAddAll(l); } return; }
  const aa = e.target.closest('[data-addall]');
  if (aa) { const l = S.LISTS[aa.dataset.addall]; if (l?.length) Lib.pickPlaylist(null, l); return; }
  const ps = e.target.closest('[data-plsort]');
  if (ps) { openMenu(ps, Object.entries(Lib.plSorts).map(([k, n]) => ({ label: n, cur: (S.prefs.plsort || 'recent') === k, fn: () => { S.prefs.plsort = k; persist(true); renderSide(); route(true); } })), { title: 'Sort playlists' }); return; }
  const as = e.target.closest('[data-addsongs]');
  if (as) { Lib.addSongsDialog(as.dataset.addsongs); return; }
  const sv = e.target.closest('[data-savepl]');
  if (sv) { let n = sv.dataset.savepl; for (let i = 2; S.playlists[n]; i++) n = sv.dataset.savepl + ' ' + i; S.playlists[n] = S.LISTS.__save.map(t => ({ ...t })); persist(); renderSide(); toast('Saved to your library'); return; }
  if (e.target.closest('[data-clearq]')) { e.preventDefault(); P.clearQueue(); return; }
  if (e.target.closest('[data-saveq]')) { e.preventDefault(); const l = S.queue.slice(); Lib.newPlaylist(n => { S.playlists[n] = l.map(t => ({ ...t })); persist(); renderSide(); toast(`Saved ${l.length} tracks`); }, 'My queue'); return; }
  if (e.target.closest('[data-clearrecent]')) { e.preventDefault(); clearHistory(); return; }
  const dr = e.target.closest('[data-delrecent]');
  if (dr) { e.preventDefault(); S.recent = S.recent.filter(x => x !== dr.dataset.delrecent); persist(true); const chip = dr.closest('.chip'); const a = animate(chip, { scale: [1, 0.6], opacity: [1, 0] }, { duration: 0.18 }); a ? a.then(() => chip.remove()) : chip.remove(); return; }
  const tab = e.target.closest('#np .tabs button'); if (tab) { P.renderNPPanel(tab.dataset.tab); return; }
  const ar = e.target.closest('.a[data-artist]');
  if (ar && r) { e.stopPropagation(); P.closeNP(); const t = findTrack(r); location.hash = '#/search/' + encodeURIComponent(ar.dataset.artist + (t?.v ? '' : ' songs')) + (t?.v ? '?f=videos' : ''); return; }
  if (e.target.closest('.dh')) return;
  if (r && r.dataset.qi != null) { P.play(+r.dataset.qi); if (/^#\/queue/.test(location.hash)) route(true); return; }
  if (r && r.dataset.ctx) { const l = S.LISTS[r.dataset.ctx]; if (l && l[+r.dataset.i]) P.playFrom(l, +r.dataset.i); return; }
  if (c) { const l = S.LISTS[c.dataset.ctx]; if (l) { P.playFrom(l, +c.dataset.i); if (l[+c.dataset.i]?.v && innerWidth > 860) P.openNP(); } }
});
/* Long-press (phone) or right-click (desktop) on any track opens its menu. */
document.addEventListener('contextmenu', e => {
  const r = e.target.closest('.row,.card[data-ctx],.vcard[data-ctx]'); if (!r || e.target.closest('input')) return;
  e.preventDefault(); buzz(10); menuFor(r, r.querySelector('[data-act="menu"]') || r);
});
$('#back').onclick = () => history.back();
$('#fwd').onclick = () => history.forward();
$('#view').addEventListener('scroll', () => $('#top').classList.toggle('scrolled', $('#view').scrollTop > 8), { passive: true });

/* ---------- phone gestures: swipe the mini player ←/→ to skip, ↑ to open; swipe the full player ↓ to close ---------- */
(() => {
  let x0, y0, t0;
  const bar = $('#bar');
  bar.addEventListener('touchstart', e => { if (e.target.closest('input')) { x0 = null; return; } x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); }, { passive: true });
  bar.addEventListener('touchmove', e => { if (x0 == null || innerWidth > 860) return; const dx = e.touches[0].clientX - x0; if (Math.abs(dx) > 10) $('.b-l').style.transform = `translateX(${dx * 0.5}px)`; }, { passive: true });
  bar.addEventListener('touchend', e => {
    if (x0 == null) return; $('.b-l').style.transform = '';
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null;
    if (innerWidth > 860 || Date.now() - t0 > 700) return;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) { buzz(); dx < 0 ? P.next(false) : P.prev(); }
    else if (dy < -40 && Math.abs(dy) > Math.abs(dx)) P.openNP();
  });
  const np = $('#np .np-in'); let ny = null, nd = 0;
  np.addEventListener('touchstart', e => { if (np.scrollTop > 0 || e.target.closest('#npPanel,input')) { ny = null; return; } ny = e.touches[0].clientY; nd = 0; }, { passive: true });
  np.addEventListener('touchmove', e => { if (ny == null) return; nd = Math.max(0, e.touches[0].clientY - ny); np.style.transform = `translateY(${nd * 0.6}px)`; np.style.transition = 'none'; }, { passive: true });
  np.addEventListener('touchend', () => { if (ny == null) return; ny = null; np.style.transition = ''; if (nd > 110) P.closeNP(); else np.style.transform = ''; });
})();

/* ---------- keyboard shortcuts ---------- */
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if ($('#modalbd')) return closeModal(); if ($('#layer .menu')) return closeMenu();
    if (Lib.selecting()) return Lib.selExit();
    if ($('#sugg.show')) return hideSugg(); if (P.isVFull()) return P.videoFullscreen(false); if (P.isNPOpen()) return P.closeNP();
  }
  if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.target.type !== 'range') return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (TV.key(e, k)) return;   // while live TV plays: ↑/↓ change channel, Space, F, M, X
  if (k === ' ') { e.preventDefault(); P.toggle(); }
  else if (k === 'ArrowRight') { e.preventDefault(); e.shiftKey ? P.next(false) : P.seekBy(10); }
  else if (k === 'ArrowLeft') { e.preventDefault(); e.shiftKey ? P.prev() : P.seekBy(-10); }
  else if (k === 'l') P.seekBy(10);
  else if (k === 'j') P.seekBy(-10);
  else if (k === 'k') P.toggle();
  else if (k === 'x') P.stopPlayer();
  else if (/^[0-9]$/.test(k)) P.seekPct(+k / 10);
  else if (k === 'ArrowUp') { e.preventDefault(); P.setVol(+$('#vol').value + 5); }
  else if (k === 'ArrowDown') { e.preventDefault(); P.setVol(+$('#vol').value - 5); }
  else if (k === 'n') P.next(false);
  else if (k === 'p') P.prev();
  else if (k === 'm') P.toggleMute();
  else if (k === 'h') S.cur && Lib.toggleLike(S.cur);
  else if (k === 's') P.toggleShuffle();
  else if (k === 'r') P.cycleRepeat();
  else if (k === 'v') P.toggleVideoView();
  else if (k === 'o') P.popOut();
  else if (k === 'f' && e.shiftKey) P.videoFullscreen();
  else if (k === 'f') P.isNPOpen() ? P.closeNP() : P.openNP();
  else if (k === 'q') location.hash = '#/queue';
  else if (k === 'a') { if (S.cur) Lib.pickPlaylist(S.cur); }
  else if (k === 'g') location.hash = { songs: '#/videos', videos: '#/tv', tv: '#/anime', anime: '#/home' }[S.mode] || '#/home';
  else if (k === '/') { e.preventDefault(); $('#gq').focus(); }
  else if (k === '?') shortcuts();
});

/* ---------- search box: live suggestions + clear button ---------- */
let sel = -1;
const hideSugg = () => { $('#sugg').classList.remove('show'); sel = -1; };
function doSearch(q) {
  q = q.trim(); if (!q) return; hideSugg(); $('#gq').blur();
  if (S.mode === 'anime') { location.hash = '#/anime?q=' + encodeURIComponent(q); return; }
  if (S.mode === 'tv') { location.hash = '#/tv?q=' + encodeURIComponent(q); return; }   // TV mode: find a channel, no YouTube search
  const cur = new URLSearchParams(location.hash.split('?')[1] || '').get('f');
  const f = location.hash.startsWith('#/search/') && cur ? cur : (S.mode === 'videos' ? 'videos' : '');
  location.hash = '#/search/' + encodeURIComponent(q) + (f ? '?f=' + f : '');
}
const showSugg = debounce(async () => {
  const q = $('#gq').value.trim(); let items, recent = false;
  if (S.mode === 'tv' || S.mode === 'anime') return hideSugg();
  if (!q) { items = S.recent.slice(0, 6); recent = true; }
  else { const s = await suggest(q); items = s.length ? s : S.recent.filter(r => r.toLowerCase().includes(q.toLowerCase())).slice(0, 6); }
  if (document.activeElement !== $('#gq') || !items.length) return hideSugg();
  const isRecent = i => S.recent.some(r => r.toLowerCase() === i.toLowerCase());
  $('#sugg').innerHTML = (recent ? '<div class="sh"><span>Recent searches</span><button type="button" class="sclear" data-clearall>Clear all</button></div>' : '') +
    items.map(i => `<div data-q="${esc(i)}">${ic(isRecent(i) ? 'clock' : 'search')}<span>${esc(i)}</span>${isRecent(i)
      ? `<i class="sdel" data-delq="${esc(i)}" title="Remove from history">${ic('close')}</i>`
      : `<i class="fill" data-fill="${esc(i)}" title="Edit">${ic('cl')}</i>`}</div>`).join('');
  $('#sugg').classList.add('show'); sel = -1;
}, 140);
/** Wipe all previous searches (with Undo). */
function clearHistory() {
  const old = S.recent; if (!old.length) return;
  S.recent = []; persist(true); hideSugg();
  if (/^#\/search\/?$/.test(location.hash)) route(true);
  toast('Search history cleared', { label: 'Undo', fn: () => { S.recent = old; persist(true); if (/^#\/search\/?$/.test(location.hash)) route(true); } });
}
const syncClear = () => { $('#gqx').hidden = !$('#gq').value; };
$('#gq').addEventListener('input', () => { syncClear(); showSugg(); });
$('#gq').addEventListener('focus', showSugg);
$('#gq').addEventListener('blur', () => setTimeout(hideSugg, 150));
$('#gq').addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('#gq').value) { e.stopPropagation(); clearSearch(); return; }
  const its = $$('#sugg [data-q]');
  if (e.key === 'ArrowDown' && its.length) { e.preventDefault(); sel = (sel + 1) % its.length; }
  else if (e.key === 'ArrowUp' && its.length) { e.preventDefault(); sel = (sel - 1 + its.length) % its.length; }
  else return;
  its.forEach((d, i) => d.classList.toggle('sel', i === sel)); $('#gq').value = its[sel].dataset.q; syncClear();
});
$('#sform').addEventListener('submit', e => { e.preventDefault(); doSearch($('#gq').value); });
$('#sugg').addEventListener('mousedown', e => {
  if (e.target.closest('[data-clearall]')) { e.preventDefault(); clearHistory(); return; }
  const del = e.target.closest('[data-delq]');
  if (del) {
    e.preventDefault(); S.recent = S.recent.filter(r => r !== del.dataset.delq); persist(true);
    const row = del.closest('[data-q]'); const a = animate(row, { opacity: [1, 0], x: [0, 30] }, { duration: 0.18 });
    const after = () => { row.remove(); if (!$('#sugg [data-q]')) hideSugg(); };
    a ? a.then(after) : after(); return;
  }
  const f = e.target.closest('[data-fill]');
  if (f) { e.preventDefault(); $('#gq').value = f.dataset.fill + ' '; syncClear(); showSugg(); return; }
  const d = e.target.closest('[data-q]'); if (d) { e.preventDefault(); $('#gq').value = d.dataset.q; doSearch(d.dataset.q); }
});
function clearSearch() {
  $('#gq').value = ''; syncClear(); $('#gq').focus(); showSugg();
  press($('#sform'));
}
$('#gqx').addEventListener('mousedown', e => e.preventDefault());   // keep focus in the box
$('#gqx').onclick = clearSearch;

/* ---------- theme ---------- */
function applyTheme() {
  document.documentElement.dataset.theme = S.prefs.theme;
  $('meta[name=theme-color]').content = S.prefs.theme === 'dark' ? '#09090d' : '#eeeef5';
}
function toggleTheme() {
  const go = () => { S.prefs.theme = S.prefs.theme === 'dark' ? 'light' : 'dark'; persist(true); applyTheme(); };
  document.startViewTransition && motionOn ? document.startViewTransition(go) : go();
}

/* ---------- connectivity ---------- */
addEventListener('offline', () => toast('You’re offline. Saved lists still work.'));
addEventListener('online', () => toast('Back online'));

/* ---------- boot ---------- */
hydrate(); applyTheme(); renderSide(); P.restoreLast(); setMode(location.hash.startsWith('#/videos') ? 'videos' : location.hash.startsWith('#/anime') ? 'anime' : 'songs'); route(); Sync.init();
requestAnimationFrame(() => navGroups());
addEventListener('resize', debounce(() => { lastInd.delete($('#modesw')); navGroups(); }, 100));
/* Updates: check for a new version on start, when you come back to the app and every 30 min.
   When one is installed, reload once so old and new files never mix (but not in the middle of a song or TV). */
if ('serviceWorker' in navigator) {
  const hadOld = !!navigator.serviceWorker.controller;
  let reg = null, reloaded = false;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => { reg = r; r.update().catch(() => {}); }).catch(() => {});
  setInterval(() => reg?.update().catch(() => {}), 30 * 60e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reg?.update().catch(() => {}); });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadOld || reloaded) return;
    reloaded = true;
    if (P.isPlaying() || TV.active()) toast('Wave was updated: the new version loads next time you open it');
    else location.reload();
  });
}
