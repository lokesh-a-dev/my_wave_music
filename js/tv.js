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
  movie: 'M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z',
  list: 'M3 13h2v-2H3v2zm0 4h2v-2H3v2zm0-8h2V7H3v2zm4 4h14v-2H7v2zm0 4h14v-2H7v2zM7 7v2h14V7H7z',
  grid: 'M4 11h5V5H4v6zm0 7h5v-6H4v6zm6 0h5v-6h-5v6zm6 0h5v-6h-5v6zm-6-7h5V5h-5v6zm6-6v6h5V5h-5z',
  bell: 'M12 22c1.1 0 2-.9 2-2h-4c0 1.1.89 2 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z',
  sort: 'M3 18h6v-2H3v2zM3 6v2h18V6H3zm0 7h12v-2H3v2z',
  cc: 'M19 4H5a2 2 0 00-2 2v12a2 2 0 002 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm-8 7H9.5v-.5h-2v3h2V13H11v1c0 .55-.45 1-1 1H7c-.55 0-1-.45-1-1v-4c0-.55.45-1 1-1h3c.55 0 1 .45 1 1v1zm7 0h-1.5v-.5h-2v3h2V13H18v1c0 .55-.45 1-1 1h-3c-.55 0-1-.45-1-1v-4c0-.55.45-1 1-1h3c.55 0 1 .45 1 1v1z',
  image: 'M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z',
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
const prefs = { geo: false, bad: true, cc: '', auto: true, q: 'auto', thumbs: 'wifi', ...LS.get('tvp', {}) };   // geo: show geo-blocked · bad: hide failed · q: quality · thumbs: live previews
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

/* ---------- M3U fallback parser ---------- */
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
/* ---------- channel list ----------
   data/tv.json is built every few hours by tools/build_tv.py (GitHub Actions): English-only channels.
   If it can't be loaded, the public English playlist is used instead. */
let all = null, loading = null, byIdMap = new Map();
const PRIO = { us: 0, uk: 1, in: 2, ca: 3, au: 4, ie: 5, nz: 6, sg: 7, '': 8 };
function prep(ch) {
  const h = HOT.findIndex(re => re.test(ch.name)); ch.hot = h < 0 ? 999 : h;
  ch.cats = [...new Set(ch.cats)]; if (h >= 0 && !ch.cats.includes('hot')) ch.cats.push('hot');
  ch.lc = `${ch.name} ${ch.net || ''} ${countryName(ch.cc)}`.toLowerCase();
  ch.base = ch.name.toLowerCase().replace(/\b(hd|sd|fhd|east|west|us|usa|uk|canada|australia|\d+)\b/g, '').replace(/[^a-z]+/g, ' ').trim() || ch.id;
  ch.pr = PRIO[ch.cc] ?? 9;
  return ch;
}
export function channels() {
  if (all) return Promise.resolve(all);
  return loading ||= fetch('data/tv.json').then(r => { if (!r.ok) throw new Error('TVLIST'); return r.json(); })
    .then(d => d.channels.filter(c => c.urls?.length && !ADULT.test(c.name) && !isExplicit({ title: c.name })).map(prep))
    .catch(() => fetch(SRC).then(r => { if (!r.ok) throw new Error('TVLIST'); return r.text(); }).then(t => parseM3U(t).map(prep)))
    .then(l => { all = l; byIdMap = new Map(l.map(c => [c.id, c])); return l; })
    .finally(() => { loading = null; });
}
const byId = id => byIdMap.get(id);

/** Channels that pass your filters (country, hide geo-blocked / failed). */
function visible(list) {
  return list.filter(c => ((c.lang || 'en') === (prefs.lang === 'ta' ? 'ta' : 'en')) && (!prefs.cc || c.cc === prefs.cc) && (prefs.geo || (!c.geo && c.web !== false)) && !(prefs.bad && isBad(c.id)));
}
/** Best first: ones that worked for you, famous ones, ones with a guide picture, 24/7, not region-locked, US/UK/India…, HD. */
const rank = (a, b) => (works(b.id) - works(a.id)) || (a.hot - b.hot) || (!!showImg(b) - !!showImg(a)) || (!!nowNext(b.id).now - !!nowNext(a.id).now)
  || (a.part - b.part) || (a.geo - b.geo) || (a.pr - b.pr) || ((b.q >= 720) - (a.q >= 720)) || a.name.localeCompare(b.name);
/** One channel per family in rows ("ABC News Live 1…10" → one). */
const uniq = l => { const seen = new Set(); return l.filter(c => !seen.has(c.base) && seen.add(c.base)); };
function inCat(c, list = all) {
  const myLang = x => x && (x.lang || 'en') === (prefs.lang === 'ta' ? 'ta' : 'en');
  if (c === 'fav') return favs.map(byId).filter(myLang);
  if (c === 'recent') return recent.map(byId).filter(myLang);
  if (c === 'onnow') return visible(list.filter(x => showImg(x))).sort(rank);
  const l = visible(list.filter(x => x.cats.includes(c)));
  return c === 'hot' ? l.sort((a, b) => (works(b.id) - works(a.id)) || a.hot - b.hot) : l.sort(rank);
}


