const CACHE = 'wave-v39', IMG = 'wave-img-v1', IMG_MAX = 400, TVL = 'wave-tv-v1';
const SHELL = ['./', './index.html', './style.css', './config.js', './manifest.json', './icon.svg',
  './js/main.js', './js/util.js', './js/state.js', './js/api.js', './js/ui.js', './js/fx.js', './js/render.js', './js/player.js', './js/library.js', './js/views.js', './js/sync.js', './js/lang.js', './js/tv.js', './js/learn.js', './js/mixes.js', './js/gestures.js', './js/anime.js',
  './vendor/motion.js', './vendor/sortable.min.js', './vendor/color-thief.js', './vendor/hls.min.js'];

self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE && x !== IMG && x !== TVL).map(x => caches.delete(x)))));
  self.clients.claim();
});

async function trimImages() {
  const c = await caches.open(IMG), keys = await c.keys();
  for (let i = 0; i < keys.length - IMG_MAX; i++) await c.delete(keys[i]);
}

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Thumbnails: cache-first (they never change), so lists load instantly and work offline.
  if (u.hostname === 'i.ytimg.com' || u.hostname === 's4.anilist.co') {
    e.respondWith(caches.open(IMG).then(async c => {
      const hit = await c.match(e.request); if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok || r.type === 'opaque') { c.put(e.request, r.clone()); trimImages(); }
      return r;
    }).catch(() => fetch(e.request)));
    return;
  }
  // Live TV channel list: show the saved copy at once and refresh it in the background (works offline too).
  if (u.hostname === 'iptv-org.github.io') {
    e.respondWith(caches.open(TVL).then(async c => {
      const hit = await c.match(e.request);
      const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
      if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
      return net;
    }));
    return;
  }
  if (u.origin !== location.origin) return;
  // App files: network-first so updates show up right away, cache as offline fallback.
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
