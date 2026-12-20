# my_wave_music

**Wave** is a personal music and video app (PWA) built on YouTube's official IFrame player and the YouTube Data API v3.

- Separate **Songs** (audio-first) and **Videos** sections
- Search with suggestions and history, playlists, likes, watch later, queue with drag-to-reorder
- Synced lyrics, sleep timer, playback speed, ±10 s skip, keyboard shortcuts (press `?`)
- Home feed that scrolls endlessly, with a language mix (default 70% English / 30% Tamil) and SafeSearch on
- Installable on phone and desktop, works offline for the app shell
- **Live TV**: about 2,000 free English channels from around the world (news, entertainment, movies, shows, kids, sports, business & investing, music, documentaries…) from the public [iptv-org](https://github.com/iptv-org/iptv) list. It doesn't use the YouTube API, so it works even when the YouTube quota is used up. Includes favourites, country filter, a mini player, picture-in-picture, auto-skip of offline channels, and ↑/↓ to change channel
- YouTube quota saver: results kept for days, background suggestions capped so your own searches always have quota, two API keys with automatic switching

## Run locally

```sh
python3 -m http.server 8080
# open http://localhost:8080
```

## Deploy

It is a static site with no build step. GitHub Pages works: Settings → Pages → Deploy from branch → `main` / root.

## API key

`config.js` holds the YouTube Data API key. It ships to the browser, so anyone can read it. In Google Cloud Console → Credentials, restrict it:

- **API restrictions:** YouTube Data API v3 only
- **Application restrictions:** HTTP referrers, e.g. `https://lokesh-a-dev.github.io/*` and `http://localhost:8080/*`

## Open-source libraries

[Motion](https://motion.dev), [SortableJS](https://sortablejs.github.io/Sortable/), [Color Thief](https://lokeshdhakar.com/projects/color-thief/) (MIT) · [hls.js](https://github.com/video-dev/hls.js) (Apache-2.0)
