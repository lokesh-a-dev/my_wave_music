/* Cross-device sync through a private GitHub Gist (free, no server of ours).
   You paste a GitHub token with only the "gist" permission once on each device; it stays on that device.
   What syncs: liked songs/videos, playlists, watch later, recent plays & searches, TV favourites, movie
   reminders, learning channels and a few settings. Changes go up a few seconds after you make them and
   come down when you open the app or come back to it. Two devices changed at once → both sides are merged. */
import { $, LS, esc, ic } from './util.js';
import { S, persist } from './state.js';
import { toast, modal, closeModal, confirmBox } from './ui.js';
import { keyStats, pinKey, resetKeys, resetTime, checkKeys, SEARCH_MAX, UNITS_MAX } from './api.js';

const GH = 'https://api.github.com', DESC = 'Wave music app sync (private)', FILE = 'wave-sync.json';
const PREF_KEYS = ['langs', 'weights', 'artists', 'lastpl', 'plsort', 'vchoff', 'vchadd', 'theme', 'autoplay', 'dynamic'];
const LS_KEYS = ['tvfav', 'mvrem', 'alist', 'aprog'];   // TV favourites, movie reminders (kept by tv.js in localStorage)
let cfg = LS.get('gsync', null);       // { token, id, login, at: last synced snapshot time }
let timer = 0, busy = false, pending = false;

const req = async (path, opt = {}) => {
  const r = await fetch(GH + path, { ...opt, headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${cfg.token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(opt.body && { 'Content-Type': 'application/json' }) } });
  if (r.status === 401) throw new Error('TOKEN');
  if (!r.ok) throw new Error('GH' + r.status);
  return r.status === 204 ? null : r.json();
};
const save = () => LS.set('gsync', cfg);

function snapshot() {
  const prefs = {}; for (const k of PREF_KEYS) if (S.prefs[k] !== undefined) prefs[k] = S.prefs[k];
  const ls = {}; for (const k of LS_KEYS) ls[k] = LS.get(k, null);
  return { app: 'wave', v: 1, updatedAt: S.updatedAt, likes: S.likes, playlists: S.playlists, plmeta: S.plmeta, later: S.later,
    history: S.history.slice(0, 150), recent: S.recent.slice(0, 30), prefs, ls };
}
const byId = (a = [], b = []) => { const seen = new Set(), out = []; for (const t of [...a, ...b]) if (t && !seen.has(t.id)) { seen.add(t.id); out.push(t); } return out; };
/** Both devices changed since the last sync: keep everything from both (newer side first). */
function merge(mine, theirs) {
  const [a, b] = (theirs.updatedAt || 0) > (mine.updatedAt || 0) ? [theirs, mine] : [mine, theirs];
  const playlists = { ...b.playlists };
  for (const [n, l] of Object.entries(a.playlists || {})) playlists[n] = byId(l, b.playlists?.[n]);
  return { ...a, updatedAt: Math.max(a.updatedAt || 0, b.updatedAt || 0, Date.now()), likes: byId(a.likes, b.likes), later: byId(a.later, b.later),
    history: byId(a.history, b.history).slice(0, 150), recent: [...new Set([...(a.recent || []), ...(b.recent || [])])].slice(0, 30),
    playlists, plmeta: { ...b.plmeta, ...a.plmeta }, prefs: { ...b.prefs, ...a.prefs }, ls: { ...b.ls, ...a.ls } };
}
function apply(d) {
  S.likes = d.likes || []; S.playlists = d.playlists || {}; S.plmeta = d.plmeta || {}; S.later = d.later || [];
  if (d.history) S.history = byId(d.history, S.history).slice(0, 200);
  if (d.recent) S.recent = d.recent;
  Object.assign(S.prefs, d.prefs || {});
  for (const [k, v] of Object.entries(d.ls || {})) if (v != null) LS.set(k, v);
  S.updatedAt = d.updatedAt || Date.now(); LS.set('updatedAt', S.updatedAt);
  persist(true); S.hooks.side(); S.hooks.refresh();
}
async function readRemote() {
  if (!cfg.id) {   // find the sync gist on this account (made by another device), or make one
    const list = await req('/gists?per_page=100');
    const g = list.find(x => x.description === DESC && x.files?.[FILE]);
    if (g) { cfg.id = g.id; save(); }
    else { const n = await req('/gists', { method: 'POST', body: JSON.stringify({ description: DESC, public: false, files: { [FILE]: { content: JSON.stringify(snapshot()) } } }) }); cfg.id = n.id; cfg.at = S.updatedAt; save(); return null; }
  }
  const g = await req('/gists/' + cfg.id);
  const f = g.files?.[FILE]; if (!f) return null;
  const txt = f.truncated ? await (await fetch(f.raw_url)).text() : f.content;
  try { return JSON.parse(txt); } catch { return null; }
}
async function write(d) { await req('/gists/' + cfg.id, { method: 'PATCH', body: JSON.stringify({ files: { [FILE]: { content: JSON.stringify(d) } } }) }); cfg.at = d.updatedAt; save(); }

