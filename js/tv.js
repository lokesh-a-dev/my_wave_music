/* Live TV: free English channels from the public iptv-org list (https://github.com/iptv-org/iptv).
   It doesn't use the YouTube API at all, so TV keeps working when the YouTube quota is used up.
   - list: one ~700 KB playlist, cached by the service worker, parsed once per session
   - only https streams the browser can play by itself (no custom headers), adult channels filtered out
   - one <video> that moves between the TV page (big, sticky) and a mini player while you browse elsewhere
   - hls.js is loaded only the first time you watch */
import { $, $$, ic, esc, grad, LS, debounce, buzz, ICON } from './util.js';
import { S } from './state.js';
import { toast, openMenu, modal, closeModal } from './ui.js';
import { isExplicit } from './lang.js';

Object.assign(ICON, {
  tv: 'M21 3H3c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h5v2h8v-2h5c1.1 0 1.99-.9 1.99-2L23 5c0-1.1-.9-2-2-2zm0 14H3V5h18v12z',
  fs: 'M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z',
  fsx: 'M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z',
  pip: 'M19 11h-8v6h8v-6zm4 8V4.98C23 3.88 22.1 3 21 3H3c-1.1 0-2 .88-2 1.98V19c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2zm-2 .02H3V4.97h18v14.05z',
  globe: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z',
  refresh: 'M17.65 6.35A7.958 7.958 0 0012 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0112 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z',
  star: 'M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z',
  starb: 'M22 9.24l-7.19-.62L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21 12 17.27 18.18 21l-1.63-7.03L22 9.24zM12 15.4l-3.76 2.27 1-4.28-3.32-2.88 4.38-.38L12 6.1l1.71 4.04 4.38.38-3.32 2.88 1 4.28L12 15.4z',
  hd: 'M19 3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-8 12H9.5v-2h-2v2H6V9h1.5v2.5h2V9H11v6zm2-6h4c.55 0 1 .45 1 1v4c0 .55-.45 1-1 1h-4V9zm1.5 4.5h2v-3h-2v3z',
  expand: 'M19 19H5V5h7V3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z',
});

const SRC = 'https://iptv-org.github.io/iptv/languages/eng.m3u';

/* ---------- categories ---------- */
export const CATS = [
  ['hot', 'Hot channels'], ['news', 'News'], ['entertainment', 'Entertainment'], ['movies', 'Movies'], ['shows', 'Shows & series'],
  ['kids', 'Kids'], ['sports', 'Sports'], ['business', 'Business & investing'], ['music', 'Music'], ['docs', 'Documentary & science'],
  ['comedy', 'Comedy'], ['lifestyle', 'Lifestyle & food'], ['travel', 'Travel & outdoors'], ['classic', 'Classic TV'],
  ['weather', 'Weather'], ['general', 'General'], ['religious', 'Religious'], ['shop', 'Shopping'], ['gov', 'Government'],
];
const CAT_NAME = Object.fromEntries(CATS);
const GROUP = {
  news: 'news', entertainment: 'entertainment', family: 'entertainment', movies: 'movies', series: 'shows', kids: 'kids', animation: 'kids',
  sports: 'sports', business: 'business', music: 'music', documentary: 'docs', science: 'docs', education: 'docs', culture: 'docs',
  comedy: 'comedy', lifestyle: 'lifestyle', cooking: 'lifestyle', auto: 'lifestyle', travel: 'travel', outdoor: 'travel', relax: 'travel',
  classic: 'classic', weather: 'weather', general: 'general', undefined: 'general', religious: 'religious', shop: 'shop', legislative: 'gov',
};
/** Rows on the TV home, in order. Religious / shopping / government are only under their own chips. */
const HOME_ROWS = ['news', 'entertainment', 'movies', 'shows', 'kids', 'sports', 'business', 'music', 'docs', 'comedy', 'lifestyle', 'travel', 'classic'];
const QUIET = new Set(['religious', 'shop', 'gov']);
/** Well-known channels for "Hot channels", in this order (only ones in the list and playable show up). */
const HOT = [/^Al Jazeera English$/, /^BBC News\b/, /^Sky News$/, /^DW English$/, /^France 24 English$/, /^Bloomberg\b/, /^CNA$/, /^ABC News Live$/,
  /^CBS News 24\/7$/, /^NBC News NOW$/, /^NASA\b/, /^Red Bull TV$/, /^Euronews English$/, /^WION$/, /^NDTV 24x7$/, /^TRT World$/, /^CNBC\b/,
  /^Fox Weather$/, /^Reuters\b/, /^TED\b/, /^PBS\b/, /^Tastemade$/, /^Real Madrid TV\b/, /^FIFA\+/, /^Pluto TV\b/, /^Cartoon Network\b/,
  /^Nickelodeon\b/, /^MTV\b/, /^Comedy Central\b/, /^Mr\. ?Bean\b/, /^Love Nature\b/, /^Gusto TV\b/, /^Sky News Australia$/, /^India Today$/,
  /^Times Now\b/, /^Republic World$/, /^GB News$/, /^Newsmax\b/, /^Bloomberg Originals$/, /^Yahoo Finance$/, /^Fubo Sports\b/, /^Stadium\b/];
