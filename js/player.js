/* YouTube player, queue, background playback, full-screen "Now playing", synced lyrics.
   Songs play in audio view (big artwork, the video is hidden behind the player bar at low resolution → less data).
   Videos play in video view (corner mini player + big video in the full-screen player). */
import { $, $$, setIc, esc, fmt, hue, LS, thumb, buzz, ic } from './util.js';
import { S, persist } from './state.js';
import { toast } from './ui.js';
import { searchTracks } from './api.js';
import { row, markCurrent, refreshLikes } from './render.js';
import { animate, artColour, applyColour, press } from './fx.js';
import { keep } from './lang.js';

let yt = null, ytReady = false, pendingLoad = null;
let playing = false, loaded = false, resumeAt = 0, dragging = false, ytFails = 0;
let shuffleOn = false, repeatMode = 0, speed = 1, vol = LS.get('vol', 80), muted = false;
let sleepTimer = null, sleepAt = 0, sleepEnd = false;
let npOpen = false, npTab = 'next', vidOn = false;   // vidOn: show the picture (on for videos, off for songs)
let userPaused = false, hiddenAt = 0, wasPlayingAtHide = false, sysPaused = false, bgTries = 0;
const lyricsCache = {};

export const isNPOpen = () => npOpen;
export const getSpeed = () => speed;
export const isPlaying = () => playing;
export const sleepLeft = () => (sleepAt ? Math.max(0, Math.ceil((sleepAt - Date.now()) / 60000)) : 0);
export const sleepAtEnd = () => sleepEnd;
const videoView = () => !!S.cur && vidOn;
export const curTime = () => (ytReady && loaded ? yt.getCurrentTime() : resumeAt);

/* ---------- silent audio loop that owns the notification ----------
   The song itself plays inside YouTube's iframe, so Android builds the lock-screen / notification player from YouTube's own
   session (title + play/pause only). A page that plays media itself owns the session instead, so our Previous / Next buttons,
   title and artwork show. This 1-second silent WAV loops only while a song plays. */
const silent = (() => {
  const n = 8000, b = new Uint8Array(44 + n).fill(0x80), v = new DataView(b.buffer), w = (o, t) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
  const a = new Audio(URL.createObjectURL(new Blob([b], { type: 'audio/wav' }))); a.loop = true; a.setAttribute('playsinline', ''); return a;
})();
window.__keep = silent;
const keepPlay = () => { try { silent.play().catch(() => {}); } catch { /* blocked until a tap */ } };
const keepStop = () => { try { silent.pause(); } catch { /* ignore */ } };

/* ---------- YouTube IFrame API ---------- */
const tag = document.createElement('script'); tag.src = 'https://www.youtube.com/iframe_api'; document.head.appendChild(tag);
window.onYouTubeIframeAPIReady = () => {
  yt = new YT.Player('ytbox', {
    width: '100%', height: '100%',
    playerVars: { playsinline: 1, controls: 0, rel: 0, iv_load_policy: 3, disablekb: 1, fs: 0, origin: location.origin },
    events: {
      onReady: () => { ytReady = true; window.__yt = yt; yt.setVolume(vol); if (muted) yt.mute(); setTimeout(fitVideo, 300); if (pendingLoad) { pendingLoad(); pendingLoad = null; } },
      onStateChange: e => {
        const st = e.data, P = YT.PlayerState;
        if (st === P.PLAYING && userPaused && S.hooks.tvActive?.()) { yt.pauseVideo(); return; }   // TV took over while this was loading: stay paused
        if (st === P.PLAYING) { ytFails = 0; sysPaused = false; S.hooks.ytPlaying?.(); }   // a song started → live TV stops
        playing = st === P.PLAYING; document.body.classList.toggle('playing', playing);
        if (playing) keepPlay(); else if (st === P.PAUSED) keepStop();
        $$('.js-play').forEach(b => { setIc(b, playing ? 'pause' : 'play'); b.classList.toggle('loading', st === P.BUFFERING); });
        if (st === P.PLAYING && S.cur && !S.cur.dur) S.cur.dur = Math.round(yt.getDuration());
        if (st === P.PLAYING) tick(true);
        if (st === P.ENDED) onEnded();
        if (st === P.PAUSED) onPausedBySystem();
        if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
      },
      onError: () => {
        if (S.cur?.anime) {   // anime episodes: Muse Asia licenses by country, so don't skip through the whole season
          document.dispatchEvent(new CustomEvent('yterr', { detail: S.cur }));
          toast('This episode is not available in your country. Try the other language, or use the official services listed below the episodes.');
          return;
        }
        ytFails++;
        if (ytFails <= 3) { toast('Can’t play this one here, skipping'); next(true, true); }
        else { ytFails = 0; toast('Several tracks failed. Try another search.'); }
      },
    },
  });
};

/* ---------- background playback ----------
   Phones pause web video when the screen turns off. Browsers with a background-play setting (e.g. Brave) keep going;
   elsewhere we try to resume right after the system pause, and again when you come back. */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); wasPlayingAtHide = playing; bgTries = 0; return; }
  if (sysPaused && S.prefs.bg && ytReady && !userPaused) { sysPaused = false; if (!playing && Date.now() - hiddenAt > 8000) S.hooks.bgStopped?.(); yt.playVideo(); }
});
function onPausedBySystem() {
  if (userPaused || !S.prefs.bg || !wasPlayingAtHide) return;
  if (!document.hidden || Date.now() - hiddenAt > 2500 || bgTries >= 4) return;   // a later pause = you pressed pause on the lock screen
  sysPaused = true; bgTries++;
  setTimeout(() => { if (!userPaused && ytReady) yt.playVideo(); }, 200 + bgTries * 300);
}

