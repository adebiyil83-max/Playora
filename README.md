# PLAYORA

Music. Videos. Your World.

A premium, responsive web media player (the web target of the PLAYORA multiplatform app).

## Features

- Home dashboard with recently played, continue watching, favourites, playlists
- Music library: add audio files, play/pause, prev/next, shuffle, repeat, queue, favourites, search & sort
- Full player: progress, volume, speed, sleep timer
- Video library with thumbnails and resume position
- Advanced video player: speed, subtitles (.srt), fullscreen, PiP, screen lock, swipe-to-seek, brightness
- Playlists creation/editing
- Settings: themes (dark/light), accent colors, audio/video prefs, app lock, storage
- Offline-first (all data in browser localStorage, no server required)
- Responsive for mobile & desktop

## Run

```bash
bun install
bun run dev
```

Open http://localhost:3000

## Build

```bash
bun run build
bun run preview
```

## Notes

- Native Android/iOS builds require Flutter SDK (not included here); this repository ships the web target.
- Media files are loaded via the browser File API and object URLs; nothing is uploaded.
