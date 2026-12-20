// Device file access engine.
// Web build: File System Access API (folder access with remembered permission) where the
// browser supports it, plus a folder/file picker fallback (input[type=file]) for other browsers.
// Android MediaStore / iOS document picker are native bridges and are documented on the Status page.
import { useStore } from '../store'
import { uid } from './format'
import type { DeviceRoot, Track, VideoItem } from '../types'

export interface ScannedFile {
  rootId: string
  path: string
  name: string
  ext: string
  kind: 'audio' | 'video' | 'subtitle' | 'other'
  size: number
  lastModified: number
  file: File
  handle?: any
}

export const AUDIO_EXTS = ['mp3', 'wav', 'flac', 'aac', 'ogg', 'oga', 'm4a', 'wma', 'opus', 'aiff', 'aif', 'alac', 'mid', 'midi']
export const VIDEO_EXTS = ['mp4', 'mkv', 'avi', 'mov', 'webm', 'm4v', '3gp', 'ts', 'm2ts', 'flv', 'wmv', 'ogv']
export const SUBTITLE_EXTS = ['srt', 'vtt']

export const extOf = (name: string) => {
  const i = name.lastIndexOf('.')
  return i > 0 ? name.slice(i + 1).toLowerCase() : ''
}
export const kindOf = (name: string): ScannedFile['kind'] => {
  const e = extOf(name)
  if (AUDIO_EXTS.includes(e)) return 'audio'
  if (VIDEO_EXTS.includes(e)) return 'video'
  if (SUBTITLE_EXTS.includes(e)) return 'subtitle'
  return 'other'
}
export const fileIdOf = (rootId: string, path: string) => rootId + ':' + path
export const joinPath = (a: string, b: string) => (a ? a + '/' + b : b)
export const splitPath = (p: string) => {
  const i = p.lastIndexOf('/')
  return { parent: i >= 0 ? p.slice(0, i) : '', name: i >= 0 ? p.slice(i + 1) : p }
}
export const dirOf = (p: string) => splitPath(p).parent

const w = () => window as any
export const supportsDirPicker = () => typeof w().showDirectoryPicker === 'function'

// ---------- live registries (not persisted; handles are persisted in IndexedDB) ----------
const handleRegistry = new Map<string, any>()
const sessionRegistry = new Map<string, ScannedFile[]>()
const liveUrls = new Set<string>()
let enrichSeq = 0
const enrichToken = new Map<string, number>() // mediaId -> token of latest enrichment

function makeUrl(file: Blob): string {
  const u = URL.createObjectURL(file)
  liveUrls.add(u)
  return u
}

// ---------- IndexedDB for remembered folder handles ----------
const DB_NAME = 'playora-fs'
const STORE = 'roots'

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null)
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        try { req.result.createObjectStore(STORE, { keyPath: 'id' }) } catch {}
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch { resolve(null) }
  })
}

async function idbPut(rec: { id: string; handle: any }) {
  const db = await openDb()
  if (!db) return
  await new Promise<void>((res) => {
    try {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(rec)
      tx.oncomplete = () => res()
      tx.onerror = () => res()
    } catch { res() }
  })
}

async function idbDelete(id: string) {
  const db = await openDb()
  if (!db) return
  await new Promise<void>((res) => {
    try {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).delete(id)
      tx.oncomplete = () => res()
      tx.onerror = () => res()
    } catch { res() }
  })
}

async function idbGetAll(): Promise<{ id: string; handle: any }[]> {
  const db = await openDb()
  if (!db) return []
  return new Promise((res) => {
    try {
      const tx = db.transaction(STORE, 'readonly')
      const req = tx.objectStore(STORE).getAll()
      req.onsuccess = () => res(req.result || [])
      req.onerror = () => res([])
    } catch { res([]) }
  })
}

// ---------- helpers ----------
export function isUnderAny(relPath: string, folders: string[]): boolean {
  const p = relPath.toLowerCase()
  for (const raw of folders) {
    const f = raw.toLowerCase().replace(/^\/+|\/+$/g, '')
    if (!f) continue
    if (p === f || p.startsWith(f + '/')) return true
  }
  return false
}

function uniqueRootName(base: string): string {
  const names = new Set(useStore.getState().deviceRoots.map((r) => r.name))
  if (!names.has(base)) return base
  let i = 2
  while (names.has(base + ' (' + i + ')')) i++
  return base + ' (' + i + ')'
}