function onEnded() {
  if (sleepEnd) { sleepEnd = false; userPaused = true; $$('.js-sleep').forEach(b => b.classList.remove('on-dot')); toast('Sleep timer: stopped'); return; }
  next(true);
}
function loadCurrent(start = 0) {
  const go = () => { yt.loadVideoById({ videoId: S.cur.id, startSeconds: start, suggestedQuality: videoView() ? 'default' : 'small' }); loaded = true; yt.setPlaybackRate(speed); };
  if (ytReady) go(); else pendingLoad = go;
}

/* ---------- transport ---------- */
export function play(i) {
  if (i < 0 || i >= S.queue.length) return;
  keepPlay();   // inside the tap that started the song, so the browser allows it
  S.hooks.ytStarting?.();   // one thing at a time: live TV stops before the song starts
  S.idx = i; S.cur = S.queue[i]; loaded = false; resumeAt = 0; userPaused = false; vidOn = !!S.cur.v;
  S.history = [S.cur, ...S.history.filter(h => h.id !== S.cur.id)].slice(0, 80);
  const p = S.plays[S.cur.id] || { n: 0 }; S.plays[S.cur.id] = { n: p.n + 1, t: S.cur, at: Date.now() };
  const ks = Object.keys(S.plays); if (ks.length > 300) ks.sort((a, b) => S.plays[a].n - S.plays[b].n).slice(0, ks.length - 300).forEach(k => delete S.plays[k]);
  persist(true);
  syncUI(true); loadCurrent(0); placeVideo(); markCurrent(); saveLast();
  if (npOpen) renderNPPanel();
  const nx = S.queue[i + 1]; if (nx) { const im = new Image(); im.src = thumb(nx.id, 'hqdefault'); }   // next artwork ready before it's needed
}
/** Live TV started: pause the song/video (as if you pressed pause). */
export function pauseForTV() {   // also while the song is still loading / buffering
  userPaused = true; sysPaused = false;
  if (ytReady) { try { const st = yt.getPlayerState(); if (playing || st === YT.PlayerState.PLAYING || st === YT.PlayerState.BUFFERING || st === -1 || st === 5) yt.pauseVideo(); } catch { /* player not ready */ } }
}
/** Put the song back on the lock screen after TV stops. */
export function resync() { if (S.cur) syncUI(); }
export function playFrom(list, i) { S.queue = list.map(t => ({ ...t })); play(i); }
export function toggle() {
  if (!S.cur) return toast('Search for a song and press play');
  keepPlay();
  if (!loaded) { S.hooks.ytStarting?.(); userPaused = false; return loadCurrent(resumeAt); }
  if (!ytReady) return;
  const st = yt.getPlayerState();   // pausing also works while the track is still buffering
  if (st === YT.PlayerState.PLAYING || st === YT.PlayerState.BUFFERING) { userPaused = true; yt.pauseVideo(); }
  else { S.hooks.ytStarting?.(); userPaused = false; yt.playVideo(); }
}
export async function next(auto, skipAuto) {
  if (!S.queue.length) return;
  if (auto && !skipAuto && repeatMode === 2) return play(S.idx);
  let n;
  if (shuffleOn && S.queue.length > 1) { do n = Math.floor(Math.random() * S.queue.length); while (n === S.idx); } else n = S.idx + 1;
  if (n >= S.queue.length) {
    if (repeatMode === 1 || !auto) n = 0;
    else if (S.prefs.autoplay && await autoRadio()) n = S.idx + 1;
    else { playing = false; document.body.classList.remove('playing'); return; }
  }
  play(n);
}
export function prev() {
  if (!ytReady || !S.cur) return;
  if (loaded && yt.getCurrentTime() > 4) return yt.seekTo(0, true);
  play(S.idx > 0 ? S.idx - 1 : S.queue.length - 1);
}
/** When the queue ends, keep going with more from the same artist / channel. */
async function autoRadio() {
  if (!S.cur) return false;
  try {
    const v = !!S.cur.v;
    // videos: carry on with new uploads from your learning channels (no search, nothing random)
    const tracks = v ? await (await import('./learn.js')).feed('') : (await searchTracks(`${S.cur.artist} songs`, { songs: true, bg: true })).tracks;
    const seen = new Set([...S.queue.map(t => t.id), ...S.history.slice(0, 30).map(t => t.id)]);
    const add = keep(tracks).filter(t => !seen.has(t.id)).slice(0, 12);
    if (!add.length) return false;
    S.queue.push(...add); toast(v ? 'Autoplay: more from your learning channels' : `Autoplay: more from ${S.cur.artist}`); if (npOpen) renderNPPanel(); return true;
  } catch { return false; }
}
export function toggleShuffle() { shuffleOn = !shuffleOn; $$('.js-shuf').forEach(b => b.classList.toggle('on', shuffleOn)); toast(shuffleOn ? 'Shuffle on' : 'Shuffle off'); }
export function forceShuffle() { shuffleOn = true; $$('.js-shuf').forEach(b => b.classList.add('on')); }
export function cycleRepeat() {
  repeatMode = (repeatMode + 1) % 3;
  $$('.js-rep').forEach(b => { b.classList.toggle('on', repeatMode > 0); setIc(b, repeatMode === 2 ? 'repeat1' : 'repeat'); });
  toast(['Repeat off', 'Repeat all', 'Repeat one'][repeatMode]);
}
export function seekBy(sec, hint) {
  if (!S.cur) return;
  if (!ytReady || !loaded) { resumeAt = Math.max(0, resumeAt + sec); return; }
  const d = yt.getDuration() || S.cur.dur || 0, to = Math.max(0, Math.min(d ? d - 0.5 : Infinity, yt.getCurrentTime() + sec));
  yt.seekTo(to, true); tick(true);
  if (hint !== false) osd(sec);
}
/** Big "+10s" bubble; repeated presses add up (+20s, +30s…). */
let osdSum = 0, osdT = 0;
function osd(sec) {
  const el = $('#osd'); if (!el) return;
  osdSum = (Math.sign(osdSum) === Math.sign(sec) ? osdSum : 0) + sec;
  el.textContent = (osdSum > 0 ? '+' : '−') + Math.abs(osdSum) + 's';
  el.className = ''; void el.offsetWidth; el.className = 'show ' + (osdSum > 0 ? 'r' : 'l');
  clearTimeout(osdT); osdT = setTimeout(() => { el.className = ''; osdSum = 0; }, 800);
}
/** Jump to a fraction of the track (keys 0–9). */
export function seekPct(f) {
  if (!S.cur) return; const d = (ytReady && yt.getDuration()) || S.cur.dur || 0; if (!d) return;
  if (!loaded) { resumeAt = d * f; return loadCurrent(resumeAt); }
  yt.seekTo(d * f, true); tick(true);
}
export function setSpeed(v) { speed = v; if (ytReady) yt.setPlaybackRate(v); $$('.js-speed').forEach(b => b.classList.toggle('on-dot', v !== 1)); toast('Speed ' + v + 'x'); }

