import { create } from 'zustand'
import { persist, type PersistStorage } from 'zustand/middleware'
import type {
  Track, VideoItem, PhotoItem, Playlist, AppSettings, PlayerState, Collection, WatchlistItem, DeviceRoot, SavedQueue,
  PlaybackProfile, VideoBookmark, NetworkServer, SmartCollection, SmartRule, ListeningMode, PlaybackSchedule,
  RecordingProject, TransferRecord, SkipEvent, PlaylistSuggestion,
} from './types'

export const DASHBOARD_WIDGETS = ['quick', 'recent', 'continue', 'added', 'favourites', 'playlists', 'queues'] as const

export const DEFAULT_BOTTOM_NAV = ['/', '/music', '/videos', '/playlists', '/more']
export const DEFAULT_PLAYER_CONTROLS = ['prev', 'play', 'next', 'queue']

const defaultSettings: AppSettings = {
  theme: 'dark',
  accent: 'green',
  customAccent: null,
  playbackSpeed: 1,
  sleepTimerMinutes: null,
  equalizerPreset: 'Flat',
  eqBands: [0,0,0,0,0,0,0,0,0,0],
  bassBoost: 0,
  volume: 1,
  language: 'en',
  appLock: false,
  appLockPin: '',
  showLyrics: true,
  fontScale: 1,
  largeControls: false,
  simplifiedMode: false,
  lowMemoryMode: false,
  cacheEnabled: true,
  voiceNav: false,
  headphoneProfile: 'Default',
  outputProfile: 'Default',
  abLoopA: null,
  abLoopB: null,
  subtitleOffset: 0,
  dualSubtitles: false,
  secondSubtitleUrl: null,
  deviceOnboarded: false,
  autoScan: true,
  excludedFolders: [],
  hiddenFolders: [],
  lastScanAt: null,
  pauseOnHeadphoneUnplug: true,
  monoAudio: false,
  resumePlayback: true,
  autoNextEpisode: true,
  videoRepeat: 'off',
  visualizerStyle: 'bars',
  playerBackground: 'aurora',
  dashboardWidgets: [...DASHBOARD_WIDGETS],
  quickControl: false,
  lastBackupAt: null,
  sleepFadeSeconds: 10,
  activeMode: null,
  bottomNav: [...DEFAULT_BOTTOM_NAV],
  playerControls: [...DEFAULT_PLAYER_CONTROLS],
  gestures: { swipeSeek: true, doubleTapPlay: true, longPressFav: true },
  videoColour: { brightness: 1, contrast: 1, saturation: 1, hue: 0, sharpness: 0, warmth: 0 },
  volumeBoost: 0,
  subtitlePrefs: { fontSize: 18, position: 'bottom', background: false, color: '#ffffff', y: null },
  pauseMusicOnVideo: true,
  videoAudioOffsetMs: 0,
  videoBrightnessManual: null,
  opensubtitlesApiKey: '',
  opensubtitlesUsername: '',
  opensubtitlesPassword: '',
  opensubtitlesProxyUrl: '',
  subtitleSearchLanguage: 'en',
  aiEndpoint: 'https://api.openai.com/v1/chat/completions',
  aiApiKey: '',
  aiModel: 'gpt-4o-mini',
}

/** The ten listening environments. Each stores its own saved settings snapshot. */
export const DEFAULT_LISTENING_MODES: ListeningMode[] = [
  { id: 'mode-night', name: 'Night', icon: 'moon', note: 'Low volume, dark colours and a slow fade-out.', builtin: true, settings: { equalizerPreset: 'Flat', bassBoost: 1, volume: 0.35, playbackSpeed: 1, visualizerStyle: 'off', playerBackground: 'midnight', sleepTimerMinutes: 30, sleepFadeSeconds: 20 } },
  { id: 'mode-cinema', name: 'Cinema', icon: 'film', note: 'Deep bass and wide picture for films.', builtin: true, settings: { equalizerPreset: 'Bass Boost', bassBoost: 6, volume: 0.8, playbackSpeed: 1, visualizerStyle: 'off', playerBackground: 'midnight', sleepTimerMinutes: null } },
  { id: 'mode-studio', name: 'Studio', icon: 'sliders', note: 'Flat response for critical listening and editing.', builtin: true, settings: { equalizerPreset: 'Flat', bassBoost: 0, volume: 0.9, playbackSpeed: 1, visualizerStyle: 'bars', playerBackground: 'plain', monoAudio: false, headphoneProfile: 'Flat', sleepTimerMinutes: null } },
  { id: 'mode-party', name: 'Party', icon: 'sparkles', note: 'Loud, bright and strong bass for groups.', builtin: true, settings: { equalizerPreset: 'Bass Boost', bassBoost: 8, volume: 1, playbackSpeed: 1, visualizerStyle: 'bars', playerBackground: 'ember', sleepTimerMinutes: null } },
  { id: 'mode-focus', name: 'Focus', icon: 'target', note: 'Calm balance, mono fold-down and no distractions.', builtin: true, settings: { equalizerPreset: 'Classical', bassBoost: 0, volume: 0.6, playbackSpeed: 1, visualizerStyle: 'off', playerBackground: 'forest', monoAudio: true, sleepTimerMinutes: null } },
  { id: 'mode-workout', name: 'Workout', icon: 'activity', note: 'Energetic EQ and a moving visualiser.', builtin: true, settings: { equalizerPreset: 'Pop', bassBoost: 6, volume: 0.95, playbackSpeed: 1, visualizerStyle: 'ring', playerBackground: 'ember', sleepTimerMinutes: null } },
  { id: 'mode-relax', name: 'Relax', icon: 'heart', note: 'Soft volume, warm tone and a slow wave.', builtin: true, settings: { equalizerPreset: 'Jazz', bassBoost: 2, volume: 0.55, playbackSpeed: 1, visualizerStyle: 'wave', playerBackground: 'forest', sleepTimerMinutes: null } },
  { id: 'mode-audiophile', name: 'Audiophile', icon: 'headphones', note: 'Flat, neutral output with no extra boost.', builtin: true, settings: { equalizerPreset: 'Flat', bassBoost: 0, volume: 0.9, playbackSpeed: 1, visualizerStyle: 'off', playerBackground: 'plain', monoAudio: false, headphoneProfile: 'Flat', sleepTimerMinutes: null } },
  { id: 'mode-driving', name: 'Driving', icon: 'car', note: 'Clear voices and large driving controls.', builtin: true, settings: { equalizerPreset: 'Vocal', bassBoost: 3, volume: 0.9, playbackSpeed: 1, visualizerStyle: 'off', playerBackground: 'midnight', sleepTimerMinutes: null } },
  { id: 'mode-study', name: 'Study', icon: 'book', note: 'Steady, quiet sound with a 45-minute timer.', builtin: true, settings: { equalizerPreset: 'Classical', bassBoost: 0, volume: 0.5, playbackSpeed: 1, visualizerStyle: 'off', playerBackground: 'midnight', sleepTimerMinutes: 45 } },
]