const ADULT = /playboy|hustler|penthouse|brazzers|erotic|adult|xxx|vivid|dorcel|redlight|private tv|venus|babes?\b|sexy|18\+|nsfw|porn|nude|blue hustler/i;

/* ---------- saved state ---------- */
const prefs = { geo: false, bad: true, cc: '', auto: true, q: 'auto', ...LS.get('tvp', {}) };   // geo: show geo-blocked · bad: hide failed · q: quality
const saveP = () => LS.set('tvp', prefs);
let favs = LS.get('tvfav', []), recent = LS.get('tvrecent', []), health = LS.get('tvh', {});
const DAY = 864e5;
const isBad = id => { const h = health[id]; return !!h && h.bad && Date.now() - h.bad < DAY && !(h.ok > h.bad); };
const works = id => { const h = health[id]; return !!h && h.ok && Date.now() - h.ok < 7 * DAY && !(h.bad > h.ok); };
const mark = (id, ok) => { const h = health[id] || {}; h[ok ? 'ok' : 'bad'] = Date.now(); health[id] = h;
  const ks = Object.keys(health); if (ks.length > 800) ks.sort((a, b) => Math.max(health[a].ok || 0, health[a].bad || 0) - Math.max(health[b].ok || 0, health[b].bad || 0)).slice(0, ks.length - 800).forEach(k => delete health[k]);
  LS.set('tvh', health); };
export const isFav = id => favs.includes(id);

/* ---------- countries ---------- */
const ISO = c => (c === 'uk' ? 'gb' : c);
const regionNames = (() => { try { return new Intl.DisplayNames(['en'], { type: 'region' }); } catch { return null; } })();
export const countryName = c => { if (!c) return 'International'; try { return regionNames?.of(ISO(c).toUpperCase()) || c.toUpperCase(); } catch { return c.toUpperCase(); } };
export const flag = c => (c && /^[a-z]{2}$/.test(c) ? String.fromCodePoint(...[...ISO(c).toUpperCase()].map(ch => 127397 + ch.charCodeAt(0))) : '🌐');