function parseName(fileName: string): { name: string; artist: string } {
  let name = fileName.replace(/\.[^.]+$/, '')
  let artist = 'Unknown Artist'
  if (name.includes(' - ')) {
    const i = name.indexOf(' - ')
    artist = name.slice(0, i).trim() || artist
    name = name.slice(i + 3).trim() || name
  }
  return { name, artist }
}

async function resolveDir(handle: any, path: string) {
  let dir = handle
  for (const seg of path.split('/').filter(Boolean)) dir = await dir.getDirectoryHandle(seg)
  return dir
}

// ---------- metadata probing ----------
export function probeAudio(url: string): Promise<number> {
  return new Promise((res) => {
    let done = false
    const a = new Audio()
    const finish = (d: number) => {
      if (done) return
      done = true
      try { a.removeAttribute('src'); a.load() } catch {}
      res(isFinite(d) && d > 0 ? d : 0)
    }
    const timer = setTimeout(() => finish(a.duration), 5000)
    a.preload = 'metadata'
    a.onloadedmetadata = () => { clearTimeout(timer); finish(a.duration) }
    a.onerror = () => { clearTimeout(timer); finish(0) }
    a.src = url
  })
}

export function probeVideo(url: string): Promise<{ duration: number; width: number; height: number; thumb: string | null }> {
  return new Promise((res) => {
    const v = document.createElement('video')
    v.preload = 'metadata'
    v.muted = true
    v.playsInline = true
    let done = false
    let meta = { duration: 0, width: 0, height: 0 }
    const finish = (thumb: string | null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      try { v.removeAttribute('src'); v.load() } catch {}
      res({ duration: meta.duration, width: meta.width, height: meta.height, thumb })
    }
    const timer = setTimeout(() => finish(null), 7000)
    v.onerror = () => finish(null)
    v.onloadedmetadata = () => {
      meta = { duration: isFinite(v.duration) ? v.duration : 0, width: v.videoWidth || 0, height: v.videoHeight || 0 }
      if (meta.duration <= 1 || meta.width === 0) { finish(null); return }
      try { v.currentTime = Math.min(1, meta.duration / 3) } catch { finish(null) }
    }
    v.onseeked = () => {
      try {
        const scale = Math.min(1, 160 / Math.max(1, meta.width))
        const c = document.createElement('canvas')
        c.width = Math.max(1, Math.round(meta.width * scale))
        c.height = Math.max(1, Math.round(meta.height * scale))
        c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height)
        finish(c.toDataURL('image/jpeg', 0.5))
      } catch { finish(null) }
    }
    v.src = url
  })
}

async function readId3(file: Blob): Promise<{ title?: string; artist?: string; album?: string; cover?: Blob }> {
  const out: { title?: string; artist?: string; album?: string; cover?: Blob } = {}
  try {
    const head = new Uint8Array(await file.slice(0, 10).arrayBuffer())
    if (head.length < 10 || head[0] !== 0x49 || head[1] !== 0x44 || head[2] !== 0x33) return out
    const ver = head[3]
    const size = (head[6] << 21) | (head[7] << 14) | (head[8] << 7) | head[9]
    if (size <= 0 || size > 6_000_000) return out
    const buf = new Uint8Array(await file.slice(0, 10 + size).arrayBuffer())
    const end = buf.length
    let off = 10
    const clean = (s: string) => s.replace(/\0/g, '').trim()
    const decodeText = (enc: number, bytes: Uint8Array) => {
      if (enc === 0) return clean(new TextDecoder('latin1').decode(bytes))
      if (enc === 1) {
        const be = bytes[0] === 0xFE && bytes[1] === 0xFF
        let s = ''
        for (let i = 2; i + 1 < bytes.length; i += 2) {
          const code = be ? (bytes[i] << 8) | bytes[i + 1] : (bytes[i + 1] << 8) | bytes[i]
          s += String.fromCharCode(code)
        }
        return clean(s)
      }
      if (enc === 2) {
        let s = ''
        for (let i = 0; i + 1 < bytes.length; i += 2) s += String.fromCharCode((bytes[i] << 8) | bytes[i + 1])
        return clean(s)
      }
      return clean(new TextDecoder('utf-8').decode(bytes))
    }
    while (off + 10 <= end) {
      const id = String.fromCharCode(buf[off], buf[off + 1], buf[off + 2], buf[off + 3])
      if (!/^[A-Z0-9]{4}$/.test(id)) break
      const fsize = ver >= 4
        ? (buf[off + 4] << 21) | (buf[off + 5] << 14) | (buf[off + 6] << 7) | buf[off + 7]
        : (buf[off + 4] << 24) | (buf[off + 5] << 16) | (buf[off + 6] << 8) | buf[off + 7]
      if (fsize <= 0 || off + 10 + fsize > end) break
      const data = buf.subarray(off + 10, off + 10 + fsize)
      if (id === 'TIT2') out.title = decodeText(data[0], data.subarray(1))
      else if (id === 'TPE1') out.artist = decodeText(data[0], data.subarray(1))
      else if (id === 'TALB') out.album = decodeText(data[0], data.subarray(1))
      else if (id === 'APIC') {
        const enc = data[0]
        let p = 1
        while (p < data.length && data[p] !== 0) p++
        const mime = new TextDecoder('latin1').decode(data.subarray(1, p))
        p += 2 // null terminator + picture type
        if (enc === 1 || enc === 2) {
          while (p + 1 < data.length && !(data[p] === 0 && data[p + 1] === 0)) p += 2
          p += 2
        } else {
          while (p < data.length && data[p] !== 0) p++
          p++
        }
        if (p < data.length) {
          const img = new Blob([data.subarray(p)], { type: mime && mime !== '-->' ? mime : 'image/jpeg' })
          if (img.size > 0 && img.size < 4_000_000) out.cover = img
        }
      }
      off += 10 + fsize
    }
  } catch {}
  return out
}