/* ---------- languages: English and Tamil ---------- */
const LANG = [['', 'English'], ['ta', 'தமிழ் Tamil']];
const langBar = () => `<div class="tvlang" role="group" aria-label="Language">${LANG.map(([k, n]) => `<button class="${(prefs.lang === 'ta' ? 'ta' : '') === k ? 'on' : ''}" data-tvact="lang" data-l="${k}">${n}</button>`).join('')}</div>`;
const TA_ROWS = [['news', 'செய்திகள் · Tamil news'], ['movies', 'திரைப்படம் · Tamil movies'], ['entertainment', 'பொழுதுபோக்கு · Tamil entertainment'], ['music', 'இசை · Tamil music'], ['kids', 'குழந்தைகள் · Tamil kids'], ['religious', 'பக்தி · Tamil devotional']];
/** Tamil rows on the TV home (with "All", they come right after On now; with Tamil only, devotional is shown too). */
function tamilRows(list) {
  if (prefs.lang !== 'ta') return '';   // Tamil only shows when you pick Tamil
  const ta = list.filter(c => c.lang === 'ta');
  if (!ta.length) return '';
  const rows = TA_ROWS.filter(([k]) => prefs.lang === 'ta' ? !HOME_ROWS.includes(k) || k === 'religious' : true);
  return (prefs.lang === 'ta' ? '' : rowHtml('tta', 'தமிழ் · Tamil channels', uniq(visible(ta).sort(rank)), '', true)) +
    rows.map(([k, n]) => rowHtml('tta' + k, n, uniq(inCat(k, ta)))).join('');
}
/* ---------- TV guide (what's on now / next) ---------- */
let epg = {}, epgP = null;
export function guide() {
  return epgP ||= fetch('data/epg.json').then(r => (r.ok ? r.json() : { ch: {} })).then(d => { epg = d.ch || {}; return epg; }).catch(() => { epgP = null; return epg; });
}
const nowS = () => Date.now() / 1000;
const generic = (c, p) => !p || p[2].toLowerCase() === (c?.name || '').toLowerCase() || p[1] - p[0] > 8 * 3600;   // "24 Hour Free Movies" all day: not a real show
/** { now, next, later[] } for a channel; a programme is [start, stop, title, subtitle, description, picture] */
function nowNext(id) {
  const t = nowS(), l = (epg[id] || []).filter(p => p[1] > t), c = byId(id);
  const now = l[0] && l[0][0] <= t && !generic(c, l[0]) ? l[0] : null;
  const later = l.filter(p => p[0] > t && !generic(c, p));
  return { now, next: later[0] || null, later };
}
const showImg = c => nowNext(c.id).now?.[5] || '';
const hhmm = s => new Date(s * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const pct = p => Math.max(0, Math.min(100, ((nowS() - p[0]) / (p[1] - p[0])) * 100));
const minsLeft = p => Math.max(1, Math.round((p[1] - nowS()) / 60));

/* ---------- live thumbnails ----------
   1) the guide's picture of the current show, 2) a frame grabbed while you watch,
   3) on Wi-Fi, a quick muted peek at channels on screen (lowest quality, one at a time, max 30 a session). */
const snaps = new Map();   // id → { t, d: dataURL }
const idb = (() => {
  let dbp = null;
  const open = () => dbp ||= new Promise((res, rej) => { const r = indexedDB.open('wave-tv', 1); r.onupgradeneeded = () => r.result.createObjectStore('thumbs'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const run = (mode, fn) => open().then(db => new Promise((res, rej) => { const tx = db.transaction('thumbs', mode); fn(tx.objectStore('thumbs')); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }));
  return {
    load: () => open().then(db => new Promise(res => { const m = []; const q = db.transaction('thumbs').objectStore('thumbs').openCursor(); q.onsuccess = () => { const c = q.result; if (c) { m.push([c.key, c.value]); c.continue(); } else res(m); }; q.onerror = () => res(m); })),
    put: (k, v) => run('readwrite', s => s.put(v, k)), del: k => run('readwrite', s => s.delete(k)),
  };
})();
const snapsReady = idb.load().then(m => m.forEach(([k, v]) => snaps.set(k, v))).catch(() => {});
const SNAP_FRESH = 45 * 60e3;
function grab(v) {   // → small JPEG data URL, or '' if the frame can't be read
  try {
    if (!v.videoWidth) return '';
    const c = document.createElement('canvas'); c.width = 320; c.height = 180;
    const g = c.getContext('2d'); g.drawImage(v, 0, 0, 320, 180);
    const px = g.getImageData(140, 70, 40, 40).data; let sum = 0; for (let i = 0; i < px.length; i += 4) sum += px[i] + px[i + 1] + px[i + 2];
    if (sum / (px.length / 4) < 12) return '';   // all black: not useful
    return c.toDataURL('image/jpeg', 0.6);
  } catch { return ''; }   // stream played by the phone itself (no CORS): the frame can't be read
}
function saveSnap(id, d) {
  if (!d) return;
  const v = { t: Date.now(), d }; snaps.set(id, v); idb.put(id, v).catch(() => {});
  if (snaps.size > 160) [...snaps].sort((a, b) => a[1].t - b[1].t).slice(0, snaps.size - 160).forEach(([k]) => { snaps.delete(k); idb.del(k).catch(() => {}); });
  $$(`#view .tvt[data-ch="${CSS.escape(id)}"] .tvth`).forEach(th => { if (!th.querySelector('.tvsnap.guide')) setThumb(th, d); });
}
function setThumb(th, src) {
  let im = th.querySelector('.tvsnap');
  if (!im) { im = document.createElement('img'); im.className = 'tvsnap'; im.alt = ''; im.decoding = 'async'; th.prepend(im); }
  im.src = src; th.classList.add('has');
}
const thumbOf = c => { const g = showImg(c); if (g) return { src: g, guide: true }; const s = snaps.get(c.id); return s ? { src: s.d, age: Date.now() - s.t } : null; };
const peekAllowed = () => {
  if (prefs.thumbs === 'off' || document.hidden) return false;
  const cn = navigator.connection; if (cn?.saveData) return false;
  return prefs.thumbs === 'always' || !(cn && (cn.type === 'cellular' || /2g|3g/.test(cn.effectiveType || '')));
};
const peekQ = [], peeked = new Set(); let peeking = false, peekN = 0, peekIO = null;
function wantPeek(id) {
  const c = byId(id); if (!c || peeked.has(id) || isBad(id) || showImg(c)) return;
  const s = snaps.get(id); if (s && Date.now() - s.t < SNAP_FRESH) return;
  peeked.add(id); peekQ.push(id); pumpPeek();
}
async function pumpPeek() {
  if (peeking || !peekQ.length || peekN >= 30 || !peekAllowed()) return;
  peeking = true; const id = peekQ.shift(), c = byId(id);
  if (c && $(`#view .tvt[data-ch="${CSS.escape(id)}"]`)) { peekN++; await peek(c).catch(() => {}); }
  peeking = false; setTimeout(pumpPeek, 250);
}
async function peek(c) {
  const Hls = await loadHls(); if (!Hls?.isSupported()) return;
  const v = document.createElement('video'); v.muted = true; v.playsInline = true;
  const h = new Hls({ startLevel: 0, capLevelToPlayerSize: false, maxBufferLength: 4, maxMaxBufferLength: 6, manifestLoadingMaxRetry: 0, levelLoadingMaxRetry: 0, fragLoadingMaxRetry: 0 });
  await new Promise(res => {
    let done = false; const fin = () => { if (done) return; done = true; clearTimeout(to); try { h.destroy(); } catch { /* gone */ } v.removeAttribute('src'); res(); };
    const to = setTimeout(fin, 12000);
    h.on(Hls.Events.MANIFEST_PARSED, () => { h.currentLevel = 0; v.play().catch(() => {}); });
    h.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal) fin(); });
    v.addEventListener('playing', () => setTimeout(() => { saveSnap(c.id, grab(v)); fin(); }, 700), { once: true });
    h.loadSource(c.urls[0]); h.attachMedia(v);
  });
}
function watchTiles() {   // as tiles scroll into view: check the stream answers, and queue a preview picture
  peekIO?.disconnect();
  peekIO = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { const id = e.target.dataset.ch; wantCheck(id); if (!e.target.querySelector('.tvth.has')) wantPeek(id); peekIO.unobserve(e.target); } }), { root: $('#view'), rootMargin: '200px' });
  $$('#view .tvt[data-ch]').forEach(t => peekIO.observe(t));
}
/* stream check: fetch the channel's playlist (a few KB). From your own network, so region-locked and dead channels
   are found before you tap them. Remembered for 6 hours; at most 4 at a time. */
