/* Daily mixes: "Made for you". New every day, built from what you play and like.
   Daily Mix 1–3: one per favourite artist (a Tamil one when you listen to Tamil), half your own songs,
   half fresh songs by that artist. Mood mixes: Tamil hits, Workout, Focus, Chill.
   Fresh songs come from searches kept for a week, so the mixes cost almost no YouTube quota. */
import { LS, grad } from './util.js';
import { S, songsOnly } from './state.js';
import { searchTracks } from './api.js';
import { keep, artistLang, langOpt } from './lang.js';

const day = () => new Date().toLocaleDateString('en-CA');
let rnd = 1;   // seeded shuffle: the same mix all day, a new order tomorrow
const seed = s => { rnd = [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) || 1; };
const rand = () => ((rnd = (rnd * 1103515245 + 12345) >>> 0) / 2 ** 32);
const shuffle = l => { const a = l.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const uniq = l => { const s = new Set(); return l.filter(t => t && !s.has(t.id) && s.add(t.id)); };
const art = a => (a || '').toLowerCase().replace(/\s*-\s*topic$/, '').trim();

/** Your songs with a score: plays count, likes count extra, recent plays a bit more. */
function mine() {
  const sc = new Map(), add = (t, v) => { if (!t || t.v) return; const e = sc.get(t.id) || { t, s: 0 }; e.s += v; sc.set(t.id, e); };
  for (const p of Object.values(S.plays || {})) add(p.t, p.n || 1);
  S.likes.forEach(t => add(t, 3));
  songsOnly(S.history).slice(0, 80).forEach((t, i) => add(t, 1 + (80 - i) / 80));
  Object.values(S.playlists).flat().forEach(t => add(t, 1));
  return [...sc.values()].sort((a, b) => b.s - a.s);
}
const MOODS = [
  { id: 'tamil', title: 'Tamil hits mix', sub: 'Anirudh, Vijay, AR Rahman and more', q: 'tamil hit songs latest', lang: 'ta', need: 'ta', hue: 'tamilmix' },
  { id: 'workout', title: 'Workout mix', sub: 'High energy, no skips', q: 'workout motivation songs', hue: 'workoutmix' },
  { id: 'focus', title: 'Focus mix', sub: 'Calm beats to work and study', q: 'lofi focus study music', hue: 'focusmix' },
  { id: 'chill', title: 'Chill mix', sub: 'Easy evening songs', q: 'chill pop songs', hue: 'chillmix' },
];
const cover = (tracks, key) => ({ arts: tracks.slice(0, 4).map(t => t.art), bg: grad(key) });

/** Today's mixes: [{ id, title, sub, tracks, arts, bg }]. Cached for the day. */
export async function dailyMixes() {
  const c = LS.get('mixes', null);
  if (c?.day === day() && c.v === 2 && c.mixes?.length) return c.mixes;
  seed(day());
  const scored = mine(), byArtist = new Map();
  for (const e of scored) { const a = art(e.t.artist); if (!a) continue; const x = byArtist.get(a) || { name: e.t.artist, s: 0, tracks: [] }; x.s += e.s; x.tracks.push(e.t); byArtist.set(a, x); }
  let artists = [...byArtist.values()].sort((a, b) => b.s - a.s);
  if (artists.length < 3) for (const a of S.prefs.artists || []) if (!artists.some(x => art(x.name) === art(a))) artists.push({ name: a, s: 0, tracks: [] });
  // three artists, with a Tamil one among them when you listen to Tamil
  const pick = artists.slice(0, 3), ta = artists.find(a => artistLang(a.name) === 'ta');
  if ((S.prefs.langs || []).includes('ta') && ta && !pick.includes(ta)) pick[2] = ta;
  const pool = scored.map(e => e.t);
  const out = [];
  await Promise.all(pick.filter(Boolean).map(async (a, i) => {
    let fresh = [];
    try { fresh = (await searchTracks(`${a.name} songs`, { ...langOpt(artistLang(a.name)), safe: true, bg: true, days: 7 })).tracks; } catch { /* quota: use your own songs only */ }
    const lang = artistLang(a.name);
    const sameLang = pool.filter(t => art(t.artist) !== art(a.name) && artistLang(t.artist) === lang);
    const tracks = uniq([...shuffle(a.tracks).slice(0, 8), ...shuffle(keep(fresh)).slice(0, 14), ...shuffle(sameLang).slice(0, 8)]);
    if (tracks.length < 5) return;
    const others = [...new Set(sameLang.map(t => t.artist))].slice(0, 2);
    out[i] = { id: 'd' + (i + 1), title: `Daily Mix ${i + 1}`, sub: [a.name, ...others].join(', ') + ' and more', tracks: shuffle(tracks).slice(0, 30), ...cover(tracks, 'mix' + a.name) };
  }));
  const moods = MOODS.filter(m => !m.need || (S.prefs.langs || []).includes(m.need));
  await Promise.all(moods.map(async m => {
    try {
      const { tracks } = await searchTracks(m.q, { ...(m.lang ? langOpt(m.lang) : {}), safe: true, bg: true, days: 7 });
      const t = shuffle(keep(tracks)).slice(0, 30); if (t.length >= 5) out.push({ id: m.id, title: m.title, sub: m.sub, tracks: t, ...cover(t, m.hue) });
    } catch { /* skipped today */ }
  }));
  const mixes = out.filter(Boolean);
  if (mixes.length) LS.set('mixes', { day: day(), v: 2, mixes });
  return mixes;
}
export const mixById = async id => (await dailyMixes()).find(m => m.id === id);