/* ---------- channel list ---------- */
let all = null, loading = null;
/** Turn the M3U playlist into channels. Streams of the same channel (SD/HD copies) are merged as backups. */
export function parseM3U(text) {
  const map = new Map(); let inf = null, opts = false;
  for (const raw of text.split('\n')) {
    const l = raw.trim(); if (!l) continue;
    if (l.startsWith('#EXTINF')) { inf = l; opts = false; continue; }
    if (l.startsWith('#EXTVLCOPT')) { opts = true; continue; }        // needs a custom referrer / user agent: browsers can't send that
    if (l.startsWith('#') || !inf) continue;
    const line = inf; inf = null;
    if (opts || !/^https:\/\//i.test(l)) continue;                    // http streams are blocked on an https site
    const attr = k => (line.match(new RegExp(`${k}="([^"]*)"`)) || [])[1] || '';
    const cut = line.indexOf('",', line.lastIndexOf('group-title='));
    const rawName = (cut > 0 ? line.slice(cut + 2) : line.slice(line.lastIndexOf(',') + 1)).trim();
    const name = rawName.replace(/\[[^\]]*\]/g, '').replace(/\(\d{3,4}[pi]\)/gi, '').replace(/\s{2,}/g, ' ').trim();
    if (!name || ADULT.test(name) || isExplicit({ title: name })) continue;
    const tid = attr('tvg-id'), key = (tid.split('@')[0] || name).replace(/[^\w.+-]/g, '') || name;
    const cats = new Set(attr('group-title').split(';').map(g => GROUP[g.trim().toLowerCase()]).filter(Boolean));
    if (!cats.size) cats.add('general');
    const q = +((rawName.match(/\((\d{3,4})[pi]\)/i) || [])[1] || 0), geo = /\[geo-blocked\]/i.test(rawName), part = /\[not 24\/7\]/i.test(rawName);
    const logo = attr('tvg-logo').replace(/^http:\/\//i, 'https://');
    let ch = map.get(key);
    if (!ch) map.set(key, ch = { id: key, name, logo, cc: ((tid.match(/\.([a-z]{2})(?:@|$)/i) || [])[1] || '').toLowerCase(), cats, urls: [], q: 0, geo: true, part: true });
    ch.urls.push(geo ? { u: l, geo } : { u: l });
    cats.forEach(c => ch.cats.add(c));
    ch.q = Math.max(ch.q, q); ch.geo = ch.geo && geo; ch.part = ch.part && part;   // any stream that isn't geo-blocked / part-time wins
    if (!ch.logo && logo) ch.logo = logo;
  }
  const out = [...map.values()];
  for (const ch of out) {
    ch.urls.sort((a, b) => (a.geo ? 1 : 0) - (b.geo ? 1 : 0)); ch.urls = ch.urls.map(x => x.u);
    const h = HOT.findIndex(re => re.test(ch.name)); ch.hot = h < 0 ? 999 : h;
    if (h >= 0) ch.cats.add('hot');
    ch.cats = [...ch.cats]; ch.lc = (ch.name + ' ' + countryName(ch.cc)).toLowerCase();
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
export function channels() {
  if (all) return Promise.resolve(all);
  return loading ||= fetch(SRC).then(r => { if (!r.ok) throw new Error('TVLIST'); return r.text(); })
    .then(t => (all = parseM3U(t))).finally(() => { loading = null; });
}
const byId = id => all?.find(c => c.id === id);

/** Channels that pass your filters (country, hide geo-blocked / failed), best first. */
function visible(list) {
  return list.filter(c => (!prefs.cc || c.cc === prefs.cc) && (prefs.geo || !c.geo) && !(prefs.bad && isBad(c.id)));
}
const rank = (a, b) => (works(b.id) - works(a.id)) || (a.hot - b.hot) || (a.part - b.part) || (b.q >= 720) - (a.q >= 720) || a.name.localeCompare(b.name);
function inCat(c, list = all) {
  if (c === 'fav') return favs.map(byId).filter(Boolean);
  if (c === 'recent') return recent.map(byId).filter(Boolean);
  const l = visible(list.filter(x => x.cats.includes(c)));
  return c === 'hot' ? l.sort((a, b) => a.hot - b.hot) : l.sort(rank);
}

/* ---------- player ---------- */
let video = null, box = null, hls = null, cur = null, ctxList = [], tok = 0, streamI = 0, autoSkips = 0, watchdog = 0, hideT = 0;
let userPaused = false, hiddenAt = 0, recovered = false, nativeTried = false, stallT = 0, stalls = 0;
let hlsLib = null;
const loadHls = () => hlsLib ||= new Promise(res => {
  if (window.Hls) return res(window.Hls);
  const s = document.createElement('script'); s.src = 'vendor/hls.min.js'; s.onload = () => res(window.Hls); s.onerror = () => { hlsLib = null; res(null); };
  document.head.appendChild(s);
});
export const active = () => !!cur;
export const current = () => cur;

function buildBox() {
  if (box) return;
  box = document.createElement('div'); box.id = 'tvbox'; box.className = 'tvbox';
  box.innerHTML = `<video id="tvv" playsinline preload="none" disablepictureinpicture="false"></video>
    <div class="tvspin"><i></i></div>
    <div class="tverr" hidden><b class="tverr-t">This channel isn’t working right now</b><span class="tverr-s"></span>
      <div><button class="btn sm sec" data-tv="retry">${ic('refresh')}Retry</button><button class="btn sm" data-tv="next">Next channel${ic('cr')}</button></div></div>
    <div class="tvov">
      <div class="tv-top"><span class="live"><i></i>LIVE</span><span class="tv-nm"></span><button class="ib" data-tv="close" title="Close TV (X)">${ic('close')}</button></div>
      <div class="tv-mid"><button class="ib" data-tv="prev" title="Previous channel (↑)">${ic('cl')}</button><button class="ib tv-pp" data-tv="toggle" title="Play / pause (Space)">${ic('pause')}</button><button class="ib" data-tv="next" title="Next channel (↓)">${ic('cr')}</button></div>
      <div class="tv-bot"><button class="ib" data-tv="mute" title="Mute (M)">${ic('vol')}</button><input type="range" class="tv-vol" min="0" max="100" value="${LS.get('tvvol', 100)}" aria-label="Volume"><span class="grow"></span>
        <button class="ib" data-tv="fav" title="Favourite">${ic('starb')}</button><button class="ib" data-tv="quality" title="Quality">${ic('hd')}</button><button class="ib" data-tv="pip" title="Picture in picture">${ic('pip')}</button><button class="ib" data-tv="expand" title="Open TV">${ic('expand')}</button><button class="ib" data-tv="fs" title="Full screen (F)">${ic('fs')}</button></div>
    </div>`;
  video = $('video', box);
  video.volume = LS.get('tvvol', 100) / 100;
  if (!document.pictureInPictureEnabled) $('[data-tv="pip"]', box).remove();
  video.addEventListener('playing', () => {
    if (!cur) return; clearTimeout(watchdog); clearTimeout(stallT); box.classList.remove('wait'); $('.tverr', box).hidden = true;
    mark(cur.id, true); autoSkips = 0; setPP(); session(); pokeOv();
  });
  video.addEventListener('waiting', () => {
    box.classList.add('wait'); clearTimeout(stallT);
    // stuck buffering: reconnect once at the live edge, then try the channel's backup stream
    const my = tok;
    stallT = setTimeout(() => { if (my !== tok || !cur || video.readyState >= 3) return; if (stalls++ < 1) start(cur, null, streamI, true); else failStream('The stream keeps stopping.'); }, 14000);
  });
  video.addEventListener('pause', () => { setPP(); if (!userPaused && document.hidden && Date.now() - hiddenAt < 3000 && cur) setTimeout(() => { if (!userPaused && cur) video.play().catch(() => {}); }, 300); });
  video.addEventListener('play', setPP);
  video.addEventListener('volumechange', () => { setIc('[data-tv="mute"]', video.muted || !video.volume ? 'mute' : 'vol'); });
  video.addEventListener('error', () => { if (cur && !hls) failStream('The stream stopped.'); });
  box.addEventListener('click', onBoxClick);
  box.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') pokeOv(); });
  $('.tv-vol', box).addEventListener('input', e => { video.volume = e.target.value / 100; video.muted = false; LS.set('tvvol', +e.target.value); });
  gestures();
  document.addEventListener('fullscreenchange', () => { const on = document.fullscreenElement === box; box.classList.toggle('full', on); setIc('[data-tv="fs"]', on ? 'fsx' : 'fs'); });
}
function setIc(sel, n) { const b = box && $(sel, box); if (b) b.innerHTML = ic(n); }
const setPP = () => { setIc('.tv-pp', video && !video.paused ? 'pause' : 'play'); box?.classList.toggle('paused', !!video?.paused); };
function pokeOv() { box.classList.add('ov'); clearTimeout(hideT); hideT = setTimeout(() => { if (video && !video.paused) box.classList.remove('ov'); }, 3200); }

function onBoxClick(e) {
  const b = e.target.closest('[data-tv]');
  if (!b) { if (box.classList.contains('ov') && !e.target.closest('.tvov > div')) box.classList.remove('ov'); else pokeOv(); return; }
  e.stopPropagation(); pokeOv();
  const a = b.dataset.tv;
  if (a === 'toggle') toggle();
  else if (a === 'next') step(1);
  else if (a === 'prev') step(-1);
  else if (a === 'close') stop();
  else if (a === 'retry') { autoSkips = 0; start(cur, ctxList, 0); }
  else if (a === 'mute') { video.muted = !video.muted; }
  else if (a === 'fav') toggleFav(cur);
  else if (a === 'pip') pip();
  else if (a === 'fs') fullscreen();
  else if (a === 'expand') location.hash = '#/tv';
  else if (a === 'quality') qualityMenu(b);
}
/** Swipe left / right on the picture to change channel, double-tap for full screen. */
function gestures() {
  let x0 = 0, y0 = 0, t0 = 0, lastTap = 0;
  box.addEventListener('touchstart', e => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); }, { passive: true });
  box.addEventListener('touchend', e => {
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - t0 < 600) { step(dx < 0 ? 1 : -1); return; }
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && !e.target.closest('button,input')) {
      if (Date.now() - lastTap < 300) { fullscreen(); lastTap = 0; } else lastTap = Date.now();
    }
  }, { passive: true });
}