/** Pull, merge if needed, push. Safe to call any time. */
export async function syncNow(loud) {
  if (!cfg?.token) return;
  if (busy) { pending = true; return; }
  busy = true; paint('busy');
  try {
    const remote = await readRemote(), mine = snapshot();
    if (!remote) { if (cfg.at !== mine.updatedAt) await write(mine); }
    else {
      const remoteNew = (remote.updatedAt || 0) > (cfg.at || 0), mineNew = (mine.updatedAt || 0) > (cfg.at || 0);
      if (remoteNew && mineNew) { const m = merge(mine, remote); apply(m); await write(m); if (loud !== false) toast('Synced: changes from your other device merged'); }
      else if (remoteNew) { apply(remote); cfg.at = remote.updatedAt; save(); if (loud) toast('Synced from your other device'); }
      else if (mineNew) await write(mine);
      else if (loud) toast('Everything is in sync');
    }
    cfg.last = Date.now(); save(); paint('ok');
  } catch (e) {
    paint('err');
    if (e.message === 'TOKEN') { toast('Sync stopped: the GitHub token was rejected. Set it up again.', { label: 'Fix', fn: setup }); }
    else if (loud) toast(navigator.onLine ? 'Sync failed, will retry' : 'Offline: will sync when you are back online');
  } finally {
    busy = false; if (pending) { pending = false; setTimeout(() => syncNow(false), 500); }
  }
}
function paint(st) {
  const b = $('#syncbtn'); if (!b) return;
  b.hidden = false; b.classList.toggle('on', !!cfg?.token); b.classList.toggle('busy', st === 'busy'); b.classList.toggle('err', st === 'err');
  b.title = !cfg?.token ? 'Sync your library across devices' : st === 'err' ? 'Sync problem: tap to retry' : `Synced${cfg.login ? ' with GitHub · ' + cfg.login : ''}${cfg.last ? ' · ' + new Date(cfg.last).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}`;
}


/** The YouTube keys: which one is in use, how much each has used today, and a manual "use this first". */
function keysHtml() {
  const rows = keyStats();
  return `<div class="keyp"><h4>YouTube API keys</h4>
    <p class="muted small">Wave switches to the next key by itself when one reaches its limit. A key that is already full shows as full; the bars count what this device has used. Limits reset at ${esc(resetTime())}.</p>
    ${rows.map(r => `<div class="kr ${r.current ? 'cur' : ''} ${r.aFull ? 'full' : ''}">
      <div class="kh"><b>Key ${r.i + 1}</b><span class="kt">${esc(r.tail)}</span><span class="ks ${r.aFull ? 'bad' : r.sFull ? 'warn' : r.current ? 'good' : ''}">${esc(r.state)}</span><button class="linkb" data-pin="${r.i}">${r.pinned ? 'Using first ✓' : 'Use first'}</button></div>
      <div class="kb"><span>Searches ${r.s}/${SEARCH_MAX}</span><i><u style="width:${r.s / SEARCH_MAX * 100}%"></u></i></div>
      <div class="kb"><span>Total ${r.u.toLocaleString()}/${UNITS_MAX.toLocaleString()}</span><i><u class="tot" style="width:${r.u / UNITS_MAX * 100}%"></u></i></div></div>`).join('')}
    <button class="linkb" data-kcheck>Check keys now</button> · <button class="linkb" data-kreset>Clear "used up" marks</button></div>`;
}
function bindKeys(b) {
  const refresh = () => { const k = $('.keyp', b); if (k) k.outerHTML = keysHtml(); };
  b.addEventListener('click', async e => {
    const p = e.target.closest('[data-pin]'); if (p) { pinKey(+p.dataset.pin); refresh(); return; }
    if (e.target.closest('[data-kreset]')) { resetKeys(); refresh(); return; }
    if (e.target.closest('[data-kcheck]')) { const k = e.target.closest('[data-kcheck]'); k.textContent = 'Checking…'; await checkKeys(true); refresh(); }
  });
  checkKeys().then(l => { if (l) refresh(); });   // learn each key's real state (a key that is already used up answers at once)
}