// ---------- scanning ----------
async function walkDir(dir: any, rootId: string, prefix: string, excluded: string[], out: ScannedFile[], counter: { n: number }) {
  if (counter.n > 8000) return
  try {
    for await (const entry of dir.values()) {
      if (counter.n > 8000) return
      const name: string = entry.name
      if (!name || name.startsWith('.')) continue
      const rel = joinPath(prefix, name)
      if (entry.kind === 'directory') {
        if (isUnderAny(rel, excluded)) continue
        await walkDir(entry, rootId, rel, excluded, out, counter)
      } else {
        try {
          const file: File = await entry.getFile()
          const kind = kindOf(name)
          counter.n++
          out.push({ rootId, path: rel, name, ext: extOf(name), kind, size: file.size, lastModified: file.lastModified, file, handle: entry })
        } catch {}
      }
    }
  } catch {}
}

function markNeedsPermission(rootId: string, value: boolean) {
  useStore.getState().updateDeviceRoot(rootId, { needsPermission: value })
}

function addRootToStore(root: DeviceRoot) {
  useStore.getState().addDeviceRoot(root)
}

export async function loadStoredRoots() {
  const persisted = await idbGetAll()
  for (const rec of persisted) {
    if (rec && rec.id && rec.handle) handleRegistry.set(rec.id, rec.handle)
  }
  // mark roots missing remembered access
  const roots = useStore.getState().deviceRoots
  for (const r of roots) {
    if (!r.persistent) continue
    const h = handleRegistry.get(r.id)
    if (!h) { markNeedsPermission(r.id, true); continue }
    try {
      const perm = await h.queryPermission({ mode: 'readwrite' })
      markNeedsPermission(r.id, perm !== 'granted')
    } catch { markNeedsPermission(r.id, true) }
  }
}

/** Remove device items that belong to roots which no longer exist. */
export function pruneStaleDeviceItems() {
  const s = useStore.getState()
  const rootIds = new Set(s.deviceRoots.map((r) => r.id))
  // Native MediaStore items (native-media root) are managed by utils/nativeMedia.ts.
  // Never prune them here, even when the saved deviceRoots list does not contain the root.
  const isNativeManaged = (x: { rootId?: string; fileId?: string }) =>
    x.rootId === 'native-media' || (x.fileId || '').startsWith('native:')
  const staleTracks = s.tracks.filter((t) => t.source === 'device' && !isNativeManaged(t) && (!t.rootId || !rootIds.has(t.rootId))).map((t) => t.id)
  const staleVideos = s.videos.filter((v) => v.source === 'device' && !isNativeManaged(v) && (!v.rootId || !rootIds.has(v.rootId))).map((v) => v.id)
  for (const id of staleTracks) s.removeTrack(id)
  for (const id of staleVideos) s.removeVideo(id)
}