/* ---------- sleep timer (fades out over the last 20 s) ---------- */
export function setSleep(min) {
  clearInterval(sleepTimer); sleepTimer = null; sleepAt = 0; sleepEnd = false; if (ytReady && !muted) yt.setVolume(vol);
  const dot = on => $$('.js-sleep').forEach(b => b.classList.toggle('on-dot', on));
  if (min === 'end') { sleepEnd = true; dot(true); return toast('Stopping after this track'); }
  if (!min) { dot(false); return toast('Sleep timer off'); }
  dot(true); sleepAt = Date.now() + min * 60000; toast(`Sleep timer: ${min} min`);
  sleepTimer = setInterval(() => {
    const left = (sleepAt - Date.now()) / 1000;
    if (left <= 0) {
      clearInterval(sleepTimer); sleepTimer = null; sleepAt = 0; dot(false);
      if (ytReady) { userPaused = true; yt.pauseVideo(); setTimeout(() => !muted && yt.setVolume(vol), 400); }
      toast('Sleep timer: paused. Good night 🌙');
    } else if (left < 20 && ytReady && !muted) yt.setVolume(Math.round(vol * left / 20));
  }, 500);
}

/* ---------- volume ---------- */
const updMute = () => $$('.js-mute').forEach(b => setIc(b, muted || vol === 0 ? 'mute' : 'vol'));
export function setVol(v) {
  vol = Math.max(0, Math.min(100, v)); $('#vol').value = vol; $('#vol').style.setProperty('--p', vol + '%');
  muted = false; if (ytReady) { yt.unMute(); yt.setVolume(vol); } LS.set('vol', vol); updMute();
}
export function toggleMute() { muted = !muted; if (ytReady) muted ? yt.mute() : yt.unMute(); updMute(); }
$('#vol').value = vol; $('#vol').style.setProperty('--p', vol + '%');
$('#vol').addEventListener('input', e => setVol(+e.target.value));
$('#vol').addEventListener('wheel', e => { e.preventDefault(); setVol(vol + (e.deltaY < 0 ? 5 : -5)); }, { passive: false });
updMute();

