/* Shared app state + persistence. Every module reads/writes through S. */
import { LS } from './util.js';

export const CFG = window.WAVE_CONFIG || {};
export const REGION = (() => {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  if (/Kolkata|Calcutta/.test(tz)) return 'IN';
  const r = (navigator.language || 'en-IN').split('-')[1];
  return /^[A-Z]{2}$/.test(r || '') ? r : 'IN';
})();

/* A track is { id, title, artist, art, dur, v? }. v:1 marks a video (watched), otherwise it is a song (listened). */
export const S = {
  likes: LS.get('likes', []),
  playlists: LS.get('playlists', {}),
  history: LS.get('history', []),
  recent: LS.get('recent', []),
  later: LS.get('later', []),          // "Watch later" videos
  plays: LS.get('plays', {}),          // id -> { n, t: track }
  plmeta: LS.get('plmeta', {}),        // playlist name -> { c: created, u: updated, p: last played }
  prefs: mixPrefs({ theme: 'dark', bg: true, autoplay: true, dynamic: true, ...LS.get('prefs', {}) }),
  updatedAt: LS.get('updatedAt', 0),
  mode: 'songs',                       // which side of the app is showing: songs | videos
  cur: null, queue: [], idx: -1,
  LISTS: {},                           // track lists of the current view, keyed by context id
  hooks: { push() {}, refresh() {}, side() {} },   // wired up by main.js / sync.js
};

/** Default mix: mostly English (Alan Walker, Imagine Dragons, Eminem, Ed Sheeran…) with ~30% Tamil.
    Applied once (mix:2), also over older saved settings that were Tamil-first. */
function mixPrefs(p) {
  if (p.mix === 2) return p;
  const out = { ...p, mix: 2, langs: ['en', 'ta'], weights: { en: 70, ta: 30 },
    artists: ['Alan Walker', 'Imagine Dragons', 'Eminem', 'Ed Sheeran', 'Thalapathy Vijay', 'Anirudh Ravichander'] };
  LS.set('prefs', out);
  return out;
}

export function persist(quiet) {
  if (!quiet) { S.updatedAt = Date.now(); LS.set('updatedAt', S.updatedAt); }
  for (const k of ['likes', 'playlists', 'history', 'recent', 'later', 'plays', 'prefs', 'plmeta']) LS.set(k, S[k]);
  if (!quiet) S.hooks.push();
}
export const isLiked = t => S.likes.some(l => l.id === t.id);
export const isVideo = t => !!t?.v;
export const songsOnly = l => l.filter(t => !t.v);
export const videosOnly = l => l.filter(t => t.v);
