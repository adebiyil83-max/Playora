// Backup and recovery: playlists, playback history, settings, library metadata.
// Optional encrypted export uses Web Crypto (AES-GCM + PBKDF2, see utils/crypto.ts).
import { useStore } from '../store'
import { encryptText, decryptText } from './crypto'
import type { Playlist, Track, VideoItem, AppSettings, SavedQueue, PlaybackProfile, VideoBookmark, Collection, WatchlistItem } from '../types'
import { isNative, nativePickIosDocuments } from './native'

export type BackupKind = 'playlists' | 'history' | 'settings' | 'library' | 'all'

export interface BackupPayload {
  app: 'PLAYORA'
  version: 1
  kind: BackupKind
  exportedAt: number
  data: Record<string, any>
}

export interface LibraryMetaTrack {
  id: string; name: string; artist: string; album: string; genre: string; duration: number
  favorite: boolean; fileId?: string; rootId?: string; path?: string; fileName?: string; size?: number; format?: string
}
export interface LibraryMetaVideo {
  id: string; name: string; duration: number; folder: string; favorite: boolean; watched?: boolean
  position: number; fileId?: string; rootId?: string; path?: string; fileName?: string; size?: number; format?: string
}

export const BACKUP_NOTE = 'Backups hold lists, settings, history and file metadata. Audio and video files are not included. After a restore, reconnect your device folders to play files again.'

export function buildBackup(kind: BackupKind): BackupPayload {
  const s = useStore.getState()
  const data: Record<string, any> = {}
  if (kind === 'playlists' || kind === 'all') data.playlists = s.playlists
  if (kind === 'history' || kind === 'all') data.playHistory = s.playHistory
  if (kind === 'settings' || kind === 'all') data.settings = s.settings
  if (kind === 'library' || kind === 'all') {
    data.library = {
      tracks: s.tracks.map((t): LibraryMetaTrack => ({
        id: t.id, name: t.name, artist: t.artist, album: t.album, genre: t.genre, duration: t.duration,
        favorite: t.favorite, fileId: t.fileId, rootId: t.rootId, path: t.path, fileName: t.fileName, size: t.size, format: t.format,
      })),
      videos: s.videos.map((v): LibraryMetaVideo => ({
        id: v.id, name: v.name, duration: v.duration, folder: v.folder, favorite: v.favorite, watched: v.watched,
        position: v.position, fileId: v.fileId, rootId: v.rootId, path: v.path, fileName: v.fileName, size: v.size, format: v.format,
      })),
    }
  }
  if (kind === 'all') {
    data.savedQueues = s.savedQueues
    data.playbackProfiles = s.playbackProfiles
    data.videoBookmarks = s.videoBookmarks
    data.collections = s.collections
    data.watchlist = s.watchlist
    data.deviceRoots = s.deviceRoots.map(r => ({ id: r.id, name: r.name, kind: r.kind, addedAt: r.addedAt, persistent: r.persistent }))
  }
  return { app: 'PLAYORA', version: 1, kind, exportedAt: Date.now(), data }
}

