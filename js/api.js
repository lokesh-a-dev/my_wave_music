/* YouTube Data API v3 wrapper with caching (keeps free quota usage low) */
import { LS, dec, thumb } from './util.js';
import { CFG, REGION } from './state.js';

/* Cache: kept in memory and mirrored to localStorage. Searches live 24 h, charts 3 h.
   The same request made twice at once shares one network call, and if YouTube fails (offline / quota used up)
   an older copy is shown instead of an error. */
/* Quota plan for one person using the app all day. YouTube gives each key ~100 searches a day
   (search = 100 units of 10,000); everything else here costs 1 unit. So:
   - results are kept for days (searches 3 days, Home / feed / playlists 7 days, charts 6 h),
   - "background" searches (Home rows, endless feed, autoplay) stop once 35% of today's searches
     are used, so the rest is kept for the searches you type yourself. */
const KEY = 'ycache4', MAX = 260;
const mem = LS.get(KEY, {});
const inflight = new Map();
let saveT = 0;
const save = () => { clearTimeout(saveT); saveT = setTimeout(() => {
  const ks = Object.keys(mem);
  if (ks.length > MAX) ks.sort((a, b) => mem[a].t - mem[b].t).slice(0, ks.length - MAX).forEach(x => delete mem[x]);
  LS.set(KEY, mem);
}, 300); };
/** days: how long a result stays fresh. bg: a background search that is skipped (old copy used instead)
    once today's background budget is spent. */
async function cached(k, fn, { days = 3, bg = false } = {}) {
  const e = mem[k];
  if (e && Date.now() - e.t < days * 864e5) return e.v;
  if (inflight.has(k)) return inflight.get(k);
  if (bg && !canBackground()) { if (e) return e.v; throw new Error('SAVING'); }
  const job = fn().then(v => { mem[k] = { t: Date.now(), v }; save(); return v; })
    .catch(err => { if (e && /QUOTA|OFFLINE|BADKEY/.test(err.message)) return e.v; throw err; })
    .finally(() => inflight.delete(k));
  inflight.set(k, job); return job;
}

/* today's usage (Pacific day, like YouTube's own counter) */
let use = LS.get('ytuse', {});
const today = () => { const d = ptDay(); if (use.d !== d) use = { d, s: 0, u: 0 }; return use; };
const count = (ep, key) => {
  const x = today(); x.u += ep === 'search' ? 100 : 1; if (ep === 'search') x.s++; LS.set('ytuse', x);
  if (key) { const k = kuse(key); k.u += ep === 'search' ? 100 : 1; if (ep === 'search') k.s++; LS.set('keyuse', ku); }
};
/* what this device has spent on each key today (Google gives apps no live meter; a "quota exceeded" reply also tells us the key is full) */
let ku = LS.get('keyuse', {});
const kuse = key => { const d = ptDay(); if (ku.d !== d) ku = { d, k: {} }; return (ku.k[key] ||= { s: 0, u: 0 }); };
/** { searches, units, max } for today. */
export const usage = () => { const x = today(); return { searches: x.s, units: x.u, max: 100 * Math.max(1, KEYS.length) }; };
export const canBackground = () => { const u = usage(); return u.searches < u.max * 0.35; };

/* Several API keys: use the first one that isn't used up today. A key that runs out of quota
   (or is rejected) is skipped until YouTube's daily reset at midnight Pacific time. */
const KEYS = [...new Set([...(CFG.ytKeys || []), CFG.ytKey].filter(Boolean))];
const ptDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
/* Search has its own small daily limit (100 a day here) apart from the 10,000-unit total, so every key is tracked for searches and for
   everything else separately: a key whose searches are used up still serves videos, playlists and channels, and the next key takes the searches. */
const spent = LS.get('keyspent2', {});           // 'key|s' (searches) / 'key|a' (all other calls) -> Pacific day it ran out
const bucket = ep => (ep === 'search' ? 's' : 'a');
let pinned = LS.get('keypin', '');   // the key you chose to use first (this device)
const usable = ep => { const l = KEYS.filter(k => spent[k + '|' + bucket(ep)] !== ptDay()); const i = l.findIndex(k => k === pinned); if (i > 0) l.unshift(...l.splice(i, 1)); return l; };
const markSpent = (k, ep, all) => { const d = ptDay(); spent[k + '|' + bucket(ep)] = d; if (all) { spent[k + '|s'] = d; spent[k + '|a'] = d; } LS.set('keyspent2', spent); };

