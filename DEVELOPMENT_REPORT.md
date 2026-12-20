# PLAYORA — Development Report

Date: 19 December 2026
Version: 4.0.0 ("Ultimate Feature Expansion 4.0")
Build: `npm run build` passes (TypeScript + Vite). The dev server starts on port 3000.
The checkbox list is in [FEATURE_CHECKLIST.md](FEATURE_CHECKLIST.md).
The Expansion 3.0 report (sections A–K) is kept at the end of this file.

## What was tested for Expansion 4.0

- **Build:** `npm run build` passes with no TypeScript errors.
- **Node logic tests: 39 checks, all pass.** Duplicate groups, genre guess, auto tags, smart rules, SHA-256 and file fingerprints, recommendations, skip detection, forgotten favourites, similar tracks, entertainment report, schedule due checks and targets, morning/evening presets, pairing code gzip round-trip, and QR encoding. The QR codes were decoded with an independent decoder (`jsQR`) at short, pairing-code and 1500-character sizes. The QR matrix was also compared cell by cell with a reference QR library for a byte-mode input: zero differences.
- **Browser tests (Chrome, Playwright):**
  - 33 routes opened: no page errors.
  - Store and UI checks: smart collections, auto categorisation, listening mode apply/save/reset, schedule run (queue, stop timer, morning EQ, last-run date), audiobook reminder banner, custom bottom bar, custom player bar buttons, Modes "Apply" button, Organiser tabs, and page content on all eight new pages.
  - Studio audio: sound-effect rendering, mix down with offset and gain, noise gate, WAV export header.
  - User profiles: create, switch, data isolation, switch back, delete.
  - Floating video overlay: open and close.
  - Transfer protocol over an in-memory data-channel pair: a text file, a 200 KB chunked file and a playlist share file arrived with SHA-256 checks passed. Pause and resume worked. A flipped byte was rejected with "Integrity check failed" and was not delivered.
- **Not tested here (stated honestly):**
  - A real phone-to-phone WebRTC connection. The cloud browser cannot complete ICE on its mDNS candidates, so the connection stayed at "new". The pairing codes (595/591 characters) fit in a QR code (limit 2953 bytes), and the data-channel protocol was tested with a simulated channel. Test on two real devices on the same Wi-Fi before you rely on it.
  - Playing real audio/video files, microphone recording, real Downloads and real Web Share.
  - The online catalogue search (needs internet and that network must allow the request).
  - The Android and iOS builds. Native code is not compiled here.
- The preview browser data was snapshotted before tests and restored after tests. No user data was lost.

## Expansion 4.0 — Feature status

### 1. Intelligent media organisation — PLAYORA Organiser (`/organiser`)
- Duplicate detection with metadata (same artist, title, length) and file fingerprints (size + SHA-256 of the first and last 128 KB). **Done.**
- Automatic music and video categorisation (genre guess, auto tags such as live, remix, acoustic, 4k, series, movie, subtitled). **Done.**
- Movie and TV-series recognition: reuses the existing episode engine (S01E02, 1x02, "Season 1 Episode 2"). **Done.**
- Metadata correction and custom media tags: batch edit artist, album, genre, year, language and tags. **Done.**
- Smart collections: rules on genre, artist, folder, tag, format, year, length, unplayed, favourite, missing artwork. Results update live; copy to playlist; play. **Done.**
- Missing artwork detection for tracks and videos; batch artwork (256 px) to selection or to all missing items. **Done.**
- Media activity tracking: plays, skips, 7-day chart, most played, most skipped, storage report. **Done.**

### 2. Playback scheduling (`/schedules`)
- Scheduled playlists, saved queues, favourite tracks and audiobook reminders. Recurring days, time, morning/evening modes, shuffle, automatic stop through the sleep timer, reminder banner and optional system notifications. **Partial:** runs while PLAYORA is open (checked every 10 seconds). Alarms while the app is closed need the Android build.

