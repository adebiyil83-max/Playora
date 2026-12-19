const items: { name: string; status: 'Implemented' | 'Partial' | 'Requires native' | 'Requires external API'; note: string }[] = [
  // ---- earlier modules ----
  { name: 'Audio Studio (trim/merge/record/waveform/silence/compression)', status: 'Implemented', note: 'Web Audio + MediaRecorder' },
  { name: 'Video Studio (screenshot/info/colour/cinema/trim)', status: 'Partial', note: 'Merge/compression/conversion need ffmpeg.wasm (not bundled)' },
  { name: 'Entertainment Analytics', status: 'Implemented', note: 'Play history persisted; charts basic' },
  { name: 'Advanced Playlists (smart/folders/M3U/PLS/backup/queue)', status: 'Partial', note: 'Folders/collections + import/export; M3U/PLS file import not bundled' },
  { name: 'Intelligent Playback (normalise/silence-skip/A-B/presets)', status: 'Partial', note: 'A-B + presets; DSP normalise/silence-skip not implemented' },
  { name: 'Home Entertainment (casting/DLNA/media servers)', status: 'Partial', note: 'Cross-tab remote + QR; WebDAV browsing in browser; Chromecast via browser Remote Playback where present; DLNA/UPnP/SMB/FTP need native' },
  { name: 'Audiobooks & Learning', status: 'Implemented', note: 'Bookmarks + A-B loop; chapters manual' },
  { name: 'Accessibility', status: 'Implemented', note: 'High contrast, font scale, large controls, voice nav' },
  { name: 'Advanced Security (vault/PIN/backups/privacy)', status: 'Implemented', note: 'Web Crypto AES-GCM vault + backups' },
  { name: 'AI DJ (recommendations/mood/activity/discovery)', status: 'Partial', note: 'Local heuristics; cloud AI needs API key' },
  { name: 'Music Finder (mic recognition)', status: 'Partial', note: 'Recording works; recognition needs external API' },
  { name: 'PLAYORA Connect (sharing/sync/sessions)', status: 'Partial', note: 'Export/import sharing; cloud sync needs backend' },
  { name: 'Lyrics Studio (sync/karaoke/customise/translate)', status: 'Partial', note: 'LRC karaoke + styling; translation needs API' },
  { name: 'Performance (battery/memory/cache/crash recovery)', status: 'Partial', note: 'Cache/storage/low-memory mode; battery API limited' },
  { name: 'Audiophile engine (parametric EQ/spatial/profiles/hi-res/diagnostics)', status: 'Implemented', note: 'Web Audio; output true bit-perfect is OS-dependent' },
  { name: 'Video engine (HDR/codec/bitrate/subtitle pos/colour/decoder/cinema)', status: 'Partial', note: 'Colour/cinema/subtitle pos; HDR/decoder selection OS-dependent' },
  { name: 'Subtitle centre (multilingual/dual/edit/translate/sync/prefs)', status: 'Implemented', note: 'Dual + sync + edit + export' },
  { name: 'Smart Home (pairing/QR/network sharing/remote/media server)', status: 'Partial', note: 'QR + cross-tab remote; full device casting native' },
  { name: 'Community (profiles/sharing/collab/parties/reactions/privacy/moderation)', status: 'Partial', note: 'Local profiles/sharing/reactions; cloud collab needs backend' },
  { name: 'Creator Studio (audio/video comp/slideshow/visualiser/overlays/artwork/export)', status: 'Implemented', note: 'Slideshow + visualiser export; artwork via studio' },
  { name: 'PLAYORA AI (NL search/recs/categorise/playlist gen/subtitle assist/voice)', status: 'Implemented', note: 'Local heuristics + voice commands' },
  { name: 'Notification centre (lock-screen/headset/Bluetooth/quick settings/interruptions)', status: 'Partial', note: 'Media Session lock-screen; Bluetooth native' },

  // ---- expansion 3.0: A. File manager ----
  { name: 'File Manager: browse, search, sort, file info, bulk select, play, share', status: 'Implemented', note: 'Connected folders in Chrome/Edge; session folders/files in other browsers. Delete and overwrite always ask first' },
  { name: 'File Manager: rename, move, copy, new folder, delete', status: 'Partial', note: 'Works only for folders added with folder access (Chrome/Edge). Session-only files cannot be changed in the browser' },
  { name: 'Device media auto-discovery (web folders)', status: 'Implemented', note: 'Scan at start, on focus and every 25 s; detects added, changed and deleted files' },
  { name: 'Android MediaStore + Storage Access Framework (SAF)', status: 'Requires native', note: 'Bridge contract in NATIVE_BRIDGE.md and the Android reference source in native/android. The bridge calls MediaStore after you press "Scan device media"; the SAF tree picker is wired in the bridge. Not built or tested here (no Android SDK)' },
  { name: 'iOS document picker / Photos media library', status: 'Requires native', note: 'Bridge function PlayoraNative.pickIosDocuments / queryMediaStore is defined. Needs an iOS shell (UIDocumentPicker / PhotoKit). Not built here' },
  { name: 'Home-screen widgets (music, playlist, artwork, recent, quick controls)', status: 'Requires native', note: 'Android AppWidget source is in native/android (music widget with artwork, title, play/pause/next/prev). The web app sends state through PlayoraNative.updateWidget. Not built here (no Android build tools)' },

  // ---- expansion 3.0: B. Music ----
  { name: 'Multiple playback queues, queue saving, load and restore position', status: 'Implemented', note: 'Save from the full player Queue tab or the Playlists page; queues persist offline' },
  { name: 'Queue management: drag-and-drop, arrows, sort, reverse, shuffle order, play next, add to queue', status: 'Implemented', note: 'Drag in the Queue tab, or use the arrow buttons on touch screens. Add to queue from Music rows' },
  { name: 'Folder, album, artist and genre playback', status: 'Implemented', note: 'Play and Shuffle buttons on every group and in group views; Genres tab added' },
  { name: 'Interruption recovery (resume after reload or app switch)', status: 'Implemented', note: 'Queue, current track and position are saved; Home shows "Continue where you stopped"' },
  { name: 'Headphone / Bluetooth headset controls', status: 'Partial', note: 'Play, pause, next, previous, seek, stop and lock-screen controls use the browser Media Session API (works with headset buttons on Android and some desktops). Direct hardware key capture is not possible in browsers' },
  { name: 'Advanced playback preferences (resume, pause on unplug, mono, auto-next episode, fade, profiles)', status: 'Implemented', note: 'Settings > Playback preferences. Pause-on-unplug watches the audio output device list; the browser cannot detect a wired jack directly' },

  // ---- expansion 3.0: C. Video ----
  { name: 'Automatic movie and TV-series organisation (series / seasons / episodes)', status: 'Implemented', note: 'Detects S01E02, 1x02 and "Season 1 Episode 2" names. Non-episode files in Movies/film folders are grouped as Movies' },
  { name: 'Episode tracking, watched status, automatic next episode', status: 'Implemented', note: 'Watched marks, series progress bar, "Play next episode" and an 8-second next-episode countdown you can cancel (on by default in Settings)' },
  { name: 'Watchlist, bookmarks, video collections, video filtering', status: 'Implemented', note: 'Watchlist tab and button; bookmarks in the player settings; collections tab with add/remove; filters by format, status and sort' },

  // ---- expansion 3.0: D/E. Widgets & driving ----
  { name: 'Driving mode (large buttons, voice commands, screen wake lock)', status: 'Partial', note: 'Large controls, voice commands (Web Speech API, Chrome/Edge), spoken replies, wake lock where supported. Native driving UI is called through PlayoraNative.setDrivingMode when present' },
  { name: 'Android Auto', status: 'Requires native', note: 'Needs an Android Auto MediaBrowserService in the native shell. Not built here. Driving mode works as a web screen without it' },
  { name: 'Bluetooth device support', status: 'Partial', note: 'Audio and headset buttons use the system Bluetooth output and Media Session. Bluetooth device management needs native' },

  // ---- expansion 3.0: F. Network ----
  { name: 'WebDAV media server browsing and playback', status: 'Partial', note: 'PROPFIND browsing and file playback work in the browser when the server allows CORS. Files are kept in memory for the session' },
  { name: 'Chromecast / casting', status: 'Partial', note: 'Uses the browser Remote Playback API when the browser offers it; native bridge cast function is wired. Full Cast SDK control needs native or the Cast SDK' },
  { name: 'DLNA / UPnP / SMB / FTP', status: 'Requires native', note: 'Browsers cannot open SMB/FTP sockets or send SSDP discovery. A scan hook (PlayoraNative.scanNetwork) is wired for the native shell' },
  { name: 'Optional encrypted cloud backup (WebDAV)', status: 'Partial', note: 'Uploads an AES-GCM encrypted backup with PUT; needs a WebDAV address and CORS on the server. No PLAYORA cloud account' },

  // ---- expansion 3.0: G/H/I. Personalisation, search, backup ----
  { name: 'Personalisation: custom dashboard, playlist artwork, player backgrounds, animated visualiser, playback profiles, configurable layout', status: 'Implemented', note: 'Home "Customise dashboard" (order, hide, restore); playlist artwork upload (resized to 256 px); 4 player backgrounds plus plain; bars, wave and ring visualiser; playback profiles saved, applied and deleted in Settings > Playback preferences' },
  { name: 'Unified advanced search (title, artist, album, genre, folder, duration, format, size)', status: 'Implemented', note: 'Indexes the full local library; filters combine; top bar search opens it' },
  { name: 'Backup and recovery (playlists, history, settings, library metadata, encrypted, restore)', status: 'Implemented', note: 'JSON export and restore with merge or replace; optional AES-GCM PIN encryption. Media files are not in backups' },

  // ---- expansion 3.0: J. Exclusive ----
  { name: 'PLAYORA Sleep (timer with fade-out, ambient sounds)', status: 'Implemented', note: 'Timer works on every page; fade-out 0–30 s; white, pink, brown noise and ocean are generated on the device' },
  { name: 'PLAYORA SoundCheck (channel tests, sweep, hearing check, tap test)', status: 'Implemented', note: 'Real Web Audio test tones, sweep and noise; the hearing check is a rough speaker/ear check, not a medical test' },
  { name: 'PLAYORA Mini (compact panel, always-on-top mini window)', status: 'Partial', note: 'Compact panel works everywhere. The floating window uses Document Picture-in-Picture (Chrome/Edge on computers). Other browsers get the in-app compact player' },
  { name: 'PLAYORA Memories', status: 'Implemented', note: 'Listening stats, "on this day", throwback mix, 14-day chart and one-click memory playlists' },
  { name: 'PLAYORA Quick Control', status: 'Implemented', note: 'Floating panel on every page when enabled (Settings > Playback preferences or Exclusive Modules)' },
  { name: 'Legacy exclusive modules (Pulse/Discover/Vault/Remote/Insights)', status: 'Implemented', note: 'Present on the Exclusive Modules page' },

  // ---- expansion 4.0: 1. Intelligent media organisation (PLAYORA Organiser) ----
  { name: 'Duplicate detection using metadata and file fingerprints', status: 'Implemented', note: 'Same-tag groups work on every source. File fingerprints use size and SHA-256 of the first and last 128 KB of device files. Removing a copy removes it from the library only; the file on the device stays' },
  { name: 'Automatic music and video categorisation, movie and series recognition', status: 'Implemented', note: 'Genre guess from names and folders, auto tags (live, remix, acoustic, 4k, series, movie, subtitled and more). Series and movie recognition reuses the Episode Engine' },
  { name: 'Metadata correction, custom media tags, batch metadata and artwork editing', status: 'Implemented', note: 'Select tracks and edit artist, album, genre, year, language and tags. Artwork images are resized to 256 px and applied in one step' },
  { name: 'Smart collections and missing artwork detection', status: 'Implemented', note: 'Rules by genre, artist, folder, tag, format, year, length, unplayed, favourite or missing artwork. Rule results stay live. Missing cover and thumbnail lists are shown' },
  { name: 'Media activity tracking', status: 'Implemented', note: 'Play and skip events, 7-day chart, most played, most skipped, storage report' },

  // ---- expansion 4.0: 2. Playback scheduling ----
  { name: 'Scheduled playlists, recurring schedules, morning and evening modes, automatic stop, audiobook reminders', status: 'Partial', note: 'Schedules run while PLAYORA is open (checked every 10 seconds). Stop-after uses the sleep timer. System notifications are optional. Alarms while the app is closed need the Android build' },

  // ---- expansion 4.0: 3. Multi-window playback ----
  { name: 'Resizable floating video player', status: 'Implemented', note: 'Float button in the video player. The window can be dragged and resized and stays on other PLAYORA pages. Size and position are remembered' },
  { name: 'Picture-in-picture, compact mini-player, persistent background audio', status: 'Implemented', note: 'Picture-in-picture uses the browser API where supported. PLAYORA Mini works on every page; the always-on-top mini window uses Document Picture-in-Picture in Chrome/Edge on computers' },
  { name: 'Split-screen support where available', status: 'Requires native', note: 'Split-screen is an operating system feature. The responsive layout works at small widths; true split-screen and background playback with the screen off need the Android/iOS build' },

  // ---- expansion 4.0: 4. Media editing / PLAYORA Studio ----
  { name: 'Multitrack recording, mixer, soundboard, sound effects, samples, noise gate, WAV export', status: 'Implemented', note: 'Web Audio and MediaRecorder. Pads and effects are synthesised on the device. Noise gate reduces quiet background parts. Audio buffers are session-only; projects store the layout, gains and mutes' },
  { name: 'Video trimming, frame capture, contact sheet generation, video compilation', status: 'Partial', note: 'Video Studio has trim and frame capture. PLAYORA Studio has multitrack video/audio mixing export. A contact sheet grid and full video compilation are not built yet' },
  { name: 'Waveform editing', status: 'Partial', note: 'Waveform analysis with trim and silence detection is in Audio Studio; drag-to-cut waveform editing is not built' },

  // ---- expansion 4.0: 5. Media intelligence (PLAYORA Intelligence) ----
  { name: 'Smart recommendations, skip detection, forgotten favourites, similar local music, personal report, smart playlists, storage advice', status: 'Implemented', note: 'All calculations run on the device. Skips are recorded by the Skip button in the full player' },

  // ---- expansion 4.0: 6. Media transfer (PLAYORA Share) ----
  { name: 'Local Wi-Fi transfer, QR pairing, phone-to-phone sharing, playlist and folder transfer, pause/resume, integrity check, transfer history', status: 'Partial', note: 'WebRTC data channel between two browsers with copy-paste or QR pairing codes, pause/resume, SHA-256 check on every file and history. Needs both devices on the same network for local candidates. Phone-to-phone was tested as a loopback connection in one browser, not between two real phones' },
  { name: 'Scanning a pairing QR with the camera', status: 'Partial', note: 'QR images are generated on device with a built-in encoder. Chat apps and the phone camera app can open the code text; PLAYORA does not read the camera by itself' },

  // ---- expansion 4.0: 7. Listening environments (PLAYORA Modes) ----
  { name: 'Night, Cinema, Studio, Party, Focus, Workout, Relax, Audiophile, Driving and Study modes with saved settings', status: 'Implemented', note: 'Ten modes with EQ, bass, volume, speed, visualiser, background, mono, headphone profile and sleep timer snapshots. Save current and Reset per mode' },

  // ---- expansion 4.0: 8. Music discovery ----
  { name: 'Decade, genre, language browsing, similar artists, related albums, release-year playlists', status: 'Implemented', note: 'Uses the library tags. Language and year are set in PLAYORA Organiser' },
  { name: 'Authorised online music discovery', status: 'Partial', note: 'Uses the public Apple iTunes Search catalogue for song information and free 30-second previews. Needs internet; some networks block the request. Nothing is downloaded' },

  // ---- expansion 4.0: 9. Video enhancements ----
  { name: 'Cinema controls, chapters, scene bookmarks, colour adjustment, frame capture, subtitle preferences, audio sync profiles, viewing statistics', status: 'Implemented', note: 'Colour sliders, cinema mode, bookmarks as chapters, PNG frame capture, subtitle size/position/background, audio sync profiles that shift subtitle timing, viewing statistics in PLAYORA Intelligence' },
  { name: 'Delaying the audio track separately from the picture', status: 'Requires native', note: 'Browsers use one clock for picture and sound. Audio delay needs the native player' },

  // ---- expansion 4.0: 10. Music production ----
  { name: 'Recording projects', status: 'Implemented', note: 'Projects save mixer layout, gains, mutes and notes. Audio takes are not stored in projects yet' },

  // ---- expansion 4.0: 11. Social collaboration ----
  { name: 'Shared playlists, playlist suggestions, private collections, sharing permissions, shared playlist management', status: 'Implemented', note: 'Visibility, view/suggest/edit permission, share files, suggestions with accept/reject. Private collections on the Collections page' },
  { name: 'Live collaborative queues and cloud sync', status: 'Requires external API', note: 'Needs a backend server. Playlists can be shared and sent back with updated tracks through PLAYORA Share' },

  // ---- expansion 4.0: 12. Advanced personalisation ----
  { name: 'Custom navigation, adjustable playback controls, custom gestures, multiple user profiles, custom themes and layouts', status: 'Implemented', note: 'Bottom bar items and order, player bar buttons, swipe/double-tap/long-press gestures, local profiles with separate saved data, custom accent colour. Home layout is on the Home page' },

  // ---- expansion 4.0: 13. Exclusive PLAYORA modules ----
  { name: 'PLAYORA Organiser, PLAYORA Share, PLAYORA Studio, PLAYORA Modes, PLAYORA Intelligence', status: 'Implemented', note: 'All five modules are on the Exclusive Modules page and the More page. See the detailed rows above for partial parts' },
]