export async function start(ch, list, si = 0, retry = false) {
  if (!ch) return;
  buildBox();
  const my = ++tok; if (!retry && (cur?.id !== ch.id || si === 0)) stalls = 0;
  cur = ch; streamI = si; userPaused = false; recovered = false; nativeTried = false; clearTimeout(stallT);
  if (list?.length) ctxList = list;
  S.hooks.pauseYT?.();
  recent = [ch.id, ...recent.filter(x => x !== ch.id)].slice(0, 24); LS.set('tvrecent', recent);
  dock(); paintInfo();
  box.classList.add('wait', 'ov'); $('.tverr', box).hidden = true;
  teardown();
  const url = ch.urls[si];
  clearTimeout(watchdog); watchdog = setTimeout(() => { if (my === tok && video.readyState < 3) failStream('It took too long to start.'); }, 16000);
  const Hls = await loadHls(); if (my !== tok) return;
  const nativeOk = !!video.canPlayType('application/vnd.apple.mpegurl');
  if (Hls?.isSupported()) {
    hls = new Hls({ enableWorker: true, lowLatencyMode: false, capLevelToPlayerSize: true, maxBufferLength: 24, backBufferLength: 20,
      manifestLoadingMaxRetry: 1, levelLoadingMaxRetry: 2, fragLoadingMaxRetry: 3, startLevel: -1 });
    hls.on(Hls.Events.MANIFEST_PARSED, () => { if (my !== tok) return; applyQuality(); video.play().catch(autoplayBlocked); });
    hls.on(Hls.Events.ERROR, (_e, d) => {
      if (my !== tok || !d.fatal) return;
      if (d.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) { recovered = true; hls.recoverMediaError(); return; }
      // Most "network" failures in a browser are the stream not allowing web players (CORS): the phone's own player may still manage.
      if (d.type === Hls.ErrorTypes.NETWORK_ERROR && nativeOk && !nativeTried) { nativeTried = true; teardown(); video.src = url; video.play().catch(autoplayBlocked); return; }
      failStream(d.details === 'manifestLoadError' ? 'The channel’s server didn’t answer.' : 'The stream stopped.');
    });
    hls.loadSource(url); hls.attachMedia(video);
  } else if (nativeOk) { video.src = url; video.play().catch(autoplayBlocked); }
  else failStream('This browser can’t play live TV.');
}
function autoplayBlocked(e) { if (e?.name === 'NotAllowedError') { box.classList.remove('wait'); setPP(); pokeOv(); } }
function teardown() {
  if (hls) { try { hls.destroy(); } catch { /* already gone */ } hls = null; }
  video.removeAttribute('src'); try { video.load(); } catch { /* nothing loaded */ }
}
function failStream(why) {
  if (!cur) return;
  const ch = cur, my = tok;
  clearTimeout(watchdog);
  if (streamI + 1 < ch.urls.length) { start(ch, null, streamI + 1); return; }   // try the channel's backup stream
  teardown(); mark(ch.id, false); box.classList.remove('wait');
  const err = $('.tverr', box); err.hidden = false;
  $('.tverr-s', box).textContent = `${why} ${ch.geo ? 'It may only work in its home country. ' : ''}`;
  if (prefs.auto && autoSkips < 4 && ctxList.length > 1) {
    autoSkips++;
    let n = 4; const sp = $('.tverr-s', box), base = sp.textContent;
    const tickDown = () => { if (my !== tok || err.hidden) return; if (n <= 0) return step(1, true); sp.textContent = `${base}Next channel in ${n--}…`; setTimeout(tickDown, 1000); };
    tickDown();
  } else if (autoSkips >= 4) $('.tverr-s', box).textContent += 'Several channels in a row didn’t load: check your connection or try another category.';
}
export function step(d, auto) {
  if (!cur) return;
  const list = ctxList.length ? ctxList : visible(all || []);
  let i = list.findIndex(c => c.id === cur.id);
  for (let n = 0; n < list.length; n++) {
    i = (i + d + list.length) % list.length;
    if (!isBad(list[i].id) || n === list.length - 1) break;   // skip channels that failed today
  }
  if (!auto) autoSkips = 0;
  start(list[i], list); buzz(8);
  if (!auto) toast(`${list[i].name}`);
}
export function toggle() {
  if (!cur || !video) return;
  if (video.paused) { userPaused = false; if (!$('.tverr', box).hidden) start(cur, ctxList, 0); else video.play().catch(() => {}); }
  else { userPaused = true; video.pause(); }
}
export function stop() {
  if (!cur) return;
  tok++; clearTimeout(watchdog); clearTimeout(stallT);
  if (document.fullscreenElement === box) document.exitFullscreen?.().catch(() => {});
  if (document.pictureInPictureElement === video) document.exitPictureInPicture?.().catch(() => {});
  teardown(); cur = null; box.remove(); document.body.classList.remove('tv-on', 'tv-mini');
  $$('.tvslot').forEach(s => s.classList.remove('on'));
  S.hooks.tvStopped?.(); paintInfo(); markTiles();
}
function fullscreen() {
  if (document.fullscreenElement) { document.exitFullscreen?.().catch(() => {}); return; }
  const go = box.requestFullscreen?.bind(box) || box.webkitRequestFullscreen?.bind(box);
  if (!go) return video.webkitEnterFullscreen?.();
  Promise.resolve(go()).then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
}
async function pip() { try { if (document.pictureInPictureElement) await document.exitPictureInPicture(); else await video.requestPictureInPicture(); } catch { toast('Picture in picture isn’t available here'); } }

