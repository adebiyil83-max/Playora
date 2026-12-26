// File actions for videos and music.
// On Android the native bridge (MainActivity.startFileAction) does the real work:
// delete, rename, share, move to the app-private folder, extract audio, trim and tags.
// The browser build can only share through the Web Share API.
import { getNative, isNative } from './native'

export interface FileActionResult {
  ok: boolean
  error?: string
  cancelled?: boolean
  name?: string
  url?: string
  path?: string
  message?: string
  mime?: string
  /** Saved MP3 details returned by Convert to MP3. */
  uri?: string
  mediaId?: string
  fileId?: string
  title?: string
  artist?: string
  album?: string
  duration?: number
  size?: number
  lastModified?: number
  format?: string
  bitrate?: number
}

export type FileActionProgress = (percent: number, stage: string) => void

export interface FileActionHandle {
  promise: Promise<FileActionResult>
  /** Ask Android to stop the action safely. The promise then resolves with cancelled: true. */
  cancel: () => void
}

let seq = 0
const waiters = new Map<string, (r: FileActionResult | null) => void>()
const progressWaiters = new Map<string, FileActionProgress>()

function ensureProgressCallback() {
  const w = window as any
  if (typeof w.__playoraFileProgress !== 'function') {
    w.__playoraFileProgress = (id: string, percent: number, stage?: string) => {
      const fn = progressWaiters.get(id)
      if (!fn) return
      try { fn(Number(percent), typeof stage === 'string' ? stage : '') } catch { /* ignore */ }
    }
  }
}

function ensureCallback() {
  const w = window as any
  if (typeof w.__playoraFileResult !== 'function') {
    w.__playoraFileResult = (id: string, raw: string) => {
      const fn = waiters.get(id)
      if (!fn) return
      waiters.delete(id)
      let out: FileActionResult | null = null
      try {
        const v = typeof raw === 'string' ? JSON.parse(raw) : raw
        if (v && typeof v === 'object') out = v as FileActionResult
      } catch { out = null }
      fn(out)
    }
  }
}

/** True when the native file bridge is present (Android app build). */
export function nativeFilesAvailable(): boolean {
  const n = getNative()
  return !!n && typeof n.startFileAction === 'function' && isNative()
}

/**
 * Run one native file action with optional live progress and a cancel handle.
 * Progress arrives from Android at window.__playoraFileProgress(requestId, percent, stage).
 */
export function startFileActionWithProgress(
  action: string,
  payload: Record<string, unknown> = {},
  onProgress?: FileActionProgress,
  timeoutMs = 180000,
): FileActionHandle {
  const n = getNative()
  if (!n || typeof n.startFileAction !== 'function') {
    return {
      promise: Promise.resolve({ ok: false, error: 'This action needs the Android app. It is not available in the browser.' }),
      cancel: () => { /* nothing to cancel */ },
    }
  }
  ensureCallback()
  ensureProgressCallback()
  const id = 'f-' + (++seq) + '-' + Date.now()
  let cancelRequested = false
  const promise = new Promise<FileActionResult>((resolve) => {
    let done = false
    const finish = (r: FileActionResult | null) => {
      if (done) return
      done = true
      window.clearTimeout(timer)
      waiters.delete(id)
      progressWaiters.delete(id)
      resolve(r || { ok: false, error: 'The file action failed.' })
    }
    const timer = window.setTimeout(() => finish({ ok: false, error: 'The file action took too long.' }), timeoutMs)
    waiters.set(id, finish)
    if (onProgress) progressWaiters.set(id, onProgress)
    try {
      n.startFileAction!(JSON.stringify({ action, ...payload }), id)
    } catch (e: any) {
      finish({ ok: false, error: e?.message || 'The file action failed.' })
    }
  })
  const cancel = () => {
    if (cancelRequested) return
    cancelRequested = true
    try {
      if (typeof n.cancelFileAction === 'function') n.cancelFileAction(id)
    } catch { /* ignore */ }
  }
  return { promise, cancel }
}

