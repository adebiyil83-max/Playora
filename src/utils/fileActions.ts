// File actions for videos and music.
// On Android the native bridge (MainActivity.startFileAction) does the real work:
// delete, rename, share, move to the app-private folder, extract audio, trim and tags.
// The browser build can only share through the Web Share API.
import { getNative, isNative } from './native'

export interface FileActionResult {
  ok: boolean
  error?: string
  name?: string
  url?: string
  path?: string
  message?: string
  mime?: string
}

let seq = 0
const waiters = new Map<string, (r: FileActionResult | null) => void>()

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

/** Run one native file action. Returns { ok: false, error } on the web or on failure. */
export async function nativeFileAction(action: string, payload: Record<string, unknown> = {}): Promise<FileActionResult> {
  const n = getNative()
  if (!n || typeof n.startFileAction !== 'function') {
    return { ok: false, error: 'This action needs the Android app. It is not available in the browser.' }
  }
  ensureCallback()
  const id = 'f-' + (++seq) + '-' + Date.now()
  return new Promise<FileActionResult>((resolve) => {
    let done = false
    const finish = (r: FileActionResult | null) => {
      if (done) return
      done = true
      window.clearTimeout(timer)
      waiters.delete(id)
      resolve(r || { ok: false, error: 'The file action failed.' })
    }
    const timer = window.setTimeout(() => finish({ ok: false, error: 'The file action took too long.' }), 180000)
    waiters.set(id, finish)
    try {
      n.startFileAction!(JSON.stringify({ action, ...payload }), id)
    } catch (e: any) {
      finish({ ok: false, error: e?.message || 'The file action failed.' })
    }
  })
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
