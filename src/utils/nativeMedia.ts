// Import device media through the native bridge (Android MediaStore / iOS library).
// The scan saves every item first, then builds thumbnails and missing durations in the
// background so a slow video never blocks the library from showing results.
import { useStore } from '../store'
import { uid } from './format'
import {
  hasNative, nativeGetCachedThumbnail, nativeGetDiagnostics, nativeInvalidateMediaThumbnail,
  nativeMediaThumbnail, nativeOpenSettings, nativeRequestPermission, nativeScanMedia, nativeStreamUrl,
  type NativeMediaItem, type NativeScanDiagnostics,
} from './native'
import { probeAudio, probeVideo } from './device'
import type { DeviceRoot, Track, VideoItem } from '../types'

export const NATIVE_ROOT_ID = 'native-media'

export interface NativeScanState {
  phase: 'idle' | 'requesting' | 'scanning' | 'enriching' | 'done' | 'error'
  kind: 'audio' | 'video' | 'all'
  message: string
  detail: string
  found: { audio: number; video: number }
  added: { audio: number; video: number }
  progress: { done: number; total: number }
  ok: boolean
  permissionDenied: boolean
  diagnostics: NativeScanDiagnostics | null
}

let scanState: NativeScanState = {
  phase: 'idle', kind: 'all', message: '', detail: '',
  found: { audio: 0, video: 0 }, added: { audio: 0, video: 0 },
  progress: { done: 0, total: 0 }, ok: false, permissionDenied: false, diagnostics: null,
}
const scanListeners = new Set<() => void>()

export function getNativeScanState(): NativeScanState {
  return scanState
}

export function subscribeNativeScan(fn: () => void): () => void {
  scanListeners.add(fn)
  return () => { scanListeners.delete(fn) }
}

function setScan(patch: Partial<NativeScanState>) {
  scanState = { ...scanState, ...patch }
  scanListeners.forEach((fn) => { try { fn() } catch { /* ignore */ } })
}

export { nativeOpenSettings }

