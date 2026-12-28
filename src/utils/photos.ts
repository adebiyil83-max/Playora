// Photos from the Android photo library (MediaStore Images) and picked browser pictures.
// Photos are stored separately from videos and music, so they never appear in those sections.
import { useStore } from '../store'
import { uid } from './format'
import {
  hasNative, nativeGetCachedThumbnail, nativeGetDiagnostics, nativeMediaThumbnail,
  nativeRequestPermission, nativeScanMedia, nativeStreamUrl,
} from './native'
import type { PhotoItem } from '../types'
import { NATIVE_ROOT_ID } from './nativeMedia'

export const PHOTO_KINDS = ['photo', 'images', 'image'] as const

// Small thumbnails for the grid, kept in memory only (bounded). The full picture uses its own URL.
const THUMB_CACHE = new Map<string, string>()
const THUMB_PENDING = new Map<string, Promise<string | null>>()
const THUMB_MAX = 240
const thumbListeners = new Set<() => void>()

export function subscribePhotoThumbs(fn: () => void): () => void {
  thumbListeners.add(fn)
  return () => { thumbListeners.delete(fn) }
}

function cacheThumb(url: string, data: string) {
  if (THUMB_CACHE.has(url)) THUMB_CACHE.delete(url)
  THUMB_CACHE.set(url, data)
  while (THUMB_CACHE.size > THUMB_MAX) {
    const first = THUMB_CACHE.keys().next().value
    if (first === undefined) break
    THUMB_CACHE.delete(first)
  }
  thumbListeners.forEach((fn) => { try { fn() } catch { /* ignore */ } })
}

export function getPhotoThumb(photo: PhotoItem): string | null {
  if (THUMB_CACHE.has(photo.url)) return THUMB_CACHE.get(photo.url) || null
  if (photo.source === 'device' && photo.uri) {
    const cached = nativeGetCachedThumbnail(photo.uri)
    if (cached) { cacheThumb(photo.url, cached); return cached }
  }
  return null
}

// Failed thumbnail builds are remembered for this session, so a broken picture is not
// decoded again every time the grid scrolls back to it.
const THUMB_FAILED = new Set<string>()
const thumbQueue: { url: string; uri: string; resolve: (v: string | null) => void }[] = []
let thumbRunning = 0
const MAX_PHOTO_THUMBS = 3

function pumpPhotoThumbs() {
  while (thumbRunning < MAX_PHOTO_THUMBS && thumbQueue.length) {
    const job = thumbQueue.shift()!
    thumbRunning++
    nativeMediaThumbnail(job.uri)
      .then((data) => {
        if (data) cacheThumb(job.url, data)
        else THUMB_FAILED.add(job.url)
        job.resolve(data)
      })
      .catch(() => { THUMB_FAILED.add(job.url); job.resolve(null) })
      .finally(() => { THUMB_PENDING.delete(job.url); thumbRunning--; pumpPhotoThumbs() })
  }
}

/** Build a small grid thumbnail once (Android MediaStore) and keep it in memory. */
export function ensurePhotoThumb(photo: PhotoItem): Promise<string | null> {
  const have = getPhotoThumb(photo)
  if (have) return Promise.resolve(have)
  if (photo.source !== 'device' || !photo.uri) return Promise.resolve(null)
  if (THUMB_FAILED.has(photo.url)) return Promise.resolve(null)
  const pending = THUMB_PENDING.get(photo.url)
  if (pending) return pending
  const p = new Promise<string | null>((resolve) => { thumbQueue.push({ url: photo.url, uri: photo.uri as string, resolve }) })
  THUMB_PENDING.set(photo.url, p)
  pumpPhotoThumbs()
  return p
}

export function photoMime(name: string, mime?: string): string {
  if (mime) return mime
  const ext = (name.split('.').pop() || '').toLowerCase()
  const map: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
    bmp: 'image/bmp', heic: 'image/heic', heif: 'image/heif', avif: 'image/avif', tif: 'image/tiff', tiff: 'image/tiff',
  }
  return map[ext] || 'image/*'
}

export function photosSupported(): boolean {
  return hasNative('scanMediaStore') || hasNative('startScanMediaStore')
}

export interface PhotoScanResult {
  ok: boolean
  found: number
  added: number
  message: string
}

function extOf(name: string): string {
  const i = name.lastIndexOf('.')
  return i > 0 ? name.slice(i + 1).toLowerCase() : ''
}

/**
 * Scan the phone's photo library and update the Photos section.
 * Asks for the Android photo permission when it is not allowed yet (unless silent is true).
 * Returns a plain message; never reports success when no photos were found.
 */