/* ---------- queue ---------- */
export function queueNext(t) { S.queue.splice(S.idx + 1, 0, { ...t }); if (S.idx < 0) play(0); else toast('Playing next'); refreshQueueUI(); }
export function queueAdd(t) { S.queue.push({ ...t }); if (S.idx < 0) play(0); else toast('Added to queue'); refreshQueueUI(); }
export function queueAddAll(list) { const was = S.idx < 0; S.queue.push(...list.map(t => ({ ...t }))); if (was) play(0); toast(`Added ${list.length} to queue`); refreshQueueUI(); }
export function clearQueue() {
  const old = { q: S.queue, i: S.idx };
  S.queue = S.queue.slice(S.idx, S.idx + 1); S.idx = S.queue.length ? 0 : -1; refreshQueueUI();
  toast('Queue cleared', { label: 'Undo', fn: () => { const id = S.cur?.id; S.queue = old.q; S.idx = Math.max(0, old.q.findIndex(t => t.id === id)); refreshQueueUI(); } });
}
export function removeQueue(qi) {
  if (qi === S.idx) return toast('That’s playing now');
  const [t] = S.queue.splice(qi, 1); if (qi < S.idx) S.idx--; refreshQueueUI();
  toast('Removed from queue', { label: 'Undo', fn: () => { S.queue.splice(qi, 0, t); if (qi <= S.idx) S.idx++; refreshQueueUI(); } });
}
export function moveQueue(from, to) {
  if (from === to) return;
  const [t] = S.queue.splice(from, 1); S.queue.splice(to, 0, t);
  if (S.idx === from) S.idx = to; else if (from < S.idx && to >= S.idx) S.idx--; else if (from > S.idx && to <= S.idx) S.idx++;
  saveLast();
}
export function refreshQueueUI() { if (/^#\/queue/.test(location.hash)) S.hooks.refresh(); if (npOpen) renderNPPanel(); saveLast(); }

/* ---------- resume where you left off ---------- */
function saveLast() { if (S.cur) LS.set('last', { queue: S.queue.slice(0, 150), idx: Math.min(S.idx, 149), t: ytReady && loaded ? yt.getCurrentTime() : resumeAt }); }
export function restoreLast() {
  const l = LS.get('last', null); if (!l || !l.queue?.length) return;
  S.queue = l.queue; S.idx = Math.max(0, Math.min(l.idx, S.queue.length - 1)); S.cur = S.queue[S.idx]; resumeAt = l.t || 0; loaded = false; vidOn = !!S.cur.v;
  syncUI(); placeVideo(); markCurrent();
  const d = S.cur.dur || 0; tcs.forEach(e => e.textContent = fmt(resumeAt)); lastPct = -1; setSeekUI(d ? resumeAt / d : 0);
}
setInterval(() => { if (playing) saveLast(); }, 5000);
addEventListener('pagehide', saveLast);

/* ---------- UI sync ---------- */
function syncUI(changed) {
  const c = S.cur; if (!c) return; document.body.classList.remove('idle');
  $('#barTitle').textContent = c.title; $('#barArtist').textContent = c.artist; $('#barArt').src = c.art;
  $('#npTitle').textContent = c.title; $('#npArtist').textContent = c.artist; $('#npBg').src = thumb(c.id, 'hqdefault');
  const art = $('#npArt'); art.onerror = () => { art.onerror = null; art.src = thumb(c.id, 'hqdefault'); art.classList.add('crop'); };
  art.classList.toggle('crop', false); art.src = thumb(c.id, 'maxresdefault');
  if (changed) {
    animate($('#npArtW'), { scale: [0.9, 1], opacity: [0.4, 1] }, { type: 'spring', bounce: 0.35, visualDuration: 0.5 });
    animate($('.b-l'), { x: [14, 0], opacity: [0.3, 1] }, { type: 'spring', bounce: 0.2, visualDuration: 0.35 });
  }
  document.body.classList.toggle('cur-video', !!c.v);
  $('#npMode').innerHTML = `<button class="chip" data-act="np-video">${vidOn ? 'Audio only' : (c.v ? 'Show video' : 'Watch video')}</button>`;
  $('#npLbl').textContent = c.v ? 'Now watching' : 'Now playing';
  document.title = `${c.title} · Wave`; refreshLikes();
  lastDur = -1; tds.forEach(e => e.textContent = fmt(c.dur));
  document.documentElement.style.setProperty('--h', hue(c.artist));
  artColour(c.id, thumb(c.id, 'mqdefault')).then(rgb => { if (S.cur === c) applyColour(rgb); });
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: c.title, artist: c.artist, album: c.v ? 'Wave · Videos' : 'Wave', artwork: [{ src: thumb(c.id, 'mqdefault'), sizes: '320x180', type: 'image/jpeg' }, { src: thumb(c.id, 'hqdefault'), sizes: '480x360', type: 'image/jpeg' }] });
    const H = [['play', () => { userPaused = false; ytReady && loaded ? yt.playVideo() : toggle(); }], ['pause', () => { userPaused = true; ytReady && yt.pauseVideo(); }],
      ['nexttrack', () => next(false)], ['previoustrack', prev],
      /* no seekforward / seekbackward: Android would show those ±10 s buttons in place of Previous / Next (the bar still scrubs via seekto) */
      ['seekforward', null], ['seekbackward', null],
      ['seekto', d => ytReady && loaded && yt.seekTo(d.seekTime, true)], ['stop', () => { userPaused = true; ytReady && yt.pauseVideo(); }]];
    for (const [a, f] of H) { try { navigator.mediaSession.setActionHandler(a, f); } catch { /* unsupported action */ } }
  }
}
const seeks = $$('.js-seek'), tcs = $$('.js-tc'), tds = $$('.js-td'), mprog = $('#mprog');
let lastSec = -1, lastDur = -1, lastPct = -1, lastPos = 0;
function setSeekUI(f) {
  const pct = Math.round(Math.max(0, Math.min(1, f || 0)) * 1000);
  if (pct === lastPct) return; lastPct = pct;
  const p = pct / 10 + '%';
  for (const r of seeks) { if (!dragging) r.value = pct; r.style.setProperty('--p', p); }
  mprog.style.width = p;
}
/** Time + seek bars. Does no DOM work while the app is in the background, and only touches what changed. */
function tick(force) {
  if (!ytReady || !S.cur || !loaded) return;
  const d = yt.getDuration() || S.cur.dur || 0, c = yt.getCurrentTime() || 0;
  if (playing && d && Date.now() - lastPos > 1000 && navigator.mediaSession?.setPositionState) {
    lastPos = Date.now(); try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(c, d), playbackRate: speed }); } catch { /* ignore */ }
  }
  if (document.hidden && !force) return;
  if (!dragging) {
    const sec = Math.floor(c); if (sec !== lastSec || force) { lastSec = sec; const t = fmt(c); for (const e of tcs) e.textContent = t; }
    setSeekUI(d ? c / d : 0);
  }
  if (Math.floor(d) !== lastDur) { lastDur = Math.floor(d); const t = fmt(d); for (const e of tds) e.textContent = t; }
  if (npOpen && npTab === 'lyrics') syncLyrics(c);
}
setInterval(() => { if (playing) tick(); }, 250);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(true); });   // catch up instantly when you come back
seeks.forEach(r => {
  r.addEventListener('pointerdown', () => { dragging = true; });
  r.addEventListener('input', () => {
    const d = (ytReady && yt.getDuration()) || S.cur?.dur || 0;
    r.style.setProperty('--p', r.value / 10 + '%'); tcs.forEach(e => e.textContent = fmt(d * r.value / 1000));
  });
  r.addEventListener('change', () => {
    dragging = false; if (!S.cur) return;
    const d = (ytReady && yt.getDuration()) || S.cur.dur || 0;
    if (!loaded) { resumeAt = d * r.value / 1000; return loadCurrent(resumeAt); }
    if (d) { yt.seekTo(d * r.value / 1000, true); lastPct = -1; }
  });
});

/* ---------- where the YouTube player lives ----------
   video view + full screen → big slot · video view → mini player in the corner · audio view → parked (invisible) behind the bar */