const extOf = (name: string) => {
  const i = name.lastIndexOf('.')
  return i > 0 ? name.slice(i + 1).toLowerCase() : ''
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

function folderOf(item: NativeMediaItem): string {
  if (item.bucket) return item.bucket
  if (item.path && item.path.includes('/')) {
    const p = item.path
    const last = p.lastIndexOf('/')
    if (last > 0) {
      const prev = p.lastIndexOf('/', last - 1)
      return p.slice(prev + 1, last) || 'Device media'
    }
  }
  return 'Device media'
}

export function describeDiagnostics(d: NativeScanDiagnostics | null): string {
  if (!d) return ''
  const parts: string[] = []
  const p = d.permission
  if (p?.limitedAccess) parts.push('Limited access: Android lets PLAYORA read only the videos you selected.')
  if (d.sdk) parts.push('Android SDK ' + d.sdk)
  if (d.volumes?.length) parts.push(`${d.volumes.length} storage volume(s): ${d.volumes.join(', ')}`)
  if (typeof d.videoTableCount === 'number') parts.push(`${d.videoTableCount} rows from the video library`)
  if (typeof d.filesFallbackCount === 'number') parts.push(`${d.filesFallbackCount} from the files fallback`)
  if (typeof d.audioCount === 'number') parts.push(`${d.audioCount} music files`)
  if (d.errors?.length) parts.push('Scan notes: ' + d.errors.slice(0, 3).join(' | '))
  return parts.join(' · ')
}

function permissionDetail(diag: NativeScanDiagnostics | null): string {
  const p: any = diag?.permission
  if (!p) return ''
  const parts: string[] = []
  if (Array.isArray(p.missing) && p.missing.length) {
    const short = p.missing.map((m: string) => String(m).replace('android.permission.', ''))
    parts.push('Missing permission: ' + short.join(', '))
  }
  if (p.readMediaVisualUserSelected && !p.readMediaVideo) {
    parts.push('Android is in "selected photos and videos" mode. Choose "Allow all" or select the videos you want.')
  }
  parts.push(`Android SDK ${p.sdk ?? '?'}`)
  parts.push('If the dialog does not show, open Settings → Apps → PLAYORA → Permissions and allow Photos and videos.')
  return parts.join(' · ')
}

export function nativeMediaSupported(): boolean {
  return hasNative('queryMediaStore') || hasNative('scanMediaStore') || hasNative('startScanMediaStore')
}

export interface ImportOptions {
  /** true when the user pressed a Rescan button (allows another permission prompt). */
  userInitiated?: boolean
}

let scanChain: Promise<unknown> = Promise.resolve()
function runExclusive<T>(fn: () => Promise<T>): Promise<T> {
  const p = scanChain.then(fn, fn)
  scanChain = p.then(() => undefined, () => undefined)
  return p
}

/**
 * Removes device items that are no longer in the Android media library (deleted files).
 * Only runs for kinds that were scanned and when access is not limited to selected files,
 * so saved user data is never lost by a partial result.
 */
function pruneStaleNative(
  scannedKinds: ('audio' | 'video')[],
  foundIds: Record<'audio' | 'video', Set<string>>,
  diag: NativeScanDiagnostics | null,
) {
  try {
    const limited = !!(diag && (diag.permission as any)?.limitedAccess)
    if (limited) return
    const st = useStore.getState()
    const staleTrackIds = scannedKinds.includes('audio')
      ? new Set(st.tracks.filter(t => t.source === 'device' && t.rootId === NATIVE_ROOT_ID && !!t.fileId && t.fileId.startsWith('native:') && !foundIds.audio.has(t.fileId)).map(t => t.id))
      : new Set<string>()
    const staleVideoIds = scannedKinds.includes('video')
      ? new Set(st.videos.filter(v => v.source === 'device' && v.rootId === NATIVE_ROOT_ID && !!v.fileId && v.fileId.startsWith('native:') && !foundIds.video.has(v.fileId)).map(v => v.id))
      : new Set<string>()
    if (staleTrackIds.size || staleVideoIds.size) {
      useStore.setState((s) => ({
        tracks: s.tracks.filter(t => !staleTrackIds.has(t.id)),
        videos: s.videos.filter(v => !staleVideoIds.has(v.id)),
      }))
      console.log('PLAYORA library refresh: removed', staleTrackIds.size, 'music and', staleVideoIds.size, 'videos that are no longer on the device')
    }
  } catch { /* keep the library on any error */ }
}

/**
 * Fresh scan: ask for permission, query MediaStore, save every item to the library at once,
 * then build thumbnails and missing durations in the background.
 * Returns a plain message. Never reports success when no media was retrieved.
 */
export function importNativeMedia(kind: 'audio' | 'video' | 'all' = 'all', opts: ImportOptions = {}): Promise<string> {
  return runExclusive(async () => {
    try {
      return await doImport(kind, !!opts.userInitiated)
    } catch (e: any) {
      const msg = e?.message || 'Device scan failed.'
      if (getNativeScanState().phase !== 'error') {
        setScan({ phase: 'error', message: msg, detail: '', ok: false })
      }
      throw e
    }
  })
}

async function doImport(kind: 'audio' | 'video' | 'all', userInitiated: boolean): Promise<string> {
  if (!nativeMediaSupported()) {
    const msg = 'Device media scanning needs the PLAYORA Android or iOS app. In the browser, use "Add folder" or "Select files" instead.'
    setScan({ phase: 'error', kind, message: msg, detail: '', ok: false, permissionDenied: false })
    throw new Error(msg)
  }
  setScan({
    phase: 'requesting', kind, message: 'Checking storage permission…', detail: '',
    found: { audio: 0, video: 0 }, added: { audio: 0, video: 0 }, progress: { done: 0, total: 0 },
    ok: false, permissionDenied: false,
  })

  const allowed = await nativeRequestPermission(kind)
  if (allowed === false) {
    let diag: NativeScanDiagnostics | null = null
    try { diag = await nativeGetDiagnostics() } catch { /* ignore */ }
    const msg = 'Storage permission was not granted. PLAYORA cannot read your device videos until you allow Photos and videos access.'
    setScan({
      phase: 'error', message: msg, detail: permissionDetail(diag),
      ok: false, permissionDenied: true, diagnostics: diag,
    })
    throw new Error(msg)
  }

  setScan({
    phase: 'scanning',
    message: kind === 'audio' ? 'Scanning music on this device…' : kind === 'video' ? 'Scanning videos on this device…' : 'Scanning music and videos on this device…',
  })

  const kinds: ('audio' | 'video')[] = kind === 'all' ? ['audio', 'video'] : [kind]
  const items: { kind: 'audio' | 'video'; item: NativeMediaItem }[] = []
  let diag: NativeScanDiagnostics | null = null
  let permissionError = false
  for (const k of kinds) {
    const res = await nativeScanMedia(k)
    if (res.diagnostics) diag = res.diagnostics
    if (res.error === 'permission') permissionError = true
    for (const item of res.items) if (item && (item.uri || item.path)) items.push({ kind: k, item })
    const st0 = getNativeScanState()
    setScan({ found: { ...st0.found, [k]: res.items.length } })
  }
  const foundAudio = items.filter((x) => x.kind === 'audio').length
  const foundVideo = items.filter((x) => x.kind === 'video').length
  setScan({ found: { audio: foundAudio, video: foundVideo }, diagnostics: diag })

  if (permissionError) {
    const msg = 'Android refused access to the media library. Allow Photos and videos access in Settings, then refresh the media library in Settings.'
    setScan({ phase: 'error', message: msg, detail: describeDiagnostics(diag), ok: false, permissionDenied: true })
    throw new Error(msg)
  }

  // Remove deleted files from the saved library (only after a complete, allowed scan).
  const foundIds: Record<'audio' | 'video', Set<string>> = { audio: new Set(), video: new Set() }
  for (const { kind: k, item } of items) {
    const fid = 'native:' + (item.id || item.uri || item.path || item.name)
    foundIds[k].add(fid)
  }
  pruneStaleNative(kinds, foundIds, diag)

  if (!items.length) {
    const msg = kind === 'audio'
      ? 'Scan finished: 0 music files found on this device.'
      : kind === 'video'
        ? 'Scan finished: 0 videos found on this device. PLAYORA checked the Android media library.'
        : 'Scan finished: 0 videos and 0 music files found on this device.'
    setScan({ phase: 'done', message: msg, detail: describeDiagnostics(diag), ok: false })
    return msg
  }

  const st = useStore.getState()
  let root = st.deviceRoots.find((r) => r.id === NATIVE_ROOT_ID)
  if (!root) {
    root = { id: NATIVE_ROOT_ID, name: 'Device media library', kind: 'native', addedAt: Date.now(), persistent: false } as DeviceRoot
    st.addDeviceRoot(root)
  }

  const existingTracks = new Map(st.tracks.filter((t) => t.source === 'device' && t.fileId).map((t) => [t.fileId as string, t]))
  const existingVideos = new Map(st.videos.filter((v) => v.source === 'device' && v.fileId).map((v) => [v.fileId as string, v]))
  const newTracks: Track[] = []
  const newVideos: VideoItem[] = []
  const videoUpdates = new Map<string, Partial<VideoItem>>()
  const audioUpdates = new Map<string, Partial<Track>>()
  const now = Date.now()
  const uriByFileId = new Map<string, string>()
  const changedVideoIds = new Set<string>()

  for (const { kind: k, item } of items) {
    const fid = 'native:' + (item.id || item.uri || item.path || item.name)
    const fileName = item.name || (item.path ? item.path.split('/').pop() || item.name : 'Media')
    const format = extOf(fileName) || (item.mime ? item.mime.split('/').pop() || '' : '')
    let url = item.url || ''
    if (!url) {
      const stream = await nativeStreamUrl(item.uri)
      url = stream || item.uri
    }
    if (item.uri) uriByFileId.set(fid, item.uri)

    if (k === 'audio') {
      const existing = existingTracks.get(fid)
      if (existing) {
        const patch: Partial<Track> = {}
        if (url && existing.url !== url) patch.url = url
        if (item.uri && existing.uri !== item.uri) patch.uri = item.uri
        if (!existing.duration && item.duration) patch.duration = item.duration
        if (Object.keys(patch).length) audioUpdates.set(existing.id, patch)
        continue
      }
      const p = parseName(fileName)
      let dur = typeof item.duration === 'number' ? item.duration : 0
      if (!dur && !userInitiated) { try { dur = await probeAudio(url) } catch { /* ignore */ } }
      // Album art content URI -> loopback URL so the WebView can show it directly.
      let albumArt: string | null = null
      if (item.albumId) {
        const artUri = 'content://media/external/audio/albumart/' + item.albumId
        albumArt = (await nativeStreamUrl(artUri)) || null
      }
      newTracks.push({
        id: uid(),
        name: item.title || p.name,
        artist: item.artist || p.artist,
        album: item.album || 'Unknown Album',
        genre: 'Unknown',
        duration: dur,
        url,
        cover: albumArt,
        addedAt: now,
        lastPlayedAt: null,
        playCount: 0,
        favorite: false,
        source: 'device',
        fileId: fid,
        uri: item.uri,
        rootId: NATIVE_ROOT_ID,
        path: item.path || fileName,
        fileName,
        size: item.size,
        format,
        lastModified: item.lastModified,
      })
      existingTracks.set(fid, newTracks[newTracks.length - 1])
    } else {
      const existing = existingVideos.get(fid)
      if (existing) {
        const patch: Partial<VideoItem> = {}
        if (url && existing.url !== url && !existing.isPrivate) patch.url = url
        if (item.uri && existing.uri !== item.uri) patch.uri = item.uri
        if (!existing.duration && item.duration) patch.duration = item.duration
        if (!existing.width && item.width) { patch.width = item.width; patch.height = item.height || existing.height }
        // Sidecar subtitle files next to the video are refreshed on every scan, also for a
        // video that was already in the library before the subtitle file appeared.
        const sidecars = (item.subtitles || [])
          .filter(s => s && s.name && (s.url || s.uri))
          .map(s => ({ name: s.name, url: s.url || s.uri || '' }))
        if (sidecars.length) {
          const have = new Set((existing.availableSubtitles || []).map(s => s.url))
          const merged = [...(existing.availableSubtitles || []), ...sidecars.filter(s => !have.has(s.url))]
          patch.availableSubtitles = merged
          if (!existing.subtitleUrl) { patch.subtitleUrl = merged[0].url; patch.subtitleName = merged[0].name }
        }
        if (!existing.size && item.size) patch.size = item.size
        // A changed file gets fresh metadata and a new thumbnail (built once, in the background).
        const changed = !!(item.lastModified && existing.lastModified && item.lastModified !== existing.lastModified)
        if (changed) {
          if (item.uri) nativeInvalidateMediaThumbnail(item.uri)
          if (typeof item.duration === 'number' && item.duration > 0) patch.duration = item.duration
          if (item.width) { patch.width = item.width; patch.height = item.height || existing.height }
          if (item.size) patch.size = item.size
          if (item.title && item.title !== existing.name) patch.name = item.title
          patch.lastModified = item.lastModified
          patch.thumbnail = null
          patch.thumbTriedAt = undefined
          changedVideoIds.add(existing.id)
        }
        if (Object.keys(patch).length) videoUpdates.set(existing.id, patch)
        continue
      }
      const vDur = typeof item.duration === 'number' ? item.duration : 0
      const sidecars = (item.subtitles || [])
        .filter(s => s && s.name && (s.url || s.uri))
        .map(s => ({ name: s.name, url: s.url || s.uri || '' }))
      const v: VideoItem = {
        id: uid(),
        name: item.title || fileName.replace(/\.[^.]+$/, ''),
        duration: vDur,
        url,
        thumbnail: item.thumbnail || null,
        width: item.width || undefined,
        height: item.height || undefined,
        folder: folderOf(item),
        addedAt: now,
        lastWatchedAt: null,
        position: 0,
        favorite: false,
        subtitleUrl: sidecars[0]?.url ?? null,
        subtitleName: sidecars[0]?.name,
        availableSubtitles: sidecars,
        source: 'device',
        fileId: fid,
        uri: item.uri,
        rootId: NATIVE_ROOT_ID,
        path: item.path || fileName,
        fileName,
        size: item.size,
        format,
        lastModified: item.lastModified,
      }
      newVideos.push(v)
      existingVideos.set(fid, v)
      changedVideoIds.add(v.id)
    }
  }

  if (newTracks.length || newVideos.length) {
    useStore.setState((s) => ({
      tracks: [...s.tracks, ...newTracks],
      videos: [...s.videos, ...newVideos],
    }))
  }
  // One store update for all changed rows. Calling updateVideo/updateTrack once per item
  // copied the complete library for every row and could freeze the app on a large scan.
  if (videoUpdates.size || audioUpdates.size) {
    useStore.setState((s) => ({
      videos: videoUpdates.size
        ? s.videos.map((v) => { const p = videoUpdates.get(v.id); return p ? { ...v, ...p } : v })
        : s.videos,
      tracks: audioUpdates.size
        ? s.tracks.map((t) => { const p = audioUpdates.get(t.id); return p ? { ...t, ...p } : t })
        : s.tracks,
    }))
  }
  useStore.getState().setSettings({ lastScanAt: Date.now() })

  const addedAudio = newTracks.length
  const addedVideo = newVideos.length
  setScan({ added: { audio: addedAudio, video: addedVideo } })

  // Decide the result message. A scan with 0 videos is NOT reported as a success.
  let message: string
  let ok: boolean
  if (kind === 'audio') {
    ok = foundAudio > 0
    message = `Scan finished: ${foundAudio} music file${foundAudio === 1 ? '' : 's'} found, ${addedAudio} new.`
  } else if (kind === 'video') {
    ok = foundVideo > 0
    message = foundVideo > 0
      ? `Scan finished: ${foundVideo} video${foundVideo === 1 ? '' : 's'} found, ${addedVideo} new.`
      : `Scan finished: 0 videos found. PLAYORA checked the device media library and found no video files.`
  } else {
    ok = foundVideo > 0 || foundAudio > 0
    if (foundVideo === 0 && foundAudio > 0) {
      message = `Scan found ${foundAudio} music file${foundAudio === 1 ? '' : 's'} but 0 videos.`
    } else {
      message = `Scan finished: ${foundVideo} video${foundVideo === 1 ? '' : 's'} and ${foundAudio} music file${foundAudio === 1 ? '' : 's'} found, ${addedVideo + addedAudio} new.`
    }
  }
  const detail = describeDiagnostics(diag)
  setScan({ phase: 'done', message, detail, ok })

  // Background enrichment: real thumbnails (native first, then video probe) and durations.
  // Only new or changed files are processed in background scans, so the library is never
  // re-probed every 15 minutes and playback is not disturbed.
  await enrichNativeVideos(uriByFileId, changedVideoIds, !userInitiated, (finalMsg) => {
    setScan({ phase: 'done', message: finalMsg || message, detail, ok })
  })

  return getNativeScanState().message || message
}

/** True when a song or video is actively playing. Heavy background work waits for it to stop. */
function mediaIsPlaying(): boolean {
  try {
    if (useStore.getState().player.isPlaying) return true
    const els = Array.from(document.querySelectorAll('video, audio')) as HTMLMediaElement[]
    return els.some((el) => !el.paused && !el.ended)
  } catch { return false }
}

const ENRICH_RETRY_MS = 24 * 60 * 60 * 1000

async function enrichNativeVideos(
  uriByFileId: Map<string, string>,
  changedVideoIds: Set<string>,
  skipIfPlaying: boolean,
  onDone: (msg?: string) => void,
) {
  if (skipIfPlaying && mediaIsPlaying()) { onDone(); return }
  const st = useStore.getState()
  const now = Date.now()
  const targets = st.videos.filter((v) => {
    if (v.source !== 'device' || !v.fileId || !v.fileId.startsWith('native:')) return false
    if (changedVideoIds.has(v.id)) return true
    const missing = !v.thumbnail || !v.duration
    if (!missing) return false
    // Retry failed items at most once a day, not on every background refresh.
    return !v.thumbTriedAt || now - v.thumbTriedAt > ENRICH_RETRY_MS
  })
  if (!targets.length) { onDone(); return }

  setScan({
    phase: 'enriching',
    message: `Building video thumbnails… 0 of ${targets.length}`,
    progress: { done: 0, total: targets.length },
  })

  let done = 0
  let thumbs = 0
  // Thumbnail results are applied in small batches. One store write per video copied the
  // complete video list for every thumbnail and made background scanning very heavy.
  const pendingPatches = new Map<string, Partial<VideoItem>>()
  const flushPatches = () => {
    if (!pendingPatches.size) return
    const batch = new Map(pendingPatches)
    pendingPatches.clear()
    useStore.setState((s) => ({
      videos: s.videos.map((x) => {
        const p = batch.get(x.id)
        if (!p) return x
        // Never throw away a thumbnail that arrived from another source while this ran.
        const merged = p.thumbnail || !x.thumbnail ? p : { ...p, thumbnail: x.thumbnail }
        return { ...x, ...merged }
      }),
    }))
  }
  for (const v of targets) {
    // Stop the loop as soon as playback starts; remaining items are tried on a later scan.
    if (skipIfPlaying && mediaIsPlaying()) break
    const fid = v.fileId as string
    const uri = uriByFileId.get(fid)
    const patch: Partial<VideoItem> = { thumbTriedAt: Date.now() }
    if (!v.thumbnail) {
      // A cached thumbnail is reused at once. A missing one is built once and then cached.
      const cachedThumb = uri ? nativeGetCachedThumbnail(uri) : null
      if (cachedThumb) { patch.thumbnail = cachedThumb; thumbs++ }
      else if (uri) {
        try {
          const th = await nativeMediaThumbnail(uri)
          if (th && th.startsWith('data:image')) { patch.thumbnail = th; thumbs++ }
        } catch { /* ignore */ }
      }
      if (!patch.thumbnail && v.url) {
        try {
          const info = await probeVideo(v.url)
          if (info.thumb) { patch.thumbnail = info.thumb; thumbs++ }
          if (!v.duration && info.duration > 0) patch.duration = info.duration
          if (!v.width && info.width > 0) { patch.width = info.width; patch.height = info.height }
        } catch { /* ignore */ }
      }
    } else if (!v.duration && v.url) {
      try { const d = await probeAudio(v.url); if (d > 0) patch.duration = d } catch { /* ignore */ }
    }
    pendingPatches.set(v.id, { ...(pendingPatches.get(v.id) || {}), ...patch })
    done++
    if (done % 10 === 0) flushPatches()
    setScan({
      phase: 'enriching',
      message: `Building video thumbnails… ${done} of ${targets.length}`,
      progress: { done, total: targets.length },
    })
  }
  flushPatches()

  setScan({ phase: 'done', progress: { done, total: targets.length } })
  onDone()
}

// ---------------------------------------------------------------------------
// On-demand thumbnails: visible cards first, at most two builds at a time.
// Cached thumbnails show at once; the same video is never generated twice at the same time.
// ---------------------------------------------------------------------------

const thumbJobs = new Map<string, Promise<void>>()
const thumbQueue: { id: string; resolve: () => void }[] = []
let thumbRunning = 0
const MAX_THUMB_JOBS = 2

function pumpThumbQueue() {
  while (thumbRunning < MAX_THUMB_JOBS && thumbQueue.length) {
    const job = thumbQueue.shift()!
    thumbRunning++
    void runThumbJob(job.id).catch(() => { /* ignore */ }).finally(() => {
      thumbRunning--
      thumbJobs.delete(job.id)
      job.resolve()
      pumpThumbQueue()
    })
  }
}

async function runThumbJob(videoId: string): Promise<void> {
  const v = useStore.getState().videos.find(x => x.id === videoId)
  if (!v || v.thumbnail) return
  const patch: Partial<VideoItem> = { thumbTriedAt: Date.now() }
  let got: string | null = null
  if (v.uri) got = nativeGetCachedThumbnail(v.uri)
  if (!got && v.uri && hasNative('startMediaThumbnail')) {
    try { got = await nativeMediaThumbnail(v.uri) } catch { got = null }
  }
  if (!got && v.url) {
    try {
      const info = await probeVideo(v.url)
      if (info.thumb) got = info.thumb
      if (!v.duration && info.duration > 0) patch.duration = info.duration
      if (!v.width && info.width > 0) { patch.width = info.width; patch.height = info.height }
    } catch { /* ignore */ }
  }
  if (got) patch.thumbnail = got
  const cur = useStore.getState().videos.find(x => x.id === videoId)
  if (!cur) return
  if (cur.thumbnail) {
    // A thumbnail arrived from another source. Keep it and only add missing facts.
    if (patch.duration || patch.width) {
      const extra: Partial<VideoItem> = {}
      if (patch.duration) extra.duration = patch.duration
      if (patch.width) { extra.width = patch.width; extra.height = patch.height }
      useStore.getState().updateVideo(videoId, extra)
    }
    return
  }
  useStore.getState().updateVideo(videoId, patch)
}

/**
 * Make sure a video has a thumbnail. Cached thumbnails are applied at once. Missing ones are
 * queued in the background (visible cards can jump the queue). Returns when the job finishes.
 */
export function ensureVideoThumbnail(videoId: string, highPriority = false): Promise<void> {
  const st = useStore.getState()
  const v = st.videos.find(x => x.id === videoId)
  if (!v || v.thumbnail) return Promise.resolve()
  const existing = thumbJobs.get(videoId)
  if (existing) return existing
  if (v.uri) {
    const cached = nativeGetCachedThumbnail(v.uri)
    if (cached) {
      useStore.getState().updateVideo(videoId, { thumbnail: cached })
      return Promise.resolve()
    }
  }
  // A failed attempt is retried after a day, not every time the page opens.
  if (v.thumbTriedAt && Date.now() - v.thumbTriedAt < ENRICH_RETRY_MS) return Promise.resolve()
  if (!v.uri && !v.url) return Promise.resolve()
  const p = new Promise<void>((resolve) => {
    if (highPriority) thumbQueue.unshift({ id: videoId, resolve })
    else thumbQueue.push({ id: videoId, resolve })
  })
  thumbJobs.set(videoId, p)
  pumpThumbQueue()
  return p
}

/**
 * Show cached thumbnails at app start, in small chunks so the library never blocks.
 * Runs synchronously against the native disk cache; no thumbnails are rebuilt here.
 */
export async function hydrateCachedThumbnails(): Promise<number> {
  if (!hasNative('getCachedThumbnail')) return 0
  const initial = useStore.getState().videos.filter(v => !v.thumbnail && v.source === 'device' && v.uri)
  if (!initial.length) return 0
  const candidates = initial.map(v => ({ id: v.id, uri: v.uri as string }))
  const CHUNK = 40
  let applied = 0
  for (let start = 0; start < candidates.length; start += CHUNK) {
    const byId = new Map(useStore.getState().videos.map(v => [v.id, v]))
    const found = new Map<string, string>()
    for (const c of candidates.slice(start, start + CHUNK)) {
      const v = byId.get(c.id)
      if (!v || v.thumbnail) continue
      const data = nativeGetCachedThumbnail(c.uri)
      if (data) found.set(c.id, data)
    }
    if (found.size) {
      applied += found.size
      useStore.setState((s) => ({
        videos: s.videos.map(v => (found.has(v.id) && !v.thumbnail ? { ...v, thumbnail: found.get(v.id)! } : v)),
      }))
    }
    await new Promise((r) => window.setTimeout(r, 0))
  }
  return applied
}

// Loopback stream URLs include the local media server port. The port changes when Android
// recreates the app process/Activity, so saved URLs become dead until they are rebased onto
// the current server. This function fixes every saved device URL (tracks, covers, videos and
// subtitle sidecars) without a full scan and without touching user data.
function decodeLoopback(url: string | null | undefined): { contentUri: string; origin: string } | null {
  if (!url || !url.startsWith('http://127.0.0.1:')) return null
  try {
    const parsed = new URL(url)
    const contentUri = parsed.searchParams.get('u')
    if (!contentUri) return null
    return { contentUri, origin: parsed.origin }
  } catch { return null }
}

export async function refreshNativeStreamUrls(): Promise<number> {
  if (!nativeMediaSupported()) return 0
  const st = useStore.getState()
  const isOwnLoop = (u?: string | null) => !!decodeLoopback(u)
  const sample = st.tracks.find(t => t.source === 'device' && isOwnLoop(t.url))?.url
    || st.videos.find(v => v.source === 'device' && isOwnLoop(v.url))?.url
  const sampleSrc = decodeLoopback(sample)
  if (!sampleSrc) return 0
  // One bridge call finds the current loopback server origin.
  let currentOrigin = ''
  try {
    const fresh = await nativeStreamUrl(sampleSrc.contentUri)
    if (fresh) currentOrigin = new URL(fresh).origin
  } catch { return 0 }
  if (!currentOrigin) return 0

  const rebase = async (url: string | null | undefined): Promise<string | null | undefined> => {
    const src = decodeLoopback(url)
    if (!src) return url
    if (src.origin === currentOrigin) return url
    try {
      const fresh = await nativeStreamUrl(src.contentUri)
      return fresh && fresh.startsWith('http://127.0.0.1:') ? fresh : url
    } catch { return url }
  }

  let changed = 0
  const tracks: Track[] = []
  for (const t of st.tracks) {
    if (t.source !== 'device') { tracks.push(t); continue }
    const url = await rebase(t.url) as string
    const cover = (await rebase(t.cover)) ?? null
    if (url !== t.url || cover !== (t.cover ?? null)) { tracks.push({ ...t, url, cover }); changed++ }
    else tracks.push(t)
  }
  const videos: VideoItem[] = []
  for (const v of st.videos) {
    if (v.source !== 'device') { videos.push(v); continue }
    const url = await rebase(v.url) as string
    let availableSubtitles = v.availableSubtitles
    if (v.availableSubtitles && v.availableSubtitles.length) {
      const mapped = []
      for (const s of v.availableSubtitles) mapped.push({ ...s, url: (await rebase(s.url)) || s.url })
      if (mapped.some((s, i) => s.url !== v.availableSubtitles![i].url)) availableSubtitles = mapped
    }
    const subtitleUrl = (await rebase(v.subtitleUrl)) ?? null
    if (url !== v.url || subtitleUrl !== (v.subtitleUrl ?? null) || availableSubtitles !== v.availableSubtitles) {
      videos.push({ ...v, url, subtitleUrl, availableSubtitles }); changed++
    } else videos.push(v)
  }
  if (changed > 0) {
    useStore.setState({ tracks, videos })
    console.log('PLAYORA media stream URLs refreshed for current server:', changed, 'items')
  }
  return changed
}