export async function importNativePhotos(opts: { silent?: boolean } = {}): Promise<PhotoScanResult> {
  if (!photosSupported()) {
    return { ok: false, found: 0, added: 0, message: 'Photo scanning needs the PLAYORA Android app. In the browser, use "Add photos".' }
  }
  let allowed = false
  try {
    const n = (window as any).PlayoraNative
    if (n && typeof n.hasMediaPermission === 'function') allowed = !!(await n.hasMediaPermission('photo'))
  } catch { allowed = false }
  if (!allowed) {
    if (opts.silent) return { ok: false, found: 0, added: 0, message: 'Photo permission is not allowed yet.' }
    allowed = await nativeRequestPermission('photo')
  }
  if (!allowed) {
    return { ok: false, found: 0, added: 0, message: 'Android photo permission was not granted. Allow Photos and videos in Android settings to see your pictures in PLAYORA.' }
  }
  const res = await nativeScanMedia('photo')
  if (res.error === 'permission') {
    return { ok: false, found: 0, added: 0, message: 'Android refused access to your photos. Allow Photos and videos access in Settings, then try again.' }
  }
  let diag: any = res.diagnostics
  if (!diag) { try { diag = await nativeGetDiagnostics() } catch { diag = null } }
  const limited = !!(diag && diag.permission && diag.permission.limitedAccess)

  const st = useStore.getState()
  const existing = new Map(st.photos.filter(p => p.source === 'device' && p.fileId).map(p => [p.fileId as string, p]))
  const foundIds = new Set<string>()
  const fresh: PhotoItem[] = []
  const updates = new Map<string, Partial<PhotoItem>>()
  const now = Date.now()
  for (const item of res.items) {
    if (!item || (!item.uri && !item.path)) continue
    const fid = 'native:' + (item.id || item.uri || item.path || item.name)
    foundIds.add(fid)
    const fileName = item.name || (item.path ? item.path.split('/').pop() || 'Photo' : 'Photo')
    const format = extOf(fileName) || (item.mime ? item.mime.split('/').pop() || '' : '')
    let url = item.url || ''
    if (!url) url = (await nativeStreamUrl(item.uri)) || item.uri
    const cur = existing.get(fid)
    if (cur) {
      const patch: Partial<PhotoItem> = {}
      if (url && cur.url !== url) patch.url = url
      if (item.uri && cur.uri !== item.uri) patch.uri = item.uri
      if (item.width && !cur.width) patch.width = item.width
      if (item.height && !cur.height) patch.height = item.height
      if (item.size && !cur.size) patch.size = item.size
      if (item.bucket && cur.folder !== item.bucket) patch.folder = item.bucket
      if (Object.keys(patch).length) updates.set(cur.id, patch)
      continue
    }
    const photo: PhotoItem = {
      id: uid(),
      name: item.title || fileName.replace(/\.[^.]+$/, ''),
      fileName,
      url,
      uri: item.uri,
      path: item.path || fileName,
      folder: item.bucket || 'Photos',
      size: item.size,
      width: item.width || undefined,
      height: item.height || undefined,
      lastModified: item.lastModified,
      addedAt: now,
      favorite: false,
      format,
      mime: item.mime,
      source: 'device',
      fileId: fid,
      rootId: NATIVE_ROOT_ID,
    }
    fresh.push(photo)
    existing.set(fid, photo)
  }

  // Remove photos that are no longer on the phone (only after a complete scan).
  const stale = limited
    ? new Set<string>()
    : new Set(st.photos.filter(p => p.source === 'device' && p.rootId === NATIVE_ROOT_ID && p.fileId && p.fileId.startsWith('native:') && !foundIds.has(p.fileId)).map(p => p.id))

  // One store update for the complete scan. Updating one photo at a time copied the whole
  // photo list again for every changed row and was very slow with large libraries.
  if (fresh.length || stale.size || updates.size) {
    useStore.setState((s) => ({
      photos: [
        ...s.photos
          .filter(p => !stale.has(p.id))
          .map(p => { const u = updates.get(p.id); return u ? { ...p, ...u } : p }),
        ...fresh,
      ],
    }))
  }
  const found = res.items.length
  if (found === 0) {
    return { ok: false, found: 0, added: 0, message: res.error === 'empty' ? 'No photos found in the phone photo library.' : 'No photos found on this phone.' }
  }
  return {
    ok: true, found, added: fresh.length,
    message: `Photos: ${found} found${fresh.length ? `, ${fresh.length} new` : ''}.`,
  }
}

/** Add pictures chosen in the browser (current session only; the files stay on the computer). */
export function addPickedPhotos(files: FileList | File[] | null): number {
  const arr = Array.from(files || []).filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|gif|webp|bmp|heic|heif|avif|tiff?)$/i.test(f.name))
  if (!arr.length) return 0
  const now = Date.now()
  const next: PhotoItem[] = arr.map((f) => ({
    id: uid(), name: f.name.replace(/\.[^.]+$/, ''), fileName: f.name, url: URL.createObjectURL(f),
    folder: 'Picked pictures', size: f.size, lastModified: f.lastModified, addedAt: now, favorite: false,
    format: extOf(f.name), mime: f.type, source: 'picked', fileId: 'picked:' + f.name + ':' + f.size + ':' + f.lastModified,
  }))
  useStore.getState().addPhotos(next)
  return next.length
}
