/* Anime.
   Catalogue, seasons, schedule: AniList's free public API (no key).
   Episodes you can watch: Muse Asia's official free English Sub / English Dub playlists on YouTube (official embed player).
   Everything else shows the official services (Crunchyroll, Netflix …) as links. No pirate sites, no ripping. */
import { $, $$, esc, ic, thumb, LS } from './util.js';
import { S } from './state.js';
import { toast, openMenu } from './ui.js';
import { channelPlaylists, playlistTracks, probePlaylist } from './api.js';
import * as P from './player.js';

const AL = 'https://graphql.anilist.co', MUSE = 'UCGbshtvS9t-8CW11W7TooQg';
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- AniList client (cached, retries once when rate limited) ---------- */
const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
const AC = LS.get('anic1', {});
let acT = 0;
const acSave = () => { clearTimeout(acT); acT = setTimeout(() => {
  const ks = Object.keys(AC); if (ks.length > 70) ks.sort((a, b) => AC[a].t - AC[b].t).slice(0, ks.length - 70).forEach(k => delete AC[k]);
  try { LS.set('anic1', AC); } catch { /* storage full */ }
}, 400); };
async function gql(query, variables = {}, hours = 6) {
  const k = hash(query + JSON.stringify(variables)), e = AC[k];
  if (e && Date.now() - e.t < hours * 36e5) return e.v;
  const go = () => fetch(AL, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ query, variables }) });
  try {
    let r = await go();
    if (r.status === 429) { await sleep(Math.min(8, +r.headers.get('retry-after') || 3) * 1000); r = await go(); }
    const j = await r.json();
    if (!j.data) throw new Error(j.errors?.[0]?.message || 'AniList error');
    AC[k] = { t: Date.now(), v: j.data }; acSave(); return j.data;
  } catch (err) { if (e) return e.v; throw new Error(/fetch|network/i.test(err.message) ? 'OFFLINE' : err.message); }
}
const aerr = e => /OFFLINE/.test(e.message) ? 'You are offline. Anime needs the internet.' : 'The anime catalogue is busy. Try again in a moment.';