async function api(ep, params) {
  if (!KEYS.length) throw new Error('NOKEY');
  let last = new Error('QUOTA');
  for (const key of usable(ep)) {
    let r;
    try { r = await fetch(`https://www.googleapis.com/youtube/v3/${ep}?` + new URLSearchParams({ ...params, key })); }
    catch { throw new Error('OFFLINE'); }
    const j = await r.json().catch(() => ({}));
    if (!j.error) { count(ep, key); return j; }
    const reason = j.error.errors?.[0]?.reason || '', msg = j.error.message || '';
    if (/quota|dailyLimit/i.test(reason)) { const k = kuse(key); if (ep === 'search') k.s = Math.max(k.s, 100); else k.u = Math.max(k.u, 10000); LS.set('keyuse', ku); markSpent(key, ep, ep !== 'search'); last = new Error('QUOTA'); continue; }      // search limit (or the whole day) used up: try the next key
    if (/rateLimit/i.test(reason)) {                                                                    // Google answers a full daily search cap with 429 rateLimitExceeded
      if (ep === 'search') { const k = kuse(key); k.s = Math.max(k.s, 100); LS.set('keyuse', ku); markSpent(key, ep, false); }
      last = new Error('QUOTA'); continue;
    }
    if (/keyInvalid|referer|forbidden|accessNotConfigured/i.test(reason) || /api key/i.test(msg)) { markSpent(key, ep, true); last = new Error('BADKEY'); continue; }
    throw new Error(msg || 'YouTube error');
  }
  throw last;
}
export const errMsg = e => ({
  NOKEY: 'No YouTube API key found in config.js.',
  QUOTA: 'Today’s free YouTube quota is used up on all your API keys (it resets daily, midnight Pacific time). Songs you already searched still work.',
  BADKEY: 'The YouTube API key was rejected. Check config.js.',
  OFFLINE: 'You look offline. Check your connection.',
  SAVING: 'Saving today’s YouTube searches for you: more suggestions come back tomorrow. Search still works.',
}[e.message] || e.message);

