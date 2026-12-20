# PLAYORA 4.0 — Feature Completion Checklist

Legend: `[x]` done and tested in this workspace · `[~]` partial or tested only in part · `[ ]` not built here / needs native or external service.

## 1. Intelligent media organisation — PLAYORA Organiser (`/organiser`)
- [x] Duplicate detection by metadata (artist, title, length)
- [x] Duplicate detection by file fingerprint (size + SHA-256 of first and last 128 KB)
- [x] Automatic music categorisation (genre guess)
- [x] Automatic video categorisation (series, movie, 4k, 1080p, watched, subtitled)
- [x] Movie and TV-series recognition (reuses `videoOrg`)
- [x] Metadata correction (single and batch: artist, album, genre, year, language)
- [x] Custom media tags (add and remove)
- [x] Smart collections (rule builder, live results, play, copy to playlist)
- [x] Missing artwork detection (tracks and videos)
- [x] Batch artwork editing (resize to 256 px, apply to selection / all missing)
- [x] Media activity tracking (plays, skips, 7-day chart, top lists, storage)

## 2. Playback scheduling (`/schedules`, `src/components/Scheduler.tsx`)
- [x] Scheduled playlists, saved queues and favourite tracks
- [x] Recurring schedules (days of week + time)
- [x] Morning and evening modes
- [x] Automatic playback stop (sleep timer)
- [x] Audiobook reminders (banner, optional system notification)
- [x] Personal playback routines (multiple saved schedules)
- [~] Runs while PLAYORA is open (10 s check). Closed-app alarms need Android native.

## 3. Multi-window playback
- [x] Resizable floating video player (drag, resize, remembered size)
- [x] Picture-in-picture (browser API where supported)
- [x] Compact mini-player (PLAYORA Mini)
- [x] Always-on-top mini window (Document Picture-in-Picture, Chrome/Edge on computers)
- [x] Persistent background audio across pages
- [ ] Split-screen support (operating system feature; needs native)

## 4. Media editing
- [x] Batch metadata editing
- [x] Batch artwork editing
- [x] Audio trimming (Audio Studio)
- [x] Video trimming (Video Studio, MediaRecorder)
- [x] Audio merging (Audio Studio) and multitrack mixing (PLAYORA Studio)
- [x] Soundboard and synthesised sound effects
- [x] Noise reduction (noise gate)
- [x] Audio export (WAV)
- [x] Recording and mixing projects saved in the app
- [ ] Video compilation
- [ ] Contact sheet generation
- [~] Waveform editing: waveform analysis, trim and silence detection exist; drag-to-cut is not built
- [~] Project audio takes are session-only (not stored in the project)

## 5. Media intelligence — PLAYORA Intelligence (`/intelligence`)
- [x] Smart recommendations with reasons
- [x] Frequently skipped track detection
- [x] Forgotten favourite recommendations
- [x] Similar local music suggestions
- [x] Personal entertainment report
- [x] Smart playlist creation
- [x] Duplicate and storage recommendations

## 6. Media transfer — PLAYORA Share (`/share`)
- [x] QR image generation for pairing codes (built-in encoder, verified with an independent decoder)
- [x] Text pairing codes (gzip + Base64), copy and paste
- [x] File transfer (chunked, flow control)
- [x] Folder transfer (relative paths kept)
- [x] Playlist transfer and import
- [x] Pause and resume
- [x] Transfer integrity verification (SHA-256 per file)
- [x] Transfer history
- [~] Local Wi-Fi / phone-to-phone transfer: protocol tested with a simulated data channel; real two-device WebRTC not tested here
- [ ] Camera QR scanning inside PLAYORA

## 7. Listening environments — PLAYORA Modes (`/modes`)
- [x] Night mode
- [x] Cinema mode
- [x] Studio mode
- [x] Party mode
- [x] Focus mode
- [x] Workout mode
- [x] Relax mode
- [x] Audiophile mode
- [x] Driving mode
- [x] Study mode
- [x] Independent saved settings per mode (apply, save current, reset)

## 8. Music discovery (`/music-discovery`)
- [x] Decade browsing
- [x] Genre browsing
- [x] Language browsing
- [x] Similar artist discovery
- [x] Related album discovery
- [x] Release-year playlists
- [~] Authorised online music discovery (Apple iTunes Search catalogue, 30 s previews, needs internet)

## 9. Video enhancements
- [x] Cinema controls (cinema mode, brightness, contrast, saturation, hue)
- [x] Video chapters (from bookmarks)
- [x] Scene bookmarks
- [x] Colour adjustment
- [x] Frame capture (PNG)
- [x] Subtitle preferences (size, position, background)
- [x] Audio synchronisation profiles (shift subtitle timing; browser clock limit noted)
- [x] Video viewing statistics
- [ ] Separate audio-track delay (needs native player)