/** Settings that a listening mode snapshot can change. */
export const MODE_SETTING_KEYS: (keyof AppSettings)[] = [
  'equalizerPreset', 'eqBands', 'bassBoost', 'volume', 'playbackSpeed', 'visualizerStyle', 'playerBackground',
  'monoAudio', 'headphoneProfile', 'sleepTimerMinutes', 'sleepFadeSeconds', 'resumePlayback', 'pauseOnHeadphoneUnplug',
]

const defaultPlayer: PlayerState = {
  currentTrackId: null,
  queue: [],
  queueIndex: 0,
  isPlaying: false,
  position: 0,
  duration: 0,
  shuffle: false,
  repeat: 'off',
}

interface AppState {
  tracks: Track[]
  videos: VideoItem[]
  photos: PhotoItem[]
  videoQueue: string[]
  playlists: Playlist[]
  collections: Collection[]
  watchlist: WatchlistItem[]
  playHistory: PlayEvent[]
  deviceRoots: DeviceRoot[]
  savedQueues: SavedQueue[]
  playbackProfiles: PlaybackProfile[]
  videoBookmarks: VideoBookmark[]
  networkServers: NetworkServer[]
  smartCollections: SmartCollection[]
  listeningModes: ListeningMode[]
  schedules: PlaybackSchedule[]
  recordingProjects: RecordingProject[]
  transferHistory: TransferRecord[]
  skipHistory: SkipEvent[]
  floatingVideoId: string | null
  settings: AppSettings
  player: PlayerState
  currentVideoId: string | null
  videoPosition: number

  addTracks: (t: Track[]) => void
  removeTrack: (id: string) => void
  updateTrack: (id: string, patch: Partial<Track>) => void
  toggleFavoriteTrack: (id: string) => void

  addVideos: (v: VideoItem[]) => void
  removeVideo: (id: string) => void
  updateVideo: (id: string, patch: Partial<VideoItem>) => void
  toggleFavoriteVideo: (id: string) => void
  toggleVideoWatched: (id: string) => void

  addPhotos: (p: PhotoItem[]) => void
  removePhoto: (id: string) => void
  toggleFavoritePhoto: (id: string) => void

  createPlaylist: (name: string) => string
  deletePlaylist: (id: string) => void
  renamePlaylist: (id: string, name: string) => void
  setPlaylistArtwork: (id: string, artwork: string | null) => void
  addToPlaylist: (playlistId: string, trackId: string, videoId?: string) => void
  removeFromPlaylist: (playlistId: string, trackId: string) => void
  addVideoToPlaylist: (playlistId: string, videoId: string) => void
  removeVideoFromPlaylist: (playlistId: string, videoId: string) => void
  setPlaylistSharing: (id: string, patch: Partial<Pick<Playlist, 'visibility' | 'sharePermission' | 'sharedWith'>>) => void
  addPlaylistSuggestion: (playlistId: string, from: string, trackIds: string[], note?: string) => void
  removePlaylistSuggestion: (playlistId: string, suggestionId: string) => void
  acceptPlaylistSuggestion: (playlistId: string, suggestionId: string) => void

  createCollection: (name: string) => string
  deleteCollection: (id: string) => void
  updateCollection: (id: string, patch: Partial<Collection>) => void
  addToCollection: (id: string, trackId?: string, videoId?: string) => void
  removeFromCollection: (id: string, trackId?: string, videoId?: string) => void

  addToWatchlist: (videoId: string) => void
  removeFromWatchlist: (videoId: string) => void

  addVideoBookmark: (videoId: string, time: number, label: string) => void
  removeVideoBookmark: (id: string) => void

  recordPlay: (id: string, kind: 'audio' | 'video') => void
  recordSkip: (id: string) => void

  setSettings: (patch: Partial<AppSettings>) => void

  addDeviceRoot: (root: DeviceRoot) => void
  updateDeviceRoot: (id: string, patch: Partial<DeviceRoot>) => void
  removeDeviceRootMeta: (id: string) => void

  addNetworkServer: (server: NetworkServer) => void
  removeNetworkServer: (id: string) => void