const parseDur = iso => { const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || ''); return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0; };
const cleanTitle = t => {
  const d = dec(t);
  const x = d.replace(/\s*[\(\[][^\)\]]*(official|lyric|video|audio|visuali[sz]er|full song|hd|4k|mv)[^\)\]]*[\)\]]/ig, '')
    .replace(/#[\p{L}\p{N}_]+/gu, '')                                         // hashtags
    .replace(/\b(full\s*(song|video)|video\s*song|music\s*video|lyrical(\s*video)?|with\s*lyrics|\d+k\s*\/\s*\d+k|8k|4k|official)\b/gi, '')   // upload junk
    .replace(/["“”]/g, '')
    .replace(/\s*[-–|:]\s*(official\s*)?(full\s*)?(video\s*song|lyric(al)?\s*video|music\s*video|audio\s*song|video|audio|lyrics?)\s*$/i, '')
    .split('|').map(x => x.trim()).find(x => x.length > 1) ?? '';   // first real part of "A | B | C"
  const y = x.replace(/^\s*[-–:]\s*|\s*[-–:]\s*$/g, '').replace(/\s{2,}/g, ' ').trim();
  return y || d.replace(/#/g, '').trim();
};
const cleanArtist = a => dec(a).replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim();
const mk = (id, sn, d = {}, video) => {
  const t = { id, title: video ? dec(sn.title) : cleanTitle(sn.title), artist: cleanArtist(sn.videoOwnerChannelTitle || sn.channelTitle || ''), art: thumb(id), dur: d.dur || 0 };
  if (video) Object.assign(t, { v: 1, views: d.views || 0, at: sn.publishedAt || '' });
  return t;
};

/** YouTube lists the countries a video may (allowed) or may not (blocked) be watched in. */
const blockedHere = r => !!r && ((r.allowed && !r.allowed.includes(REGION)) || (r.blocked && r.blocked.includes(REGION)));
async function details(ids) {
  const out = {};
  for (let i = 0; i < ids.length; i += 50) {
    const j = await api('videos', { part: 'contentDetails,status,statistics', id: ids.slice(i, i + 50).join(','), fields: 'items(id,contentDetails(duration,regionRestriction,contentRating/ytRating),status(embeddable,privacyStatus),statistics/viewCount)' });
    for (const v of j.items || []) out[v.id] = { dur: parseDur(v.contentDetails?.duration), views: +(v.statistics?.viewCount || 0), ok: v.status?.embeddable !== false && v.status?.privacyStatus !== 'private' && v.contentDetails?.contentRating?.ytRating !== 'ytAgeRestricted' && !blockedHere(v.contentDetails?.regionRestriction) };
  }
  return out;
}

/** Search YouTube. kind 'songs' = music category, song-length only; kind 'videos' = any video.
 *  Only embeddable results are returned, so everything plays inside the app. */
export async function searchTracks(q, { token = '', songs = true, rel = '', region = REGION, order = '', recent = 0, safe = false, bg = false, days = bg ? 7 : 3 } = {}) {
  return cached(`s|${q.toLowerCase().trim()}|${songs}|${token}|${region}|${rel}|${order}|${recent}|${safe}`, async () => {
  const p = { part: 'snippet', type: 'video', maxResults: 30, q, videoEmbeddable: 'true', videoSyndicated: 'true', regionCode: region,
    fields: 'nextPageToken,items(id/videoId,snippet(title,channelTitle,publishedAt))' };
  if (songs) p.videoCategoryId = '10';
  if (token) p.pageToken = token;
  if (rel) p.relevanceLanguage = rel;
  if (safe) p.safeSearch = 'strict';
  if (order) p.order = order;
  if (recent) p.publishedAfter = new Date(Date.now() - recent * 864e5).toISOString().slice(0, 10) + 'T00:00:00Z';   // day-rounded so the cache key stays stable
  const j = await api('search', p);
  const ids = (j.items || []).map(i => i.id.videoId).filter(Boolean), d = await details(ids);
  let tracks = (j.items || []).filter(i => i.id.videoId && d[i.id.videoId]?.ok).map(i => mk(i.id.videoId, i.snippet, d[i.id.videoId], !songs));
  if (songs) tracks = tracks.filter(t => !t.dur || (t.dur >= 40 && t.dur <= 720));
  else tracks = tracks.filter(t => !t.dur || t.dur >= 61);   // skip Shorts
  return { tracks, next: j.nextPageToken || '' };
  }, { days, bg });
}

/** Most-popular chart for a category (1 quota unit). Category 10 = music → songs; others → videos. */
export async function trending(cat = '10', video = cat !== '10') {
  return cached(`t|${cat}|${video}|${REGION}`, async () => {
  const p = { part: 'snippet,contentDetails,status,statistics', chart: 'mostPopular', regionCode: REGION, maxResults: 40,
    fields: 'items(id,snippet(title,channelTitle,publishedAt),contentDetails(duration,contentRating/ytRating),status/embeddable,statistics/viewCount)' };
  if (cat) p.videoCategoryId = cat;
  const j = await api('videos', p);
  const tracks = (j.items || []).filter(v => v.status?.embeddable !== false && v.contentDetails?.contentRating?.ytRating !== 'ytAgeRestricted')
    .map(v => mk(v.id, v.snippet, { dur: parseDur(v.contentDetails?.duration), views: +(v.statistics?.viewCount || 0) }, video))
    .filter(t => !video || !t.dur || t.dur >= 61);
  return tracks;
  }, { days: 0.25 });
}

export async function searchPlaylists(q, { rel = '', safe = false, region = REGION, bg = false } = {}) {
  return cached(`p|${q.toLowerCase().trim()}|${rel}|${safe}|${region}`, async () => {
  const j = await api('search', { part: 'snippet', type: 'playlist', maxResults: 25, q, regionCode: region, ...(rel && { relevanceLanguage: rel }), ...(safe && { safeSearch: 'strict' }) });
  const res = (j.items || []).map(i => ({ id: i.id.playlistId, title: dec(i.snippet.title), by: cleanArtist(i.snippet.channelTitle), art: i.snippet.thumbnails?.medium?.url || '' }));
  return res;
  }, { days: 7, bg });
}

/** Up to 200 songs of a YouTube playlist. */
export async function playlistTracks(id, video = false, pages = 4) {
  return cached(`pl2|${REGION}|${id}|${video}|${pages}`, async () => {
  const ids = [], sn = {}; let tok = '';
  for (let n = 0; n < pages; n++) {
    const j = await api('playlistItems', { part: 'snippet,contentDetails', playlistId: id, maxResults: 50, ...(tok && { pageToken: tok }) });
    for (const i of j.items || []) { const v = i.contentDetails?.videoId; if (v) { ids.push(v); sn[v] = i.snippet; } }
    tok = j.nextPageToken; if (!tok) break;
  }
  const d = await details(ids);
  const tracks = ids.filter(v => d[v]?.ok && sn[v].title !== 'Private video' && sn[v].title !== 'Deleted video').map(v => mk(v, sn[v], d[v], video));
  return tracks;
  }, { days: 7 });
}

/** A channel from its @handle: 1 unit, kept for a year. null if there is no such channel. */
export async function channelByHandle(h) {
  h = '@' + String(h).replace(/^@/, '');
  return cached(`ch|${h.toLowerCase()}`, async () => {
    const j = await api('channels', { part: 'snippet', forHandle: h, fields: 'items(id,snippet(title,thumbnails/default/url))' });
    const c = j.items?.[0]; return c ? { id: c.id, title: dec(c.snippet.title), art: c.snippet.thumbnails?.default?.url || '' } : null;
  }, { days: 365 });
}
/** A channel's newest uploads without Shorts (its "UULF" list; plain uploads list as a fallback): 1 unit, fresh for 6 h. */
export async function channelLatest(id, n = 8) {
  return cached(`up|${id}|${n}`, async () => {
    const get = pl => api('playlistItems', { part: 'snippet,contentDetails', playlistId: pl + id.slice(2), maxResults: n, fields: 'items(snippet(title,channelTitle),contentDetails(videoId,videoPublishedAt))' });
    let j; try { j = await get('UULF'); } catch (e) { if (/QUOTA|BADKEY|NOKEY|OFFLINE/.test(e.message)) throw e; j = await get('UU'); }
    return (j.items || []).filter(i => i.contentDetails?.videoId && !/^(Private|Deleted) video$/.test(i.snippet?.title || ''))
      .map(i => ({ id: i.contentDetails.videoId, title: dec(i.snippet.title), ch: dec(i.snippet.channelTitle || ''), at: i.contentDetails.videoPublishedAt || '' }));
  }, { days: 0.25 });
}
/** Length, views and "plays here" for many videos at once (1 unit per 50). */
export const videoDetails = ids => details([...new Set(ids)]);

/** Songs from pasted YouTube links / ids (1 quota unit per 50, no search). */
export async function tracksById(ids, video = false) {
  ids = [...new Set(ids)].slice(0, 50); if (!ids.length) return [];
  return cached(`ids|${ids.join(',')}|${video}`, async () => {
    const j = await api('videos', { part: 'snippet,contentDetails,status', id: ids.join(','), fields: 'items(id,snippet(title,channelTitle),contentDetails(duration,contentRating/ytRating),status(embeddable,privacyStatus))' });
    const by = Object.fromEntries((j.items || []).map(v => [v.id, v]));
    return ids.map(id => by[id]).filter(v => v && v.status?.embeddable !== false && v.status?.privacyStatus !== 'private' && v.contentDetails?.contentRating?.ytRating !== 'ytAgeRestricted')
      .map(v => mk(v.id, v.snippet, { dur: parseDur(v.contentDetails?.duration) }, video));
  }, { days: 30 });
}
/** YouTube video ids in pasted text (watch?v=, youtu.be/, shorts/, music.youtube.com, bare ids on their own line). */
export const idsInText = txt => [...txt.matchAll(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})|^\s*([\w-]{11})\s*$/gm)].map(m => m[1] || m[2]);

/** Free YouTube search suggestions (JSONP, costs no quota). */
export function suggest(q) {
  return new Promise(res => {
    const cb = 'sg' + Math.random().toString(36).slice(2), s = document.createElement('script');
    const done = v => { delete window[cb]; s.remove(); res(v); };
    window[cb] = d => done((d?.[1] || []).map(x => x[0]).slice(0, 7));
    s.src = `https://suggestqueries-clients6.youtube.com/complete/search?client=youtube&ds=yt&q=${encodeURIComponent(q)}&callback=${cb}`;
    s.onerror = () => done([]);
    setTimeout(() => window[cb] && done([]), 2500);
    document.head.appendChild(s);
  });
}

/** Every playlist of a channel as [id, title, itemCount] (1 unit per 50, kept 3 days). Used to find a series' episodes. */
export async function channelPlaylists(chId) {
  return cached(`cpl2|${chId}`, async () => {
    const out = []; let tok = '';
    for (let n = 0; n < 20; n++) {
      const j = await api('playlists', { part: 'snippet,contentDetails', channelId: chId, maxResults: 50, fields: 'nextPageToken,items(id,snippet(title,thumbnails/medium/url),contentDetails/itemCount)', ...(tok && { pageToken: tok }) });
      for (const p of j.items || []) if (p.contentDetails?.itemCount > 0) out.push([p.id, dec(p.snippet.title), p.contentDetails.itemCount, p.snippet.thumbnails?.medium?.url || '']);
      tok = j.nextPageToken; if (!tok) break;
    }
    return out;
  }, { days: 3 });
}

/** Does the start of this playlist play in your country? (2 quota units; not cached here, the caller keeps the answer.) */
export async function probePlaylist(id) {
  const j = await api('playlistItems', { part: 'contentDetails', playlistId: id, maxResults: 3, fields: 'items/contentDetails/videoId' });
  const ids = (j.items || []).map(i => i.contentDetails?.videoId).filter(Boolean); if (!ids.length) return false;
  const d = await details(ids); return ids.some(v => d[v]?.ok);
}

/* ---------- key usage panel (profile dialog) ---------- */
export const SEARCH_MAX = 100, UNITS_MAX = 10000;
/** One row per key: what this device has used today and whether the key is full. */
export function keyStats() {
  const d = ptDay(), first = usable('x')[0] || '', firstS = usable('search')[0] || '';
  kuse(KEYS[0] || 'x');
  return KEYS.map((k, i) => {
    const u = kuse(k), sFull = spent[k + '|s'] === d, aFull = spent[k + '|a'] === d;
    return { i, id: k.slice(-6), tail: '…' + k.slice(-4), s: Math.min(u.s, SEARCH_MAX), u: Math.min(u.u, UNITS_MAX), sFull, aFull, pinned: k === pinned, current: k === firstS, state: aFull ? 'Used up' : sFull ? 'Search limit reached' : (k === firstS ? 'Active' : 'Ready') };
  });
}
export function pinKey(i) { pinned = KEYS[i] === pinned ? '' : (KEYS[i] || ''); LS.set('keypin', pinned); }
/** Forget "used up" marks (if you raised a limit, or a mark was wrong). */
export function resetKeys() { for (const k of Object.keys(spent)) delete spent[k]; LS.set('keyspent2', spent); }
/** When Google resets the daily limits (midnight Pacific), in your time. */
export function resetTime() {
  const now = new Date(), pt = new Date(now.toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })), nx = new Date(pt); nx.setHours(24, 0, 0, 0);
  return new Date(now.getTime() + (nx - pt)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** Ask each key where it really stands today (once a day, or when forced). A full key answers at once and costs nothing;
    a key with room costs 1 unit (videos) + 1 search. Returns true if anything was learned. */
export async function checkKeys(force) {
  const d = ptDay(), chk = LS.get('keychk', {}); if (force) for (const k of KEYS) delete chk[k];
  let learned = false;
  for (const key of KEYS) {
    if (chk[key] === d) continue;
    const call = async (ep, params) => {
      let r; try { r = await fetch(`https://www.googleapis.com/youtube/v3/${ep}?` + new URLSearchParams({ ...params, key })); } catch { return 'OFFLINE'; }
      const j = await r.json().catch(() => ({})); if (!j.error) { count(ep, key); return 'ok'; } return j.error.errors?.[0]?.reason || j.error.message || 'error';
    };
    const v = await call('videos', { part: 'id', id: 'aaaaaaaaaaa', fields: 'items/id' });
    if (v === 'OFFLINE') return learned;
    const k = kuse(key);
    if (/quota|dailyLimit/i.test(v)) { k.u = UNITS_MAX; markSpent(key, 'videos', true); }
    else if (/keyInvalid|referer|forbidden|accessNotConfigured|api key/i.test(v)) { markSpent(key, 'videos', true); }
    else if (v === 'ok') {
      const sr = await call('search', { part: 'id', type: 'video', maxResults: 1, q: 'music', fields: 'items/id' });
      if (/quota|rateLimit|dailyLimit/i.test(sr)) { k.s = Math.max(k.s, SEARCH_MAX); markSpent(key, 'search', false); }
    }
    LS.set('keyuse', ku); chk[key] = d; LS.set('keychk', chk); learned = true;
  }
  return learned;
}