## 10. Music production — PLAYORA Studio (`/studio`)
- [x] Multitrack recording (microphone takes)
- [x] Audio mixing (gain, mute, mix down)
- [x] Soundboard (8 pads)
- [x] Audio samples (rendered pads added to the mixer)
- [x] Sound effects
- [x] Recording projects
- [x] Noise reduction (noise gate)
- [x] Audio export (WAV) and add mix to library

## 11. Social collaboration (`/share`, `/discovery`)
- [x] Shared playlists (visibility private/shared)
- [~] Collaborative queues: share file with "can edit" permission can go back and forth; live editing needs a backend
- [x] Playlist suggestions (add, accept, reject)
- [x] Private media collections
- [x] Media sharing permissions (view / suggest / edit)
- [x] Shared playlist management

## 12. Advanced personalisation (`/personalise`, `/`)
- [x] Rearrangeable home screen (Home → Customise dashboard)
- [x] Custom navigation (bottom bar items and order, up to 5)
- [x] Adjustable playback controls (player bar buttons)
- [x] Accessibility settings (existing page, linked)
- [x] Custom gestures (swipe seek, double-tap play, long-press favourite)
- [x] Multiple user profiles (separate saved data; switching saves first)
- [x] Custom themes and layouts (theme, accent, custom accent colour, player background, layouts)

## 13. Exclusive PLAYORA modules (`/exclusive`, `/more`)
- [x] PLAYORA Organiser
- [x] PLAYORA Share
- [x] PLAYORA Studio
- [x] PLAYORA Modes
- [x] PLAYORA Intelligence

## Strict development rules
- [x] Existing working functionality preserved
- [x] Modules integrated into the existing application
- [x] Duplicate functionality avoided (series engine, trim/merge reused)
- [x] Local device media and direct in-app playback first
- [x] Platform permissions respected (microphone only on Record, notifications only on button)
- [x] Basic offline playback free and unchanged
- [x] Low-end phone care (on-demand modules, low-memory mode respected, no background timers except the 10 s scheduler clock)
- [x] Advanced modules optional
- [x] Real implementations (no decorative mockups)
- [x] Development report: `DEVELOPMENT_REPORT.md`
- [x] Existing user data not overwritten or deleted (store version 2 merge; preview data snapshotted and restored)
- [x] Source code organised and committed to GitHub

## Test results in this workspace
- Build: `npm run build` passes.
- Logic tests: 39/39 pass (including QR decode of pairing codes and QR matrix equality with a reference library).
- Browser: 33 routes load without page errors; store, UI, audio, profile, floating-player and transfer-protocol checks pass.
- Not tested: real two-phone WebRTC, real media playback, microphone recording, online catalogue, Android/iOS builds.

## Video scanning fix, player redesign and official icon (latest)
- Android: `scanMediaStore(kind)` scans every storage volume, the Video table and a MediaStore.Files fallback (MIME `video/%` plus MP4, MKV, AVI, MOV, 3GP, WebM and other extensions). Returns items plus diagnostics (permissions, volumes, row counts, errors).
- Android: permission flow handles API 24–32 (`READ_EXTERNAL_STORAGE`), API 33 (`READ_MEDIA_VIDEO` / `READ_MEDIA_AUDIO`) and API 34+ partial access (`READ_MEDIA_VISUAL_USER_SELECTED`), with a latch queue so two permission calls do not conflict. `openAppSettings()` opens the system permission page.
- Android: loopback HTTP media server streams `content://` URIs with HTTP Range support, so the WebView can play and seek videos and generate thumbnails.
- Android: `getMediaThumbnail(uri)` returns real video thumbnails via `loadThumbnail` / `MediaStore.Video.Thumbnails`.
- Web: native scan saves all videos immediately (no blocking probe), builds thumbnails/durations in the background, shows scan progress and counts, reports 0 videos as a warning with diagnostics, and Rescan always runs a fresh scan.
- Web: Videos page and Home "Continue watching" show thumbnail, name, duration, watched progress and resume position.
- Video player: title + all 16 features at the TOP as compact circular icons with labels (horizontally scrollable) plus extra Prev/Next/Screen Lock. Bottom has full-width timeline, current/total time, ±10s, play/pause and fullscreen.
- Video player: controls stay 3 seconds after the last interaction and hide; single tap shows/hides only; double-tap centre play/pause; double-tap left/right ±10s with "+10s"/"-10s" feedback; hold for 2x speed and restore on release; timeline drag shows start, changing and destination time, seeks on release; auto-resume from the last position.
- Launcher icon: official PLAYORA neon purple/magenta P-with-play icon generated for mdpi…xxxhdpi legacy, round and adaptive foreground; black adaptive background; web favicons and apple-touch icon updated.
- Verified in the browser (desktop build preview): videos list, thumbnails, Continue Watching, toolbar, auto-hide, taps, double taps, feedback, hold speed, timeline drag, speed panel, resume. Not verified on a real Android device (no device or Android SDK here).