async function scanRootInner(root: DeviceRoot, requestPerm: boolean): Promise<{ ok: boolean; count: number; error?: string }> {
  // Native (MediaStore / iOS library) items are imported by utils/nativeMedia.ts and stay until removed.
  if (root.kind === 'native') return { ok: true, count: 0 }
  const excluded = useStore.getState().settings.excludedFolders
  let files: ScannedFile[] = []
  if (root.persistent) {
    const h = handleRegistry.get(root.id)
    if (!h) { markNeedsPermission(root.id, true); return { ok: false, count: 0, error: 'Folder access is not remembered. Reconnect the folder.' } }
    try {
      let perm = await h.queryPermission({ mode: 'readwrite' })
      if (perm !== 'granted' && requestPerm) perm = await h.requestPermission({ mode: 'readwrite' })
      if (perm !== 'granted') { markNeedsPermission(root.id, true); return { ok: false, count: 0, error: 'Permission needed' } }
    } catch { markNeedsPermission(root.id, true); return { ok: false, count: 0, error: 'Permission needed' } }
    if (root.needsPermission) markNeedsPermission(root.id, false)
    await walkDir(h, root.id, '', excluded, files, { n: 0 })
  } else {
    files = sessionRegistry.get(root.id) || []
  }
  applyScan(root.id, files)
  return { ok: true, count: files.length }
}

let scanChain: Promise<unknown> = Promise.resolve()
function runExclusive<T>(fn: () => Promise<T>): Promise<T> {
  const p = scanChain.then(fn, fn)
  scanChain = p.then(() => undefined, () => undefined)
  return p
}

export function scanRoot(id: string, requestPerm = false) {
  return runExclusive(async () => {
    const root = useStore.getState().deviceRoots.find((r) => r.id === id)
    if (!root) return { ok: false, count: 0, error: 'Folder not found' }
    return scanRootInner(root, requestPerm)
  })
}

export function rescanAll(requestPerm = false): Promise<number> {
  return runExclusive(async () => {
    const roots = useStore.getState().deviceRoots
    let total = 0
    for (const r of roots) {
      const res = await scanRootInner(r, requestPerm)
      total += res.count
    }
    useStore.getState().setSettings({ lastScanAt: Date.now() })
    return total
  })
}

export function addFolderRootInteractive(kind: 'folder' | 'sd' = 'folder'): Promise<DeviceRoot> {
  return runExclusive(async () => {
    const picker = w().showDirectoryPicker
    if (typeof picker !== 'function') throw new Error('Folder access is not supported in this browser. Use "Select files" instead.')
    const handle = await picker({ id: 'playora-' + kind, mode: 'readwrite' })
    const id = uid()
    handleRegistry.set(id, handle)
    await idbPut({ id, handle })
    const root: DeviceRoot = { id, name: uniqueRootName(handle.name || 'Folder'), kind, addedAt: Date.now(), persistent: true }
    addRootToStore(root)
    await scanRootInner(root, false)
    useStore.getState().setSettings({ lastScanAt: Date.now() })
    return root
  })
}

/** Remembered-folder access re-grant. Must be called from a user gesture. */
export function grantRoot(id: string): Promise<boolean> {
  return runExclusive(async () => {
    const root = useStore.getState().deviceRoots.find((r) => r.id === id)
    if (!root) return false
    const h = handleRegistry.get(id)
    if (!h) return false
    try {
      let perm = await h.queryPermission({ mode: 'readwrite' })
      if (perm !== 'granted') perm = await h.requestPermission({ mode: 'readwrite' })
      if (perm !== 'granted') return false
    } catch { return false }
    markNeedsPermission(id, false)
    await scanRootInner(root, false)
    useStore.getState().setSettings({ lastScanAt: Date.now() })
    return true
  })
}

export function removeRoot(id: string) {
  return runExclusive(async () => {
    handleRegistry.delete(id)
    sessionRegistry.delete(id)
    await idbDelete(id)
    const s = useStore.getState()
    s.tracks.filter((t) => t.source === 'device' && t.rootId === id).forEach((t) => s.removeTrack(t.id))
    s.videos.filter((v) => v.source === 'device' && v.rootId === id).forEach((v) => s.removeVideo(v.id))
    s.removeDeviceRootMeta(id)
  })
}