  // smart collections
  addSmartCollection: (name: string, rule: SmartRule) => string
  deleteSmartCollection: (id: string) => void

  // listening modes
  applyListeningMode: (id: string) => boolean
  saveCurrentToMode: (id: string) => void
  resetListeningMode: (id: string) => void

  // schedules
  addSchedule: (s: Omit<PlaybackSchedule, 'id' | 'createdAt'>) => string
  updateSchedule: (id: string, patch: Partial<PlaybackSchedule>) => void
  deleteSchedule: (id: string) => void

  // studio projects + transfers + floating video
  saveRecordingProject: (project: Omit<RecordingProject, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) => string
  deleteRecordingProject: (id: string) => void
  addTransferRecord: (rec: Omit<TransferRecord, 'id' | 'ts'>) => void
  clearTransferHistory: () => void
  setFloatingVideo: (id: string | null) => void

  // queues
  saveQueue: (name: string) => string | null
  deleteQueue: (id: string) => void
  loadQueue: (id: string) => void
  jumpQueue: (index: number) => void
  reorderQueue: (from: number, to: number) => void
  removeFromQueue: (trackId: string) => void
  sortQueue: (mode: 'title' | 'artist' | 'album' | 'duration' | 'added') => void
  reverseQueue: () => void
  shuffleQueue: () => void
  addToQueue: (trackId: string, playNext?: boolean) => void

  // playback profiles
  addPlaybackProfile: (name: string) => string | null
  deletePlaybackProfile: (id: string) => void
  applyPlaybackProfile: (id: string) => void

  playTrack: (id: string, queue?: string[]) => void
  setQueue: (ids: string[], startIndex?: number) => void
  togglePlay: () => void
  setIsPlaying: (b: boolean) => void
  setPosition: (n: number) => void
  setDuration: (n: number) => void
  next: () => void
  prev: () => void
  toggleShuffle: () => void
  cycleRepeat: () => void

  playVideo: (id: string, queue?: string[]) => void
  setVideoPosition: (n: number) => void
  clearVideo: () => void
}

interface PlayEvent { id: string; kind: 'audio' | 'video'; ts: number }

const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36)

// Storage that never throws (for example when the browser storage quota is full).
// Playback position saves, scans and bulk edits update the state many times each second.
// Without batching, every update serialised the whole library to JSON on the main thread and
// made the app lag. Now the state is only kept as a reference and the whole library is turned
// into JSON once per save window (800 ms), just before it is written. It is flushed before the
// app is closed or sent to the background, so nothing is lost.
let pendingSave: { name: string; value: unknown } | null = null
let saveTimer: number | null = null
function flushSave() {
  if (saveTimer !== null) { try { clearTimeout(saveTimer) } catch { /* ignore */ } saveTimer = null }
  const p = pendingSave
  pendingSave = null
  if (!p) return
  let text = ''
  try { text = JSON.stringify(p.value) } catch (e) { console.warn('PLAYORA: could not serialise library', e); return }
  try { localStorage.setItem(p.name, text) } catch (e) { console.warn('PLAYORA: could not save library', e) }
}
if (typeof window !== 'undefined') {
  try {
    window.addEventListener('pagehide', flushSave)
    window.addEventListener('beforeunload', flushSave)
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave() })
  } catch { /* ignore */ }
}
const deferredStorage: PersistStorage<any> = {
  getItem: (name: string) => {
    try {
      const raw = localStorage.getItem(name)
      return raw ? JSON.parse(raw) : null
    } catch { return null }
  },
  setItem: (name: string, value: any) => {
    pendingSave = { name, value }
    if (saveTimer !== null) return
    // Small timeout so the write happens after the current tap, scroll or video frame.
    saveTimer = window.setTimeout(flushSave, 800)
  },
  removeItem: (name: string) => {
    pendingSave = null
    try { localStorage.removeItem(name) } catch { /* ignore */ }
  },
}

// Device video thumbnails are large data URLs and are never saved. This keeps the last
// stripped list, so a playback-position update does not copy the complete video list again.
let strippedSource: VideoItem[] | null = null
let strippedResult: VideoItem[] | null = null
function stripDeviceVideoThumbs(videos: VideoItem[]): VideoItem[] {
  if (videos === strippedSource && strippedResult) return strippedResult
  let changed = false
  const out = videos.map(v => {
    if (v.source === 'device' && v.thumbnail && v.thumbnail.startsWith('data:')) {
      changed = true
      return { ...v, thumbnail: null }
    }
    return v
  })
  const result = changed ? out : videos
  strippedSource = videos
  strippedResult = result
  return result
}

function snapshotModeSettings(s: AppSettings): Partial<AppSettings> {
  const out: Partial<AppSettings> = {}
  for (const k of MODE_SETTING_KEYS) (out as any)[k] = Array.isArray(s[k]) ? [...(s[k] as any[])] : s[k]
  return out
}