const CHECK_TTL = 6 * 3600e3, checkQ = [], checking = new Set();
function wantCheck(id) {
  const h = health[id], c = byId(id);
  if (!c || checking.has(id) || (h && Math.max(h.ck || 0, h.ok || 0, h.bad || 0) > Date.now() - CHECK_TTL)) return;
  checking.add(id); checkQ.push(c); pumpCheck();
}
let checkN = 0;
function pumpCheck() {
  while (checkN < 4 && checkQ.length) {
    const c = checkQ.shift(); checkN++;
    checkStream(c).then(ok => {
      const h = health[c.id] || {}; h.ck = Date.now(); health[c.id] = h;
      if (ok) LS.set('tvh', health); else { mark(c.id, false); dropTile(c.id); }
    }).finally(() => { checkN--; checking.delete(c.id); pumpCheck(); });
  }
}
async function checkStream(c) {
  for (const u of c.urls.slice(0, 3)) {
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), 8000);
    try {
      const r = await fetch(u, { signal: ac.signal, cache: 'no-store' });
      if (r.ok && (await r.text()).includes('#EXT')) return true;
    } catch { /* blocked, offline or region-locked: try the next stream */ } finally { clearTimeout(to); }
  }
  return !navigator.onLine;   // offline right now: don't blame the channel
}
function dropTile(id) {
  if (cur?.id === id) return;
  $$(`#view .tvt[data-ch="${CSS.escape(id)}"]`).forEach(t => {
    t.classList.add('bad');
    if (prefs.bad) { t.classList.add('gone'); setTimeout(() => t.remove(), 350); }
  });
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
    <div class="tvaud"></div><div class="tvcap" hidden aria-live="off"><span></span></div><div class="tvspin"><i></i></div>
    <div class="tverr" hidden><b class="tverr-t">This channel isn’t working right now</b><span class="tverr-s"></span>
      <div><button class="btn sm sec" data-tv="retry">${ic('refresh')}Retry</button><button class="btn sm" data-tv="next">Next channel${ic('cr')}</button></div></div>
    <div class="tvov">
      <div class="tv-top"><span class="live"><i></i>LIVE</span><span class="tv-nm"></span><button class="ib" data-tv="close" title="Close TV (X)">${ic('close')}</button></div>
      <div class="tv-mid"><button class="ib" data-tv="prev" title="Previous channel (↑)">${ic('cl')}</button><button class="ib tv-pp" data-tv="toggle" title="Play / pause (Space)">${ic('pause')}</button><button class="ib" data-tv="next" title="Next channel (↓)">${ic('cr')}</button></div>
      <div class="tv-bot"><button class="ib" data-tv="mute" title="Mute (M)">${ic('vol')}</button><input type="range" class="tv-vol" min="0" max="100" value="${LS.get('tvvol', 100)}" aria-label="Volume"><span class="grow"></span>
        <button class="ib" data-tv="listen" title="Listen only (L)">${ic('headph')}</button><button class="ib" data-tv="fav" title="Favourite">${ic('starb')}</button><button class="ib" data-tv="cc" title="Captions (C)">${ic('cc')}</button><button class="ib" data-tv="quality" title="Quality">${ic('hd')}</button><button class="ib" data-tv="pip" title="Picture in picture">${ic('pip')}</button><button class="ib" data-tv="expand" title="Open TV">${ic('expand')}</button><button class="ib" data-tv="fs" title="Full screen (F)">${ic('fs')}</button></div>
    </div>`;
  video = $('video', box);
  video.volume = LS.get('tvvol', 100) / 100;
  if (!document.pictureInPictureEnabled) $('[data-tv="pip"]', box).remove();
  video.addEventListener('playing', () => {
    if (!cur) return; clearTimeout(watchdog); clearTimeout(stallT); box.classList.remove('wait'); $('.tverr', box).hidden = true;
    mark(cur.id, true); autoSkips = 0; setPP(); session(); pokeOv();
    const my = tok; setTimeout(() => { if (my === tok && cur && !listening) saveSnap(cur.id, grab(video)); }, 2500);
  });
  // refresh this channel's thumbnail now and then while you watch
  setInterval(() => { if (cur && !document.hidden && !listening && !video.paused && video.readyState >= 3) saveSnap(cur.id, grab(video)); }, 60e3);
  video.addEventListener('waiting', () => {
    box.classList.add('wait'); clearTimeout(stallT);
    // stuck buffering: reconnect once at the live edge, then try the channel's backup stream
    const my = tok;
    stallT = setTimeout(() => { if (my !== tok || !cur || video.readyState >= 3) return; if (stalls++ < 1) start(cur, null, streamI, true); else failStream('The stream keeps stopping.'); }, 14000);
  });
  video.addEventListener('pause', () => { setPP(); if (!userPaused && document.hidden && Date.now() - hiddenAt < 3000 && cur) setTimeout(() => { if (!userPaused && cur) video.play().catch(() => {}); }, 300); });
  video.addEventListener('play', setPP);
  video.textTracks.addEventListener?.('addtrack', () => setTimeout(applyCaptions, 50));
  video.textTracks.addEventListener?.('removetrack', () => setTimeout(applyCaptions, 50));
  video.textTracks.addEventListener?.('change', () => { if (!capGuard) setTimeout(applyCaptions, 0); });   // something else changed a mode: put ours back
  video.addEventListener('volumechange', () => { setIc('[data-tv="mute"]', video.muted || !video.volume ? 'mute' : 'vol'); });
  video.addEventListener('error', () => { if (cur && !hls) failStream('The stream stopped.'); });
  box.addEventListener('click', onBoxClick);
  box.addEventListener('contextmenu', e => { const c = e.target.closest('[data-tv="cc"]'); if (c) { e.preventDefault(); captionSizeMenu(c); } });
  box.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') pokeOv(); });
  $('.tv-vol', box).addEventListener('input', e => { video.volume = e.target.value / 100; video.muted = false; LS.set('tvvol', +e.target.value); });
  gestures();
  document.addEventListener('fullscreenchange', () => { const on = document.fullscreenElement === box; box.classList.toggle('full', on); setIc('[data-tv="fs"]', on ? 'fsx' : 'fs'); landscape(); });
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
  else if (a === 'listen') toggleListen();
  else if (a === 'cc') toggleCaptions();
}
/* ---------- captions: the closed captions inside the stream (CEA-608/708) or its subtitle tracks ----------
   Wave draws them itself (the browser's own captions sit under the controls and don't scale with the player):
   the chosen track is kept "hidden" so its cues still arrive, and each cue change is written into .tvcap. */
const CAP_SIZE = { s: 0.8, m: 1, l: 1.3 };
let capTrack = null, capGuard = false, capOn = [];   // capOn: every track we listen to (old channels leave tracks behind)
const capTracks = () => (video ? [...video.textTracks].filter(t => t.kind === 'captions' || t.kind === 'subtitles') : []);
const isEn = t => /^en|english/i.test(t.language || '') || /english|^cc1$/i.test(t.label || '');
const pickTrack = ts => ts.find(t => isEn(t) && /english|^en|cc1|caption/i.test(t.label || 'en')) || ts.find(isEn) || ts[0] || null;
function cueText(c) {   // plain text: no <i>/<b>/{\an8} tags, no stray spaces
  return (c.text || '').replace(/<[^>]*>/g, '').replace(/\{[^}]*\}/g, '').replace(/&nbsp;/g, ' ').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
}
/* What the stream says right now: the chosen track first, else any English (or unnamed) track that has words. */
function capNow() {
  const row = c => (typeof c.line === 'number' && c.line >= 0 ? c.line : 99);   // screen row: the browser lists cues in any order
  const read = t => { try { return t?.activeCues ? [...t.activeCues].sort((a, b) => row(a) - row(b) || a.startTime - b.startTime).map(cueText).filter(Boolean).join('\n') : ''; } catch { return ''; } };
  let txt = read(capTrack);
  if (!txt) for (const t of capOn) if (t !== capTrack && (isEn(t) || !t.language) && (txt = read(t))) { capTrack = t; break; }
  return txt;
}
/* TV "roll-up" captions arrive a few letters at a time. Show finished lines at once and hold a growing line
   until its phrase ends (punctuation, a long enough chunk, or a short pause), so words don't trickle in. */
let capRaw = '', capShown = '', capT = 0, capHide = 0, capAt = 0;
function paintCap(txt) {
  const el = box && $('.tvcap', box); if (!el) return;
  txt = txt.split('\n').slice(-3).join('\n');
  capShown = txt; capAt = Date.now(); const sp = el.firstElementChild;
  if (sp.textContent !== txt) sp.textContent = txt;
  el.hidden = !txt;
}
function drawCap() {
  if (!box) return;
  const raw = prefs.cap ? capNow() : '';
  clearTimeout(capT);
  if (!raw) {   // roll-up blinks empty between lines: wait a moment before hiding
    capRaw = ''; clearTimeout(capHide);
    if (!prefs.cap) return paintCap('');
    capHide = setTimeout(() => { if (!capRaw) paintCap(''); }, 900); return;
  }
  clearTimeout(capHide);
  const prev = capRaw; capRaw = raw;
  const lines = raw.split('\n'), last = lines[lines.length - 1], pl = prev.split('\n').pop();
  const growing = prev && raw.length > prev.length && (raw.startsWith(prev) || (pl && last !== pl && last.startsWith(pl)));   // more letters, or a new line just begun
  const done = /[.?!…:;,"')\]♪]$/.test(last) || Date.now() - capAt > 1500;   // phrase ended, or held long enough
  if (!growing || done) return paintCap(raw);
  const steady = lines.slice(0, -1).join('\n');                             // the finished lines above it
  if (steady && !capShown.startsWith(steady)) paintCap(steady);
  capT = setTimeout(() => { if (capRaw === raw) paintCap(raw); }, 650);
}
function listenAll(ts) {
  for (const t of capOn) if (!ts.includes(t)) t.removeEventListener('cuechange', drawCap);
  for (const t of ts) if (!capOn.includes(t)) t.addEventListener('cuechange', drawCap);
  capOn = ts;
}
function applyCaptions() {
  if (!video || capGuard) return;
  capGuard = true;
  try {
    if (hls?.subtitleTracks?.length) {   // subtitle playlists: let hls.js load the English one, never draw it itself
      const i = hls.subtitleTracks.findIndex(t => /^en/i.test(t.lang || '') || /english/i.test(t.name || ''));
      hls.subtitleDisplay = false;
      const want = prefs.cap ? Math.max(0, i) : -1;
      if (hls.subtitleTrack !== want) hls.subtitleTrack = want;
    }
    const ts = capTracks();
    // every caption track stays "hidden" while captions are on: cues keep arriving on whichever one this channel uses
    for (const t of ts) { const m = prefs.cap ? 'hidden' : 'disabled'; if (t.mode !== m) t.mode = m; }
    listenAll(prefs.cap ? ts : []);
    if (!prefs.cap) capTrack = null; else if (!capTrack || !ts.includes(capTrack)) capTrack = pickTrack(ts);
    const b = $('[data-tv="cc"]', box);
    if (b) { b.classList.toggle('on', !!prefs.cap); b.classList.toggle('none', !ts.length); b.title = !ts.length ? 'Captions (this channel isn’t sending any)' : `Captions${prefs.cap ? ' on' : ' off'} (C)`; }
    box?.style.setProperty('--cs', CAP_SIZE[prefs.capsize || 'm']);
  } finally { capGuard = false; }
  drawCap();
}
/** Channel change: forget the old channel's captions (its cues would otherwise show over the new one). */
function clearCaps() {
  listenAll([]); capTrack = null; capRaw = ''; clearTimeout(capT); clearTimeout(capHide); paintCap('');
  if (!video) return;
  capGuard = true;
  try {
    for (const t of capTracks()) {
      try { if (t.mode === 'disabled') t.mode = 'hidden'; for (const c of [...(t.cues || [])]) t.removeCue(c); } catch { /* read-only track */ }
      t.mode = 'disabled';
    }
  } finally { capGuard = false; }
}
export function toggleCaptions() {
  prefs.cap = !prefs.cap; saveP(); applyCaptions();
  toast(prefs.cap ? (capTracks().length ? 'Captions on' : 'Captions on: this channel isn’t sending any right now, they’ll show when it does') : 'Captions off');
}
function captionSizeMenu(anchor) {
  openMenu(anchor, [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']].map(([k, n]) => ({ label: n, cur: (prefs.capsize || 'm') === k, fn: () => { prefs.capsize = k; saveP(); applyCaptions(); toast(`Caption size: ${n}`); } })), { title: 'Caption size' });
}
/** Listen only: hide the picture and drop to the lowest quality (saves data and battery, e.g. with the screen off). */
let listening = false;
export function toggleListen(on = !listening) {
  if (!box) return;
  listening = on; box.classList.toggle('audio', on); document.body.classList.toggle('tvaudio', on);
  setIc('[data-tv="listen"]', on ? 'video' : 'headph'); $('[data-tv="listen"]', box)?.classList.toggle('on', on);
  applyQuality(); paintInfo(); landscape();
  toast(on ? 'Listening only: picture off, lowest quality' : 'Picture back on');
}
/** Double-tap the picture for full screen. (No swipe-to-change-channel: a stray swipe in full screen kept switching channels.) */
function gestures() {
  let x0 = 0, y0 = 0, t0 = 0, lastTap = 0;
  box.addEventListener('touchstart', e => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); }, { passive: true });
  box.addEventListener('touchend', e => {
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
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
  dock(); paintInfo(); landscape();
  box.classList.add('wait', 'ov'); $('.tverr', box).hidden = true;
  teardown();
  const url = ch.urls[si];
  clearTimeout(watchdog); watchdog = setTimeout(() => { if (my === tok && video.readyState < 3) failStream('It took too long to start.'); }, 16000);
  const Hls = await loadHls(); if (my !== tok) return;
  const nativeOk = !!video.canPlayType('application/vnd.apple.mpegurl');
  if (Hls?.isSupported()) {
    hls = new Hls({ enableCEA708Captions: true, subtitleDisplay: false, enableWorker: true, lowLatencyMode: false, capLevelToPlayerSize: true, maxBufferLength: 24, backBufferLength: 20,
      manifestLoadingMaxRetry: 1, levelLoadingMaxRetry: 2, fragLoadingMaxRetry: 3, startLevel: -1 });
    hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, applyCaptions);
    hls.on(Hls.Events.SUBTITLE_TRACK_SWITCH, () => setTimeout(applyCaptions, 0));
    hls.on(Hls.Events.MANIFEST_PARSED, () => { if (my !== tok) return; applyQuality(); applyCaptions(); video.play().catch(autoplayBlocked); });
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
  clearCaps();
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
  teardown(); cur = null; box.remove(); document.body.classList.remove('tv-on', 'tv-mini', 'tvland');
  $$('.tvslot').forEach(s => s.classList.remove('on'));
  S.hooks.tvStopped?.(); paintInfo(); markTiles();
}
function fullscreen() {
  if (document.body.classList.contains('tvland') && !document.fullscreenElement) { document.body.classList.remove('tvland'); box.requestFullscreen?.().catch(() => {}); return; }
  if (document.fullscreenElement) { document.exitFullscreen?.().catch(() => {}); return; }
  const go = box.requestFullscreen?.bind(box) || box.webkitRequestFullscreen?.bind(box);
  if (!go) return video.webkitEnterFullscreen?.();
  Promise.resolve(go()).then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
}
async function pip() { try { if (document.pictureInPictureElement) await document.exitPictureInPicture(); else await video.requestPictureInPicture(); } catch { toast('Picture in picture isn’t available here'); } }

/* quality: Auto / Data saver (≤ 480p) / Best */
function applyQuality() {
  if (!hls || !hls.levels?.length) return;
  if (listening || (document.hidden && !document.pictureInPictureElement)) { hls.autoLevelCapping = 0; return; }   // nobody's looking: sound only needs the smallest stream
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
  const now = nowNext(cur.id).now;
  const art = [now?.[5], cur.logo].filter(Boolean).map(src => ({ src, sizes: '512x512' }));
  navigator.mediaSession.metadata = new MediaMetadata({ title: now ? now[2] : cur.name, artist: now ? `${cur.name} · Live TV` : `Live TV · ${countryName(cur.cc)}`, album: 'Wave TV', artwork: art });
  const H = [['play', () => { userPaused = false; video.play().catch(() => {}); }], ['pause', () => { userPaused = true; video.pause(); }],
    ['nexttrack', () => step(1)], ['previoustrack', () => step(-1)], ['stop', stop], ['seekforward', null], ['seekbackward', null], ['seekto', null],
    ['enterpictureinpicture', () => { if (!listening) video.requestPictureInPicture?.().catch(() => {}); }]];   // auto picture-in-picture when you switch tabs (Chrome)
  for (const [a, f] of H) { try { navigator.mediaSession.setActionHandler(a, f); } catch { /* unsupported */ } }
  navigator.mediaSession.playbackState = 'playing';
}
document.addEventListener('visibilitychange', () => {
  if (!cur) return;
  applyQuality();   // lowest while the screen is off, back up when you look again
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (video?.paused && !userPaused && $('.tverr', box).hidden) video.play().catch(() => {});
  session();
});

/* turn the phone sideways while TV plays → picture fills the screen (no tap needed) */
const LAND = matchMedia('(orientation: landscape) and (max-height: 520px)');
function landscape() { document.body.classList.toggle('tvland', !!cur && !listening && LAND.matches && !document.fullscreenElement); }
LAND.addEventListener?.('change', landscape);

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
  const g = cur ? nowNext(cur.id) : null;
  if (box && cur) {
    $('.tv-nm', box).innerHTML = `${cur.logo ? `<img class="tvlg" src="${esc(cur.logo)}" alt="" referrerpolicy="no-referrer">` : ''}<span class="tv-nmt"><b>${esc(cur.name)}</b><small>${g?.now ? esc(g.now[2]) : `${flag(cur.cc)} ${esc(countryName(cur.cc))}`}</small></span>`;
    setIc('[data-tv="fav"]', isFav(cur.id) ? 'star' : 'starb'); $('[data-tv="fav"]', box).classList.toggle('on', isFav(cur.id));
    $('.tvaud', box).innerHTML = `${logoHtml(cur, 'tvaud-lg')}<b>${esc(cur.name)}</b><span>${g?.now ? esc(g.now[2]) : 'Live'} · listening</span>`;
  }
  const info = $('#tvinfo'); if (!info) return;
  if (!cur) { info.hidden = true; return; }
  info.hidden = false;
  const cats = cur.cats.filter(c => c !== 'hot').map(c => esc(CAT_NAME[c] || c)).join(', ');
  info.innerHTML = `<div class="tvi-top"><div class="tvi-l">${logoHtml(cur, 'tvi-logo')}<div><h2>${esc(cur.name)}</h2><p class="muted">${flag(cur.cc)} ${esc(countryName(cur.cc))} · ${cats}${cur.q ? ` · ${cur.q}p` : ''}${cur.part ? ' · not 24/7' : ''}</p></div></div>
    <div class="tvi-r"><button class="btn sec sm" data-tvact="prev">${ic('cl')}Prev</button><button class="btn sec sm" data-tvact="next">Next${ic('cr')}</button><button class="btn sm ${isFav(cur.id) ? '' : 'sec'}" data-tvact="fav">${ic(isFav(cur.id) ? 'star' : 'starb')}${isFav(cur.id) ? 'Favourite' : 'Favourite'}</button><button class="btn sec sm" data-tvact="listen">${ic('headph')}${box?.classList.contains('audio') ? 'Show picture' : 'Listen only'}</button><button class="btn sec sm" data-tvact="stop">${ic('close')}Stop</button></div></div>
    ${g && (g.now || g.later.length) ? `<div class="tvguide">
      ${g.now ? `<div class="tvg-now">${g.now[5] ? `<img src="${esc(g.now[5])}" alt="" loading="lazy">` : ''}<div><small>ON NOW · ${hhmm(g.now[0])}–${hhmm(g.now[1])} · ${minsLeft(g.now)} min left</small><b>${esc(g.now[2])}</b>${g.now[3] ? `<span>${esc(g.now[3])}</span>` : ''}${g.now[4] ? `<p>${esc(g.now[4])}</p>` : ''}<i class="tvg-bar"><i style="width:${pct(g.now)}%"></i></i></div></div>` : ''}
      ${g.later.length ? `<div class="tvg-next"><small>UP NEXT</small>${g.later.slice(0, 6).map(p => `<div class="tvg-it"><time>${hhmm(p[0])}</time><span><b>${esc(p[2])}</b>${p[3] ? ` · ${esc(p[3])}` : ''}</span></div>`).join('')}</div>` : ''}
    </div>` : ''}`;
}
export function toggleFav(ch) {
  if (!ch) return;
  const on = !isFav(ch.id);
  favs = on ? [ch.id, ...favs] : favs.filter(x => x !== ch.id); LS.set('tvfav', favs);
  toast(on ? `${ch.name} added to favourites` : `Removed ${ch.name} from favourites`); buzz(10);
  paintInfo(); markTiles();
  if (location.hash.startsWith('#/tv')) S.hooks.refresh();   // show / hide the Favourites row and stars
}

/* ---------- tiles: 16:9 picture of what's on, logo, now / next ---------- */
const initials = n => n.replace(/[^A-Za-z0-9 ]/g, '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || 'TV';
const logoHtml = (c, cls = '') => `<div class="tvlogo ${cls}" style="--g:${grad(c.name)}">${c.logo ? `<img class="tvlg" src="${esc(c.logo)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}<span>${esc(initials(c.name))}</span></div>`;
function tile(c, ctx, i, big) {
  const on = cur?.id === c.id, g = nowNext(c.id), th = thumbOf(c);
  const sub = g.now ? esc(g.now[2]) : `${flag(c.cc)} ${esc(CAT_NAME[c.cats.find(x => x !== 'hot')] || 'Live TV')}${c.q >= 720 ? ' · HD' : ''}`;
  return `<button class="tvt ${big ? 'big' : ''} ${on ? 'on' : ''} ${isBad(c.id) ? 'bad' : ''}" data-ch="${esc(c.id)}" data-tctx="${ctx}" data-i="${i}" title="${esc(c.name)}${g.now ? ' · ' + esc(g.now[2]) : ''}">
    <div class="tvth ${th ? 'has' : ''}" style="--g:${grad(c.name)}">${th ? `<img class="tvsnap ${th.guide ? 'guide' : ''}" src="${esc(th.src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}
      <div class="tvth-lg">${c.logo ? `<img class="tvlg" src="${esc(c.logo)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}<span>${esc(initials(c.name))}</span></div>
      <span class="tvt-live">${on ? '<i class="eq"><b></b><b></b><b></b></i>Watching' : '<i></i>Live'}</span>${isFav(c.id) ? `<span class="tvt-fav">${ic('star')}</span>` : ''}
      ${g.now ? `<i class="tvt-pr"><i style="width:${pct(g.now)}%"></i></i>` : ''}</div>
    <span class="tvt-n">${esc(c.name)}</span><span class="tvt-now">${sub}</span>
    <span class="tvt-nx">${g.next ? `${hhmm(g.next[0])} · ${esc(g.next[2])}` : works(c.id) ? '<em>● Works for you</em>' : c.geo ? 'May be region-locked' : `${flag(c.cc)} ${esc(countryName(c.cc))}`}</span></button>`;
}
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches?.('tr.mvr')) e.target.click(); });
function markTiles() { $$('#view .tvt, #view tr.mvr:not(.up)').forEach(t => { const on = cur?.id === t.dataset.ch; t.classList.toggle('on', on); }); }
// broken logo / picture → fall back quietly
document.addEventListener('error', e => { const t = e.target; if (t.classList?.contains('tvlg')) t.remove(); else if (t.classList?.contains('tvsnap')) { t.closest('.tvth')?.classList.remove('has'); t.remove(); } }, true);