/* quality: Auto / Data saver (≤ 480p) / Best */
function applyQuality() {
  if (!hls || !hls.levels?.length) return;
  const lv = hls.levels.map((l, i) => ({ i, h: l.height || 0 }));
  if (prefs.q === 'saver') { const ok = lv.filter(l => l.h && l.h <= 480); hls.autoLevelCapping = ok.length ? Math.max(...ok.map(l => l.i)) : 0; }
  else if (prefs.q === 'best') { hls.autoLevelCapping = -1; hls.nextLevel = lv.reduce((a, b) => (b.h > a.h ? b : a)).i; }
  else hls.autoLevelCapping = -1;
}
function qualityMenu(anchor) {
  const h = hls?.levels?.[hls.currentLevel]?.height;
  openMenu(anchor, [['auto', 'Auto (recommended)'], ['saver', 'Data saver (480p or less)'], ['best', 'Best quality']].map(([k, n]) => ({
    label: n, cur: prefs.q === k, fn: () => { prefs.q = k; saveP(); applyQuality(); toast(n); } })), { title: 'Quality', sub: h ? `Now ${h}p` : 'Live stream' });
}

/* media session: lock screen / headphone buttons change channel */
function session() {
  if (!('mediaSession' in navigator) || !cur) return;
  const art = cur.logo ? [{ src: cur.logo, sizes: '512x512' }] : [];
  navigator.mediaSession.metadata = new MediaMetadata({ title: cur.name, artist: `Live TV · ${countryName(cur.cc)}`, album: 'Wave TV', artwork: art });
  const H = [['play', () => { userPaused = false; video.play().catch(() => {}); }], ['pause', () => { userPaused = true; video.pause(); }],
    ['nexttrack', () => step(1)], ['previoustrack', () => step(-1)], ['stop', stop], ['seekforward', null], ['seekbackward', null], ['seekto', null]];
  for (const [a, f] of H) { try { navigator.mediaSession.setActionHandler(a, f); } catch { /* unsupported */ } }
  navigator.mediaSession.playbackState = 'playing';
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (cur && video?.paused && !userPaused && $('.tverr', box).hidden) video.play().catch(() => {});
});