export function placeVideo() {
  const w = $('#ytwrap');
  if (!S.cur) { w.className = 'hidden'; return; }
  document.body.classList.toggle('vmode', videoView());
  let r, cls;
  const full = isVFull();
  document.body.classList.toggle('vfull', full);
  $$('.js-vfs').forEach(b => { setIc(b, full ? 'fsx' : 'fs'); b.title = full ? 'Exit full screen (Esc)' : 'Full screen (Shift+F)'; });
  if (full) { r = { left: 0, top: 0, width: innerWidth, height: innerHeight }; cls = 'full'; }
  else if (npOpen && videoView()) { r = $('#npVideo').getBoundingClientRect(); cls = 'over'; }
  else if (videoView() && !npOpen) {
    const W = innerWidth <= 860 ? 192 : innerWidth >= 1500 ? 380 : 320, H = Math.round(W * 9 / 16), b = $('#bar').getBoundingClientRect();
    r = { left: innerWidth - W - 12, top: b.top - H - 12, width: W, height: H }; cls = 'mini';
  } else {
    const b = $('#bar').getBoundingClientRect();
    r = { left: b.left + 8, top: b.top + 4, width: 200, height: 112 }; cls = 'park';
  }
  w.className = cls; w.style.clipPath = '';
  Object.assign(w.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  fitSoon();
}
/* ---------- full-screen video ----------
   the button → the browser's real full screen (sideways on phones) · turning the phone sideways while a video plays → fills the screen by itself */
let vfull = false, landOff = false;
const LAND = matchMedia('(orientation: landscape) and (max-height: 520px)');
const vland = () => LAND.matches && !landOff && !document.body.classList.contains('tv-on');
export const isVFull = () => videoView() && (vfull || vland());
export function videoFullscreen(on = !isVFull()) {
  if (!S.cur) return toast('Play a video first');
  if (on) {
    if (!vidOn) { vidOn = true; syncUI(); }
    vfull = true; landOff = false;
    const el = document.documentElement, go = el.requestFullscreen?.bind(el) || el.webkitRequestFullscreen?.bind(el);
    if (go && !document.fullscreenElement) Promise.resolve(go({ navigationUI: 'hide' })).then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
  } else {
    vfull = false; if (LAND.matches) landOff = true;   // stay small until the phone is turned upright again
    if (document.fullscreenElement === document.documentElement) document.exitFullscreen?.().catch(() => {});
    try { screen.orientation?.unlock?.(); } catch { /* not supported */ }
  }
  placeVideo(); buzz(8);
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && vfull) { vfull = false; placeVideo(); } });
LAND.addEventListener?.('change', () => { if (!LAND.matches) landOff = false; placeVideo(); });

/** Make the YouTube player draw at the box's size. After the box grows (mini → Now playing) the player keeps its old
    small picture unless it is told again, so nudge it by a pixel first: that forces a real re-layout. */
let lastFit = '';
function fitVideo(force) {
  if (!ytReady || !yt.setSize) return;
  const r = $('#ytwrap').getBoundingClientRect(); if (r.width <= 20) return;
  const w = Math.round(r.width), h = Math.round(r.height), key = w + 'x' + h;
  if (key === lastFit && force !== true) return;
  lastFit = key;
  try { yt.setSize(w + 1, h + 1); requestAnimationFrame(() => { try { yt.setSize(w, h); } catch { /* player gone */ } }); } catch { /* not ready */ }
}
const fitSoon = () => { fitVideo(true); setTimeout(fitVideo, 150, true); setTimeout(fitVideo, 500, true); setTimeout(fitVideo, 1100, true); };
$('#ytwrap').addEventListener('transitionend', e => { if (e.propertyName === 'width' || e.propertyName === 'height') fitVideo(); });
addEventListener('resize', () => { const w = $('#ytwrap'); w.style.transition = 'none'; placeVideo(); requestAnimationFrame(() => { w.style.transition = ''; }); });
/* The video sits on top of the page (fixed). When Now playing scrolls, or the phone's address bar / keyboard / rotation
   changes the screen, glue it back onto its slot at once (no animation), so no dark gaps appear. */