/** Register a folder (webkitdirectory) or selected files as a session root (works in every browser). */
export function addSessionRoot(fileList: FileList | File[], opts: { name?: string } = {}): DeviceRoot | null {
  const arr = Array.from(fileList).filter((f) => {
    const k = kindOf(f.name)
    return k === 'audio' || k === 'video' || k === 'subtitle'
  })
  if (!arr.length) return null
  const fromFolder = arr.some((f) => !!((f as any).webkitRelativePath))
  let rootName = opts.name || 'Selected files'
  if (fromFolder) rootName = ((arr[0] as any).webkitRelativePath as string).split('/')[0] || 'Folder'
  const id = uid()
  const scanned: ScannedFile[] = arr.map((f) => {
    let rel = ((f as any).webkitRelativePath as string) || f.name
    if (fromFolder) rel = rel.split('/').slice(1).join('/') || f.name
    return { rootId: id, path: rel, name: f.name, ext: extOf(f.name), kind: kindOf(f.name), size: f.size, lastModified: f.lastModified, file: f }
  })
  sessionRegistry.set(id, scanned)
  const root: DeviceRoot = { id, name: uniqueRootName(rootName), kind: fromFolder ? 'folder' : 'picked', addedAt: Date.now(), persistent: false }
  addRootToStore(root)
  applyScan(id, scanned)
  useStore.getState().setSettings({ lastScanAt: Date.now() })
  return root
}

export function getRootHandle(id: string) { return handleRegistry.get(id) }
export function getSessionFiles(id: string) { return sessionRegistry.get(id) || [] }