/* ---------- where the picture lives: the TV page, or the mini player elsewhere ---------- */
function dock() {
  if (!box) return;
  const slot = $('#view .tvslot');
  document.body.classList.add('tv-on');
  if (slot) { slot.classList.add('on'); if (box.parentNode !== slot) slot.prepend(box); document.body.classList.remove('tv-mini'); }
  else { let m = $('#tvmini'); if (!m) { m = document.createElement('div'); m.id = 'tvmini'; document.body.appendChild(m); } if (box.parentNode !== m) m.appendChild(box); document.body.classList.add('tv-mini'); }
}
/** Called by the router before the page is replaced, so the picture keeps playing. */
export function beforeRoute() { if (cur && box && box.closest('#view')) { let m = $('#tvmini'); if (!m) { m = document.createElement('div'); m.id = 'tvmini'; document.body.appendChild(m); } m.appendChild(box); document.body.classList.add('tv-mini'); } }
export function afterRoute() { if (cur) dock(); }

function paintInfo() {
  if (box && cur) {
    $('.tv-nm', box).innerHTML = `${cur.logo ? `<img class="tvlg" src="${esc(cur.logo)}" alt="" referrerpolicy="no-referrer">` : ''}<b>${esc(cur.name)}</b><small>${flag(cur.cc)} ${esc(countryName(cur.cc))}</small>`;
    setIc('[data-tv="fav"]', isFav(cur.id) ? 'star' : 'starb'); $('[data-tv="fav"]', box).classList.toggle('on', isFav(cur.id));
  }
  const info = $('#tvinfo'); if (!info) return;
  if (!cur) { info.hidden = true; return; }
  info.hidden = false;
  info.innerHTML = `<div class="tvi-l">${logoHtml(cur, 'tvi-logo')}<div><h2>${esc(cur.name)}</h2><p class="muted">${flag(cur.cc)} ${esc(countryName(cur.cc))} · ${cur.cats.filter(c => c !== 'hot').map(c => esc(CAT_NAME[c] || c)).join(', ')}${cur.q ? ` · ${cur.q}p` : ''}${cur.part ? ' · not 24/7' : ''}</p></div></div>
    <div class="tvi-r"><button class="btn sec sm" data-tvact="prev">${ic('cl')}Prev</button><button class="btn sec sm" data-tvact="next">Next${ic('cr')}</button><button class="btn sm ${isFav(cur.id) ? '' : 'sec'}" data-tvact="fav">${ic(isFav(cur.id) ? 'star' : 'starb')}${isFav(cur.id) ? 'Favourite' : 'Add to favourites'}</button><button class="btn sec sm" data-tvact="stop">${ic('close')}Stop</button></div>`;
}
export function toggleFav(ch) {
  if (!ch) return;
  const on = !isFav(ch.id);
  favs = on ? [ch.id, ...favs] : favs.filter(x => x !== ch.id); LS.set('tvfav', favs);
  toast(on ? `${ch.name} added to favourites` : `Removed ${ch.name} from favourites`); buzz(10);
  paintInfo(); markTiles();
  if (location.hash.startsWith('#/tv')) S.hooks.refresh();   // show / hide the Favourites row and stars
}

