export type MediaKind = 'audio' | 'video'

export interface Track {
  id: string
  name: string
  artist: string
  album: string
  genre: string
  duration: number
  url: string
  cover: string | null
  addedAt: number
  lastPlayedAt: number | null
  playCount: number
  favorite: boolean
  source?: 'picked' | 'device'
  fileId?: string
  /** Android MediaStore content URI (used for share, rename, delete, convert and private folder). */
  uri?: string
  rootId?: string
  path?: string
  fileName?: string
  size?: number
  format?: string
  lastModified?: number
  lastPosition?: number
  year?: number
  language?: string
  tags?: string[]
  fingerprint?: string
}

export type VideoCategory = 'movie' | 'series' | 'short'

export type VideoRepeat = 'off' | 'all' | 'one'

/** A picture from the device photo library (or picked in the browser). Never mixed into Movies or Music. */
export interface PhotoItem {
  id: string
  name: string
  fileName?: string
  url: string
  /** Android MediaStore content URI (used for share, delete and the photo stream). */
  uri?: string
  path?: string
  folder: string
  size?: number
  width?: number
  height?: number
  lastModified?: number
  addedAt: number
  favorite: boolean
  format?: string
  mime?: string
  source?: 'picked' | 'device'
  fileId?: string
  rootId?: string
}

export interface VideoItem {
  id: string
  name: string
  duration: number
  url: string
  thumbnail: string | null
  folder: string
  addedAt: number
  lastWatchedAt: number | null
  position: number
  favorite: boolean
  subtitleUrl: string | null
  source?: 'picked' | 'device'
  fileId?: string
  /** Android MediaStore content URI (used for share, rename, delete, convert and private folder). */
  uri?: string
  /** True when the file was moved to PLAYORA's app-private storage. */
  isPrivate?: boolean
  rootId?: string
  path?: string
  fileName?: string
  size?: number
  format?: string
  lastModified?: number
  width?: number
  height?: number
  subtitleName?: string
  availableSubtitles?: { name: string; url: string }[]
  /** Manual category correction. When unset, the category is chosen automatically. */
  manualCategory?: VideoCategory
  /** Time the last automatic thumbnail/duration attempt ran (stops repeated heavy probing). */
  thumbTriedAt?: number
  /** True when sidecar subtitle detection ran for this video (native or folder scan). */
  watched?: boolean
  tags?: string[]
  fingerprint?: string
  language?: string
  year?: number
}

export interface DeviceRoot {
  id: string
  name: string
  kind: 'folder' | 'sd' | 'picked' | 'native'
  addedAt: number
  persistent: boolean
  needsPermission?: boolean
}

export interface Playlist {
  id: string
  name: string
  trackIds: string[]
  /** Videos added to this playlist from the video file menu. */
  videoIds?: string[]
  createdAt: number
  updatedAt: number
  artwork?: string | null
  visibility?: 'private' | 'shared'
  sharePermission?: 'view' | 'suggest' | 'edit'
  sharedWith?: string[]
  suggestions?: PlaylistSuggestion[]
}

export interface PlaylistSuggestion {
  id: string
  from: string
  trackIds: string[]
  note?: string
  createdAt: number
}

export interface SavedQueue {
  id: string
  name: string
  trackIds: string[]
  index: number
  createdAt: number
}

export interface PlaybackProfile {
  id: string
  name: string
  speed: number
  equalizerPreset: string
  bassBoost: number
  volume: number
  headphoneProfile: string
}

export interface VideoBookmark {
  id: string
  videoId: string
  time: number
  label: string
  createdAt: number
}

export interface NetworkServer {
  id: string
  name: string
  type: 'webdav' | 'smb' | 'ftp' | 'dlna' | 'upnp' | 'chromecast'
  url: string
  username?: string
  addedAt: number
}

export interface SmartRule {
  kind: 'any' | 'music' | 'video'
  genre?: string
  artist?: string
  folder?: string
  tag?: string
  format?: string
  minYear?: number
  maxYear?: number
  minDuration?: number
  maxDuration?: number
  unplayed?: boolean
  favourite?: boolean
  missingArtwork?: boolean
}

export interface SmartCollection {
  id: string
  name: string
  rule: SmartRule
  createdAt: number
}

export interface ListeningMode {
  id: string
  name: string
  icon: string
  note: string
  builtin: boolean
  settings: Partial<AppSettings>
}

export interface PlaybackSchedule {
  id: string
  name: string
  kind: 'playlist' | 'queue' | 'favourites' | 'audiobook'
  refId?: string
  startTime: string // HH:MM
  days: number[] // 0 = Sunday
  mode: 'none' | 'morning' | 'evening'
  stopAfterMinutes: number | null
  shuffle: boolean
  remindOnly: boolean
  enabled: boolean
  lastRunDate?: string | null
  createdAt: number
}

