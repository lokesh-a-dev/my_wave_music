/* Music-language preference: guesses a track's language from its title / channel and
   keeps recommendations to the languages you like (your own searches are never filtered). */
import { S } from './state.js';

export const LANGS = { ta: 'Tamil', en: 'English', hi: 'Hindi', te: 'Telugu', ml: 'Malayalam', kn: 'Kannada', pa: 'Punjabi' };

const SCRIPT = { hi: /[\u0900-\u097F]/, ta: /[\u0B80-\u0BFF]/, te: /[\u0C00-\u0C7F]/, kn: /[\u0C80-\u0CFF]/, ml: /[\u0D00-\u0D7F]/, pa: /[\u0A00-\u0A7F]/ };
const WORDS = {
  ta: /\b(tamil|kollywood|thalapathy|vijay|anirudh|a\.?\s?r\.?\s?rahman|ilaiyaraaja|ilayaraja|yuvan|sid sriram|dhanush|rajinikanth|ajith|g\.?\s?v\.?\s?prakash|harris jayaraj|d\.?\s?imman|santhosh narayanan|hiphop tamizha|kuthu|gaana)\b/i,
  hi: /\b(hindi|bollywood|bhojpuri|haryanvi|magahi|maithili|rajasthani|garhwali|arijit|neha kakkar|khesari|pawan singh|shilpi raj)\b/i,
  te: /\b(telugu|tollywood)\b/i, ml: /\b(malayalam|mollywood)\b/i, kn: /\b(kannada|sandalwood)\b/i, pa: /\b(punjabi|bhangra)\b/i,
};
const CHANNEL = {
  ta: /(think music|sony music south|sun tv|sun pictures|saregama tamil|lahari music tamil|divo|u1 records|wunderbar|lyca|muzik247|trend music|tamil)/i,
  hi: /^(t-series|sony music india|zee music company|tips official|yrf|wave music|speed records|saregama music|desi music factory|shemaroo|filmigaane|bajewala|.*bhojpuri.*|.*haryanvi.*|shilpi raj hits)$/i,
  te: /^(aditya music|mango music|lahari music|saregama telugu|.*telugu.*)$/i, ml: /(malayalam|muzik247 malayalam|manorama music)/i,
  kn: /(kannada|anand audio|pr?k audio)/i, pa: /(punjabi|white hill|geet mp3|speed punjabi)/i,
};

/** Best guess of a track's language code, or '' when unsure. */
export function langOf(t) {
  const text = `${t.title} ${t.artist}`;
  for (const [l, re] of Object.entries(SCRIPT)) if (re.test(text)) return l;   // the script is the strongest clue
  for (const [l, re] of Object.entries(WORDS)) if (re.test(text)) return l;
  for (const [l, re] of Object.entries(CHANNEL)) if (re.test(t.artist || '')) return l;
  return /^[\x00-\x7F’'“”–—…]*$/.test(text) ? 'en?' : '';
}
/** Keep a track in recommendations? Unknown language passes; a clearly different language doesn't. */
export function allowed(t) {
  const l = langOf(t), want = S.prefs.langs || [];
  if (!want.length || !l) return true;
  if (l === 'en?') return true;          // plain-Latin titles could be English or anything romanised
  return want.includes(l);
}
/** Titles that suggest explicit / adult content are kept off the dashboard. */
const EXPLICIT = /\b18\s?\+|\b(explicit|uncensored|adults? only|xxx|nsfw|sexy|sex|nude|naked|hot (scene|video|song|romance)|bold scene|kiss(ing)? scene|bed ?scene|item song|bhabhi|devar|lahanga|choli|saree utha|jawani|dirty|vulgar|double meaning|a certified)\b/i;
export const isExplicit = t => EXPLICIT.test(t.title || '');
/** Recommendation filter: your languages, nothing explicit. */
/** Does a track belong in the "<language> hits" row? English rows take plain-Latin titles; others need a clear match. */
export function inLang(t, l) { const g = langOf(t); return l === 'en' ? g === 'en?' : g === l || g === ''; }
export const keep = list => list.filter(t => allowed(t) && !isExplicit(t));

/** Search settings for "<language> hits" rows on the Songs home.
    English = the big international all-time hits (Believer, Shape of You, Lose Yourself, Faded…). */
export function langSearch(l) {
  const y = new Date().getFullYear();
  if (l === 'en') return { q: 'best english songs hits', opt: { rel: 'en', region: 'US', order: 'viewCount' } };
  return { q: `${LANGS[l].toLowerCase()} songs ${y}`, opt: { rel: l, order: 'viewCount', recent: 150 } };
}
/** Search options that suit a language (English searches look at the US catalogue). */
export const langOpt = l => (l === 'en' ? { rel: 'en', region: 'US' } : { rel: l });

/* ---- language mix (e.g. 70% English / 30% Tamil) ---- */
/** The chosen languages with their share in percent, biggest first. */
export function mix() {
  const L = S.prefs.langs?.length ? S.prefs.langs : ['en'], w = S.prefs.weights || {};
  const raw = L.map(l => [l, Math.max(0, +w[l] || 0)]), sum = raw.reduce((a, [, v]) => a + v, 0);
  const out = raw.map(([l, v]) => [l, sum ? Math.round(v * 100 / sum) : Math.round(100 / L.length)]);
  return out.sort((a, b) => b[1] - a[1]);
}
/** Which language a favourite artist sings in (unknown names count as English). */
export function artistLang(a) {
  const g = langOf({ title: a, artist: '' }), L = S.prefs.langs || [];
  const l = g === 'en?' || !g ? 'en' : g;
  return L.includes(l) || !L.length ? l : (L.includes('en') ? 'en' : L[0]);
}
/** Interleave per-language lists by the mix ("smooth weighted round-robin"):
    70/30 gives en, ta, en, en, en, ta, en… so no language bunches up. */
export function weave(groups, n = Infinity) {
  const W = mix().filter(([l]) => groups[l]?.length), cur = Object.fromEntries(W.map(([l]) => [l, 0]));
  const pos = Object.fromEntries(W.map(([l]) => [l, 0])), out = [];
  while (out.length < n) {
    const live = W.filter(([l]) => pos[l] < groups[l].length);
    if (!live.length) break;
    const tot = live.reduce((a, [, w]) => a + (w || 1), 0);
    live.forEach(([l, w]) => (cur[l] += w || 1));
    const [best] = live.reduce((a, b) => (cur[b[0]] > cur[a[0]] ? b : a));
    cur[best] -= tot; out.push(groups[best][pos[best]++]);
  }
  return out;
}
/** A sequence of n language codes following the mix. */
export const mixSeq = n => weave(Object.fromEntries(mix().map(([l]) => [l, Array(n).fill(l)])), n);
/** "English 70% · Tamil 30%" */
export const mixLabel = () => mix().map(([l, p]) => (mix().length > 1 ? `${LANGS[l]} ${p}%` : LANGS[l])).join(' · ');