/* ---------- tiles ---------- */
const initials = n => n.replace(/[^A-Za-z0-9 ]/g, '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || 'TV';
const logoHtml = (c, cls = '') => `<div class="tvlogo ${cls}" style="--g:${grad(c.name)}">${c.logo ? `<img class="tvlg" src="${esc(c.logo)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}<span>${esc(initials(c.name))}</span></div>`;
function tile(c, ctx, i) {
  const on = cur?.id === c.id;
  return `<button class="tvt ${on ? 'on' : ''} ${isBad(c.id) ? 'bad' : ''}" data-ch="${esc(c.id)}" data-tctx="${ctx}" data-i="${i}" title="${esc(c.name)}">
    ${logoHtml(c)}<span class="tvt-live">${on ? '<i class="eq"><b></b><b></b><b></b></i>Watching' : '<i></i>Live'}</span>${isFav(c.id) ? `<span class="tvt-fav">${ic('star')}</span>` : ''}
    <span class="tvt-n">${esc(c.name)}</span><span class="tvt-s">${flag(c.cc)} ${c.q >= 720 ? 'HD · ' : ''}${works(c.id) ? '<em>Works</em>' : c.geo ? 'May be region-locked' : esc(CAT_NAME[c.cats.find(x => x !== 'hot')] || '')}</span></button>`;
}
function markTiles() { $$('#view .tvt').forEach(t => { const on = cur?.id === t.dataset.ch; t.classList.toggle('on', on); }); }
// broken logo → keep the initials underneath
document.addEventListener('error', e => { const t = e.target; if (t.classList?.contains('tvlg')) t.remove(); }, true);

/* ---------- the TV page ---------- */
const LISTS = {};   // ctx → channel list, for tile clicks and next/prev
let gridState = null;
export async function view(el, tokCheck, _arg, params) {
  const c = params.get('c') || '', q = (params.get('q') || '').trim();
  el.innerHTML = `<div class="hello tvh"><h1>Live TV</h1><button class="pill tvpill" data-tvact="country">${ic('globe')}<span>${prefs.cc ? `${flag(prefs.cc)} ${esc(countryName(prefs.cc))}` : 'English · all countries'}</span>${ic('chd')}</button></div>
    <div class="tvslot"></div><div id="tvinfo" class="tvinfo" hidden></div>
    <form class="tvsearch" id="tvsf"><i>${ic('search')}</i><input id="tvq" type="search" placeholder="Find a channel (BBC, sports, kids…)" value="${esc(q)}" autocomplete="off" enterkeyhint="search"><button type="button" class="ib" data-tvact="settings" title="TV settings">${ic('tune')}</button></form>
    <div class="chips scrollx tvcats">${[['', 'For you'], ['hot', '🔥 Hot'], ['fav', '★ Favourites'], ...CATS.filter(x => x[0] !== 'hot')].map(([k, n]) => `<a class="chip ${k === c && !q ? 'on' : ''}" href="#/tv${k ? '?c=' + k : ''}">${esc(n)}</a>`).join('')}</div>
    <div id="tvbody"><div class="tvgrid">${Array.from({ length: 12 }, () => '<div class="tvt sk"></div>').join('')}</div></div>`;
  afterRoute(); paintInfo();
  let list;
  try { list = await channels(); } catch {
    if (!tokCheck()) return;
    $('#tvbody').innerHTML = `<div class="empty">${ic('tv')}<p>Couldn’t load the channel list. Check your connection.</p><button class="btn" data-tvact="reload">${ic('refresh')}Try again</button></div>`; return;
  }
  if (!tokCheck()) return;
  const qi = $('#tvq');
  const draw = () => {
    const f = qi.value.trim().toLowerCase();
    if (f) return grid(visible(list).filter(x => x.lc.includes(f) || x.cats.some(k => (CAT_NAME[k] || '').toLowerCase().includes(f))).sort(rank), `Results for “${qi.value.trim()}”`, 'tq');
    if (c) return grid(inCat(c, list), c === 'fav' ? 'Favourites' : CAT_NAME[c] || 'Channels', 'tc', c === 'fav' ? 'Tap ★ on a channel to keep it here.' : '');
    home(list);
  };
  qi.oninput = debounce(() => { if (!qi.isConnected) return;   // typed just before leaving the page
    history.replaceState(null, '', `#/tv${qi.value.trim() ? '?q=' + encodeURIComponent(qi.value.trim()) : c ? '?c=' + c : ''}`); $$('.tvcats .chip').forEach(x => x.classList.toggle('on', !qi.value.trim() && x.getAttribute('href') === `#/tv${c ? '?c=' + c : ''}`)); draw(); }, 140);
  $('#tvsf').onsubmit = e => { e.preventDefault(); qi.blur(); };
  draw();
  $('.tvcats .chip.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
}
function home(list) {
  const rows = [];
  const add = (ctx, title, l, all) => { if (l.length) { LISTS[ctx] = l; rows.push(`<section class="tvrow"><h2>${title}${all ? ` <a href="#/tv?c=${all}">See all</a>` : ''}</h2><div class="tvcar">${l.slice(0, 18).map((x, i) => tile(x, ctx, i)).join('')}</div></section>`); } };
  add('trec', 'Continue watching', inCat('recent', list));
  add('tfav', '★ Your favourites', inCat('fav', list), 'fav');
  add('thot', '🔥 Hot channels', inCat('hot', list), 'hot');
  for (const k of HOME_ROWS) add('tr' + k, esc(CAT_NAME[k]), inCat(k, list), k);
  const n = visible(list).length;
  $('#tvbody').innerHTML = rows.join('') + `<p class="muted tvfoot">${n.toLocaleString()} English channels${prefs.cc ? ` from ${esc(countryName(prefs.cc))}` : ' from around the world'} · free streams from the public iptv-org list. Some may be offline or region-locked; Wave skips those for you.</p>`;
  S.hooks.reveal?.($('#tvbody'));
}
function grid(l, title, ctx, emptyText) {
  LISTS[ctx] = l; gridState = { l, ctx, n: 0 };
  $('#tvbody').innerHTML = `<h2 class="tvgh">${esc(title)} <span class="muted">${l.length.toLocaleString()}</span>${l.length ? ` <a href="#" data-tvact="playall" data-ctx="${ctx}">${ic('play')}Watch</a>` : ''}</h2>${l.length ? '<div class="tvgrid" id="tvg"></div><div id="tvmore"></div>' : `<div class="empty">${ic('tv')}<p>${esc(emptyText || 'No channels match. Try another word, category or country.')}</p></div>`}`;
  if (!l.length) return;
  more();
  const io = new IntersectionObserver(es => { if (es[0].isIntersecting) more(); }, { root: $('#view'), rootMargin: '600px' });
  io.observe($('#tvmore'));
}
function more() {   // show the grid 48 tiles at a time
  const g = gridState, box2 = $('#tvg'); if (!g || !box2 || g.n >= g.l.length) return;
  const end = Math.min(g.n + 48, g.l.length);
  box2.insertAdjacentHTML('beforeend', g.l.slice(g.n, end).map((x, i) => tile(x, g.ctx, g.n + i)).join(''));
  g.n = end;
}

/* ---------- clicks on the TV page ---------- */
document.addEventListener('click', e => {
  const t = e.target.closest('.tvt[data-ch]');
  if (t) { const l = LISTS[t.dataset.tctx] || []; const ch = l[+t.dataset.i] || byId(t.dataset.ch); if (ch) { start(ch, l); $('#view').scrollTo({ top: 0, behavior: 'smooth' }); } return; }
  const a = e.target.closest('[data-tvact]'); if (!a) return;
  e.preventDefault();
  const k = a.dataset.tvact;
  if (k === 'prev') step(-1); else if (k === 'next') step(1); else if (k === 'stop') stop();
  else if (k === 'fav') toggleFav(cur);
  else if (k === 'country') countryDialog();
  else if (k === 'settings') settingsMenu(a);
  else if (k === 'reload') { all = null; S.hooks.refresh(); }
  else if (k === 'playall') { const l = LISTS[a.dataset.ctx]; if (l?.length) { start(l[0], l); $('#view').scrollTo({ top: 0, behavior: 'smooth' }); } }
});
document.addEventListener('contextmenu', e => {
  const t = e.target.closest('.tvt[data-ch]'); if (!t) return;
  e.preventDefault(); const ch = byId(t.dataset.ch); if (!ch) return;
  openMenu(t, [{ icon: 'play', label: 'Watch', fn: () => start(ch, LISTS[t.dataset.tctx]) }, { icon: isFav(ch.id) ? 'star' : 'starb', label: isFav(ch.id) ? 'Remove from favourites' : 'Add to favourites', fn: () => toggleFav(ch) },
    { icon: 'globe', label: `More from ${countryName(ch.cc)}`, fn: () => { prefs.cc = ch.cc; saveP(); location.hash = '#/tv'; S.hooks.refresh(); } }], { title: ch.name, sub: `${flag(ch.cc)} ${countryName(ch.cc)}`, art: ch.logo });
});

function countryDialog() {
  const counts = {}; for (const c of all || []) if ((prefs.geo || !c.geo)) counts[c.cc] = (counts[c.cc] || 0) + 1;
  const list = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  modal(`<h3>Channels from</h3><input type="search" id="ccq" placeholder="Find a country" autocomplete="off">
    <div class="cclist" id="ccl"></div><div class="btns"><button class="btn sec" data-x>Close</button></div>`, b => {
    const draw = () => { const f = $('#ccq', b).value.trim().toLowerCase();
      $('#ccl', b).innerHTML = `<button class="mpl ${!prefs.cc ? 'cur' : ''}" data-cc="">🌍 <span style="flex:1">All countries</span><span class="muted">${(all || []).length}</span></button>` +
        list.filter(([c]) => !f || countryName(c).toLowerCase().includes(f)).map(([c, n]) => `<button class="mpl ${prefs.cc === c ? 'cur' : ''}" data-cc="${c}">${flag(c)} <span style="flex:1">${esc(countryName(c))}</span><span class="muted">${n}</span></button>`).join(''); };
    draw(); $('#ccq', b).oninput = draw;
    $('#ccl', b).onclick = e => { const x = e.target.closest('[data-cc]'); if (!x) return; prefs.cc = x.dataset.cc; saveP(); closeModal(); S.hooks.refresh(); toast(prefs.cc ? `Showing ${countryName(prefs.cc)}` : 'Showing all countries'); };
    $('[data-x]', b).onclick = closeModal;
  });
}
function settingsMenu(anchor) {
  const tg = (k, label, inv) => ({ icon: (inv ? !prefs[k] : prefs[k]) ? 'check' : 'close', label, fn: () => { prefs[k] = !prefs[k]; saveP(); S.hooks.refresh(); } });
  openMenu(anchor, [
    tg('geo', 'Hide region-locked channels', true),
    tg('bad', 'Hide channels that didn’t load today'),
    tg('auto', 'Skip to the next channel when one fails'),
    { icon: 'hd', label: `Quality: ${{ auto: 'Auto', saver: 'Data saver', best: 'Best' }[prefs.q]}`, fn: () => qualityMenu(anchor) },
    { icon: 'refresh', label: 'Give failed channels another try', fn: () => { health = {}; LS.set('tvh', health); toast('All channels will be tried again'); S.hooks.refresh(); } },
    { icon: 'globe', label: 'Choose country…', fn: countryDialog },
  ], { title: 'TV settings', sub: 'Live TV' });
}

/** Keyboard on the TV page or while TV plays: ↑/↓ channel, Space pause, F full screen, M mute, X close. */
export function key(e, k) {
  if (!cur && !location.hash.startsWith('#/tv')) return false;
  if (!cur) return false;
  if (k === ' ' || k === 'k') { e.preventDefault(); toggle(); }
  else if (k === 'ArrowDown' || k === 'ArrowRight' || k === 'n') { e.preventDefault(); step(1); }
  else if (k === 'ArrowUp' || k === 'ArrowLeft' || k === 'p') { e.preventDefault(); step(-1); }
  else if (k === 'f') fullscreen();
  else if (k === 'm') video.muted = !video.muted;
  else if (k === 'x') stop();
  else if (k === 'h') toggleFav(cur);
  else return false;
  pokeOv(); return true;
}
