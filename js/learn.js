/* The Videos side shows only learning channels: science, AI & coding, maths, engineering, space.
   New uploads come from each channel's own upload list (1 quota unit a channel, cached), never from
   YouTube's trending chart, so nothing random shows up. You can add or remove channels. */
import { $, esc, ic } from './util.js';
import { S, persist } from './state.js';
import { modal, closeModal, toast } from './ui.js';
import { channelByHandle, channelLatest, videoDetails, errMsg } from './api.js';

export const TOPICS = [['', 'For you'], ['ai', 'AI & coding'], ['sci', 'Science'], ['math', 'Maths'], ['eng', 'Engineering'], ['space', 'Space']];
export const CHANNELS = [
  ['@NeuralNine', 'ai'], ['@vizuara', 'ai'], ['@TwoMinutePapers', 'ai'], ['@Fireship', 'ai'], ['@Computerphile', 'ai'], ['@statquest', 'ai'],
  ['@sentdex', 'ai'], ['@AndrejKarpathy', 'ai'], ['@ByteByteGo', 'ai'], ['@freecodecamp', 'ai'],
  ['@veritasium', 'sci'], ['@kurzgesagt', 'sci'], ['@Vsauce', 'sci'], ['@SciShow', 'sci'], ['@minutephysics', 'sci'], ['@TheActionLab', 'sci'], ['@TEDEd', 'sci'], ['@crashcourse', 'sci'],
  ['@3blue1brown', 'math'], ['@numberphile', 'math'], ['@standupmaths', 'math'],
  ['@smartereveryday', 'eng'], ['@MarkRober', 'eng'], ['@RealEngineering', 'eng'], ['@PracticalEngineeringChannel', 'eng'], ['@StuffMadeHere', 'eng'],
  ['@NASA', 'space'], ['@scottmanley', 'space'],
];
const norm = h => '@' + String(h).trim().replace(/^.*youtube\.com\//i, '').replace(/^@/, '').replace(/[/?#].*$/, '');
/** Your channel list: the built-in ones you kept + the ones you added ({ h, t: topic }). */
export function myChannels() {
  const off = new Set((S.prefs.vchoff || []).map(x => x.toLowerCase()));
  const base = CHANNELS.filter(([h]) => !off.has(h.toLowerCase())).map(([h, t]) => ({ h, t }));
  const added = (S.prefs.vchadd || []).filter(a => !base.some(b => b.h.toLowerCase() === a.h.toLowerCase()));
  return [...base, ...added];
}
async function pool(items, n, fn) {   // run fn over items, n at a time
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]); } catch (e) { out[k] = e; } } }));
  return out;
}
/** Resolved channels ({ h, t, id, title, art }) for a topic ('' = all). */
export async function channels(topic = '') {
  const list = myChannels().filter(c => !topic || c.t === topic);
  const got = await pool(list, 6, async c => { const r = await channelByHandle(c.h); return r ? { ...c, ...r } : null; });
  const q = got.find(x => x instanceof Error && /QUOTA|BADKEY|NOKEY|OFFLINE/.test(x.message)); if (q && !got.some(x => x && !(x instanceof Error))) throw q;
  return got.filter(x => x && !(x instanceof Error));
}
/** Newest long videos (no Shorts) from the channels of a topic, or one channel; newest first, max 3 in a row per channel. */
export async function feed(topic = '', only = '') {
  let chs = await channels(topic); if (only) chs = chs.filter(c => c.id === only);
  const ups = await pool(chs, 6, c => channelLatest(c.id, only ? 30 : 8));
  const q = ups.find(x => x instanceof Error && /QUOTA|BADKEY|NOKEY|OFFLINE/.test(x.message)); if (q && !ups.some(x => Array.isArray(x))) throw q;
  const items = ups.filter(Array.isArray).flat();
  const d = await videoDetails(items.map(x => x.id));
  const vids = items.filter(x => d[x.id]?.ok && d[x.id].dur >= 61).map(x => ({ id: x.id, title: x.title, artist: x.ch, art: `https://i.ytimg.com/vi/${x.id}/mqdefault.jpg`, dur: d[x.id].dur, v: 1, views: d[x.id].views, at: x.at }))
    .sort((a, b) => (b.at > a.at ? 1 : -1));
  if (only) return vids;
  const per = {}, first = [], later = [];   // keep one busy channel from filling the page
  for (const v of vids) ((per[v.artist] = (per[v.artist] || 0) + 1) <= 3 ? first : later).push(v);
  return [...first, ...later];
}

/** Manage channels: remove any, add one by @handle or channel link. */
export function manageChannels(after) {
  const draw = b => {
    const mine = myChannels();
    $('#mcl', b).innerHTML = TOPICS.slice(1).map(([t, n]) => {
      const l = mine.filter(c => c.t === t); if (!l.length) return '';
      return `<h4>${esc(n)}</h4>${l.map(c => `<div class="mcr"><span>${esc(c.h)}</span><button class="ib" data-rm="${esc(c.h)}" title="Remove">${ic('close')}</button></div>`).join('')}`;
    }).join('') + ((S.prefs.vchoff || []).length ? `<button class="btn sm sec" data-reset style="margin-top:10px">Bring back the removed ones (${S.prefs.vchoff.length})</button>` : '');
  };
  modal(`<h3>Your learning channels</h3><p class="muted">Videos shows new uploads from these channels only.</p>
    <form class="mca" id="mca"><input id="mch" placeholder="@channel or youtube.com/@channel link" autocomplete="off"><select id="mct">${TOPICS.slice(1).map(([t, n]) => `<option value="${t}">${esc(n)}</option>`).join('')}</select><button class="btn sm" type="submit">${ic('plus')}Add</button></form>
    <div class="mcl" id="mcl"></div><div class="btns"><button class="btn" data-x>Done</button></div>`, b => {
    draw(b);
    $('#mca', b).onsubmit = async e => {
      e.preventDefault(); const v = $('#mch', b).value.trim(); if (!v) return;
      const h = norm(v);
      try {
        const c = await channelByHandle(h); if (!c) return toast(`No channel called ${h}`);
        S.prefs.vchoff = (S.prefs.vchoff || []).filter(x => x.toLowerCase() !== h.toLowerCase());
        if (!myChannels().some(x => x.h.toLowerCase() === h.toLowerCase())) S.prefs.vchadd = [...(S.prefs.vchadd || []), { h, t: $('#mct', b).value }];
        persist(); $('#mch', b).value = ''; draw(b); toast(`Added ${c.title}`);
      } catch (err) { toast(errMsg(err)); }
    };
    $('#mcl', b).onclick = e => {
      if (e.target.closest('[data-reset]')) { S.prefs.vchoff = []; persist(); draw(b); return; }
      const r = e.target.closest('[data-rm]'); if (!r) return; const h = r.dataset.rm;
      if (CHANNELS.some(([x]) => x.toLowerCase() === h.toLowerCase())) S.prefs.vchoff = [...(S.prefs.vchoff || []), h];
      S.prefs.vchadd = (S.prefs.vchadd || []).filter(x => x.h.toLowerCase() !== h.toLowerCase());
      persist(); draw(b);
    };
    $('[data-x]', b).onclick = () => { closeModal(); after?.(); };
  });
}