### 3. Multi-window playback
- Resizable floating video player: drag, resize, stays over other PLAYORA pages, remembers size and position. **Done.**
- Picture-in-picture (browser API where present). **Done.**
- Compact mini-player (PLAYORA Mini, already present) and always-on-top mini window (Document Picture-in-Picture, Chrome/Edge on computers). **Done.**
- Persistent background audio: the audio element keeps playing across pages. **Done (browser limits on phones).**
- Split-screen support: operating-system feature. **Requires native.**

### 4. Media editing
- Batch metadata editing, batch artwork editing. **Done.**
- Audio and video trimming: Audio Studio (WAV) and Video Studio (WebM via MediaRecorder). **Done (formats limited by the browser).**
- Audio merging and mixing, multitrack recording, soundboard, synthesised sound effects, noise reduction (noise gate), WAV export, recording projects. **Done** in PLAYORA Studio (`/studio`).
- Waveform editing: waveform analysis, trim and silence detection exist; drag-to-cut on a waveform is **not built**.
- Video compilation and contact sheet generation: **not built.** Video Studio has trim, colour, frame capture and screenshot list; PLAYORA Studio mixes audio.

### 5. Media intelligence — PLAYORA Intelligence (`/intelligence`)
- Smart recommendations with reasons, frequently skipped detection (Skip button in the full player), forgotten favourites, similar local music, personal entertainment report, smart playlist creation, duplicate and storage recommendations. **Done.** All on device.

### 6. Media transfer — PLAYORA Share (`/share`)
- WebRTC data channel between two browsers. Pairing by text code or QR image (QR generated on the device). Files, folders (relative paths kept) and playlists. Pause, resume, cancel. SHA-256 check on every file. Transfer history. **Partial:** tested with a simulated channel and local pairing-code/QR checks, not between two real phones. Both devices need to reach each other on the local network.
- Scanning a QR with the camera inside PLAYORA: **not built.** The phone camera app or a chat app can open the code text.
- Playlist transfer and playlist sharing files: **Done.**
- Phone-to-phone media sharing: **Partial** (same as above).

### 7. Listening environments — PLAYORA Modes (`/modes`)
- Night, Cinema, Studio, Party, Focus, Workout, Relax, Audiophile, Driving and Study. Each keeps its own saved settings (EQ, bass, volume, speed, visualiser, background, mono, headphone profile, sleep timer). Apply, Save current, Reset. Driving mode opens the driving screen. **Done.**

### 8. Music discovery (`/music-discovery`)
- Decade, genre and language browsing, similar artists, related albums, release-year playlists. **Done.**
- Authorised online music discovery: public Apple iTunes Search catalogue with free 30-second previews. **Partial:** needs internet; some networks block the request; nothing is downloaded.

### 9. Video enhancements (video player and Intelligence)
- Cinema controls (cinema mode, brightness, contrast, saturation, hue), chapters and scene bookmarks, frame capture (PNG), subtitle size/position/background, audio sync profiles, viewing statistics. **Done.**
- Separate audio delay for the sound track: browsers use one clock. **Requires native.** The sync profile shifts subtitle timing to match an audio delay set on the device.

### 10. Music production — PLAYORA Studio (`/studio`)
- Multitrack recording (microphone takes), audio files, mixer with gain and mute, soundboard (8 pads), audio samples (rendered pads), sound effects, noise gate, WAV export, add mix to library, recording projects saved in the app. **Done.** Audio buffers are session-only; projects store layout, names, gains, mutes and notes.

### 11. Social collaboration (Share page)
- Shared playlists with visibility and permission (view / suggest / edit), share files, playlist suggestions with accept/reject, private collections, shared playlist management. **Done.**
- Live collaborative queues across devices and cloud sync need a backend server. **Requires external API.**

### 12. Advanced personalisation (`/personalise`)
- Rearrangeable home screen (Home "Customise dashboard", already present), custom bottom navigation (up to 5 items), adjustable player-bar controls, custom gestures (swipe seek, double-tap play, long-press favourite), multiple user profiles (separate saved data per profile), custom accent colour, themes and layouts. **Done.**

### 13. Exclusive PLAYORA modules (`/exclusive`, `/more`)
- PLAYORA Organiser, PLAYORA Share, PLAYORA Studio, PLAYORA Modes and PLAYORA Intelligence are added to the Exclusive Modules page and the More page. **Done** (see partial parts above).