// ---------- sync scanned files into the library ----------
function applyScan(rootId: string, files: ScannedFile[]) {
  const st = useStore.getState()
  const hidden = st.settings.hiddenFolders
  const visible = files.filter((f) => (f.kind === 'audio' || f.kind === 'video') && !isUnderAny(dirOf(f.path), hidden))
  const subs = files.filter((f) => f.kind === 'subtitle')
  const byFileId = new Map<string, ScannedFile>()
  for (const f of visible) byFileId.set(fileIdOf(rootId, f.path), f)

  // subtitle lookup per video
  const subsFor = (f: ScannedFile): { name: string; file: File }[] => {
    const dir = dirOf(f.path)
    const base = f.name.replace(/\.[^.]+$/, '').toLowerCase()
    return subs.filter((s) => {
      if (dirOf(s.path) !== dir) return false
      const sb = s.name.replace(/\.[^.]+$/, '').toLowerCase()
      return sb === base || sb.startsWith(base + '.') || sb.startsWith(base + '_') || sb.startsWith(base + '-')
    }).map((s) => ({ name: s.name, file: s.file }))
  }

  const seen = new Set<string>()
  const trackPatch = new Map<string, Partial<Track>>()
  const videoPatch = new Map<string, Partial<VideoItem>>()
  const removedTrackIds = new Set<string>()
  const removedVideoIds = new Set<string>()
  const queue: { kind: 'audio' | 'video'; id: string; url: string; file: File }[] = []
  const playingTrack = st.player.currentTrackId
  const playingVideo = st.currentVideoId

  for (const t of st.tracks) {
    if (t.source !== 'device' || t.rootId !== rootId || !t.fileId) continue
    const f = byFileId.get(t.fileId)
    if (!f) { removedTrackIds.add(t.id); continue }
    seen.add(t.fileId)
    const changed = !liveUrls.has(t.url) || t.size !== f.size || t.lastModified !== f.lastModified || t.path !== f.path
    if (changed) {
      const url = makeUrl(f.file)
      if (liveUrls.has(t.url) && t.id !== playingTrack) URL.revokeObjectURL(t.url)
      trackPatch.set(t.id, { url, size: f.size, lastModified: f.lastModified, path: f.path, fileName: f.name, format: f.ext, name: parseName(f.name).name, artist: parseName(f.name).artist })
      queue.push({ kind: 'audio', id: t.id, url, file: f.file })
    }
  }
  for (const v of st.videos) {
    if (v.source !== 'device' || v.rootId !== rootId || !v.fileId) continue
    const f = byFileId.get(v.fileId)
    if (!f) { removedVideoIds.add(v.id); continue }
    seen.add(v.fileId)
    const changed = !liveUrls.has(v.url) || v.size !== f.size || v.lastModified !== f.lastModified || v.path !== f.path
    const patch: Partial<VideoItem> = {}
    let url = v.url
    if (changed) {
      url = makeUrl(f.file)
      if (liveUrls.has(v.url) && v.id !== playingVideo) URL.revokeObjectURL(v.url)
      Object.assign(patch, { url, size: f.size, lastModified: f.lastModified, path: f.path, fileName: f.name, format: f.ext, name: f.name.replace(/\.[^.]+$/, ''), folder: dirOf(f.path) || 'Files' })
      queue.push({ kind: 'video', id: v.id, url, file: f.file })
    }
    // subtitles (only rebuild URLs when the set changed or url not live)
    const sibs = subsFor(f)
    const names = sibs.map((s) => s.name).join('|')
    const curNames = (v.availableSubtitles || []).map((s) => s.name).join('|')
    const curLive = (v.availableSubtitles || []).every((s) => liveUrls.has(s.url))
    if (names !== curNames || (!curLive && sibs.length > 0)) {
      const avail = sibs.map((s) => ({ name: s.name, url: makeUrl(s.file) }))
      patch.availableSubtitles = avail
      patch.subtitleUrl = avail[0]?.url ?? null
      patch.subtitleName = avail[0]?.name
    }
    if (Object.keys(patch).length) videoPatch.set(v.id, patch)
  }

  const now = Date.now()
  const newTracks: Track[] = []
  const newVideos: VideoItem[] = []
  for (const [fid, f] of byFileId) {
    if (seen.has(fid)) continue
    const url = makeUrl(f.file)
    if (f.kind === 'audio') {
      const p = parseName(f.name)
      const t: Track = {
        id: uid(), name: p.name, artist: p.artist, album: 'Unknown Album', genre: 'Unknown', duration: 0, url, cover: null,
        addedAt: now, lastPlayedAt: null, playCount: 0, favorite: false,
        source: 'device', fileId: fid, rootId, path: f.path, fileName: f.name, size: f.size, format: f.ext, lastModified: f.lastModified,
      }
      newTracks.push(t)
      queue.push({ kind: 'audio', id: t.id, url, file: f.file })
    } else {
      const sibs = subsFor(f)
      const avail = sibs.map((s) => ({ name: s.name, url: makeUrl(s.file) }))
      const v: VideoItem = {
        id: uid(), name: f.name.replace(/\.[^.]+$/, ''), duration: 0, url, thumbnail: null, folder: dirOf(f.path) || 'Files',
        addedAt: now, lastWatchedAt: null, position: 0, favorite: false, subtitleUrl: avail[0]?.url ?? null, subtitleName: avail[0]?.name,
        availableSubtitles: avail,
        source: 'device', fileId: fid, rootId, path: f.path, fileName: f.name, size: f.size, format: f.ext, lastModified: f.lastModified,
      }
      newVideos.push(v)
      queue.push({ kind: 'video', id: v.id, url, file: f.file })
    }
  }

  if (seen.size === 0 && removedTrackIds.size === 0 && removedVideoIds.size === 0 && newTracks.length === 0 && newVideos.length === 0) return

  const tracks = [
    ...st.tracks.filter((t) => !removedTrackIds.has(t.id)).map((t) => (trackPatch.has(t.id) ? { ...t, ...trackPatch.get(t.id)! } : t)),
    ...newTracks,
  ]
  const videos = [
    ...st.videos.filter((v) => !removedVideoIds.has(v.id)).map((v) => (videoPatch.has(v.id) ? { ...v, ...videoPatch.get(v.id)! } : v)),
    ...newVideos,
  ]
  const set = {
    tracks, videos,
    playlists: removedTrackIds.size ? st.playlists.map((p) => ({ ...p, trackIds: p.trackIds.filter((x) => !removedTrackIds.has(x)) })) : st.playlists,
    collections: st.collections.map((c) => ({
      ...c,
      trackIds: c.trackIds.filter((x) => !removedTrackIds.has(x)),
      videoIds: c.videoIds.filter((x) => !removedVideoIds.has(x)),
    })),
    watchlist: removedVideoIds.size ? st.watchlist.filter((x) => !removedVideoIds.has(x.videoId)) : st.watchlist,
  }
  useStore.setState(set)
  if (queue.length) enqueueEnrich(queue)
}

// ---------- background enrichment (duration, tags, cover, thumbnails) ----------
let enrichQueue: { kind: 'audio' | 'video'; id: string; url: string; file: File }[] = []
let enrichRunning = false

function enqueueEnrich(jobs: { kind: 'audio' | 'video'; id: string; url: string; file: File }[]) {
  for (const j of jobs) enrichToken.set(j.id, ++enrichSeq)
  enrichQueue.push(...jobs)
  if (!enrichRunning) void runEnrich()
}

async function runEnrich() {
  enrichRunning = true
  while (enrichQueue.length) {
    const job = enrichQueue.shift()!
    try { await enrichOne(job) } catch {}
  }
  enrichRunning = false
}