export function downloadText(filename: string, text: string, mime = 'application/json') {
  const blob = new Blob([text], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

export function fileStamp(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`
}

export async function exportPlain(kind: BackupKind): Promise<void> {
  const payload = buildBackup(kind)
  downloadText(`playora-${kind}-${fileStamp()}.json`, JSON.stringify(payload, null, 2))
  useStore.getState().setSettings({ lastBackupAt: Date.now() })
}

export async function exportEncrypted(kind: BackupKind, pin: string): Promise<string> {
  if (pin.length < 4) throw new Error('Use a PIN with at least 4 characters.')
  const payload = buildBackup(kind)
  const blob = await encryptText(pin, JSON.stringify(payload))
  const text = JSON.stringify({ app: 'PLAYORA', version: 1, encrypted: true, algorithm: 'AES-GCM/PBKDF2', exportedAt: Date.now(), kind, blob }, null, 2)
  downloadText(`playora-${kind}-${fileStamp()}.playora.enc.json`, text)
  useStore.getState().setSettings({ lastBackupAt: Date.now() })
  return text
}

export async function readBackupFile(file: File, pin?: string): Promise<BackupPayload> {
  const text = await file.text()
  let parsed: any
  try { parsed = JSON.parse(text) } catch { throw new Error('This file is not a PLAYORA backup (invalid JSON).') }
  if (parsed && parsed.encrypted) {
    if (!pin) throw new Error('This backup is encrypted. Enter its PIN first.')
    let inner: any
    try { inner = JSON.parse(await decryptText(pin, String(parsed.blob || ''))) } catch { throw new Error('Wrong PIN, or the backup file is damaged.') }
    return validateBackup(inner)
  }
  return validateBackup(parsed)
}

export function validateBackup(raw: any): BackupPayload {
  if (!raw || raw.app !== 'PLAYORA' || typeof raw.data !== 'object' || raw.data === null) {
    throw new Error('This file is not a PLAYORA backup.')
  }
  if (raw.version !== 1) throw new Error('This backup version is not supported.')
  return raw as BackupPayload
}

export interface RestoreResult {
  message: string
  warnings: string[]
}

const arr = <T,>(v: any): T[] => (Array.isArray(v) ? (v as T[]) : [])

/** Restore a backup. mode = 'merge' keeps current data and adds missing items; 'replace' overwrites that section. */
export function applyBackup(payload: BackupPayload, mode: 'merge' | 'replace'): RestoreResult {
  const s = useStore.getState()
  const d = payload.data || {}
  const warnings: string[] = []
  const done: string[] = []
  const patch: Record<string, any> = {}

  // playlists
  if (Array.isArray(d.playlists)) {
    const incoming = arr<Playlist>(d.playlists).filter(p => p && typeof p.id === 'string' && Array.isArray(p.trackIds))
    if (mode === 'replace') { patch.playlists = incoming; done.push(`${incoming.length} playlists`) }
    else {
      const ids = new Set(s.playlists.map(p => p.id))
      const names = new Set(s.playlists.map(p => p.name.toLowerCase()))
      const add: Playlist[] = []
      for (const p of incoming) if (!ids.has(p.id) && !names.has(p.name.toLowerCase())) add.push(p)
      if (add.length) { patch.playlists = [...s.playlists, ...add]; done.push(`${add.length} new playlists (merged)`) }
      else done.push('playlists already present')
    }
  }
  // history
  if (Array.isArray(d.playHistory)) {
    const incoming = arr<{ id: string; kind: 'audio' | 'video'; ts: number }>(d.playHistory).filter(e => e && typeof e.ts === 'number')
    if (mode === 'replace') { patch.playHistory = incoming.slice(-1000); done.push(`${incoming.length} history entries`) }
    else {
      const seen = new Set(s.playHistory.map(e => `${e.id}|${e.ts}`))
      const add = incoming.filter(e => !seen.has(`${e.id}|${e.ts}`))
      patch.playHistory = [...s.playHistory, ...add].sort((a, b) => a.ts - b.ts).slice(-1000)
      done.push(`${add.length} history entries (merged)`)
    }
  }
  // settings
  if (d.settings && typeof d.settings === 'object') {
    const incoming = d.settings as Partial<AppSettings>
    const cur = s.settings
    const next: AppSettings = { ...cur }
    for (const key of Object.keys(incoming) as (keyof AppSettings)[]) {
      // keep device/scan state of this device; restore preferences
      if (key === 'lastScanAt' || key === 'deviceOnboarded' || key === 'excludedFolders' || key === 'hiddenFolders') continue
      if (typeof incoming[key] === typeof cur[key] || cur[key] === null || incoming[key] === null) {
        (next as any)[key] = incoming[key]
      }
    }
    patch.settings = next
    done.push('settings')
  }
  // queues, profiles, bookmarks, collections, watchlist (full backup)
  const mergeById = <T extends { id: string }>(cur: T[], incoming: any): T[] | null => {
    const list = arr<T>(incoming).filter(x => x && typeof x.id === 'string')
    if (!list.length && !Array.isArray(incoming)) return null
    if (mode === 'replace') return list
    const ids = new Set(cur.map(x => x.id))
    return [...cur, ...list.filter(x => !ids.has(x.id))]
  }
  if (Array.isArray(d.savedQueues)) { const v = mergeById<SavedQueue>(s.savedQueues, d.savedQueues); if (v) { patch.savedQueues = v; done.push('saved queues') } }
  if (Array.isArray(d.playbackProfiles)) { const v = mergeById<PlaybackProfile>(s.playbackProfiles, d.playbackProfiles); if (v) { patch.playbackProfiles = v; done.push('playback profiles') } }
  if (Array.isArray(d.videoBookmarks)) { const v = mergeById<VideoBookmark>(s.videoBookmarks, d.videoBookmarks); if (v) { patch.videoBookmarks = v; done.push('video bookmarks') } }
  if (Array.isArray(d.collections)) { const v = mergeById<Collection>(s.collections, d.collections); if (v) { patch.collections = v; done.push('collections') } }
  if (Array.isArray(d.watchlist)) { const v = mergeById<WatchlistItem>(s.watchlist, d.watchlist); if (v) { patch.watchlist = v; done.push('watchlist') } }

  // library metadata: match existing items by fileId / path / fileName / name and patch metadata
  if (d.library && typeof d.library === 'object') {
    const metaTracks = arr<LibraryMetaTrack>(d.library.tracks)
    const metaVideos = arr<LibraryMetaVideo>(d.library.videos)
    const keyOf = (x: { fileId?: string; path?: string; fileName?: string; name?: string }) => x.fileId || x.path || x.fileName || x.name || ''
    const tMap = new Map<string, LibraryMetaTrack>()
    metaTracks.forEach(t => { const k = keyOf(t); if (k) tMap.set(k, t) })
    const vMap = new Map<string, LibraryMetaVideo>()
    metaVideos.forEach(v => { const k = keyOf(v); if (k) vMap.set(k, v) })
    let matchedT = 0, matchedV = 0
    const tracks: Track[] = s.tracks.map(t => {
      const m = tMap.get(keyOf(t))
      if (!m) return t
      matchedT++
      return {
        ...t,
        name: m.name || t.name, artist: m.artist || t.artist, album: m.album || t.album, genre: m.genre || t.genre,
        favorite: typeof m.favorite === 'boolean' ? m.favorite : t.favorite,
      }
    })
    if (matchedT) patch.tracks = tracks
    const videos: VideoItem[] = s.videos.map(v => {
      const m = vMap.get(keyOf(v))
      if (!m) return v
      matchedV++
      return {
        ...v,
        name: m.name || v.name, folder: m.folder || v.folder,
        favorite: typeof m.favorite === 'boolean' ? m.favorite : v.favorite,
        watched: typeof m.watched === 'boolean' ? m.watched : v.watched,
        position: typeof m.position === 'number' && mode === 'replace' ? m.position : v.position,
      }
    })
    if (matchedV) patch.videos = videos
    const totalMeta = metaTracks.length + metaVideos.length
    done.push(`metadata for ${matchedT + matchedV} of ${totalMeta} library items`)
    if (totalMeta > matchedT + matchedV) warnings.push('Some library items in the backup are not on this device. Reconnect the folders that hold them, then import the library metadata again.')
  }

  if (!done.length) warnings.push('The backup file did not contain data this app can restore.')
  useStore.setState(patch)
  return { message: done.length ? 'Restored: ' + done.join(', ') + '.' : 'Nothing was restored.', warnings }
}

/** Optional cloud backup: upload an encrypted backup to a WebDAV folder. Needs a server that allows CORS. */
export async function uploadBackupWebDav(opts: { url: string; username: string; password: string; kind: BackupKind; pin: string }): Promise<string> {
  const url = opts.url.trim().replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(url)) throw new Error('Enter a full WebDAV address that starts with http:// or https://')
  const blob = await encryptText(opts.pin, JSON.stringify(buildBackup(opts.kind)))
  const body = JSON.stringify({ app: 'PLAYORA', version: 1, encrypted: true, algorithm: 'AES-GCM/PBKDF2', exportedAt: Date.now(), kind: opts.kind, blob })
  const name = `playora-backup-${fileStamp()}.playora.enc.json`
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (opts.username) headers.Authorization = 'Basic ' + btoa(unescape(encodeURIComponent(opts.username + ':' + opts.password)))
  let res: Response
  try {
    res = await fetch(url + '/' + name, { method: 'PUT', headers, body })
  } catch {
    throw new Error('Could not reach the server from this browser. Check the address, the network, and that the server allows cross-origin requests (CORS).')
  }
  if (!res.ok) throw new Error(`The server refused the upload (HTTP ${res.status}).`)
  useStore.getState().setSettings({ lastBackupAt: Date.now() })
  return name
}

export { isNative, nativePickIosDocuments }