/** Run one native file action. Returns { ok: false, error } on the web or on failure. */
export async function nativeFileAction(action: string, payload: Record<string, unknown> = {}, timeoutMs = 180000): Promise<FileActionResult> {
  return startFileActionWithProgress(action, payload, undefined, timeoutMs).promise
}

export function mimeOfName(name: string, kind: 'audio' | 'video' | 'subtitle' = 'video'): string {
  const ext = (name.split('.').pop() || '').toLowerCase()
  const map: Record<string, string> = {
    mp4: 'video/mp4', m4v: 'video/mp4', mkv: 'video/x-matroska', webm: 'video/webm', avi: 'video/x-msvideo',
    mov: 'video/quicktime', '3gp': 'video/3gpp', ts: 'video/mp2t', flv: 'video/x-flv',
    mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/opus',
    srt: 'application/x-subrip', vtt: 'text/vtt',
  }
  return map[ext] || (kind === 'audio' ? 'audio/*' : kind === 'subtitle' ? 'text/plain' : 'video/*')
}

/**
 * Share several files together. On Android this uses ACTION_SEND_MULTIPLE with every
 * selected content URI. On the web it uses the Web Share API with several File objects
 * when the browser allows it. Never packs several files into one fake file.
 */
export async function shareMediaFiles(items: { uri?: string; url: string; name: string; mime: string }[]): Promise<string> {
  if (!items.length) return ''
  if (items.length === 1) return shareMediaFile(items[0])
  const withUri = items.filter(i => !!i.uri)
  if (nativeFilesAvailable() && withUri.length > 0) {
    if (withUri.length === 1) return shareMediaFile(withUri[0])
    const res = await nativeFileAction('shareMultiple', {
      items: withUri.map(i => ({ uri: i.uri, name: i.name, mime: i.mime })),
      name: `${withUri.length} files`,
      mime: withUri[0].mime,
    })
    return res.ok ? `Choose an app to share ${withUri.length} files.` : (res.error || 'Android could not share these files.')
  }
  const nav: any = navigator
  try {
    if (nav?.share) {
      if (nav.canShare && typeof File === 'function') {
        try {
          const files = await Promise.all(items.map(async (i) => {
            const blob = await (await fetch(i.uri || i.url)).blob()
            return new File([blob], i.name, { type: i.mime || blob.type || 'application/octet-stream' })
          }))
          if (nav.canShare({ files })) {
            await nav.share({ files, title: `${items.length} files` })
            return `Shared ${items.length} files.`
          }
        } catch { /* fall back to a text share below */ }
      }
      await nav.share({ title: `${items.length} files`, text: items.map(i => i.name).join('\n') })
      return `Shared ${items.length} files.`
    }
  } catch (e: any) {
    if (e?.name === 'AbortError') return ''
    return e?.message || 'Sharing is not available in this browser.'
  }
  return 'Sharing several files at once needs the Android app for device files.'
}

/**
 * Open the Android share sheet. On the web, use the Web Share API (if the browser has it).
 * Returns a message for the user. Throws no errors.
 */
export async function shareMediaFile(opts: { uri?: string; url: string; name: string; mime: string; text?: string }): Promise<string> {
  if (nativeFilesAvailable() && opts.uri) {
    const res = await nativeFileAction('share', { uri: opts.uri, name: opts.name, mime: opts.mime })
    return res.ok ? 'Choose an app in the share sheet.' : (res.error || 'Android could not share this file.')
  }
  const nav: any = navigator
  try {
    if (nav?.share) {
      const fileUrl = opts.uri || opts.url
      if (fileUrl && nav.canShare && typeof File === 'function') {
        try {
          const blob = await (await fetch(fileUrl)).blob()
          const file = new File([blob], opts.name, { type: opts.mime || blob.type })
          if (nav.canShare({ files: [file] })) {
            await nav.share({ files: [file], title: opts.name })
            return 'Shared.'
          }
        } catch { /* fall back to text share */ }
      }
      await nav.share({ title: opts.name, text: opts.text || opts.name })
      return 'Shared.'
    }
  } catch (e: any) {
    if (e?.name === 'AbortError') return ''
    return e?.message || 'Sharing is not available in this browser.'
  }
  return 'Sharing needs the Android app for device files.'
}