let glueRaf = 0;
function glueVideo() {
  if (glueRaf) return;
  glueRaf = requestAnimationFrame(() => {
    glueRaf = 0; const w = $('#ytwrap');
    if (!w || !S.cur || !npOpen || !videoView() || isVFull()) return;
    const r = $('#npVideo').getBoundingClientRect(); if (r.width < 20) return;
    w.style.transition = 'none';
    Object.assign(w.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    // keep it inside the Now playing sheet while it scrolls under the top edge
    const sheet = $('#np .np-in')?.getBoundingClientRect(), t = Math.max(0, (sheet?.top ?? 0) - r.top), bt = Math.max(0, r.bottom - (sheet?.bottom ?? innerHeight));
    w.style.clipPath = t || bt ? `inset(${t}px 0 ${bt}px 0 round 18px)` : '';
    requestAnimationFrame(() => { w.style.transition = ''; }); fitVideo();
  });
}
$('#np .np-in').addEventListener('scroll', glueVideo, { passive: true });
$('#npPanel').addEventListener('scroll', glueVideo, { passive: true });
window.visualViewport?.addEventListener('resize', () => { if (npOpen) { placeVideo(); glueVideo(); } });
window.visualViewport?.addEventListener('scroll', glueVideo);
addEventListener('orientationchange', () => setTimeout(() => { placeVideo(); glueVideo(); }, 250));
/** Show / hide the picture. Hidden = audio only (keeps playing, uses less data). */
export function toggleVideoView(quiet) {
  if (!S.cur) return;
  vidOn = !vidOn; syncUI(); placeVideo(); buzz();
  if (quiet !== true && !vidOn && !npOpen) toast('Playing as audio', { label: 'Show video', fn: () => toggleVideoView(true) });
}

/** Close the player completely (✕ on the mini video / player bar). Undo brings it back where it was. */
export function stopPlayer() {
  keepStop();
  if (!S.cur) return;
  const snap = { queue: S.queue, idx: S.idx, t: curTime(), vid: vidOn, wasPlaying: playing };
  userPaused = true; if (ytReady) yt.stopVideo();
  loaded = false; playing = false; closeNP();
  S.cur = null; S.queue = []; S.idx = -1; LS.set('last', null);
  document.body.classList.remove('playing', 'cur-video', 'vmode'); document.body.classList.add('idle');
  $('#barTitle').textContent = 'Nothing playing'; $('#barArtist').textContent = 'Pick a song to start'; $('#barArt').removeAttribute('src');
  tcs.forEach(e => e.textContent = '0:00'); tds.forEach(e => e.textContent = '0:00'); lastPct = -1; setSeekUI(0);
  $$('.js-play').forEach(b => { setIc(b, 'play'); b.classList.remove('loading'); });
  document.title = 'Wave'; applyColour(null);
  if ('mediaSession' in navigator) { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = 'none'; }
  placeVideo(); markCurrent(); refreshQueueUI();
  toast('Player closed', { label: 'Undo', fn: () => {
    S.queue = snap.queue; S.idx = snap.idx; S.cur = S.queue[S.idx]; resumeAt = snap.t; vidOn = snap.vid;
    syncUI(); placeVideo(); markCurrent(); lastPct = -1; setSeekUI((S.cur.dur && resumeAt / S.cur.dur) || 0);
    tcs.forEach(e => e.textContent = fmt(resumeAt)); if (snap.wasPlaying) toggle(); saveLast();
  } });
}


/* ---------- pop-out window (real picture-in-picture for computers) ----------
   Chrome / Edge 116+ can open a small always-on-top window. It gets its own YouTube player (official embed, its own controls);
   the main one pauses meanwhile, and when the window closes the song carries on from where the window stopped. */
let pip = null;
export const canPop = () => !!window.documentPictureInPicture;
export async function popOut() {
  if (!S.cur) return toast('Play something first');
  if (pip) { pip.focus?.(); return; }
  if (!canPop()) return toast('Pop-out needs Chrome or Edge on a computer');
  const tr = S.cur, t0 = Math.floor(curTime() || 0), wasPlaying = playing;
  let win;
  try { win = await window.documentPictureInPicture.requestWindow({ width: 480, height: 300 }); } catch (e) { return toast('Could not open the pop-out window'); }
  pip = win; let last = t0, ended = false;
  win.document.title = tr.title;
  const st = win.document.createElement('style');
  st.textContent = 'html,body{margin:0;height:100%;background:#000;overflow:hidden}iframe{position:fixed;inset:0;width:100%;height:100%;border:0}';
  win.document.head.append(st);
  const f = win.document.createElement('iframe');
  f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'; f.allowFullscreen = true;
  f.src = `https://www.youtube.com/embed/${encodeURIComponent(tr.id)}?autoplay=1&start=${t0}&enablejsapi=1&playsinline=1&rel=0&origin=${encodeURIComponent(location.origin)}`;
  win.document.body.append(f);
  f.addEventListener('load', () => { try { f.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1 }), '*'); } catch { /* closed */ } });
  win.addEventListener('message', e => {
    if (e.source !== f.contentWindow) return; let d; try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
    const i = d?.info; if (!i) return;
    if (typeof i.currentTime === 'number') last = i.currentTime;
    if (i.playerState === 0) ended = true;
  });
  /* the main player stays silent while the window plays */
  userPaused = true; if (ytReady) { try { yt.pauseVideo(); } catch { /* not ready */ } }
  document.body.classList.add('popped'); toast('Playing in a pop-out window');
  win.addEventListener('pagehide', () => {
    pip = null; document.body.classList.remove('popped');
    if (S.cur !== tr) return;
    if (ended) { userPaused = false; next(true); return; }
    if (ytReady) { try { yt.seekTo(last, true); } catch { /* not ready */ } }
    if (wasPlaying) { userPaused = false; S.hooks.ytStarting?.(); try { yt.playVideo(); } catch { /* not ready */ } }
  });
}

/* ---------- mini video: tap for controls, swipe sideways to close ---------- */
(() => {
  const w = $('#ytwrap'), ov = $('#ytov'); let x0 = null, dx = 0, hideT = 0, moved = false;
  const showCtl = () => { w.classList.add('ctl'); clearTimeout(hideT); hideT = setTimeout(() => w.classList.remove('ctl'), 3000); };
  ov.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; x0 = e.clientX; dx = 0; moved = false; try { ov.setPointerCapture(e.pointerId); } catch { /* synthetic event */ } });
  ov.addEventListener('pointermove', e => {
    if (x0 == null || w.classList.contains('full')) return; dx = e.clientX - x0; if (Math.abs(dx) > 6) moved = true;
    if (moved) { w.style.transition = 'none'; w.style.transform = `translateX(${dx}px)`; w.style.opacity = String(Math.max(0.2, 1 - Math.abs(dx) / 260)); }
  });
  const end = () => {
    if (x0 == null) return; x0 = null; w.style.transition = '';
    if (Math.abs(dx) > 90) { w.style.transform = `translateX(${Math.sign(dx) * 400}px)`; w.style.opacity = '0'; setTimeout(() => { w.style.transform = ''; w.style.opacity = ''; stopPlayer(); }, 250); return; }
    w.style.transform = ''; w.style.opacity = '';
    if (!moved && w.classList.contains('full')) { if (w.classList.contains('ctl')) w.classList.remove('ctl'); else showCtl(); return; }
    if (!moved) { if (w.classList.contains('ctl') || matchMedia('(hover:hover)').matches) openNP(); else showCtl(); }
  };
  ov.addEventListener('pointerup', end); ov.addEventListener('pointercancel', end);
  ov.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') w.classList.add('ctl'); });
  ov.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') w.classList.remove('ctl'); });
  ov.addEventListener('click', e => { if (e.target.closest('button')) showCtl(); });
})();