export const useStore = create<AppState>()(
  persist(
    (set, get) => ({
      tracks: [],
      videos: [],
      photos: [],
      videoQueue: [],
      playlists: [],
      collections: [],
      watchlist: [],
      playHistory: [],
      deviceRoots: [],
      savedQueues: [],
      playbackProfiles: [],
      videoBookmarks: [],
      networkServers: [],
      smartCollections: [],
      listeningModes: DEFAULT_LISTENING_MODES.map(m => ({ ...m, settings: { ...m.settings } })),
      schedules: [],
      recordingProjects: [],
      transferHistory: [],
      skipHistory: [],
      floatingVideoId: null,
      settings: defaultSettings,
      player: defaultPlayer,
      currentVideoId: null,
      videoPosition: 0,

      addTracks: (t) => set((s) => {
        // Never add the same file twice: match by URL, MediaStore file id and content URI.
        const existing = new Set(s.tracks.map(x => x.url))
        const fileIds = new Set(s.tracks.map(x => x.fileId).filter(Boolean) as string[])
        const uris = new Set(s.tracks.map(x => x.uri).filter(Boolean) as string[])
        const novel = t.filter(x => !existing.has(x.url) && !(x.fileId && fileIds.has(x.fileId)) && !(x.uri && uris.has(x.uri)))
        return { tracks: [...s.tracks, ...novel] }
      }),
      removeTrack: (id) => set((s) => ({
        tracks: s.tracks.filter(t => t.id !== id),
        playlists: s.playlists.map(p => ({ ...p, trackIds: p.trackIds.filter(x => x !== id) })),
        collections: s.collections.map(c => ({ ...c, trackIds: c.trackIds.filter(x => x !== id) })),
      })),
      updateTrack: (id, patch) => set((s) => ({
        tracks: s.tracks.map(t => t.id === id ? { ...t, ...patch } : t),
      })),
      toggleFavoriteTrack: (id) => set((s) => ({
        tracks: s.tracks.map(t => t.id === id ? { ...t, favorite: !t.favorite } : t),
      })),

      addVideos: (v) => set((s) => {
        const existing = new Set(s.videos.map(x => x.url))
        const novel = v.filter(x => !existing.has(x.url))
        return { videos: [...s.videos, ...novel] }
      }),
      removeVideo: (id) => set((s) => ({
        videos: s.videos.filter(v => v.id !== id),
        playlists: s.playlists.map(p => ({ ...p, videoIds: (p.videoIds || []).filter(x => x !== id) })),
        collections: s.collections.map(c => ({ ...c, videoIds: c.videoIds.filter(x => x !== id) })),
        watchlist: s.watchlist.filter(w => w.videoId !== id),
        videoBookmarks: s.videoBookmarks.filter(b => b.videoId !== id),
        floatingVideoId: s.floatingVideoId === id ? null : s.floatingVideoId,
      })),
      updateVideo: (id, patch) => set((s) => ({
        videos: s.videos.map(v => v.id === id ? { ...v, ...patch } : v),
      })),
      toggleFavoriteVideo: (id) => set((s) => ({
        videos: s.videos.map(v => v.id === id ? { ...v, favorite: !v.favorite } : v),
      })),
      toggleVideoWatched: (id) => set((s) => ({
        videos: s.videos.map(v => v.id === id ? { ...v, watched: !v.watched, ...(v.watched ? {} : { position: 0 }) } : v),
      })),

      addPhotos: (p) => set((s) => {
        const existing = new Set(s.photos.map(x => x.url))
        const fileIds = new Set(s.photos.map(x => x.fileId).filter(Boolean) as string[])
        const uris = new Set(s.photos.map(x => x.uri).filter(Boolean) as string[])
        const novel = p.filter(x => !existing.has(x.url) && !(x.fileId && fileIds.has(x.fileId)) && !(x.uri && uris.has(x.uri)))
        return { photos: [...s.photos, ...novel] }
      }),
      removePhoto: (id) => set((s) => ({ photos: s.photos.filter(p => p.id !== id) })),
      toggleFavoritePhoto: (id) => set((s) => ({
        photos: s.photos.map(p => p.id === id ? { ...p, favorite: !p.favorite } : p),
      })),

      createPlaylist: (name) => {
        const id = uid()
        set((s) => ({ playlists: [...s.playlists, { id, name, trackIds: [], videoIds: [], createdAt: Date.now(), updatedAt: Date.now(), artwork: null, visibility: 'private', sharePermission: 'view', suggestions: [] }] }))
        return id
      },
      deletePlaylist: (id) => set((s) => ({ playlists: s.playlists.filter(p => p.id !== id) })),
      renamePlaylist: (id, name) => set((s) => ({
        playlists: s.playlists.map(p => p.id === id ? { ...p, name, updatedAt: Date.now() } : p),
      })),
      setPlaylistArtwork: (id, artwork) => set((s) => ({
        playlists: s.playlists.map(p => p.id === id ? { ...p, artwork, updatedAt: Date.now() } : p),
      })),
      addToPlaylist: (playlistId, trackId, videoId) => set((s) => ({
        playlists: s.playlists.map(p => {
          if (p.id !== playlistId) return p
          const trackIds = trackId && !p.trackIds.includes(trackId) ? [...p.trackIds, trackId] : p.trackIds
          const videoIds = videoId && !(p.videoIds || []).includes(videoId) ? [...(p.videoIds || []), videoId] : (p.videoIds || [])
          return { ...p, trackIds, videoIds, updatedAt: Date.now() }
        }),
      })),
      addVideoToPlaylist: (playlistId, videoId) => set((s) => ({
        playlists: s.playlists.map(p => p.id === playlistId && !(p.videoIds || []).includes(videoId)
          ? { ...p, videoIds: [...(p.videoIds || []), videoId], updatedAt: Date.now() } : p),
      })),
      removeVideoFromPlaylist: (playlistId, videoId) => set((s) => ({
        playlists: s.playlists.map(p => p.id === playlistId
          ? { ...p, videoIds: (p.videoIds || []).filter(x => x !== videoId), updatedAt: Date.now() } : p),
      })),
      removeFromPlaylist: (playlistId, trackId) => set((s) => ({
        playlists: s.playlists.map(p => p.id === playlistId
          ? { ...p, trackIds: p.trackIds.filter(x => x !== trackId), updatedAt: Date.now() } : p),
      })),
      setPlaylistSharing: (id, patch) => set((s) => ({
        playlists: s.playlists.map(p => p.id === id ? { ...p, ...patch, updatedAt: Date.now() } : p),
      })),
      addPlaylistSuggestion: (playlistId, from, trackIds, note) => set((s) => {
        const sug: PlaylistSuggestion = { id: uid(), from: from.trim() || 'Guest', trackIds: trackIds.filter(Boolean), note, createdAt: Date.now() }
        return { playlists: s.playlists.map(p => p.id === playlistId ? { ...p, suggestions: [...(p.suggestions || []), sug] } : p) }
      }),
      removePlaylistSuggestion: (playlistId, suggestionId) => set((s) => ({
        playlists: s.playlists.map(p => p.id === playlistId ? { ...p, suggestions: (p.suggestions || []).filter(x => x.id !== suggestionId) } : p),
      })),
      acceptPlaylistSuggestion: (playlistId, suggestionId) => set((s) => ({
        playlists: s.playlists.map(p => {
          if (p.id !== playlistId) return p
          const sug = (p.suggestions || []).find(x => x.id === suggestionId)
          if (!sug) return p
          const ids = [...p.trackIds]
          sug.trackIds.forEach(t => { if (!ids.includes(t) && s.tracks.some(tr => tr.id === t)) ids.push(t) })
          return { ...p, trackIds: ids, suggestions: (p.suggestions || []).filter(x => x.id !== suggestionId), updatedAt: Date.now() }
        }),
      })),

      createCollection: (name) => {
        const id = uid()
        set((s) => ({ collections: [...s.collections, { id, name, trackIds: [], videoIds: [], createdAt: Date.now(), isPrivate: true }] }))
        return id
      },
      deleteCollection: (id) => set((s) => ({ collections: s.collections.filter(c => c.id !== id) })),
      updateCollection: (id, patch) => set((s) => ({
        collections: s.collections.map(c => c.id === id ? { ...c, ...patch } : c),
      })),
      addToCollection: (id, trackId, videoId) => set((s) => ({
        collections: s.collections.map(c => c.id === id ? {
          ...c,
          trackIds: trackId && !c.trackIds.includes(trackId) ? [...c.trackIds, trackId] : c.trackIds,
          videoIds: videoId && !c.videoIds.includes(videoId) ? [...c.videoIds, videoId] : c.videoIds,
        } : c),
      })),
      removeFromCollection: (id, trackId, videoId) => set((s) => ({
        collections: s.collections.map(c => c.id === id ? {
          ...c,
          trackIds: trackId ? c.trackIds.filter(x => x !== trackId) : c.trackIds,
          videoIds: videoId ? c.videoIds.filter(x => x !== videoId) : c.videoIds,
        } : c),
      })),

      addToWatchlist: (videoId) => set((s) => (
        s.watchlist.some(w => w.videoId === videoId) ? {} : { watchlist: [...s.watchlist, { id: uid(), videoId, addedAt: Date.now() }] }
      )),
      removeFromWatchlist: (videoId) => set((s) => ({ watchlist: s.watchlist.filter(w => w.videoId !== videoId) })),

      addVideoBookmark: (videoId, time, label) => set((s) => ({
        videoBookmarks: [...s.videoBookmarks, { id: uid(), videoId, time, label, createdAt: Date.now() }],
      })),
      removeVideoBookmark: (id) => set((s) => ({ videoBookmarks: s.videoBookmarks.filter(b => b.id !== id) })),

      recordPlay: (id, kind) => set((s) => ({
        playHistory: [...s.playHistory.slice(-999), { id, kind, ts: Date.now() }],
      })),
      recordSkip: (id) => set((s) => ({
        skipHistory: [...s.skipHistory.slice(-999), { id, ts: Date.now() }],
      })),

      setSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),

      addDeviceRoot: (root) => set((s) => ({ deviceRoots: [...s.deviceRoots, root] })),
      updateDeviceRoot: (id, patch) => set((s) => ({
        deviceRoots: s.deviceRoots.map(r => r.id === id ? { ...r, ...patch } : r),
      })),
      removeDeviceRootMeta: (id) => set((s) => ({ deviceRoots: s.deviceRoots.filter(r => r.id !== id) })),

      addNetworkServer: (server) => set((s) => ({ networkServers: [...s.networkServers, server] })),
      removeNetworkServer: (id) => set((s) => ({ networkServers: s.networkServers.filter(n => n.id !== id) })),

      // ----- smart collections -----
      addSmartCollection: (name, rule) => {
        const id = uid()
        set((s) => ({ smartCollections: [...s.smartCollections, { id, name: name.trim() || 'Smart collection', rule, createdAt: Date.now() }] }))
        return id
      },
      deleteSmartCollection: (id) => set((s) => ({ smartCollections: s.smartCollections.filter(c => c.id !== id) })),

      // ----- listening modes -----
      applyListeningMode: (id) => {
        const mode = get().listeningModes.find(m => m.id === id)
        if (!mode) return false
        const patch: Partial<AppSettings> = {}
        for (const k of MODE_SETTING_KEYS) {
          if (k in mode.settings) (patch as any)[k] = Array.isArray(mode.settings[k]) ? [...(mode.settings[k] as any[])] : mode.settings[k]
        }
        patch.activeMode = id
        get().setSettings(patch)
        return true
      },
      saveCurrentToMode: (id) => set((s) => ({
        listeningModes: s.listeningModes.map(m => m.id === id ? { ...m, settings: { ...m.settings, ...snapshotModeSettings(s.settings) } } : m),
        settings: { ...s.settings, activeMode: id },
      })),
      resetListeningMode: (id) => set((s) => {
        const def = DEFAULT_LISTENING_MODES.find(m => m.id === id)
        if (!def) return {}
        return { listeningModes: s.listeningModes.map(m => m.id === id ? { ...m, settings: { ...def.settings } } : m) }
      }),

      // ----- schedules -----
      addSchedule: (sc) => {
        const id = uid()
        set((s) => ({ schedules: [...s.schedules, { ...sc, id, createdAt: Date.now() }] }))
        return id
      },
      updateSchedule: (id, patch) => set((s) => ({
        schedules: s.schedules.map(sc => sc.id === id ? { ...sc, ...patch } : sc),
      })),
      deleteSchedule: (id) => set((s) => ({ schedules: s.schedules.filter(sc => sc.id !== id) })),

      // ----- studio, transfers, floating video -----
      saveRecordingProject: (project) => {
        const existing = project.id ? get().recordingProjects.find(p => p.id === project.id) : null
        const id = project.id || uid()
        const now = Date.now()
        set((s) => ({
          recordingProjects: existing
            ? s.recordingProjects.map(p => p.id === id ? { ...p, ...project, id, updatedAt: now } : p)
            : [...s.recordingProjects, { ...project, id, createdAt: now, updatedAt: now }],
        }))
        return id
      },
      deleteRecordingProject: (id) => set((s) => ({ recordingProjects: s.recordingProjects.filter(p => p.id !== id) })),
      addTransferRecord: (rec) => set((s) => ({
        transferHistory: [{ ...rec, id: uid(), ts: Date.now() }, ...s.transferHistory].slice(0, 200),
      })),
      clearTransferHistory: () => set({ transferHistory: [] }),
      setFloatingVideo: (id) => set({ floatingVideoId: id }),

      // ----- queues -----
      saveQueue: (name) => {
        const s = get()
        const trackIds = s.player.queue.filter(id => s.tracks.some(t => t.id === id))
        if (!trackIds.length) return null
        const id = uid()
        const curIdx = Math.max(0, trackIds.indexOf(s.player.currentTrackId || ''))
        set((st) => ({ savedQueues: [...st.savedQueues, { id, name: name.trim() || 'Saved queue', trackIds, index: curIdx, createdAt: Date.now() }] }))
        return id
      },
      deleteQueue: (id) => set((s) => ({ savedQueues: s.savedQueues.filter(q => q.id !== id) })),
      loadQueue: (id) => {
        const s = get()
        const q = s.savedQueues.find(x => x.id === id)
        if (!q) return
        const ids = q.trackIds.filter(tid => s.tracks.some(t => t.id === tid))
        if (!ids.length) return
        const idx = Math.min(Math.max(0, q.index), ids.length - 1)
        set({ player: { ...s.player, queue: ids, queueIndex: idx, currentTrackId: ids[idx], isPlaying: true, position: 0 } })
        get().recordPlay(ids[idx], 'audio')
      },
      jumpQueue: (index) => {
        const s = get()
        const p = s.player
        if (index < 0 || index >= p.queue.length) return
        const id = p.queue[index]
        set({ player: { ...p, queueIndex: index, currentTrackId: id, position: 0, isPlaying: true } })
        get().recordPlay(id, 'audio')
        const t = s.tracks.find(x => x.id === id)
        if (t) get().updateTrack(id, { lastPlayedAt: Date.now(), playCount: t.playCount + 1 })
      },
      reorderQueue: (from, to) => set((s) => {
        const q = [...s.player.queue]
        if (from < 0 || from >= q.length || to < 0 || to >= q.length || from === to) return {}
        const [moved] = q.splice(from, 1)
        q.splice(to, 0, moved)
        const idx = s.player.currentTrackId ? q.indexOf(s.player.currentTrackId) : s.player.queueIndex
        return { player: { ...s.player, queue: q, queueIndex: idx >= 0 ? idx : 0 } }
      }),
      removeFromQueue: (trackId) => set((s) => {
        const p = s.player
        const i = p.queue.indexOf(trackId)
        if (i < 0) return {}
        const q = p.queue.filter(x => x !== trackId)
        if (!q.length) return { player: { ...p, queue: [], queueIndex: 0, currentTrackId: null, isPlaying: false, position: 0 } }
        if (p.currentTrackId === trackId) {
          const ni = Math.min(i, q.length - 1)
          return { player: { ...p, queue: q, queueIndex: ni, currentTrackId: q[ni], position: 0 } }
        }
        const idx = p.currentTrackId ? q.indexOf(p.currentTrackId) : Math.min(p.queueIndex, q.length - 1)
        return { player: { ...p, queue: q, queueIndex: idx >= 0 ? idx : 0 } }
      }),
      sortQueue: (mode) => set((s) => {
        const p = s.player
        const byId = new Map(s.tracks.map(t => [t.id, t]))
        const q = [...p.queue].sort((a, b) => {
          const A = byId.get(a), B = byId.get(b)
          if (!A || !B) return 0
          if (mode === 'title') return A.name.localeCompare(B.name)
          if (mode === 'artist') return A.artist.localeCompare(B.artist) || A.name.localeCompare(B.name)
          if (mode === 'album') return A.album.localeCompare(B.album) || A.name.localeCompare(B.name)
          if (mode === 'duration') return A.duration - B.duration
          return (A.addedAt || 0) - (B.addedAt || 0)
        })
        const idx = p.currentTrackId ? q.indexOf(p.currentTrackId) : p.queueIndex
        return { player: { ...p, queue: q, queueIndex: idx >= 0 ? idx : 0 } }
      }),
      reverseQueue: () => set((s) => {
        const p = s.player
        if (p.queue.length < 2) return {}
        const q = [...p.queue].reverse()
        const idx = p.currentTrackId ? q.indexOf(p.currentTrackId) : p.queue.length - 1 - p.queueIndex
        return { player: { ...p, queue: q, queueIndex: idx >= 0 ? idx : 0 } }
      }),
      shuffleQueue: () => set((s) => {
        const p = s.player
        if (p.queue.length < 2) return {}
        const q = [...p.queue]
        for (let i = q.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1))
          ;[q[i], q[j]] = [q[j], q[i]]
        }
        const idx = p.currentTrackId ? q.indexOf(p.currentTrackId) : 0
        return { player: { ...p, queue: q, queueIndex: idx >= 0 ? idx : 0 } }
      }),
      addToQueue: (trackId, playNext = false) => {
        const s = get()
        const p = s.player
        if (!s.tracks.some(t => t.id === trackId)) return
        if (!p.queue.length) { get().playTrack(trackId, [trackId]); return }
        if (p.queue.includes(trackId)) return
        const q = [...p.queue]
        const at = playNext ? Math.min(p.queueIndex + 1, q.length) : q.length
        q.splice(at, 0, trackId)
        set({ player: { ...p, queue: q, queueIndex: p.currentTrackId ? q.indexOf(p.currentTrackId) : p.queueIndex } })
      },

      // ----- playback profiles -----
      addPlaybackProfile: (name) => {
        const st = get()
        const clean = name.trim()
        if (!clean) return null
        const id = uid()
        const prof: PlaybackProfile = {
          id, name: clean, speed: st.settings.playbackSpeed, equalizerPreset: st.settings.equalizerPreset,
          bassBoost: st.settings.bassBoost, volume: st.settings.volume, headphoneProfile: st.settings.headphoneProfile,
        }
        set((s) => ({ playbackProfiles: [...s.playbackProfiles.filter(p => p.name !== clean), prof] }))
        return id
      },
      deletePlaybackProfile: (id) => set((s) => ({ playbackProfiles: s.playbackProfiles.filter(p => p.id !== id) })),
      applyPlaybackProfile: (id) => {
        const prof = get().playbackProfiles.find(p => p.id === id)
        if (!prof) return
        get().setSettings({ playbackSpeed: prof.speed, equalizerPreset: prof.equalizerPreset, bassBoost: prof.bassBoost, volume: prof.volume, headphoneProfile: prof.headphoneProfile })
      },

      playTrack: (id, queue) => {
        const q = queue && queue.length ? queue : [id]
        const idx = Math.max(0, q.indexOf(id))
        set((s) => ({ player: { ...s.player, currentTrackId: id, queue: q, queueIndex: idx, isPlaying: true, position: 0 } }))
        get().recordPlay(id, 'audio')
        const t = get().tracks.find(x => x.id === id)
        if (t) get().updateTrack(id, { lastPlayedAt: Date.now(), playCount: t.playCount + 1 })
      },
      setQueue: (ids, startIndex = 0) => set((s) => ({
        player: { ...s.player, queue: ids, queueIndex: startIndex, currentTrackId: ids[startIndex] ?? null, isPlaying: ids.length > 0, position: 0 },
      })),
      togglePlay: () => set((s) => ({ player: { ...s.player, isPlaying: !s.player.isPlaying } })),
      setIsPlaying: (b) => set((s) => ({ player: { ...s.player, isPlaying: b } })),
      setPosition: (n) => set((s) => ({ player: { ...s.player, position: n } })),
      setDuration: (n) => set((s) => ({ player: { ...s.player, duration: n } })),
      next: () => {
        const s = get()
        const p = s.player
        if (!p.queue.length) return
        if (p.repeat === 'one') {
          set((st) => ({ player: { ...st.player, position: 0, isPlaying: true } }))
          return
        }
        let ni = p.queueIndex + 1
        if (ni >= p.queue.length) {
          if (p.repeat === 'all') ni = 0
          else { set((st) => ({ player: { ...st.player, isPlaying: false } })); return }
        }
        if (p.shuffle) {
          ni = p.queue.length > 1 ? (p.queueIndex + 1 + Math.floor(Math.random() * (p.queue.length - 1))) % p.queue.length : 0
        }
        const id = p.queue[ni]
        set((st) => ({ player: { ...st.player, queueIndex: ni, currentTrackId: id, position: 0, isPlaying: true } }))
        get().recordPlay(id, 'audio')
        const t = s.tracks.find(x => x.id === id)
        if (t) get().updateTrack(id, { lastPlayedAt: Date.now(), playCount: t.playCount + 1 })
      },
      prev: () => {
        const s = get()
        const p = s.player
        if (!p.queue.length) return
        // Standard player behaviour: more than 3 seconds in restarts the current track.
        if (p.position > 3) { set((st) => ({ player: { ...st.player, position: 0 } })); return }
        let ni = p.queueIndex - 1
        if (p.shuffle && p.queue.length > 1) {
          ni = (p.queueIndex - 1 - Math.floor(Math.random() * (p.queue.length - 1)) + p.queue.length * 2) % p.queue.length
        }
        if (ni < 0) ni = p.repeat === 'all' ? p.queue.length - 1 : 0
        const id = p.queue[ni]
        set((st) => ({ player: { ...st.player, queueIndex: ni, currentTrackId: id, position: 0, isPlaying: true } }))
        get().recordPlay(id, 'audio')
        const t = s.tracks.find(x => x.id === id)
        if (t) get().updateTrack(id, { lastPlayedAt: Date.now(), playCount: t.playCount + 1 })
      },
      toggleShuffle: () => set((s) => ({ player: { ...s.player, shuffle: !s.player.shuffle } })),
      cycleRepeat: () => set((s) => {
        const r = s.player.repeat
        const next = r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'
        return { player: { ...s.player, repeat: next } }
      }),

      playVideo: (id, queue) => {
        const prevQueue = get().videoQueue || []
        let nextQueue: string[]
        if (queue && queue.length) nextQueue = [id, ...queue.filter(x => x !== id)]
        else if (prevQueue.includes(id)) nextQueue = prevQueue
        else nextQueue = [id]
        set({ currentVideoId: id, videoPosition: 0, videoQueue: nextQueue })
        get().recordPlay(id, 'video')
        const v = get().videos.find(x => x.id === id)
        if (v) get().updateVideo(id, { lastWatchedAt: Date.now() })
      },
      setVideoPosition: (n) => set({ videoPosition: n }),
      clearVideo: () => set({ currentVideoId: null, videoPosition: 0 }),
    }),
    {
      name: 'playora-store',
      version: 2,
      storage: deferredStorage,
      partialize: (s) => ({
        tracks: s.tracks,
        // Device video thumbnails can be large. Keep them in memory only; they are rebuilt on the next scan.
        videos: stripDeviceVideoThumbs(s.videos),
        photos: s.photos.filter(p => p.source !== 'picked'),
        playlists: s.playlists,
        collections: s.collections, watchlist: s.watchlist, playHistory: s.playHistory,
        deviceRoots: s.deviceRoots, savedQueues: s.savedQueues, playbackProfiles: s.playbackProfiles,
        videoBookmarks: s.videoBookmarks, networkServers: s.networkServers,
        smartCollections: s.smartCollections, listeningModes: s.listeningModes, schedules: s.schedules,
        recordingProjects: s.recordingProjects, transferHistory: s.transferHistory, skipHistory: s.skipHistory,
        settings: s.settings, player: s.player, videoQueue: s.videoQueue,
      }),
      merge: (persisted, current) => {
        const p = (persisted || {}) as Partial<AppState>
        const settings = { ...current.settings, ...(p.settings || {}) }
        settings.gestures = { ...current.settings.gestures, ...((p.settings || {}).gestures || {}) }
        settings.videoColour = { ...current.settings.videoColour, ...((p.settings || {}).videoColour || {}) }
        settings.subtitlePrefs = { ...current.settings.subtitlePrefs, ...((p.settings || {}).subtitlePrefs || {}) }
        // Online subtitles now use the PLAYORA subtitle server. A key saved by an older
        // version on this device is no longer needed, so clear it.
        settings.opensubtitlesApiKey = ''
        // Brand refresh: the old purple default becomes the new PLAYORA green.
        if (!settings.accent || (settings.accent as string) === 'purple') settings.accent = 'green'
        if (!Array.isArray(settings.dashboardWidgets) || !settings.dashboardWidgets.length) settings.dashboardWidgets = [...DASHBOARD_WIDGETS]
        if (!Array.isArray(settings.bottomNav) || settings.bottomNav.length < 2) settings.bottomNav = [...DEFAULT_BOTTOM_NAV]
        // Settings/More swap: the old bottom-bar Settings slot becomes More. The Settings page opens from the top bar.
        if (settings.bottomNav.includes('/settings') && !settings.bottomNav.includes('/more')) {
          settings.bottomNav = settings.bottomNav.map(p => (p === '/settings' ? '/more' : p))
        }
        if (!Array.isArray(settings.playerControls) || !settings.playerControls.length) settings.playerControls = [...DEFAULT_PLAYER_CONTROLS]
        const player = { ...current.player, ...(p.player || {}) }
        // an interrupted session restores paused; the user chooses when to continue
        if (player.currentTrackId && (!player.queue || !player.queue.length)) player.queue = [player.currentTrackId]
        // listening modes: keep saved modes, add missing built-ins
        let listeningModes = Array.isArray(p.listeningModes) && p.listeningModes.length
          ? p.listeningModes.map(m => ({ ...m, settings: { ...m.settings } }))
          : DEFAULT_LISTENING_MODES.map(m => ({ ...m, settings: { ...m.settings } }))
        for (const def of DEFAULT_LISTENING_MODES) {
          if (!listeningModes.some(m => m.id === def.id)) listeningModes.push({ ...def, settings: { ...def.settings } })
        }
        return {
          ...current,
          ...p,
          tracks: p.tracks || current.tracks,
          videos: p.videos || current.videos,
          photos: p.photos || current.photos,
          videoQueue: p.videoQueue || current.videoQueue,
          deviceRoots: p.deviceRoots || current.deviceRoots,
          savedQueues: p.savedQueues || current.savedQueues,
          playbackProfiles: p.playbackProfiles || current.playbackProfiles,
          videoBookmarks: p.videoBookmarks || current.videoBookmarks,
          networkServers: p.networkServers || current.networkServers,
          smartCollections: p.smartCollections || current.smartCollections,
          listeningModes,
          schedules: p.schedules || current.schedules,
          recordingProjects: p.recordingProjects || current.recordingProjects,
          transferHistory: p.transferHistory || current.transferHistory,
          skipHistory: p.skipHistory || current.skipHistory,
          settings,
          player,
        }
      },
    }
  )
)