const C = 'id idMal title{romaji english} coverImage{large extraLarge color} bannerImage format status episodes season seasonYear averageScore genres nextAiringEpisode{episode airingAt} isAdult';
const FORMAT = { TV: 'TV', TV_SHORT: 'Short', MOVIE: 'Movie', OVA: 'OVA', ONA: 'ONA', SPECIAL: 'Special', MUSIC: 'Music' };
const nm = m => m.title?.english || m.title?.romaji || 'Untitled';
const yr = m => m.seasonYear || m.startDate?.year || '';
const GENRES = ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Horror', 'Mahou Shoujo', 'Mecha', 'Music', 'Mystery', 'Psychological', 'Romance', 'Sci-Fi', 'Slice of Life', 'Sports', 'Supernatural', 'Thriller'];
const SEASONS = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];
const cap = s => s ? s[0] + s.slice(1).toLowerCase() : '';
const hm = s => { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
const clean = d => esc(String(d || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/\n+/g, '<br>');

/* ---------- my list + progress (kept on this device, synced with the gist) ---------- */
const AL_STATES = [['watching', 'Watching'], ['plan', 'Plan to watch'], ['completed', 'Completed'], ['dropped', 'Dropped']];
let MYL = LS.get('alist', {}), AP = LS.get('aprog', {});
const saveL = () => LS.set('alist', MYL), saveP = () => LS.set('aprog', AP);
function setState(m, s) {
  if (!s) delete MYL[m.id]; else MYL[m.id] = { s, n: nm(m), c: m.coverImage?.large || '', f: m.format, e: m.episodes || 0, ts: Date.now() };
  saveL();
}
const nextEp = id => { const p = AP[id]; if (!p) return 1; return (p.watched || []).includes(p.ep) ? p.ep + 1 : p.ep; };

/* ---------- cards ---------- */
const sub = m => [FORMAT[m.format] || '', yr(m), m.episodes ? m.episodes + ' ep' : ''].filter(Boolean).join(' · ');
const card = m => `<a class="acard" href="#/anime/${m.id}" data-t="${esc((m.title?.english || '') + '|' + (m.title?.romaji || ''))}"><div class="ap" style="background:${esc(m.coverImage?.color || '#2a2a38')}"><img src="${esc(m.coverImage?.large || '')}" loading="lazy" alt="">${m.averageScore ? `<span class="as">★ ${(m.averageScore / 10).toFixed(1)}</span>` : ''}${m.nextAiringEpisode ? `<span class="al">EP ${m.nextAiringEpisode.episode} next</span>` : ''}</div><b>${esc(nm(m))}</b><small>${esc(sub(m))}</small></a>`;
const row = (title, list, more) => list?.length ? `<section class="asec"><div class="ash"><h2>${esc(title)}</h2>${more ? `<a href="${more}">See all</a>` : ''}</div><div class="car acar">${list.map(card).join('')}</div></section>` : '';
const nav = c => `<div class="chips scrollx anav">${[['', 'Discover'], ['watch', 'Free to watch'], ['schedule', 'Schedule'], ['list', 'My list']].map(([k, n]) => `<a class="chip ${k === c ? 'on' : ''}" href="#/anime${k ? '?c=' + k : ''}">${esc(n)}</a>`).join('')}${GENRES.slice(0, 8).map(g => `<a class="chip" href="#/anime?g=${encodeURIComponent(g)}">${esc(g)}</a>`).join('')}<a class="chip" href="#/anime?q=">All filters</a></div>`;
const skel = () => '<div class="askel"><i></i><i></i><i></i><i></i><i></i><i></i></div>';

/* ---------- views ---------- */
export async function view(el, tok, arg, params) {
  if (arg && /^\d+$/.test(arg)) return detail(el, tok, +arg, params);
  const c = params.get('c') || '';
  if (params.has('w')) return watchPl(el, tok, params.get('w'));
  if (c === 'watch') return watchHome(el, tok);
  if (c === 'schedule') return schedule(el, tok);
  if (c === 'list') return myList(el, params.get('s') || 'watching');
  if (params.has('q') || params.has('g') || params.has('y') || params.has('s') || params.has('f')) return browse(el, tok, params);
  return discover(el, tok);
}

function seasonNow() {
  const d = new Date(), mo = d.getMonth(); let y = d.getFullYear();
  const i = mo === 11 ? 0 : mo < 2 ? 0 : Math.floor((mo - 2) / 3) + 1; if (mo === 11) y++;
  return { s: SEASONS[i], y, ns: SEASONS[(i + 1) % 4], ny: i === 3 ? y + 1 : y };
}

async function discover(el, tok) {
  el.innerHTML = `<div class="hello"><h1>Anime</h1><span class="hsub">English sub & dub</span></div>${nav('')}${skel()}`;
  const q = seasonNow();
  let d;
  try {
    d = await gql(`query($s:MediaSeason,$y:Int,$ns:MediaSeason,$ny:Int){
      trending:Page(perPage:20){media(type:ANIME,sort:TRENDING_DESC,isAdult:false){${C}}}
      season:Page(perPage:20){media(type:ANIME,season:$s,seasonYear:$y,sort:POPULARITY_DESC,isAdult:false){${C}}}
      airing:Page(perPage:20){media(type:ANIME,status:RELEASING,sort:SCORE_DESC,isAdult:false){${C}}}
      top:Page(perPage:20){media(type:ANIME,sort:SCORE_DESC,isAdult:false){${C}}}
      upcoming:Page(perPage:20){media(type:ANIME,season:$ns,seasonYear:$ny,sort:POPULARITY_DESC,isAdult:false){${C}}}}`, { s: q.s, y: q.y, ns: q.ns, ny: q.ny }, 3);
  } catch (e) { if (tok()) el.innerHTML = `<div class="hello"><h1>Anime</h1></div>${nav('')}<div class="empty">${esc(aerr(e))}<br><button class="pill" data-act="refresh">Try again</button></div>`; return; }
  if (!tok()) return;
  const L = k => d[k].media.filter(m => !m.isAdult);
  const pick = L('trending').filter(m => m.bannerImage), hero = pick[new Date().getDate() % Math.max(1, pick.length)];
  const cont = Object.entries(AP).filter(([id, p]) => p.n && Date.now() - p.ts < 90 * 864e5).sort((a, b) => b[1].ts - a[1].ts).slice(0, 12);
  const contHtml = cont.length ? `<section class="asec"><div class="ash"><h2>Continue watching</h2></div><div class="car acar">${cont.map(([id, p]) => {
    const n = nextEp(+id), pct = n === p.ep && p.d ? Math.min(100, p.t / p.d * 100) : 0;
    return `<a class="acard wide" href="${p.pl ? '#/anime?w=' + p.pl : '#/anime/' + id + '?play=' + n}"><div class="ap" style="background:#222"><img src="${esc(p.c || '')}" loading="lazy" alt=""><span class="al">EP ${n}</span><i class="pbar"><b style="width:${pct}%"></b></i></div><b>${esc(p.n)}</b><small>${esc(p.v === 'dub' ? 'English Dub' : 'English Sub')}</small></a>`;
  }).join('')}</div></section>` : '';
  const heroHtml = hero ? `<a class="ahero" href="#/anime/${hero.id}" style="--c:${esc(hero.coverImage?.color || '#6d28d9')}"><img src="${esc(hero.bannerImage)}" alt=""><div class="ahb"><small>Trending now</small><h2>${esc(nm(hero))}</h2><p>${esc(sub(hero))}${hero.averageScore ? ' · ★ ' + (hero.averageScore / 10).toFixed(1) : ''}</p><span class="pill hot">${ic('play')}Watch</span></div></a>` : '';
  el.innerHTML = `<div class="hello"><h1>Anime</h1><span class="hsub">English sub & dub</span></div>${nav('')}<div id="freerow"></div>${heroHtml}${contHtml}
    ${row('Trending', L('trending'), '#/anime?q=&o=TRENDING_DESC')}${row(`${cap(q.s)} ${q.y} season`, L('season'), `#/anime?s=${q.s}&y=${q.y}`)}${row('Airing now', L('airing'), '#/anime?q=&t=RELEASING&o=SCORE_DESC')}${row('Top rated', L('top'), '#/anime?q=&o=SCORE_DESC')}${row(`Coming ${cap(q.ns)} ${q.ny}`, L('upcoming'), `#/anime?s=${q.ns}&y=${q.ny}`)}
    <section class="asec"><div class="ash"><h2>Browse by genre</h2></div><div class="tiles">${GENRES.map((g, i) => `<a class="tile" href="#/anime?g=${encodeURIComponent(g)}" style="background:linear-gradient(135deg,hsl(${(i * 47) % 360} 70% 45%),hsl(${(i * 47 + 50) % 360} 70% 30%))">${esc(g)}</a>`).join('')}</div></section>
    <p class="afoot">Free episodes are Muse Asia's official English Sub and Dub uploads on YouTube. Other shows link to the official services.</p>`;
  badge(el);
  series().then(all => { const f = $('#freerow'); if (!f || !tok()) return; f.innerHTML = `<section class="asec"><div class="ash"><h2>Watch free now</h2><a href="#/anime?c=watch">See all</a></div><div class="car acar">${all.slice(0, 24).map(scard).join('')}</div></section>`; }).catch(() => {});
}

async function browse(el, tok, params) {
  const f = { q: params.get('q') || '', g: params.get('g') || '', y: params.get('y') || '', s: params.get('s') || '', f: params.get('f') || '', t: params.get('t') || '', o: params.get('o') || '' };
  const sortDef = f.o || (f.q ? 'SEARCH_MATCH' : 'POPULARITY_DESC');
  const opts = (list, cur) => list.map(([v, n]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(n)}</option>`).join('');
  const years = [['', 'Any year']]; for (let y = new Date().getFullYear() + 1; y >= 1990; y--) years.push([String(y), String(y)]);
  const bar = `<form class="afil" id="afil">
    <input name="q" type="search" placeholder="Search anime" value="${esc(f.q)}" enterkeyhint="search">
    <select name="g">${opts([['', 'Any genre'], ...GENRES.map(g => [g, g])], f.g)}</select>
    <select name="y">${opts(years, f.y)}</select>
    <select name="s">${opts([['', 'Any season'], ...SEASONS.map(s => [s, cap(s)])], f.s)}</select>
    <select name="f">${opts([['', 'Any format'], ['TV', 'TV'], ['MOVIE', 'Movie'], ['OVA', 'OVA'], ['ONA', 'ONA'], ['TV_SHORT', 'Short']], f.f)}</select>
    <select name="t">${opts([['', 'Any status'], ['RELEASING', 'Airing'], ['FINISHED', 'Finished'], ['NOT_YET_RELEASED', 'Upcoming']], f.t)}</select>
    <select name="o">${opts([['', 'Best match'], ['POPULARITY_DESC', 'Popular'], ['TRENDING_DESC', 'Trending'], ['SCORE_DESC', 'Top rated'], ['START_DATE_DESC', 'Newest']], f.o)}</select></form>`;
  el.innerHTML = `<div class="hello"><h1>${esc(f.g || (f.q ? '“' + f.q + '”' : 'Browse anime'))}</h1></div>${nav('')}${bar}<div class="agrid" id="agrid">${skel()}</div><div class="amore" id="amore"></div>`;
  let page = 1;
  const load = async () => {
    let d;
    try {
      const defs = ['$o:[MediaSort]', '$p:Int'], args = ['type:ANIME', 'isAdult:false', 'sort:$o'], v = { o: [sortDef === 'SEARCH_MATCH' && !f.q ? 'POPULARITY_DESC' : sortDef], p: page };
      // AniList reads an explicit null as "must be empty", so only send the filters that are set
      const add = (k, type, arg, val) => { if (val) { defs.push('$' + k + ':' + type); args.push(arg + ':$' + k); v[k] = val; } };
      add('q', 'String', 'search', f.q); add('g', 'String', 'genre', f.g); add('y', 'Int', 'seasonYear', f.y ? +f.y : 0); add('s', 'MediaSeason', 'season', f.s); add('f', 'MediaFormat', 'format', f.f); add('t', 'MediaStatus', 'status', f.t);
      d = await gql('query(' + defs.join(',') + '){Page(page:$p,perPage:30){pageInfo{hasNextPage} media(' + args.join(',') + '){' + C + '}}}', v, 3);
    } catch (e) { if (tok()) $('#agrid').innerHTML = `<div class="empty">${esc(aerr(e))}</div>`; return; }
    if (!tok()) return;
    const list = d.Page.media.filter(m => !m.isAdult), g = $('#agrid');
    if (page === 1) g.innerHTML = list.length ? '' : '<div class="empty">No anime found. Try different words or filters.</div>';
    g.insertAdjacentHTML('beforeend', list.map(card).join('')); badge(g);
    $('#amore').innerHTML = d.Page.pageInfo.hasNextPage ? '<button class="pill" id="amoreb">Show more</button>' : '';
    const b = $('#amoreb'); if (b) b.onclick = () => { page++; b.textContent = 'Loading…'; load(); };
  };
  load();
}
document.addEventListener('change', e => {
  const form = e.target.closest?.('#afil'); if (!form) return; submitFilters(form);
});
document.addEventListener('submit', e => { if (e.target.id === 'afil') { e.preventDefault(); submitFilters(e.target); } });
function submitFilters(form) {
  const p = new URLSearchParams(); for (const [k, v] of new FormData(form)) if (v || k === 'q') p.set(k, String(v).trim());
  location.hash = '#/anime?' + p;
}

async function myList(el, st) {
  const mine = Object.entries(MYL), cnt = k => mine.filter(([, v]) => v.s === k).length;
  const list = mine.filter(([, v]) => v.s === st).sort((a, b) => b[1].ts - a[1].ts);
  el.innerHTML = `<div class="hello"><h1>My anime</h1></div>${nav('list')}
    <div class="chips scrollx">${AL_STATES.map(([k, n]) => `<a class="chip ${k === st ? 'on' : ''}" href="#/anime?c=list&s=${k}">${n} · ${cnt(k)}</a>`).join('')}</div>
    ${list.length ? `<div class="agrid">${list.map(([id, v]) => `<a class="acard" href="#/anime/${id}"><div class="ap"><img src="${esc(v.c)}" loading="lazy" alt="">${AP[id]?.ep ? `<span class="al">EP ${AP[id].ep}${v.e ? '/' + v.e : ''}</span>` : ''}</div><b>${esc(v.n)}</b><small>${esc(FORMAT[v.f] || '')}</small></a>`).join('')}</div>` : `<div class="empty">Nothing here yet.<br>Open any anime and use <b>Add to list</b>.</div>`}`;
}

/* ---------- airing schedule ---------- */
async function schedule(el, tok, day = 0) {
  el.innerHTML = `<div class="hello"><h1>Schedule</h1><span class="hsub">your local time</span></div>${nav('schedule')}${skel()}`;
  const now = Math.floor(Date.now() / 1000), d0 = new Date(); d0.setHours(0, 0, 0, 0);
  const start = Math.floor(d0.getTime() / 1000);
  let items = [];
  try {
    for (let p = 1; p <= 3; p++) {
      const r = await gql(`query($a:Int,$b:Int,$p:Int){Page(page:$p,perPage:50){pageInfo{hasNextPage} airingSchedules(airingAt_greater:$a,airingAt_lesser:$b,sort:TIME){episode airingAt media{id title{romaji english} coverImage{large color} format countryOfOrigin isAdult averageScore popularity}}}}`, { a: start, b: start + 7 * 86400, p }, 1);
      items.push(...r.Page.airingSchedules); if (!r.Page.pageInfo.hasNextPage) break;
    }
  } catch (e) { if (tok()) el.innerHTML = `<div class="hello"><h1>Schedule</h1></div>${nav('schedule')}<div class="empty">${esc(aerr(e))}</div>`; return; }
  if (!tok()) return;
  items = items.filter(x => x.media && !x.media.isAdult && x.media.countryOfOrigin === 'JP' && ['TV', 'TV_SHORT', 'ONA'].includes(x.media.format));
  const days = [...Array(7)].map((_, i) => { const d = new Date(d0); d.setDate(d.getDate() + i); return d; });
  const render = k => {
    const d = days[k], a = Math.floor(d.getTime() / 1000), b = a + 86400;
    const list = items.filter(x => x.airingAt >= a && x.airingAt < b);
    $('#sch').innerHTML = list.length ? list.map(x => `<a class="arow" href="#/anime/${x.media.id}"><time>${new Date(x.airingAt * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time><img src="${esc(x.media.coverImage.large)}" loading="lazy" alt=""><div><b>${esc(nm(x.media))}</b><small>Episode ${x.episode}${x.airingAt < now ? ' · aired' : ''}</small></div>${x.airingAt < now ? `<span class="ok">${ic('check')}</span>` : ''}</a>`).join('') : '<div class="empty">Nothing scheduled.</div>';
    $$('#schdays button').forEach((bt, i) => bt.classList.toggle('on', i === k));
  };
  el.innerHTML = `<div class="hello"><h1>Schedule</h1><span class="hsub">your local time</span></div>${nav('schedule')}
    <div class="chips scrollx" id="schdays">${days.map((d, i) => `<button class="chip ${i === day ? 'on' : ''}" data-sd="${i}">${i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : d.toLocaleDateString([], { weekday: 'short', day: 'numeric' })}</button>`).join('')}</div><div id="sch" class="asch"></div>`;
  $('#schdays').onclick = e => { const b = e.target.closest('[data-sd]'); if (b) render(+b.dataset.sd); };
  render(day);
}

/* ---------- seasons (AniList models each season as its own entry; walk the prequel / sequel chain) ---------- */
const LITE = 'id title{romaji english} format status episodes seasonYear startDate{year month day} coverImage{large color} isAdult relations{edges{relationType node{id type format}}}';
const CHAIN_FMT = ['TV', 'TV_SHORT', 'ONA', 'MOVIE', 'OVA'];
async function chain(m) {
  const seen = new Map([[m.id, m]]); let front = [m];
  for (let hop = 0; hop < 6 && front.length && seen.size < 16; hop++) {
    const ids = new Set();
    for (const x of front) for (const e of x.relations?.edges || []) if (['PREQUEL', 'SEQUEL'].includes(e.relationType) && e.node.type === 'ANIME' && CHAIN_FMT.includes(e.node.format) && !seen.has(e.node.id)) ids.add(e.node.id);
    const got = await Promise.all([...ids].slice(0, 6).map(id => gql(`query($id:Int){Media(id:$id,type:ANIME){${LITE}}}`, { id }, 24).then(r => r.Media).catch(() => null)));
    front = []; for (const g of got) if (g && !seen.has(g.id) && !g.isAdult) { seen.set(g.id, g); front.push(g); }
  }
  const key = x => (x.startDate?.year || 9999) * 10000 + (x.startDate?.month || 0) * 100 + (x.startDate?.day || 0);
  const list = [...seen.values()].sort((a, b) => key(a) - key(b));
  let n = 0; for (const x of list) x._label = x.format === 'MOVIE' ? 'Movie' : x.format === 'OVA' ? 'OVA' : 'Season ' + (++n);
  return list;
}

/* ---------- finding free episodes ---------- */
const flat = s => String(s).toLowerCase().replace(/\[[^\]]*\]|【[^】]*】/g, ' ').replace(/['’‘`´]/g, '').replace(/[^\x00-\x7f]/g, ' ').replace(/&/g, ' and ').replace(/\b(english|dub|dubbed|sub|subbed|tv series|now on ott|ultra|multi)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
const seasonNo = s => { const m = s.match(/\bseason (\d+)\b|\b(\d+)(?:st|nd|rd|th) season\b|\bs(\d)\b/); return m ? +(m[1] || m[2] || m[3]) : (/\b(ii)$/.test(s) ? 2 : /\b(iii)$/.test(s) ? 3 : null); };
const baseOf = s => s.replace(/\b(season \d+|\d+(?:st|nd|rd|th) season|part \d+|final season|the final season|s\d)\b/g, ' ').replace(/\s+/g, ' ').trim();
function sim(a, b) {
  if (!a || !b) return 0; if (a === b) return 1;
  const A = new Set(a.split(' ')), B = new Set(b.split(' ')); let i = 0; for (const w of A) if (B.has(w)) i++;
  const jac = i / (A.size + B.size - i), sb = (a.includes(b) || b.includes(a)) ? Math.min(a.length, b.length) / Math.max(a.length, b.length) : 0;
  return Math.max(jac, sb * 0.95);
}
const titlesOf = m => [...new Set([m.title?.english, m.title?.romaji, ...(m.synonyms || [])].filter(Boolean).map(flat).filter(Boolean))];
const OTHER_LANG = /indonesia|bahasa|thai|malay|vietnam|hindi|tamil|chinese|spanish|portugu|arabic|\bcn\b|korean/i;
async function index() {
  const list = await channelPlaylists(MUSE);
  return list.filter(([, t]) => !OTHER_LANG.test(t)).map(([id, title, n, art]) => ({ id, title, n, art, ver: /dub/i.test(title) ? 'dub' : 'sub', nt: flat(title) }));
}
/** Playlists that look like this season of this show, best first. */
async function candidates(m, seasons) {
  const idx = await index(), mine = titlesOf(m);
  const pos = Math.max(0, seasons.filter(x => x._label?.startsWith('Season')).findIndex(x => x.id === m.id)) + 1, root = seasons.find(x => x._label === 'Season 1') || m;
  const rootT = titlesOf(root).map(baseOf), explicit = Math.max(0, ...mine.map(t => seasonNo(t) || 0)) || null;
  const out = [];
  for (const p of idx) {
    const ps = seasonNo(p.nt) || 1, s = Math.max(...mine.map(t => sim(p.nt, t)));
    if (s >= 0.72 && (explicit ? ps === explicit : (pos <= 1 ? ps === 1 : (ps > 1 || Math.max(...rootT.map(t => sim(baseOf(p.nt), t))) < 0.9)))) { out.push({ ...p, score: s, kind: 'own' }); continue; }
    const r = Math.max(...rootT.map(t => sim(baseOf(p.nt), t)));
    if (r >= 0.85 && ps === 1 && pos > 1) out.push({ ...p, score: r * 0.9, kind: 'root', pos });
    else if (r >= 0.85 && pos <= 1 && ps === 1) out.push({ ...p, score: r * 0.9, kind: 'own' });
  }
  return out.sort((a, b) => b.score - a.score || b.n - a.n);
}
function parseEp(title) {
  const t = title.replace(/\[[^\]]*\]/g, ' ');
  const r = t.match(/(?:episode|ep\.?)\s*#?\s*0*(\d{1,4})\s*[～~–-]\s*0*(\d{1,4})\b/i);   // "Episode 01～04": one video holding several episodes
  if (r && +r[2] > +r[1]) return { n: +r[1], end: +r[2] };
  const m = t.match(/(?:episode|ep\.?)\s*#?\s*0*(\d{1,4})\b/i) || t.match(/\s#\s*0*(\d{1,4})\b/) || t.match(/\bE0*(\d{1,3})\b/);
  return m ? { n: +m[1] } : null;
}
const findEp = (list, n) => list.findIndex(x => x.n === n || (x.end && n > x.n && n <= x.end));
async function episodesOf(cand, m, seasons) {
  const tr = await playlistTracks(cand.id, true, 8), seq = [];
  for (const t of tr) { const e = parseEp(t.title); if (!e) continue; seq.push({ n: e.n, end: e.end, t }); }
  let pick = seq;
  if (cand.kind === 'root') {
    const runs = []; let cur = [];
    for (const x of seq) { if (cur.length && x.n === cur[cur.length - 1].n) continue; if (cur.length && x.n < cur[cur.length - 1].n) { runs.push(cur); cur = []; } cur.push(x); }
    if (cur.length) runs.push(cur);
    if (runs.length > 1) pick = runs[cand.pos - 1] || [];
    else {
      const prev = seasons.filter(x => x._label?.startsWith('Season') && x.id !== m.id && seasons.indexOf(x) < seasons.indexOf(seasons.find(y => y.id === m.id))).reduce((a, x) => a + (x.episodes || 0), 0);
      pick = seq.filter(x => x.n > prev && (!m.episodes || x.n <= prev + m.episodes)).map(x => ({ n: x.n - prev, end: x.end ? x.end - prev : undefined, t: x.t }));
    }
  }
  if (m.episodes) pick = pick.filter(x => x.n <= m.episodes);   // a show's playlist can also hold the next season's numbered episodes
  const map = new Map(); for (const x of pick) if (!map.has(x.n)) map.set(x.n, x);
  return [...map.values()].sort((a, b) => a.n - b.n);
}

/* ---------- what actually plays in your country ---------- */
const AV = LS.get('aav', {});   // playlist id -> [checked at, plays here]
const known = id => { const e = AV[id]; return e && Date.now() - e[0] < 7 * 864e5 ? e[1] : undefined; };
let avT = 0; const avSave = () => { clearTimeout(avT); avT = setTimeout(() => { try { LS.set('aav', AV); } catch { /* storage full */ } }, 500); };
let scanning = null;
/** Check each series' first videos against your country (about 2 quota units each, remembered for a week). */
function scan(ids, onStep) {
  const todo = ids.filter(id => known(id) === undefined); if (!todo.length) return Promise.resolve();
  if (scanning) return scanning;
  let i = 0, done = 0, stop = false;
  const worker = async () => {
    while (!stop && i < todo.length) {
      const id = todo[i++];
      try { AV[id] = [Date.now(), await probePlaylist(id)]; } catch (e) { if (/QUOTA|BADKEY|NOKEY|OFFLINE/.test(e.message)) stop = true; continue; }
      done++; avSave(); onStep?.(done, todo.length);
    }
  };
  scanning = Promise.all(Array.from({ length: 5 }, worker)).finally(() => { scanning = null; avSave(); });
  return scanning;
}

/* ---------- "free to watch": straight from the playable library, no catalogue pages ---------- */
const tidy = s => String(s).replace(/\[[^\]]*\]|【[^】]*】/g, ' ').replace(/\((?:TV Series|English (?:Sub|Dub))\)/ig, ' ').replace(/\s+/g, ' ').trim();
/** Mark cards of shows (and that exact season) that have free English episodes. */
async function badge(root) {
  let idx; try { idx = await index(); } catch { return; }
  for (const c of $$('.acard[data-t]', root)) {
    if (c.querySelector('.af')) continue;
    const names = c.dataset.t.split('|').filter(Boolean).map(flat); if (!names.length) continue;
    const hit = idx.some(p => known(p.id) !== false && names.some(n => { const a = seasonNo(n) || 1, b = seasonNo(p.nt) || 1; return a === b && sim(baseOf(p.nt), baseOf(n)) >= 0.86; }));
    if (hit) c.querySelector('.ap')?.insertAdjacentHTML('beforeend', '<span class="af">FREE</span>');
  }
}
/** Series from the playlist index: sub + dub of one show are one card. */
async function series() {
  const idx = await index(), map = new Map();
  for (const p of idx) {
    if (known(p.id) === false) continue;   // not available in your country
    if (p.n < 2 || /trailer|\bPV\b|recap|compilation|clips?|highlights/i.test(p.title) || /^(?:\[\d{4}[^\]]*\])?\s*(?:ost|op|ed)\b/i.test(p.title)) continue;
    const key = flat(p.title); if (!key) continue;
    const e = map.get(key) || { key, name: tidy(p.title), art: p.art, sub: null, dub: null, n: 0 };
    e[p.ver] = p; e.n = Math.max(e.n, p.n); if (!e.art) e.art = p.art; map.set(key, e);
  }
  return [...map.values()];
}
const scard = e => `<a class="acard wide fr" href="#/anime?w=${(e.sub || e.dub).id}"><div class="ap"><img src="${esc(e.art)}" loading="lazy" alt=""><span class="af">${e.sub && e.dub ? 'SUB · DUB' : e.dub ? 'DUB' : 'SUB'}</span><span class="al">${e.n} videos</span></div><b>${esc(e.name)}</b></a>`;
async function watchHome(el, tok) {
  el.innerHTML = `<div class="hello"><h1>Free to watch</h1><span class="hsub">English sub & dub · Muse Asia</span></div>${nav('watch')}<div class="afil"><input id="wq" type="search" placeholder="Search free anime" enterkeyhint="search"></div><div class="chips scrollx" id="wver"><button class="chip on" data-v="">All</button><button class="chip" data-v="sub">English Sub</button><button class="chip" data-v="dub">English Dub</button></div>${skel()}`;
  let all; try { all = await series(); } catch (e) { if (tok()) el.innerHTML = `<div class="hello"><h1>Free to watch</h1></div>${nav('watch')}<div class="empty">${/QUOTA|BADKEY/.test(e.message) ? 'The episode list is paused for today (YouTube limit). Try again tomorrow.' : esc(aerr(e))}</div>`; return; }
  if (!tok()) return;
  let ver = '', q = '';
  const draw = () => {
    const ql = flat(q), list = all.filter(e => (!ver || e[ver]) && (!ql || e.key.includes(ql)));
    $('#wgrid').innerHTML = list.length ? list.map(scard).join('') : '<div class="empty">Nothing found. Muse Asia only has some shows.</div>';
  };
  el.querySelector('.askel').outerHTML = '<div class="aprog" id="wprog"></div><div class="agrid wgrid" id="wgrid"></div>';
  draw();
  const ids = all.flatMap(e => [e.sub?.id, e.dub?.id].filter(Boolean)), left = () => ids.filter(id => known(id) === undefined).length;
  if (left()) {
    const msg = (d, n) => { const w = $('#wprog'); if (w) w.textContent = `Checking which shows play in your country… ${n - (n - d)}/${n}`; };
    scan(ids, msg).then(async () => { const w = $('#wprog'); if (!w || !tok()) return; w.textContent = ''; all = await series(); draw(); });
  }
  $('#wq').oninput = e => { q = e.target.value; draw(); };
  $('#wver').onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; ver = b.dataset.v; $$('#wver .chip').forEach(x => x.classList.toggle('on', x === b)); draw(); };
}
async function watchPl(el, tok, id) {
  el.innerHTML = `<div class="hello"><h1>Loading…</h1></div>${nav('watch')}${skel()}`;
  let all, tr; try { all = await series(); tr = await playlistTracks(id, true, 8); } catch (e) { if (tok()) el.innerHTML = `<div class="hello"><h1>Free to watch</h1></div>${nav('watch')}<div class="empty">${/QUOTA|BADKEY/.test(e.message) ? 'The episode list is paused for today (YouTube limit). Try again tomorrow.' : esc(aerr(e))}</div>`; return; }
  if (!tok()) return;
  const ser = all.find(e => e.sub?.id === id || e.dub?.id === id), me = ser?.sub?.id === id ? 'sub' : 'dub';
  const name = ser?.name || 'Anime', art = ser?.art || '';
  // numbered videos in playlist order; the numbers starting over means a new season
  const seq = tr.map(t => ({ t, e: parseEp(t.title) })).filter(x => x.e).map(x => ({ n: x.e.n, end: x.e.end, t: x.t }));
  const runs = []; let curRun = [];
  for (const x of seq) { if (curRun.length && x.n === curRun[curRun.length - 1].n) continue; if (curRun.length && x.n < curRun[curRun.length - 1].n) { runs.push(curRun); curRun = []; } curRun.push(x); }
  if (curRun.length) runs.push(curRun);
  if (!runs.length) { el.innerHTML = `<div class="hello"><h1>${esc(name)}</h1></div>${nav('watch')}<div class="empty">No playable episodes in this list.<br><a class="pill" href="#/anime?c=watch">Back to free anime</a></div>`; return; }
  const key = 'pl_' + id.slice(-12);
  cur = { m: { id: key, title: { english: name }, episodes: 0, coverImage: { large: art }, streamingEpisodes: [] }, seasons: [], ver: me, cands: [], cand: { ver: me, id }, list: runs[0], range: 0, runs };
  const sw = ser && ser.sub && ser.dub ? `<div class="avers"><a class="chip ${me === 'sub' ? 'on' : ''}" href="#/anime?w=${ser.sub.id}">English Sub</a><a class="chip ${me === 'dub' ? 'on' : ''}" href="#/anime?w=${ser.dub.id}">English Dub</a></div>` : `<div class="avers"><span class="chip on">${me === 'dub' ? 'English Dub' : 'English Sub'}</span></div>`;
  el.innerHTML = `<div class="hello"><h1>${esc(name)}</h1></div>${nav('watch')}
    <section class="asec"><div class="ash"><h2>Episodes</h2>${sw}</div>
    ${runs.length > 1 ? `<div class="chips scrollx" id="wseas">${runs.map((r, i) => `<button class="chip ${i === 0 ? 'on' : ''}" data-ws="${i}">Season ${i + 1}</button>`).join('')}</div>` : ''}
    <div id="aranges" class="chips scrollx"></div><div id="aeps" class="aeps"></div></section>`;
  drawEps();
  const ws = $('#wseas'); if (ws) ws.onclick = e => { const b = e.target.closest('[data-ws]'); if (!b) return; $$('#wseas .chip').forEach(x => x.classList.toggle('on', x === b)); cur.list = runs[+b.dataset.ws]; cur.range = 0; cur.m.id = key + '_' + b.dataset.ws; drawEps(); };
}

/* ---------- details + watch ---------- */
const D = `id idMal title{romaji english native} synonyms description coverImage{extraLarge large color} bannerImage format status episodes duration season seasonYear startDate{year month day} averageScore popularity genres isAdult source studios(isMain:true){nodes{name}} trailer{id site} nextAiringEpisode{episode airingAt} externalLinks{site type url color} streamingEpisodes{title thumbnail}
  relations{edges{relationType node{id type format title{romaji english} coverImage{large color} seasonYear episodes status averageScore}}}
  recommendations(perPage:12,sort:RATING_DESC){nodes{mediaRecommendation{id title{romaji english} coverImage{large color} format averageScore seasonYear episodes isAdult}}}`;
const FREE_SITES = [['Crunchyroll', 'https://www.crunchyroll.com/search?q={q}', '#f47521'], ['Tubi', 'https://tubitv.com/search/{q}', '#fa4b2a'], ['RetroCrush', 'https://www.retrocrush.tv/search?q={q}', '#e11d48'], ['Pluto TV', 'https://pluto.tv/en/search/details?query={q}', '#7c3aed']];
let cur = null;   // the show on screen: { m, seasons, ver, cands, eps, ... }

async function detail(el, tok, id, params) {
  el.innerHTML = `<div class="abanner"></div>${skel()}`;
  let m; try { m = (await gql(`query($id:Int){Media(id:$id,type:ANIME){${D}}}`, { id }, 6)).Media; } catch (e) { if (tok()) el.innerHTML = `<div class="empty">${esc(aerr(e))}<br><a class="pill" href="#/anime">Back</a></div>`; return; }
  if (!tok()) return;
  if (m.isAdult) { el.innerHTML = '<div class="empty">Not available.<br><a class="pill" href="#/anime">Back</a></div>'; return; }
  const my = MYL[m.id]?.s, studio = m.studios?.nodes?.[0]?.name, left = Math.max(0, (m.nextAiringEpisode?.airingAt || 0) - Date.now() / 1000);
  const eta = m.nextAiringEpisode ? `EP ${m.nextAiringEpisode.episode} airs in ${left > 86400 ? Math.floor(left / 86400) + 'd ' + Math.floor(left % 86400 / 3600) + 'h' : Math.floor(left / 3600) + 'h ' + Math.floor(left % 3600 / 60) + 'm'}` : '';
  const links = (m.externalLinks || []).filter(l => l.type === 'STREAMING' && l.url);
  const rel = (m.relations?.edges || []).filter(e => e.node.type === 'ANIME' && !['PREQUEL', 'SEQUEL'].includes(e.relationType)).map(e => e.node);
  const recs = (m.recommendations?.nodes || []).map(n => n.mediaRecommendation).filter(x => x && !x.isAdult);
  const cover = m.coverImage?.extraLarge || m.coverImage?.large || '';
  el.innerHTML = `<div class="adet" style="--c:${esc(m.coverImage?.color || '#6d28d9')}">
    <div class="abanner">${m.bannerImage ? `<img src="${esc(m.bannerImage)}" alt="">` : `<img class="blur" src="${esc(cover)}" alt="">`}</div>
    <div class="ahead"><img class="apost" src="${esc(cover)}" alt="">
      <div class="ainfo"><div class="ahtit"><h1>${esc(nm(m))}</h1>${m.title.romaji && m.title.romaji !== nm(m) ? `<div class="aalt">${esc(m.title.romaji)}</div>` : ''}</div>
        <div class="ameta">${[FORMAT[m.format], yr(m), m.episodes ? m.episodes + ' episodes' : '', m.duration ? m.duration + ' min' : '', cap(String(m.status || '').replace(/_/g, ' ').toLowerCase()), studio].filter(Boolean).map(x => `<span>${esc(x)}</span>`).join('')}${m.averageScore ? `<span class="sc">★ ${(m.averageScore / 10).toFixed(1)}</span>` : ''}</div>
        ${eta ? `<div class="aeta">${ic('clock')}${esc(eta)}</div>` : ''}
        <div class="agen">${(m.genres || []).map(g => `<a class="chip" href="#/anime?g=${encodeURIComponent(g)}">${esc(g)}</a>`).join('')}</div>
        <div class="aact"><button class="pill hot" id="aplay">${ic('play')}<span id="aplayl">Watch</span></button><button class="pill" id="alist">${ic(my ? 'check' : 'plus')}${esc(my ? AL_STATES.find(s => s[0] === my)[1] : 'Add to list')}</button>${m.trailer?.site === 'youtube' ? `<button class="pill" id="atrailer">${ic('video')}Trailer</button>` : ''}</div>
      </div></div>
    <div id="aseas" class="aseas"></div>
    <section class="asec"><div class="ash"><h2>Episodes</h2><div class="avers" id="avers"></div></div><div id="asrc" class="asrcbar"></div><div id="aranges" class="chips scrollx"></div><div id="aeps" class="aeps">${skel()}</div></section>
    <section class="asec"><div class="ash"><h2>Find it free (legal, with ads)</h2></div><div class="alinks">${FREE_SITES.map(([n, u, c]) => `<a class="alink" target="_blank" rel="noopener noreferrer" href="${esc(u.replace('{q}', encodeURIComponent(nm(m))))}" style="--lc:${c}">${esc(n)}<i>${ic('open')}</i></a>`).join('')}</div><p class="afoot">Opens that service's search for this title. Availability depends on your country.</p></section>
    ${links.length ? `<section class="asec"><div class="ash"><h2>Also on official services</h2></div><div class="alinks">${links.map(l => `<a class="alink" target="_blank" rel="noopener noreferrer" href="${esc(l.url)}" style="--lc:${esc(l.color || '#888')}">${esc(l.site)}<i>${ic('open')}</i></a>`).join('')}</div><p class="afoot">These need their own account or subscription in some regions.</p></section>` : ''}
    <section class="asec"><div class="ash"><h2>About</h2></div><p class="asyn" id="asyn">${clean(m.description) || 'No description yet.'}</p></section>
    ${row('Related', rel)}${row('You may also like', recs)}</div>`;
  $('#alist').onclick = ev => openMenu(ev.currentTarget, [...AL_STATES.map(([k, n]) => ({ label: n, cur: my === k, fn: () => { setState(m, k); route(); } })), ...(my ? ['-', { label: 'Remove from list', fn: () => { setState(m, ''); route(); } }] : [])]);
  const tb = $('#atrailer'); if (tb) tb.onclick = () => { P.playFrom([{ id: m.trailer.id, title: nm(m) + ' · Trailer', artist: 'Official trailer', art: thumb(m.trailer.id), dur: 0, v: 1 }], 0); P.openNP(); };
  $('#asyn').onclick = e => e.currentTarget.classList.toggle('open');
  const route = () => S.hooks.refresh();
  cur = { m, seasons: [m], ver: LS.get('aver', 'sub'), cands: [], list: [], range: 0, want: +(params.get('play') || 0) };
  // seasons strip + sources load in the background
  chain(m).then(ss => {
    if (!tok()) return; cur.seasons = ss;
    if (ss.length > 1) $('#aseas').innerHTML = `<div class="ash"><h2>Seasons</h2></div><div class="aseasl">${ss.map(x => `<a class="${x.id === m.id ? 'on' : ''}" href="#/anime/${x.id}"><img src="${esc(x.coverImage?.large || '')}" loading="lazy" alt=""><b>${esc(x._label)}</b><small>${esc(yr(x) + (x.episodes ? ' · ' + x.episodes + ' ep' : ''))}</small></a>`).join('')}</div>`;
    return findFree(tok);
  }).catch(e => { console.warn('anime sources:', e); if (tok()) noSource(/QUOTA|BADKEY|NOKEY/.test(e.message) ? 'Episode lookup is paused for today (YouTube limit). Try again tomorrow.' : /OFFLINE/.test(e.message) ? 'You are offline.' : ''); });
}

function noSource(note = '') {
  const m = cur.m, n = m.episodes || (m.nextAiringEpisode ? m.nextAiringEpisode.episode - 1 : 0);
  $('#aeps').innerHTML = `<div class="anone">${ic('tv')}<b>No free English episodes found for this season</b><span>${esc(note || 'Muse Asia has not published this one. Use the official services below' + (m.trailer ? ' or watch the trailer.' : '.'))}</span>${n ? `<div class="aepsg off">${Array.from({ length: Math.min(n, 60) }, (_, i) => `<span>${i + 1}</span>`).join('')}</div>` : ''}</div>`;
  $('#avers').innerHTML = ''; $('#asrc').innerHTML = `<a class="pill hot" href="#/anime?c=watch">Browse anime you can watch free</a>`; $('#aranges').innerHTML = '';
  $('#aplay').disabled = true; $('#aplayl').textContent = 'No free episodes';
  if (m.trailer?.site === 'youtube') { $('#aplay').disabled = false; $('#aplayl').textContent = 'Watch trailer'; $('#aplay').onclick = () => $('#atrailer')?.click(); }
}

async function findFree(tok) {
  const { m, seasons } = cur;
  let cands = await candidates(m, seasons); if (!tok()) return;
  if (!cands.length) return noSource();
  const saved = LS.get('asrc', {})[m.id];
  cur.cands = cands;
  const vers = [...new Set(cands.map(c => c.ver))];
  if (!vers.includes(cur.ver)) cur.ver = vers[0];
  const savedC = cands.find(c => c.id === saved);
  if (savedC) cur.ver = savedC.ver;
  cur.cand = savedC || cands.find(c => c.ver === cur.ver);
  await loadEps(tok);
}
async function loadEps(tok) {
  const { m, seasons, cand } = cur;
  $('#aeps').innerHTML = skel();
  let list; try { list = await episodesOf(cand, m, seasons); } catch (e) { if (tok()) noSource(/QUOTA/.test(e.message) ? 'Episode lookup is paused for today (YouTube limit).' : ''); return; }
  if (!tok()) return;
  if (!list.length) { // this playlist had no numbered episodes: try the next candidate
    const rest = cur.cands.filter(c => c.id !== cand.id && c.ver === cand.ver && !cur.tried?.has(c.id)); (cur.tried ||= new Set()).add(cand.id);
    if (rest.length) { cur.cand = rest[0]; return loadEps(tok); }
    return noSource();
  }
  cur.list = list;
  const vers = [...new Set(cur.cands.map(c => c.ver))];
  $('#avers').innerHTML = vers.length > 0 ? vers.map(v => `<button class="chip ${v === cur.ver ? 'on' : ''}" data-aver="${v}">${v === 'dub' ? 'English Dub' : 'English Sub'}</button>`).join('') : '';
  const cnt = list.reduce((a, x) => a + (x.end ? x.end - x.n + 1 : 1), 0);
  $('#asrc').innerHTML = `<span>${ic('check')}Free on <b>Muse Asia</b> · ${cnt} episode${cnt > 1 ? 's' : ''}${cur.m.episodes && cnt < cur.m.episodes ? ` of ${cur.m.episodes}` : ''}</span><button class="linkb" id="asrcb">Wrong show? Change</button>`;
  $('#asrcb').onclick = e => openMenu(e.currentTarget, cur.cands.slice(0, 8).map(c => ({ label: `${c.title.replace(/\[[^\]]*\]/g, '').trim()} · ${c.ver === 'dub' ? 'Dub' : 'Sub'} · ${c.n}`, cur: c.id === cur.cand.id, fn: () => { const s = LS.get('asrc', {}); s[cur.m.id] = c.id; LS.set('asrc', s); cur.cand = c; cur.ver = c.ver; cur.tried = null; loadEps(tok); } })));
  const nx = nextEp(m.id), has = findEp(list, nx) >= 0;
  const pl = $('#aplay'); pl.disabled = false;
  $('#aplayl').textContent = AP[m.id] ? `${has ? 'Continue' : 'Watch'} · EP ${has ? nx : list[0].n}` : 'Watch · EP ' + list[0].n;
  pl.onclick = () => playEp(has ? nx : list[0].n);
  drawEps();
  if (cur.want) { const w = cur.want; cur.want = 0; if (findEp(list, w) >= 0) playEp(w); }
}
function drawEps() {
  const { m, list, range } = cur, per = 50, pages = Math.ceil(list.length / per), shown = list.slice(range * per, range * per + per);
  const names = new Map(); for (const s of m.streamingEpisodes || []) { const x = s.title?.match(/Episode\s+(\d+)\s*[-–:]\s*(.+)/i); if (x) names.set(+x[1], x[2]); }
  const pr = AP[m.id] || {}, done = new Set(pr.watched || []);
  $('#aranges').innerHTML = pages > 1 ? Array.from({ length: pages }, (_, i) => { const a = list[i * per].n, b = list[Math.min(list.length, i * per + per) - 1].n; return `<button class="chip ${i === range ? 'on' : ''}" data-arange="${i}">${a}–${b}</button>`; }).join('') : '';
  $('#aeps').innerHTML = shown.map(x => {
    const pct = pr.ep === x.n && pr.d && !done.has(x.n) ? Math.min(100, pr.t / pr.d * 100) : 0;
    return `<button class="aep ${done.has(x.n) ? 'seen' : ''} ${pr.ep === x.n ? 'last' : ''} ${BLOCKED.has(x.t.id) ? 'blocked' : ''}" data-anep="${x.n}"><span class="et"><img src="${esc(thumb(x.t.id))}" loading="lazy" alt=""><em>${x.t.dur ? hm(x.t.dur) : ''}</em>${pct ? `<i class="pbar"><b style="width:${pct}%"></b></i>` : ''}${done.has(x.n) ? `<u>${ic('check')}</u>` : ''}</span><span class="en"><b>Episode ${x.n}${x.end ? '–' + x.end : ''}</b><small>${esc(BLOCKED.has(x.t.id) ? 'Not available in your country' : names.get(x.n) || (done.has(x.n) ? 'Watched' : ''))}</small></span></button>`;
  }).join('');
}

function playEp(n) {
  const { m, list, cand } = cur, i = findEp(list, n); if (i < 0) return;
  const lang = cand.ver === 'dub' ? 'English Dub' : 'English Sub', cover = m.coverImage?.large || '';
  const q = list.map(x => ({ ...x.t, title: `${nm(m)} · Episode ${x.n}${x.end ? '–' + x.end : ''}`, artist: `${lang} · Muse Asia`, anime: { id: m.id, pl: typeof m.id === 'string' ? cand.id : '', ep: x.n, end: x.end || 0, name: nm(m), cover, ver: cand.ver } }));
  P.playFrom(q, i);
  const pr = AP[m.id]; n = list[i].n; const at = pr && pr.ep === n && pr.d && pr.t > 20 && pr.t < pr.d * 0.92 ? pr.t : 0;
  if (at) for (const ms of [2500, 5000]) setTimeout(() => { if (S.cur?.anime?.id === m.id && S.cur.anime.ep === n && P.curTime() < 6) P.seekBy(at - P.curTime()); }, ms);
  if (typeof m.id === 'number' && (!MYL[m.id] || MYL[m.id].s === 'plan')) setState(m, 'watching');
  P.openNP();
}

document.addEventListener('click', e => {
  const v = e.target.closest?.('[data-aver]');
  if (v && cur) { cur.ver = v.dataset.aver; const c = cur.cands.find(x => x.ver === cur.ver); if (c) { cur.cand = c; cur.tried = null; const s = LS.get('asrc', {}); delete s[cur.m.id]; LS.set('asrc', s); LS.set('aver', cur.ver); loadEps(() => true); } return; }
  const r = e.target.closest?.('[data-arange]'); if (r && cur) { cur.range = +r.dataset.arange; drawEps(); return; }
  const ep = e.target.closest?.('[data-anep]'); if (ep && cur) playEp(+ep.dataset.anep);
});

/* an episode YouTube refuses in this country: mark it so it is clear why it does not play */
const BLOCKED = new Set();
document.addEventListener('yterr', e => { const id = e.detail?.id; if (!id) return; BLOCKED.add(id); if (cur && cur.list?.length) drawEps(); });

/* remember where you are in each episode */
setInterval(() => {
  const t = S.cur, a = t?.anime; if (!a || !P.isPlaying()) return;
  const c = P.curTime() || 0, d = t.dur || 0, p = AP[a.id] ||= { watched: [] };
  Object.assign(p, { ep: a.ep, t: c, d, ts: Date.now(), n: a.name, c: a.cover, v: a.ver, pl: a.pl || '' });
  if (d && c / d > 0.85 && !p.watched.includes(a.ep)) { p.watched.push(a.ep); for (let k = a.ep + 1; k <= (a.end || 0); k++) p.watched.push(k); if (a.end) p.ep = a.end; const l = MYL[a.id]; if (l && l.e && p.watched.length >= l.e) { l.s = 'completed'; saveL(); } }
  saveP();
}, 6000);

export const animeCount = () => Object.keys(MYL).length;