const color: Record<string, string> = {
  'Implemented': 'var(--success)',
  'Partial': '#f59e0b',
  'Requires native': '#ef4444',
  'Requires external API': '#8b5cf6',
}

export default function Status() {
  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 16 }}>Implementation Status</h2>
      <p style={{ fontSize: 13, color: 'var(--fg-muted)', marginBottom: 12 }}>
        Honest status of every requested module. No fake buttons: items marked Partial/Requires native/Requires external API are not presented as fully working.
        PLAYORA 4.0 runs as a web app. Native Android and iOS features (MediaStore, SAF, PhotoKit, widgets, Android Auto, DLNA/UPnP/SMB/FTP, full casting, background alarms, separate audio delay, split-screen) need the native shell described in NATIVE_BRIDGE.md and native/android.
      </p>
      <div style={{ display: 'grid', gap: 8 }}>
        {items.map(it => (
          <div key={it.name} className="card" style={{ padding: 12 }}>
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
              <div style={{ fontWeight: 600, fontSize: 13 }}>{it.name}</div>
              <span style={{ fontSize: 11, fontWeight: 700, color: color[it.status], background: 'var(--bg-hover)', padding: '2px 8px', borderRadius: 999, whiteSpace: 'nowrap' }}>{it.status}</span>
            </div>
            <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 4 }}>{it.note}</div>
          </div>
        ))}
      </div>
    </div>
  )
}