async function enrichOne(job: { kind: 'audio' | 'video'; id: string; url: string; file: File }) {
  const token = enrichToken.get(job.id)
  if (job.kind === 'audio') {
    const t = useStore.getState().tracks.find((x) => x.id === job.id)
    if (!t || t.url !== job.url) return
    const [tags, duration] = await Promise.all([readId3(job.file), probeAudio(job.url)])
    if (enrichToken.get(job.id) !== token) return
    const cur = useStore.getState().tracks.find((x) => x.id === job.id)
    if (!cur || cur.url !== job.url) return
    const patch: Partial<Track> = {}
    if (tags.title) patch.name = tags.title
    if (tags.artist) patch.artist = tags.artist
    if (tags.album) patch.album = tags.album
    if (tags.cover) patch.cover = makeUrl(tags.cover)
    if (duration > 0) patch.duration = duration
    if (Object.keys(patch).length) useStore.getState().updateTrack(job.id, patch)
  } else {
    const v0 = useStore.getState().videos.find((x) => x.id === job.id)
    if (!v0 || v0.url !== job.url) return
    const info = await probeVideo(job.url)
    if (enrichToken.get(job.id) !== token) return
    const cur = useStore.getState().videos.find((x) => x.id === job.id)
    if (!cur || cur.url !== job.url) return
    const patch: Partial<VideoItem> = {}
    if (info.duration > 0) patch.duration = info.duration
    if (info.width > 0) { patch.width = info.width; patch.height = info.height }
    if (info.thumb) patch.thumbnail = info.thumb
    if (Object.keys(patch).length) useStore.getState().updateVideo(job.id, patch)
  }
}

// ---------- direct file operations (need persistent folder access) ----------
async function writeFileToDir(dir: any, name: string, file: File) {
  const fh = await dir.getFileHandle(name, { create: true })
  const wr = await fh.createWritable()
  await wr.write(file)
  await wr.close()
}

async function copyDirHandle(srcDir: any, dstDir: any, name: string) {
  const target = await dstDir.getDirectoryHandle(name, { create: true })
  for await (const e of srcDir.values()) {
    if (e.kind === 'directory') await copyDirHandle(e, target, e.name)
    else await writeFileToDir(target, e.name, await e.getFile())
  }
}

export async function entryToFile(rootId: string, path: string, isDir: boolean): Promise<File | null> {
  if (isDir) return null
  const h = handleRegistry.get(rootId)
  if (h) {
    try {
      const { parent, name } = splitPath(path)
      const dir = await resolveDir(h, parent)
      const fh = await dir.getFileHandle(name)
      return await fh.getFile()
    } catch { return null }
  }
  const f = sessionRegistry.get(rootId)?.find((x) => x.path === path)
  return f ? f.file : null
}

function requireHandle(rootId: string): any {
  const h = handleRegistry.get(rootId)
  if (!h) throw new Error('This folder is not connected with folder access. Use "Add folder" (Chrome or Edge) to change files. You can still play, share and inspect files selected manually.')
  return h
}