/* ---------- the TV page ---------- */
const LISTS = {};   // ctx → channel list, for tile clicks and next/prev
let gridState = null, guideTimer = 0;
export async function view(el, tokCheck, _arg, params) {
  const c = params.get('c') || '', q = (params.get('q') || '').trim();
  el.innerHTML = `<div class="hello tvh"><h1>Live TV</h1><button class="pill tvpill" data-tvact="country">${ic('globe')}<span>${prefs.cc ? `${flag(prefs.cc)} ${esc(countryName(prefs.cc))}` : 'All countries'}</span>${ic('chd')}</button></div>
    ${langBar()}<div class="tvslot"></div><div id="tvinfo" class="tvinfo" hidden></div>
    <form class="tvsearch" id="tvsf"><i>${ic('search')}</i><input id="tvq" type="search" placeholder="Search channels and shows" value="${esc(q)}" autocomplete="off" enterkeyhint="search"><button type="button" class="ib" data-tvact="settings" title="TV settings">${ic('tune')}</button></form>
    <div class="chips scrollx tvcats">${[['', 'For you'], ['movies', '🎬 Movies'], ['onnow', '📺 On now'], ['fav', '★ Favourites'], ...CATS.filter(x => x[0] !== 'hot' && x[0] !== 'movies'), ['hot', '🔥 Popular']].map(([k, n]) => `<a class="chip ${k === c && !q ? 'on' : ''}" href="#/tv${k ? '?c=' + k : ''}">${esc(n)}</a>`).join('')}</div>
    <div id="tvbody"><div class="tvgrid">${Array.from({ length: 12 }, () => '<div class="tvt sk"></div>').join('')}</div></div>`;
  afterRoute(); paintInfo();
  let list;
  try { [list] = await Promise.all([channels(), Promise.race([guide(), new Promise(r => setTimeout(r, 4000))]), snapsReady]); } catch {
    if (!tokCheck()) return;
    $('#tvbody').innerHTML = `<div class="empty">${ic('tv')}<p>Couldn’t load the channel list. Check your connection.</p><button class="btn" data-tvact="reload">${ic('refresh')}Try again</button></div>`; return;
  }
  if (!tokCheck()) return;
  paintInfo();
  const qi = $('#tvq');
  const draw = () => {
    const f = qi.value.trim().toLowerCase();
    if (f) search(list, f, qi.value.trim());
    else if (c === 'movies') { location.replace('#/movies'); return; }
    else if (c) grid(inCat(c, list), c === 'fav' ? 'Favourites' : c === 'onnow' ? 'On now' : CAT_NAME[c] || 'Channels', 'tc', c === 'fav' ? 'Tap ★ on a channel to keep it here.' : '');
    else home(list);
    watchTiles();
  };
  qi.oninput = debounce(() => { if (!qi.isConnected) return;   // typed just before leaving the page
    history.replaceState(null, '', `#/tv${qi.value.trim() ? '?q=' + encodeURIComponent(qi.value.trim()) : c ? '?c=' + c : ''}`); $$('.tvcats .chip').forEach(x => x.classList.toggle('on', !qi.value.trim() && x.getAttribute('href') === `#/tv${c ? '?c=' + c : ''}`)); draw(); }, 160);
  $('#tvsf').onsubmit = e => { e.preventDefault(); qi.blur(); };
  draw();
  $('.tvcats .chip.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  // keep "on now" fresh: progress bars every minute, a redraw when a show ends
  clearInterval(guideTimer);
  let shown = JSON.stringify($$('#view .tvt-now').map(x => x.textContent).slice(0, 40));
  guideTimer = setInterval(() => {
    if (!tokCheck() || !$('#tvbody')) return clearInterval(guideTimer);
    paintInfo();
    if (document.hidden || qi.value.trim()) return;
    const was = shown; draw(); shown = JSON.stringify($$('#view .tvt-now').map(x => x.textContent).slice(0, 40));
    if (was === shown) return;
  }, 60e3);
}
function rowHtml(ctx, title, l, seeAll, big) {
  if (!l.length) return '';
  LISTS[ctx] = l;
  return `<section class="tvrow ${big ? 'big' : ''}"><h2>${title}${seeAll ? ` <a href="#/tv?c=${seeAll}">See all</a>` : ''}</h2><div class="tvcar">${l.slice(0, big ? 12 : 16).map((x, i) => tile(x, ctx, i, big)).join('')}</div></section>`;
}
function home(list) {
  const n = visible(list).length;
  $('#tvbody').innerHTML =
    rowHtml('trec', `Continue watching <a href="#" data-tvact="clearrecent" class="tvclr">Clear</a>`, inCat('recent', list)) +
    movieRow(list) +
    rowHtml('tnow', '📺 On now', uniq(inCat('onnow', list)), 'onnow', true) +
    tamilRows(list) +
    rowHtml('tfav', '★ Your favourites', inCat('fav', list), 'fav') +
    HOME_ROWS.map(k => rowHtml('tr' + k, esc(CAT_NAME[k]), uniq(inCat(k, list)), k)).join('') +
    rowHtml('thot', '🔥 Popular channels', inCat('hot', list), 'hot') +
    `<p class="muted tvfoot">${n.toLocaleString()} ${prefs.lang === 'ta' ? 'Tamil' : 'English'} channels${prefs.cc ? ` from ${esc(countryName(prefs.cc))}` : ' from around the world'} · free streams from the public iptv-org list, guide from free XMLTV sources. Some channels may be offline or region-locked; Wave skips those for you.</p>`;
  S.hooks.reveal?.($('#tvbody'));
}
/* ---------- Movies: every movie on the free movie channels, now and later today ----------
   Its own tab (#/movies). Tap a movie that's on → its channel plays at the top of the page.
   Tap one that's coming up → remind me / watch the channel now / more from this channel. */
const MV_TABS = [['', 'All'], ['now', '▶ Playing now'], ['fresh', '✨ Just started'], ['soon', '⏰ Next hour'], ['later', '🕘 Later today'], ['rem', '🔔 Reminders'], ['ch', '📺 Channels']];
const MV_SORT = { left: 'Most time left', fresh: 'Just started', ending: 'Ending soon', az: 'A–Z' };
let reminders = LS.get('mvrem', []);   // [{ id, t, title, ch }]
const remKey = (id, t) => `${id}@${t}`;
const hasRem = (id, t) => reminders.some(r => remKey(r.id, r.t) === remKey(id, t));

function movieList(list) {
  const t = nowS(), now = [], soon = [], later = [];
  for (const c of inCat('movies', list)) {
    const g = nowNext(c.id);
    if (g.now) now.push({ c, p: g.now, on: true, nx: g.next });
    for (const p of g.later) (p[0] - t < 3600 ? soon : later).push({ c, p, on: false });
  }
  now.sort((a, b) => (works(b.c.id) - works(a.c.id)) || (!!b.p[5] - !!a.p[5]) || (b.p[1] - a.p[1]));   // most time left first
  soon.sort((a, b) => a.p[0] - b.p[0]); later.sort((a, b) => a.p[0] - b.p[0]);
  return { now, soon, later, upcoming: [...soon, ...later] };
}
const startedMins = p => Math.max(0, Math.round((nowS() - p[0]) / 60));
const startsIn = p => { const m = Math.max(0, Math.round((p[0] - nowS()) / 60)); return m < 1 ? 'starting now' : m < 60 ? `in ${m} min` : `at ${hhmm(p[0])}`; };
const runtime = p => { const m = Math.round((p[1] - p[0]) / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60 ? (m % 60) + 'm' : ''}`.trim() : `${m}m`; };
const year = p => (`${p[3]} ${p[4]}`.match(/\((19|20)\d\d\)/) || [''])[0].replace(/[()]/g, '');

function movieCard(m, ctx, i) {
  const { c, p, on } = m, fresh = on && startedMins(p) <= 20, ending = on && minsLeft(p) <= 10, rem = !on && hasRem(c.id, p[0]);
  const badge = on ? (fresh ? `<i></i>Started ${startedMins(p)} min ago` : ending ? '<i></i>Ending soon' : `<i></i>${minsLeft(p)} min left`) : `${ic('timer')}${startsIn(p)}`;
  const sub = on ? (m.nx ? `Next: ${esc(m.nx[2])} · ${hhmm(m.nx[0])}` : esc(p[3] || p[4] || '')) : `${hhmm(p[0])}–${hhmm(p[1])} · ${runtime(p)}${year(p) ? ' · ' + year(p) : ''}`;
  return `<button class="tvt mv ${on ? '' : 'up'} ${fresh ? 'fresh' : ''} ${rem ? 'rem' : ''} ${cur?.id === c.id ? 'on' : ''}" data-ch="${esc(c.id)}" data-tctx="${ctx}" data-i="${i}" ${on ? '' : `data-up="${p[0]}"`} title="${esc(p[2])} · ${esc(c.name)}">
    <div class="tvth ${p[5] ? 'has' : ''}" style="--g:${grad(p[2])}">${p[5] ? `<img class="tvsnap guide" src="${esc(p[5])}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}
      <div class="tvth-lg">${c.logo ? `<img class="tvlg" src="${esc(c.logo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}<span>${esc(initials(c.name))}</span></div>
      <span class="tvt-live">${badge}</span>${rem ? `<span class="mv-bell">${ic('bell')}</span>` : ''}${on ? `<i class="tvt-pr"><i style="width:${pct(p)}%"></i></i>` : ''}</div>
    <span class="tvt-n">${esc(p[2])}</span><span class="tvt-now">${sub}</span><span class="tvt-nx">${esc(c.name)}</span></button>`;
}
function movieRow(list) {
  const { now } = movieList(list); if (!now.length) return '';
  LISTS.tmv = now.map(m => m.c);
  return `<section class="tvrow big"><h2>🎬 Movies on now <a href="#/movies">See all</a></h2><div class="tvcar">${now.slice(0, 14).map((m, i) => movieCard(m, 'tmv', i)).join('')}</div></section>`;
}

/** The Movies tab. */
let mvTimer = 0;
export async function moviesView(el, tokCheck, _arg, params) {
  const tab = params.get('t') || '', q = (params.get('q') || '').trim();
  el.innerHTML = `<div class="hello tvh mvh"><div><h1>Movies</h1><p class="muted">Free movies on live TV · now and later today</p></div><button class="pill tvpill" data-tvact="country">${ic('globe')}<span>${prefs.cc ? `${flag(prefs.cc)} ${esc(countryName(prefs.cc))}` : 'All countries'}</span>${ic('chd')}</button></div>
    ${langBar()}<div class="tvslot"></div><div id="tvinfo" class="tvinfo" hidden></div>
    <form class="tvsearch" id="mvsf"><i>${ic('search')}</i><input id="mvq" type="search" placeholder="Search movies" value="${esc(q)}" autocomplete="off" enterkeyhint="search"><button type="button" class="ib mvview" data-tvact="mvview" title="${prefs.mvview === 'table' ? 'Show as cards' : 'Show as a table'}">${ic(prefs.mvview === 'table' ? 'grid' : 'list')}</button><button type="button" class="ib" data-tvact="mvsort" title="Sort">${ic('sort')}</button></form>
    <div class="chips scrollx tvcats">${MV_TABS.map(([k, n]) => `<a class="chip ${k === tab ? 'on' : ''}" href="#/movies${k ? '?t=' + k : ''}">${esc(n)}${k === 'rem' && reminders.length ? ` <b class="cnt">${reminders.length}</b>` : ''}</a>`).join('')}</div>
    <div id="tvbody"><div class="tvgrid mvgrid">${Array.from({ length: 8 }, () => '<div class="tvt sk"></div>').join('')}</div></div>`;
  afterRoute(); paintInfo();
  let list;
  try { [list] = await Promise.all([channels(), guide(), snapsReady]); } catch {
    if (!tokCheck()) return;
    $('#tvbody').innerHTML = `<div class="empty">${ic('tv')}<p>Couldn’t load the movie list. Check your connection.</p><button class="btn" data-tvact="reload">${ic('refresh')}Try again</button></div>`; return;
  }
  if (!tokCheck()) return;
  paintInfo();
  const qi = $('#mvq');
  const draw = () => { drawMovies(list, tab, qi.value.trim().toLowerCase()); watchTiles(); };
  qi.oninput = debounce(() => { if (!qi.isConnected) return; draw(); }, 150);
  $('#mvsf').onsubmit = e => { e.preventDefault(); qi.blur(); };
  draw();
  $('.tvcats .chip.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  clearInterval(mvTimer);
  mvTimer = setInterval(() => { if (!tokCheck() || !$('#mvq')) return clearInterval(mvTimer); paintInfo(); if (!document.hidden && !qi.value.trim()) draw(); }, 60e3);
}
function drawMovies(list, tab, f) {
  const all = movieList(list), words = f.split(/\s+/).filter(Boolean);
  const hit = m => !words.length || words.every(w => `${m.p[2]} ${m.p[3]} ${m.p[4]} ${m.c.name}`.toLowerCase().includes(w));
  const sortBy = prefs.mvsort || 'left';
  const sorted = l => [...l].sort({ left: (a, b) => b.p[1] - a.p[1], fresh: (a, b) => b.p[0] - a.p[0], ending: (a, b) => a.p[1] - b.p[1], az: (a, b) => a.p[2].localeCompare(b.p[2]) }[sortBy]);
  const now = sorted(all.now.filter(hit)), fresh = now.filter(m => startedMins(m.p) <= 20).sort((a, b) => b.p[0] - a.p[0]);
  const soon = all.soon.filter(hit), later = all.later.filter(hit);
  const rems = reminders.map(r => all.upcoming.find(m => m.c.id === r.id && m.p[0] === r.t) || all.now.find(m => m.c.id === r.id && m.p[0] === r.t)).filter(Boolean);
  const sec = (ctx, title, l, how = 'grid', more = '') => {
    if (!l.length) return '';
    LISTS[ctx] = l.map(m => m.c); MV[ctx] = l;
    if (prefs.mvview === 'table') return `<section class="mvsec"><h2 class="tvgh">${title} <span class="muted">${l.length}</span>${more}</h2>${movieTable(l, ctx)}</section>`;
    return `<section class="mvsec"><h2 class="tvgh">${title} <span class="muted">${l.length}</span>${more}</h2><div class="${how === 'row' ? 'tvcar mvrow' : 'tvgrid mvgrid'}">${l.map((m, i) => movieCard(m, ctx, i)).join('')}</div></section>`;
  };
  const byHour = l => { const g = new Map(); for (const m of l) { const h = new Date(m.p[0] * 1000); h.setMinutes(0, 0, 0); const k = h.getTime(); g.has(k) || g.set(k, []); g.get(k).push(m); } return [...g]; };
  let html = '';
  if (tab === 'now') html = sec('mvnow', `▶ Playing now · ${MV_SORT[sortBy]}`, now);
  else if (tab === 'fresh') html = sec('mvfresh', '✨ Just started (last 20 min)', fresh);
  else if (tab === 'soon') html = sec('mvsoon', '⏰ Starting in the next hour', soon);
  else if (tab === 'later') html = byHour(later).map(([h, l], i) => sec('mvl' + i, `🕘 ${hhmm(h / 1000)}`, l, 'row')).join('');
  else if (tab === 'rem') html = sec('mvrem', '🔔 Your reminders', rems) || `<div class="empty">${ic('bell')}<p>No reminders yet. Tap a movie that’s coming up and choose “Remind me”: Wave tells you when it starts (while Wave is open).</p></div>`;
  else if (tab === 'ch') { $('#tvbody').innerHTML = '<div id="tvmvch"></div>'; grid(inCat('movies', list).filter(c => !words.length || words.every(w => c.lc.includes(w))), 'Movie channels', 'tc', 'No movie channels match.', '#tvmvch'); return; }
  else html = sec('mvfresh', '✨ Just started', fresh, 'row') + sec('mvnow', '▶ Playing now', now, 'grid', ` <a href="#/movies?t=now">Sort &amp; see all</a>`) + sec('mvsoon', '⏰ Starting in the next hour', soon, 'row') + byHour(later).map(([h, l], i) => sec('mvl' + i, `🕘 From ${hhmm(h / 1000)}`, l, 'row')).join('');
  $('#tvbody').innerHTML = html || `<div class="empty">${ic('tv')}<p>${words.length ? 'No movies match. Try another word.' : 'No movie listings right now. Try the Channels tab.'}</p></div>`;
  if (!tab) $('#tvbody').insertAdjacentHTML('beforeend', `<p class="muted tvfoot">${all.now.length} movies playing now, ${all.upcoming.length} more later today, on ${inCat('movies', list).length} free movie channels. Listings from free TV guides; channels that don’t play in your country are hidden.</p>`);
  S.hooks.reveal?.($('#tvbody'));
}
const MV = {};   // ctx → movies, for the upcoming-movie menu
/** The same movies as a table: time, title, channel, length, status. Tap a row like a card. */
function movieTable(l, ctx) {
  return `<div class="mvtwrap"><table class="mvtab"><thead><tr><th>Time</th><th>Movie</th><th class="mvt-ch">Channel</th><th class="mvt-len">Length</th><th>Status</th></tr></thead><tbody>${l.map((m, i) => {
    const { c, p, on } = m, rem = !on && hasRem(c.id, p[0]), playing = cur?.id === c.id && on;
    const st = on ? (startedMins(p) <= 20 ? `<em class="fresh">Just started</em>` : minsLeft(p) <= 10 ? '<em class="end">Ending</em>' : `<em class="live">${minsLeft(p)} min left</em>`) : `${rem ? '🔔 ' : ''}${startsIn(p)}`;
    return `<tr class="mvr ${on ? '' : 'up'} ${playing ? 'on' : ''}" data-ch="${esc(c.id)}" data-tctx="${ctx}" data-i="${i}" tabindex="0">
      <td class="mvt-t">${hhmm(p[0])}<small>–${hhmm(p[1])}</small></td>
      <td class="mvt-m"><b>${esc(p[2])}</b>${year(p) ? ` <span class="muted">${year(p)}</span>` : ''}<span class="mvt-sub">${esc(c.name)} · ${runtime(p)}</span>${on ? `<i class="tvg-bar"><i style="width:${pct(p)}%"></i></i>` : ''}</td>
      <td class="mvt-ch">${c.logo ? `<img class="tvlg" src="${esc(c.logo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}${esc(c.name)}</td>
      <td class="mvt-len">${runtime(p)}</td><td class="mvt-st">${st}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}

function upcomingMenu(t) {
  const m = (MV[t.dataset.tctx] || [])[+t.dataset.i]; if (!m) return;
  const { c, p } = m, on = hasRem(c.id, p[0]);
  openMenu(t, [
    { icon: 'bell', label: on ? 'Cancel reminder' : `Remind me when it starts (${hhmm(p[0])})`, fn: () => toggleReminder(c, p) },
    { icon: 'play', label: `Watch ${c.name} now`, fn: () => { start(c, LISTS[t.dataset.tctx]); $('#view').scrollTo({ top: 0, behavior: 'smooth' }); } },
    { icon: 'tv', label: 'Everything on this channel', fn: () => { location.hash = `#/tv?q=${encodeURIComponent(c.name)}`; } },
  ], { title: p[2], sub: `${hhmm(p[0])}–${hhmm(p[1])} · ${runtime(p)} · ${c.name}${p[4] ? ' — ' + p[4] : ''}`, art: p[5] || c.logo });
}
function toggleReminder(c, p) {
  if (hasRem(c.id, p[0])) { reminders = reminders.filter(r => remKey(r.id, r.t) !== remKey(c.id, p[0])); toast('Reminder cancelled'); }
  else {
    reminders = [...reminders, { id: c.id, t: p[0], title: p[2], ch: c.name }].sort((a, b) => a.t - b.t);
    toast(`I’ll remind you at ${hhmm(p[0])} (keep Wave open)`);
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
  }
  LS.set('mvrem', reminders); S.hooks.refresh?.();
}
// every 20 s: a movie you asked about is starting → a notification + a "Watch" button
setInterval(() => {
  const t = nowS(); let changed = false;
  for (const r of reminders) {
    if (r.done || r.t - t > 45) continue;
    r.done = true; changed = true;
    if (t - r.t > 30 * 60) continue;   // long gone (the app was closed)
    const watch = () => { const c = byId(r.id); if (c) { location.hash = '#/movies'; setTimeout(() => start(c, inCat('movies')), 300); } };
    toast(`🎬 “${r.title}” is starting on ${r.ch}`, { label: 'Watch', fn: watch });
    try { if (Notification.permission === 'granted' && document.hidden) { const n = new Notification(`${r.title} is starting`, { body: `On ${r.ch} · tap to watch`, tag: remKey(r.id, r.t), icon: 'icon.svg' }); n.onclick = () => { focus(); watch(); n.close(); }; } } catch { /* no notifications here */ }
  }
  const keep = reminders.filter(r => r.t > t - 3 * 3600);
  if (changed || keep.length !== reminders.length) { reminders = keep; LS.set('mvrem', reminders); }
}, 20e3);
function mvSortMenu(anchor) {
  openMenu(anchor, Object.entries(MV_SORT).map(([k, n]) => ({ label: n, cur: (prefs.mvsort || 'left') === k, fn: () => { prefs.mvsort = k; saveP(); S.hooks.refresh(); } })), { title: 'Sort movies playing now' });
}

function grid(l, title, ctx, emptyText, into = '#tvbody') {
  LISTS[ctx] = l; gridState = { l, ctx, n: 0 };
  $(into).innerHTML = `<h2 class="tvgh">${esc(title)} <span class="muted">${l.length.toLocaleString()}</span>${l.length ? ` <a href="#" data-tvact="playall" data-ctx="${ctx}">${ic('play')}Watch</a>` : ''}</h2>${l.length ? '<div class="tvgrid" id="tvg"></div><div id="tvmore"></div>' : `<div class="empty">${ic('tv')}<p>${esc(emptyText || 'No channels match. Try another word, category or country.')}</p></div>`}`;
  if (!l.length) return;
  more();
  const io = new IntersectionObserver(es => { if (es[0].isIntersecting) { more(); watchTiles(); } }, { root: $('#view'), rootMargin: '600px' });
  io.observe($('#tvmore'));
}
function more() {   // show the grid 48 tiles at a time
  const g = gridState, box2 = $('#tvg'); if (!g || !box2 || g.n >= g.l.length) return;
  const end = Math.min(g.n + 48, g.l.length);
  box2.insertAdjacentHTML('beforeend', g.l.slice(g.n, end).map((x, i) => tile(x, g.ctx, g.n + i)).join(''));
  g.n = end;
}
/** Search channels (name, network, country, category) and shows in the guide (title, episode, description). */
const SHOWS = [];
function search(list, f, raw) {
  const words = f.split(/\s+/).filter(Boolean), hit = s => words.every(w => s.includes(w));
  const t = nowS(); SHOWS.length = 0;
  for (const c of visible(list)) {
    for (const p of epg[c.id] || []) {
      if (p[1] <= t || generic(c, p)) continue;
      if (hit(`${p[2]} ${p[3]} ${p[4]}`.toLowerCase())) SHOWS.push({ c, p, on: p[0] <= t });
    }
  }
  SHOWS.sort((a, b) => (b.on - a.on) || a.p[0] - b.p[0] || rank(a.c, b.c));
  const chans = visible(list).filter(x => hit(x.lc + ' ' + x.cats.map(k => (CAT_NAME[k] || '').toLowerCase()).join(' '))).sort(rank);
  const shows = SHOWS.slice(0, 40);
  $('#tvbody').innerHTML = `${shows.length ? `<h2 class="tvgh">Shows <span class="muted">${SHOWS.length}</span></h2><div class="tvshows">${shows.map((s, i) => `<button class="tvshow ${s.on ? 'on' : ''}" data-show="${i}">
      <div class="tvsh-im" style="--g:${grad(s.c.name)}">${s.p[5] ? `<img src="${esc(s.p[5])}" alt="" loading="lazy" referrerpolicy="no-referrer">` : logoHtml(s.c)}</div>
      <div class="tvsh-tx"><small>${s.on ? `<em>ON NOW</em> · ${minsLeft(s.p)} min left` : `${new Date(s.p[0] * 1000).toDateString() === new Date().toDateString() ? 'Today' : 'Tomorrow'} ${hhmm(s.p[0])}`} · ${esc(s.c.name)}</small><b>${esc(s.p[2])}</b>${s.p[3] ? `<span>${esc(s.p[3])}</span>` : ''}${s.on ? `<i class="tvg-bar"><i style="width:${pct(s.p)}%"></i></i>` : ''}</div>
      <span class="tvsh-go">${s.on ? ic('play') : ic('tv')}</span></button>`).join('')}</div>` : ''}
    <div id="tvchres"></div>`;
  if (chans.length || !shows.length) grid(chans, `Channels matching “${raw}”`, 'tq', shows.length ? '' : 'No channels or shows match. Try another word.', '#tvchres');
  LISTS.tshow = shows.map(s => s.c);
}

/* ---------- clicks on the TV page ---------- */
document.addEventListener('click', e => {
  const t = e.target.closest('.tvt[data-ch]');
  const row = e.target.closest('tr.mvr[data-ch]');
  if (row) { if (row.classList.contains('up')) upcomingMenu(row); else { const ch = (LISTS[row.dataset.tctx] || [])[+row.dataset.i] || byId(row.dataset.ch); if (ch) { start(ch, LISTS[row.dataset.tctx]); $('#view').scrollTo({ top: 0, behavior: 'smooth' }); } } return; }
  const sh = e.target.closest('.tvshow[data-show]');
  if (sh) { const s = SHOWS[+sh.dataset.show]; if (s) { start(s.c, LISTS.tshow); if (!s.on) toast(`“${s.p[2]}” starts at ${hhmm(s.p[0])} on ${s.c.name}`); $('#view').scrollTo({ top: 0, behavior: 'smooth' }); } return; }
  if (t?.classList.contains('up')) { upcomingMenu(t); return; }
  if (t) { const l = LISTS[t.dataset.tctx] || []; const ch = l[+t.dataset.i] || byId(t.dataset.ch); if (ch) { start(ch, l); $('#view').scrollTo({ top: 0, behavior: 'smooth' }); } return; }
  const a = e.target.closest('[data-tvact]'); if (!a) return;
  e.preventDefault();
  const k = a.dataset.tvact;
  if (k === 'prev') step(-1); else if (k === 'next') step(1); else if (k === 'stop') stop();
  else if (k === 'fav') toggleFav(cur);
  else if (k === 'listen') toggleListen();
  else if (k === 'country') countryDialog();
  else if (k === 'lang') { prefs.lang = a.dataset.l || ''; saveP(); buzz?.(8); S.hooks.refresh(); }
  else if (k === 'settings') settingsMenu(a);
  else if (k === 'reload') { all = null; S.hooks.refresh(); }
  else if (k === 'clearrecent') clearRecent();
  else if (k === 'mvsort') mvSortMenu(a);
  else if (k === 'mvview') { prefs.mvview = prefs.mvview === 'table' ? 'cards' : 'table'; saveP(); S.hooks.refresh(); toast(prefs.mvview === 'table' ? 'Movies as a table' : 'Movies as cards'); }
  else if (k === 'playall') { const l = LISTS[a.dataset.ctx]; if (l?.length) { start(l[0], l); $('#view').scrollTo({ top: 0, behavior: 'smooth' }); } }
});
document.addEventListener('contextmenu', e => {
  const t = e.target.closest('.tvt[data-ch]'); if (!t) return;
  e.preventDefault(); const ch = byId(t.dataset.ch); if (!ch) return;
  openMenu(t, [{ icon: 'play', label: 'Watch', fn: () => start(ch, LISTS[t.dataset.tctx]) }, { icon: isFav(ch.id) ? 'star' : 'starb', label: isFav(ch.id) ? 'Remove from favourites' : 'Add to favourites', fn: () => toggleFav(ch) },
    { icon: 'globe', label: `More from ${countryName(ch.cc)}`, fn: () => { prefs.cc = ch.cc; saveP(); location.hash = '#/tv'; S.hooks.refresh(); } }], { title: ch.name, sub: `${flag(ch.cc)} ${countryName(ch.cc)}`, art: ch.logo });
});

export function clearRecent() {
  if (!recent.length) return toast('Watch history is already empty');
  const was = recent; recent = []; LS.set('tvrecent', recent);
  if (location.hash.startsWith('#/tv')) S.hooks.refresh();
  toast('Watch history cleared', { label: 'Undo', fn: () => { recent = was; LS.set('tvrecent', recent); if (location.hash.startsWith('#/tv')) S.hooks.refresh(); } });
}
function countryDialog() {
  const counts = {}; for (const c of all || []) if ((prefs.geo || (!c.geo && c.web !== false))) counts[c.cc] = (counts[c.cc] || 0) + 1;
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
    tg('geo', 'Hide channels that may not play here', true),
    tg('bad', 'Hide channels that didn’t load today'),
    tg('auto', 'Skip to the next channel when one fails'),
    { icon: 'hd', label: `Quality: ${{ auto: 'Auto', saver: 'Data saver', best: 'Best' }[prefs.q]}`, fn: () => qualityMenu(anchor) },
    { icon: 'image', label: `Live previews: ${{ wifi: 'Wi-Fi only', always: 'Always', off: 'Off' }[prefs.thumbs]}`, fn: () => openMenu(anchor, [['wifi', 'On Wi-Fi only (recommended)'], ['always', 'Always (uses mobile data)'], ['off', 'Off']].map(([k, n]) => ({ label: n, cur: prefs.thumbs === k, fn: () => { prefs.thumbs = k; saveP(); toast(`Live previews: ${n}`); if (k !== 'off') pumpPeek(); } })), { title: 'Live previews', sub: 'A quick muted look at channels without a guide picture' }) },
    { icon: 'cc', label: `Captions: ${prefs.cap ? 'on' : 'off'} · size ${{ s: 'small', m: 'medium', l: 'large' }[prefs.capsize || 'm']}`, fn: () => captionSizeMenu(anchor) },
    { icon: 'close', label: 'Clear watch history', fn: clearRecent },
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
  else if (k === 'l') toggleListen();
  else if (k === 'c') toggleCaptions();
  else return false;
  pokeOv(); return true;
}
