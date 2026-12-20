# my_wave_music

**Wave** is a personal music and video app (PWA) built on YouTube's official IFrame player and the YouTube Data API v3.

- Separate **Songs** (audio-first) and **Videos** sections
- Search with suggestions and history, playlists, likes, watch later, queue with drag-to-reorder
- Synced lyrics, sleep timer, playback speed, ±10 s skip, keyboard shortcuts (press `?`)
- Home feed that scrolls endlessly, with a language mix (default 70% English / 30% Tamil) and SafeSearch on
- Installable on phone and desktop, works offline for the app shell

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

## Libraries (MIT)

[Motion](https://motion.dev), [SortableJS](https://sortablejs.github.io/Sortable/), [Color Thief](https://lokeshdhakar.com/projects/color-thief/)