/* ---------- full-screen player ---------- */
export function openNP(tab) {
  if (!S.cur) return toast('Play something first');
  npOpen = true; $('#np').classList.add('open'); $('#np').setAttribute('aria-hidden', 'false'); document.body.classList.add('np-on');
  placeVideo(); renderNPPanel(tab);
  animate($('.np-main'), { y: [60, 0], opacity: [0, 1] }, { type: 'spring', bounce: 0.22, visualDuration: 0.55 });
}
export function closeNP() {
  if (!npOpen) return;
  npOpen = false; $('#np').classList.remove('open'); $('#np').setAttribute('aria-hidden', 'true'); document.body.classList.remove('np-on');
  $('#np .np-in').style.transform = ''; placeVideo();
}
let sortable = null;
export function renderNPPanel(tab) {
  if (tab) npTab = tab;
  $$('#np .tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === npTab));
  $('#np').classList.toggle('lyr-on', npTab === 'lyrics');   // phones: lyrics get the whole screen
  const p = $('#npPanel'); sortable?.destroy(); sortable = null;
  if (npTab === 'next') {
    const up = S.queue.slice(S.idx + 1, S.idx + 61);
    p.innerHTML = up.length ? `<div class="rows">${up.map((t, i) => row(t, null, i, { qi: S.idx + 1 + i, drag: true })).join('')}</div>` : '<div class="empty muted">Nothing queued. Autoplay will pick similar tracks when this one ends.</div>';
    if (up.length && window.Sortable) sortable = new Sortable($('.rows', p), { handle: '.dh', animation: 220, easing: 'cubic-bezier(.22,1,.36,1)', ghostClass: 'ghost', onEnd: e => { moveQueue(S.idx + 1 + e.oldIndex, S.idx + 1 + e.newIndex); renderNPPanel(); } });
  } else showLyrics(p);
}

/* ---------- lyrics: synced (karaoke-style) when available, plain otherwise ---------- */
let lyrLines = null, lyrOn = -1, lyrUserScroll = 0;
$('#npPanel').addEventListener('wheel', () => { lyrUserScroll = Date.now(); }, { passive: true });
$('#npPanel').addEventListener('touchmove', () => { lyrUserScroll = Date.now(); }, { passive: true });
const parseLRC = txt => txt.split('\n').flatMap(l => {   // "[01:02.30][02:10.00] words" → one line per time stamp
  const ts = [...l.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)], x = l.replace(/\[[^\]]*\]/g, '').trim();
  return ts.map(m => ({ t: +m[1] * 60 + +m[2].replace(':', '.'), x }));
}).sort((a, b) => a.t - b.t);
const lyrOff = LS.get('lyroff', {});   // track id → seconds the lyrics are moved (music videos with an intro)
/** Lyrics for a track: gathers every likely match from lrclib.net, then picks the best one, preferring
    time-synced lyrics of a song with the same name, artist and length. Plain text only when nothing synced fits. */