/** Set up / manage sync. */
export function setup() {
  if (cfg?.token) {
    modal(`<h3>Sync is on</h3><p class="muted">Your library syncs through a private gist on GitHub${cfg.login ? ` (<b>${esc(cfg.login)}</b>)` : ''}. Use the same token on your other devices.</p>
      <p class="muted">${cfg.last ? 'Last synced ' + new Date(cfg.last).toLocaleString() : 'Not synced yet'}</p>
      <div class="btns"><button class="btn sec danger" data-off>Turn off here</button><button class="btn sec" data-x>Close</button><button class="btn" data-now>${ic('refresh')}Sync now</button></div>${keysHtml()}`, b => {
      bindKeys(b);
      $('[data-x]', b).onclick = closeModal;
      $('[data-now]', b).onclick = () => { closeModal(); syncNow(true); };
      $('[data-off]', b).onclick = () => { closeModal(); confirmBox('Turn off sync here?', 'Your library stays on this device and in the gist. The token is removed from this device.', () => { cfg = null; LS.set('gsync', null); paint(); toast('Sync off on this device'); }, 'Turn off'); };
    });
    return;
  }
  modal(`<h3>Sync across your devices</h3>
    <p class="muted">Free, through a <b>private gist</b> on your GitHub account. Do this once on each device (phone and laptop):</p>
    <ol class="sync-steps"><li>Open <a href="https://github.com/settings/tokens/new?scopes=gist&description=Wave%20sync" target="_blank" rel="noopener">github.com → new token</a> (opens with only <b>gist</b> ticked).</li>
    <li>Pick an expiry, tap <b>Generate token</b> and copy it.</li><li>Paste it here. The same token works on all your devices.</li></ol>
    <input id="gstok" type="password" placeholder="ghp_… or github_pat_…" autocomplete="off" spellcheck="false">
    <p class="muted small">The token stays on this device and is only sent to GitHub. It can read and write your gists, nothing else.</p>
    <div class="btns"><button class="btn sec" data-x>Cancel</button><button class="btn" data-ok>Turn on sync</button></div>${keysHtml()}`, b => {
    bindKeys(b);
    $('[data-x]', b).onclick = closeModal;
    $('[data-ok]', b).onclick = async () => {
      const token = $('#gstok', b).value.trim(); if (!/^(gh[pousr]_|github_pat_)\w{20,}/.test(token)) return toast('That doesn’t look like a GitHub token');
      cfg = { token, id: '', at: 0 };
      try {
        const u = await req('/user'); cfg.login = u.login || ''; save(); closeModal(); toast('Sync on · ' + cfg.login); await syncNow(false); toast('Library synced');
      } catch (e) { cfg = null; toast(e.message === 'TOKEN' ? 'GitHub rejected that token' : 'Couldn’t reach GitHub, try again'); }
    };
  });
}

const Sync = {
  init() {
    paint(cfg?.token ? 'ok' : '');
    S.hooks.push = () => { if (!cfg?.token) return; clearTimeout(timer); timer = setTimeout(() => { timer = 0; syncNow(false); }, 4000); };
    if (cfg?.token) syncNow(false);
    document.addEventListener('visibilitychange', () => { if (document.hidden) { if (timer) { clearTimeout(timer); timer = 0; syncNow(false); } } else if (Date.now() - (cfg?.last || 0) > 60e3) syncNow(false); });
    addEventListener('online', () => syncNow(false));
  },
  click() { setup(); },
};
export default Sync;