export interface RecordingProject {
  id: string
  name: string
  note: string
  tracks: { name: string; gain: number; muted: boolean }[]
  soundboard: string[]
  createdAt: number
  updatedAt: number
}

export interface TransferRecord {
  id: string
  name: string
  kind: 'file' | 'folder' | 'playlist'
  direction: 'sent' | 'received'
  size: number
  files: number
  sha256: string
  verified: boolean
  status: 'done' | 'failed' | 'cancelled'
  ts: number
}

export interface SkipEvent {
  id: string
  ts: number
}

export interface AppSettings {
  theme: 'dark' | 'light' | 'high-contrast'
  accent: 'green' | 'blue' | 'pink'
  customAccent: string | null
  playbackSpeed: number
  sleepTimerMinutes: number | null
  equalizerPreset: string
  eqBands: number[]
  bassBoost: number
  volume: number
  language: string
  appLock: boolean
  appLockPin: string
  showLyrics: boolean
  fontScale: number
  largeControls: boolean
  simplifiedMode: boolean
  lowMemoryMode: boolean
  cacheEnabled: boolean
  voiceNav: boolean
  headphoneProfile: string
  outputProfile: string
  abLoopA: number | null
  abLoopB: number | null
  subtitleOffset: number
  dualSubtitles: boolean
  secondSubtitleUrl: string | null
  deviceOnboarded: boolean
  autoScan: boolean
  excludedFolders: string[]
  hiddenFolders: string[]
  lastScanAt: number | null
  pauseOnHeadphoneUnplug: boolean
  monoAudio: boolean
  resumePlayback: boolean
  autoNextEpisode: boolean
  /** Video player repeat mode: off, repeat all (queue) or repeat one (current video). */
  videoRepeat: VideoRepeat
  visualizerStyle: 'bars' | 'wave' | 'ring' | 'off'
  playerBackground: 'aurora' | 'midnight' | 'ember' | 'forest' | 'plain'
  dashboardWidgets: string[]
  quickControl: boolean
  lastBackupAt: number | null
  sleepFadeSeconds: number
  activeMode: string | null
  bottomNav: string[]
  playerControls: string[]
  gestures: { swipeSeek: boolean; doubleTapPlay: boolean; longPressFav: boolean }
  videoColour: { brightness: number; contrast: number; saturation: number; hue: number; sharpness: number; warmth: number }
  /** Extra Web Audio gain above 100% volume. 0 = normal, 1 = 200% (double gain). */
  volumeBoost: number
  /** y = saved vertical position of the subtitle centre inside the video picture (0 = top, 1 = bottom). */
  subtitlePrefs: { fontSize: number; position: 'bottom' | 'top' | 'center'; background: boolean; color: string; y?: number | null }
  /** Pause music when a video starts playing (audio focus). */
  pauseMusicOnVideo: boolean
  videoAudioOffsetMs: number
  /** Saved manual video brightness 0..1. null = follow the phone's system brightness. */
  videoBrightnessManual: number | null
  /** Legacy field, cleared on load. The OpenSubtitles API key lives only on the PLAYORA subtitle server. */
  opensubtitlesApiKey: string
  /** Optional OpenSubtitles account. Used for the account download quota. Stored on this device only. */
  opensubtitlesUsername: string
  opensubtitlesPassword: string
  /** Optional override for the PLAYORA subtitle proxy base URL. The proxy adds the OpenSubtitles Api-Key on the server. */
  opensubtitlesProxyUrl: string
  /** Preferred subtitle search language (ISO 639-1, for example en). */
  subtitleSearchLanguage: string
  /** Optional OpenAI-compatible AI service for Pro AI Translate. Set in hidden Developer options only. */
  aiEndpoint: string
  aiApiKey: string
  aiModel: string
}

export interface PlayerState {
  currentTrackId: string | null
  queue: string[]
  queueIndex: number
  isPlaying: boolean
  position: number
  duration: number
  shuffle: boolean
  repeat: 'off' | 'all' | 'one'
}

export interface Collection {
  id: string
  name: string
  trackIds: string[]
  videoIds: string[]
  createdAt: number
  isPrivate?: boolean
}

export interface WatchlistItem {
  id: string
  videoId: string
  addedAt: number
}

export interface Cue {
  start: number
  end: number
  text: string
}

export interface EqProfile {
  name: string
  bands: number[]
  bassBoost: number
}

export interface MediaSessionInfo {
  title: string
  artist: string
  album: string
  artwork: string | null
}