async function fetchLyrics(t) {
  const get1 = u => { const c = new AbortController(); setTimeout(() => c.abort(), 15000); return fetch(u, { signal: c.signal }).then(r => { if (r.status === 429 || r.status >= 500) throw new Error('busy'); return r.ok ? r.json() : null; }); };
  const get = u => get1(u).catch(() => new Promise(r => setTimeout(r, 1200)).then(() => get1(u)));   // one retry when lrclib is busy
  const JUNK = /\(.*?\)|\[.*?\]|#\S+|\b(official.*|lyric(s|al)?\b.*|with lyrics|full (song|video)|video song|music video|\d+k\s*\/\s*\d+k|8k|4k|hd)\b|-\s*topic|\bft\.?.*|\bfeat\.?.*/gi;
  const cl = x => x.replace(JUNK, '').replace(/["“”]/g, '').replace(/\s{2,}/g, ' ').trim();
  const ar = cl(t.artist), raw = t.title;
  const quoted = /["“](.+?)["”]/.exec(raw)?.[1];
  const parts = raw.split(/\s[-–|:]\s/).map(cl);
  const variants = [...new Set([quoted, cl(raw), ...parts].filter(v => v && v.length > 1))].slice(0, 4);
  const norm = x => (x || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const arn0 = norm(ar), isArt = v => { const n = norm(v); return n && arn0 && n.length >= 3 && (arn0.includes(n) || n.includes(arn0)); };
  const names = variants.filter(v => !isArt(v) || variants.length === 1).map(norm), arn = norm(ar), label = /^(t-series|sony|zee|saregama|tips|speed records|aditya|lahari|think music|times|yrf|eros|sun ?tv|u1 records|divo)/i.test(ar);
  // "Artist - Song" titles: the other side is the real artist when the channel is a label
  const artists = [arn, ...parts.map(norm)].filter(Boolean);
  const song = variants.filter(v => !isArt(v))[0] || variants[0] || cl(raw);
  const stages = [   // cheapest, most exact first; stop as soon as a good synced match turns up
    [...(!label ? [`https://lrclib.net/api/get?${new URLSearchParams({ artist_name: ar, track_name: song, ...(t.dur && { duration: Math.round(t.dur) }) })}`] : []),
      `https://lrclib.net/api/search?${new URLSearchParams({ track_name: song, ...(!label && { artist_name: ar }) })}`],
    [`https://lrclib.net/api/search?q=${encodeURIComponent(song)}`, ...(label ? [] : [`https://lrclib.net/api/search?q=${encodeURIComponent(`${ar} ${song}`)}`])],
    variants.filter(v => norm(v) !== norm(song)).slice(0, 2).map(v => `https://lrclib.net/api/search?q=${encodeURIComponent(v)}`),
  ];
  const seen = new Set(), cands = [];
  const score = x => {
    const tn = norm(x.trackName), an = norm(x.artistName), d = t.dur && x.duration ? t.dur - x.duration : null;
    const nameHit = names.some(n => n === tn) ? 40 : names.some(n => n && tn && (n.includes(tn) || tn.includes(n)) && Math.min(n.length, tn.length) >= 4) ? 15 : 0;
    const artHit = artists.some(a => a && an && (a.includes(an) || an.includes(a))) ? 25 : 0;
    // a music video is often longer than the song (intro / outro), rarely shorter
    const durHit = d == null ? 0 : Math.abs(d) <= 3 ? 35 : Math.abs(d) <= 8 ? 25 : d > 0 && d <= 45 ? 10 : -40;
    return { s: nameHit + artHit + durHit, ok: nameHit > 0 && (artHit > 0 || durHit >= 25) };
  };
  let ranked = [], best = null;
  for (const st of stages) {
    if (!st.length) continue;
    const got = (await Promise.all(st.map(u => get(u).catch(() => null)))).flatMap(r => (Array.isArray(r) ? r : r ? [r] : []));
    for (const x of got) if (x && (x.syncedLyrics || x.plainLyrics) && !x.instrumental && !seen.has(x.id)) { seen.add(x.id); cands.push(x); }
    ranked = cands.map(x => ({ x, ...score(x) })).filter(c => c.ok).sort((a, b) => b.s - a.s);
    best = ranked.find(c => c.x.syncedLyrics && c.s >= ranked[0].s - 30) || ranked[0];
    if (best?.x.syncedLyrics && best.s >= 75) break;
  }
  if (best) {
    const synced = best.x.syncedLyrics ? parseLRC(best.x.syncedLyrics) : null;
    return { synced: synced?.length ? synced : null, plain: best.x.plainLyrics || '', len: best.x.duration || 0, name: `${best.x.artistName} · ${best.x.trackName}` };
  }
  const a2 = await get(`https://api.lyrics.ovh/v1/${encodeURIComponent(ar)}/${encodeURIComponent(variants[0] || cl(raw))}`).catch(() => null);
  return { synced: null, plain: a2?.lyrics || '' };
}
async function showLyrics(p) {
  const t = S.cur; if (!t) return;
  const show = L => {
    lyrOn = -1;
    if (L.synced?.length) {
      lyrLines = L.synced;
      const off = lyrOff[t.id] || 0;
      p.innerHTML = `<div class="lyr sync">${L.synced.map((l, i) => `<p data-li="${i}" data-t="${l.t}">${esc(l.x) || '♪'}</p>`).join('')}</div>
        <div class="lyr-src"><span>Synced lyrics · lrclib.net</span><span class="lyr-off" title="If the words are early or late (videos with an intro), move them">
        <button class="ib" data-lyroff="-0.5" title="Words earlier">−</button><b>${off ? (off > 0 ? '+' : '') + off.toFixed(1) + ' s' : 'in time'}</b><button class="ib" data-lyroff="0.5" title="Words later">+</button>${off ? '<button class="lnk" data-lyroff="0">reset</button>' : ''}</span></div>`;
      if (ytReady && loaded) syncLyrics(yt.getCurrentTime(), true);
    } else {
      lyrLines = null;
      p.innerHTML = L.plain ? `<div class="lyr-note">${ic('info')}<span>No time-synced lyrics for this ${t.v ? 'video' : 'song'} yet: showing the words only.</span></div><div class="lyr">${esc(L.plain)}</div>`
        : `<div class="empty muted">No lyrics found for this ${t.v ? 'video' : 'song'}.</div>`;
    }
  };
  if (lyricsCache[t.id]) return show(lyricsCache[t.id]);
  p.innerHTML = '<div class="lyr-load"><span></span><span></span><span></span></div>';
  lyricsCache[t.id] = await fetchLyrics(t);
  if (S.cur === t && npOpen && npTab === 'lyrics') show(lyricsCache[t.id]);
}
function syncLyrics(time, force) {
  if (!lyrLines) return;
  time -= lyrOff[S.cur?.id] || 0;
  let i = -1; for (let k = 0; k < lyrLines.length; k++) { if (lyrLines[k].t <= time + 0.3) i = k; else break; }
  if (i === lyrOn && !force) return; lyrOn = i;
  $$('#npPanel .lyr.sync p').forEach((el, k) => { el.classList.toggle('on', k === i); el.classList.toggle('past', k < i); });
  const el = $(`#npPanel p[data-li="${Math.max(i, 0)}"]`);
  if (el && (force || Date.now() - lyrUserScroll > 3000)) { const p = $('#npPanel'), y = el.getBoundingClientRect().top - p.getBoundingClientRect().top + p.scrollTop; p.scrollTo({ top: Math.max(0, y - p.clientHeight / 2 + el.offsetHeight / 2), behavior: force ? 'auto' : 'smooth' }); }
}
$('#npPanel').addEventListener('click', e => {
  const o = e.target.closest('[data-lyroff]');
  if (o && S.cur) {
    const v = +o.dataset.lyroff, id = S.cur.id; lyrOff[id] = v ? Math.round(((lyrOff[id] || 0) + v) * 10) / 10 : 0; if (!lyrOff[id]) delete lyrOff[id];
    LS.set('lyroff', lyrOff); showLyrics($('#npPanel')); return;
  }
  const l = e.target.closest('.lyr.sync p'); if (l && ytReady && loaded) { yt.seekTo(+l.dataset.t + (lyrOff[S.cur?.id] || 0), true); lyrUserScroll = 0; press(l); }
});
export { fetchLyrics as findLyrics };   // (used by tests)


/* ---------- double-tap the artwork to skip ±10 s (phone) ---------- */
let lastTap = 0;
$('#npArtW').addEventListener('click', e => {
  const now = Date.now(), r = e.currentTarget.getBoundingClientRect();
  if (now - lastTap < 320) {
    const fwd = e.clientX > r.left + r.width / 2; seekBy(fwd ? 10 : -10, false); buzz(12);
    const h = document.createElement('div'); h.className = 'seekhint ' + (fwd ? 'r' : 'l'); h.textContent = fwd ? '+10s' : '−10s';
    e.currentTarget.appendChild(h); setTimeout(() => h.remove(), 650); lastTap = 0;
  } else lastTap = now;
});