export async function renameEntry(rootId: string, path: string, newName: string, isDir: boolean) {
  const h = requireHandle(rootId)
  const clean = newName.trim()
  if (!clean || /[\\/:*?"<>|]/.test(clean)) throw new Error('Enter a valid name without \\ / : * ? " < > |')
  const { parent, name } = splitPath(path)
  if (clean === name) return
  const dir = await resolveDir(h, parent)
  const entry = isDir ? await dir.getDirectoryHandle(name) : await dir.getFileHandle(name)
  try {
    if (typeof entry.move === 'function') { await entry.move(clean); return }
  } catch {}
  if (isDir) {
    await copyDirHandle(entry, dir, clean)
    await dir.removeEntry(name, { recursive: true })
  } else {
    await writeFileToDir(dir, clean, await entry.getFile())
    await dir.removeEntry(name)
  }
}

export async function deleteEntry(rootId: string, path: string, isDir: boolean) {
  const h = requireHandle(rootId)
  const { parent, name } = splitPath(path)
  const dir = await resolveDir(h, parent)
  await dir.removeEntry(name, { recursive: isDir })
}

export async function createFolder(rootId: string, parentPath: string, name: string) {
  const h = requireHandle(rootId)
  const clean = name.trim()
  if (!clean || /[\\/:*?"<>|]/.test(clean)) throw new Error('Enter a valid folder name without \\ / : * ? " < > |')
  const dir = await resolveDir(h, parentPath)
  try {
    await dir.getDirectoryHandle(clean, { create: true })
  } catch {
    throw new Error('A folder with this name already exists.')
  }
}

export function pickTargetDirectory(): Promise<any> {
  const picker = w().showDirectoryPicker
  if (typeof picker !== 'function') return Promise.reject(new Error('Folder destination picker is not supported in this browser.'))
  return picker({ id: 'playora-target', mode: 'readwrite' })
}

export async function copyEntryToDir(rootId: string, path: string, isDir: boolean, targetDir: any) {
  const h = requireHandle(rootId)
  const { parent, name } = splitPath(path)
  const dir = await resolveDir(h, parent)
  if (isDir) {
    const d = await dir.getDirectoryHandle(name)
    await copyDirHandle(d, targetDir, name)
  } else {
    const fh = await dir.getFileHandle(name)
    await writeFileToDir(targetDir, name, await fh.getFile())
  }
}

export async function removeEntryAt(rootId: string, path: string, isDir: boolean) {
  await deleteEntry(rootId, path, isDir)
}

/** Share files with the Web Share API when the device supports it. Falls back to downloading. */
export async function shareFiles(files: File[], title: string): Promise<'shared' | 'downloaded'> {
  const nav = navigator as any
  try {
    if (typeof nav.share === 'function' && typeof nav.canShare === 'function' && nav.canShare({ files })) {
      await nav.share({ files, title })
      return 'shared'
    }
  } catch (e: any) {
    if (e && e.name === 'AbortError') return 'shared'
  }
  for (const f of files) {
    const u = URL.createObjectURL(f)
    const a = document.createElement('a')
    a.href = u
    a.download = f.name
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(u), 5000)
  }
  return 'downloaded'
}

/** Find the library item that belongs to a root file. */
export function findMediaByFile(rootId: string, path: string, kind: 'audio' | 'video'): { id: string; favorite: boolean; kind: 'audio' | 'video' } | null {
  const fid = fileIdOf(rootId, path)
  const s = useStore.getState()
  if (kind === 'audio') {
    const t = s.tracks.find((x) => x.fileId === fid)
    return t ? { id: t.id, favorite: t.favorite, kind } : null
  }
  const v = s.videos.find((x) => x.fileId === fid)
  return v ? { id: v.id, favorite: v.favorite, kind } : null
}

// ---------- directory listing for the File Manager ----------
export interface FsEntry {
  name: string
  path: string
  isDir: boolean
  kind: 'dir' | 'audio' | 'video' | 'subtitle' | 'other'
  size?: number
  lastModified?: number
  file?: File
  handle?: any
}

export async function listDirectory(root: DeviceRoot, dirPath: string): Promise<FsEntry[]> {
  const h = handleRegistry.get(root.id)
  if (h && root.persistent) {
    const dir = await resolveDir(h, dirPath)
    const out: FsEntry[] = []
    try {
      for await (const e of dir.values()) {
        if (!e.name || e.name.startsWith('.')) continue
        const path = joinPath(dirPath, e.name)
        if (e.kind === 'directory') {
          out.push({ name: e.name, path, isDir: true, kind: 'dir', handle: e })
        } else {
          try {
            const f: File = await e.getFile()
            out.push({ name: e.name, path, isDir: false, kind: kindOf(e.name), size: f.size, lastModified: f.lastModified, file: f, handle: e })
          } catch {}
        }
      }
    } catch (err: any) {
      throw new Error(err?.message || 'Cannot read this folder.')
    }
    return out
  }
  const files = sessionRegistry.get(root.id) || []
  const prefix = dirPath ? dirPath + '/' : ''
  const dirs = new Set<string>()
  const out: FsEntry[] = []
  for (const f of files) {
    if (prefix && !f.path.startsWith(prefix)) continue
    const rest = f.path.slice(prefix.length)
    const idx = rest.indexOf('/')
    if (idx >= 0) dirs.add(rest.slice(0, idx))
    else out.push({ name: f.name, path: f.path, isDir: false, kind: f.kind, size: f.size, lastModified: f.lastModified, file: f.file })
  }
  return [
    ...Array.from(dirs).sort((a, b) => a.localeCompare(b)).map((d) => ({ name: d, path: joinPath(dirPath, d), isDir: true, kind: 'dir' as const })),
    ...out,
  ]
}