## Strict rules check
- Existing functionality is preserved. No page, route or store action was removed. The stored state version is 2 and the merge step fills new defaults without overwriting old data.
- All modules are integrated in the same application. No duplicate module was added: series detection reuses `videoOrg`, trim/merge stay in Audio Studio, and PLAYORA Studio adds the production features.
- Local device media and direct in-app playback stay first.
- Permissions: microphone audio is requested only when you press Record (Studio) or start voice control; notifications are requested only when you press "Enable system notifications"; device folders and MediaStore permissions are unchanged.
- Offline playback and all new modules work without internet, except online discovery, WebDAV and the remote side of a WebRTC transfer.
- Low-end phones: new modules run on demand; the soundboard and studio release nothing until used; low-memory mode is respected; QR encoding runs only when you create a pairing code.
- Advanced modules are reachable from More, Settings and Exclusive Modules. Basic music/video playback is unchanged and free.

## Remaining work (not built here)
1. Compile and test the Android shell and add real two-device WebRTC testing.
2. Waveform drag-to-cut editing, contact sheet generation and full video compilation.
3. Store audio takes inside recording projects (for example in IndexedDB).
4. Background schedule alarms (Android `AlarmManager` / WorkManager) and separate audio delay in the native player.
5. Live collaborative queues and cloud sync (backend).

---

# Expansion 3.0 report (previous release)

Build: passed. 21 routes opened in a browser with no console errors. Scripted checks passed for queue actions, search filters, series detection, backup/restore, profiles, bookmarks, watched state and the full-player queue tab. Not tested: real device files, playback of real audio/video, microphone/voice, cast devices, WebDAV servers, Android/iOS builds. Native Android source is reference code in `native/android/`, not compiled.

- **A. File manager:** web part done; MediaStore import bridge provided; SAF and iOS pickers have no UI hookup yet.
- **B. Music:** multiple queues, saving, drag/arrow reorder, sort/reverse/shuffle, folder/album/genre play, interruption recovery, Media Session. Hardware headset keys are browser-limited.
- **C. Video:** series detection, episode tracking, next-episode countdown, watchlist, bookmarks, collections, filters.
- **D. Widgets:** Android AppWidget reference source only.
- **E. Driving mode:** web screen with voice commands; Android Auto needs native.
- **F. Network:** WebDAV browse/play with CORS; browser Remote Playback cast; DLNA/UPnP/SMB/FTP need native.
- **G. Personalisation:** custom dashboard, playlist artwork, player backgrounds, visualiser, playback profiles, layout.
- **H. Search:** unified local index with all requested filters.
- **I. Backup:** JSON export/restore with merge/replace, AES-GCM PIN encryption, WebDAV upload with CORS.
- **J. Exclusive modules:** Sleep, SoundCheck, Mini, Memories, Quick Control.
- **K. Limits:** folder write only in Chrome/Edge; browser video codec support; 25-second rescan instead of file watchers; no raw sockets.

## Latest update — video scan fix, player redesign, official icon
- Root causes found for missing videos: (1) each video was probed sequentially with a 7 s timeout before anything was saved, so the library stayed empty while the scan appeared stuck; (2) WebView could not reliably play or probe `content://` URIs; (3) the permission bridge could drop a request when another permission dialog was active; (4) API 34 partial media access was not handled; (5) scan results did not report 0-video scans as failures.
- Fixes: immediate save in `nativeMedia.ts`, background thumbnail/duration enrichment, `scanMediaStore` with files fallback and diagnostics, loopback HTTP range server in `MainActivity.java`, permission latch queue + `READ_MEDIA_VISUAL_USER_SELECTED`, native thumbnails, clearer scan status UI.
- Video player rebuilt with top toolbar, bottom timeline/controls, 3 s auto-hide, gestures, seek feedback, drag preview and auto-resume.
- New official launcher icon set (legacy, round, adaptive foreground) and web icons.
- Browser checks passed; real Android device testing is still required.
