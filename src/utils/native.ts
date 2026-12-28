// Bridge to a native Android / iOS shell (WebView) when PLAYORA runs inside one.
// The web build detects the bridge and uses it. Without the shell, the web app keeps
// its browser folder/file access and the Status page shows the native items as "Requires native".
// The JS interface is documented in NATIVE_BRIDGE.md.

export type MediaScanKind = 'audio' | 'video' | 'photo' | 'all'

export interface NativeMediaItem {
  id: string
  name: string
  path?: string
  uri: string
  url?: string
  artist?: string
  album?: string
  albumId?: number
  title?: string
  duration?: number
  size?: number
  mime?: string
  lastModified?: number
  width?: number
  height?: number
  bucket?: string
  fromFilesTable?: boolean
  thumbnail?: string
  /** Sidecar subtitle files (.srt/.ass/.ssa/.vtt) found next to the video. */
  subtitles?: { name: string; uri?: string; url?: string }[]
}

export interface NativeScanDiagnostics {
  volumes?: string[]
  sdk?: number
  kind?: string
  errors?: string[]
  permission?: Record<string, any>
  videoTableCount?: number
  filesFallbackCount?: number
  videoCount?: number
  audioCount?: number
  serverPort?: number
}

export interface NativeScanResult {
  items: NativeMediaItem[]
  error: string
  diagnostics: NativeScanDiagnostics | null
}

export interface PlayoraNativeBridge {
  isNative?: boolean
  platform?: 'android' | 'ios'
  /** Android: request READ_MEDIA_AUDIO / READ_MEDIA_VIDEO / READ_MEDIA_IMAGES (or storage) when needed. */
  requestMediaPermission?: (kind: MediaScanKind) => Promise<boolean> | boolean
  /** Android: current permission status without showing a dialog. */
  hasMediaPermission?: (kind: MediaScanKind) => Promise<boolean> | boolean
  /** Android: open the permission dialog and return at once; the answer comes to window.__playoraPermissionResult. */
  launchMediaPermission?: (kind: MediaScanKind) => void
  /** Android: run a MediaStore scan on a background thread; the JSON answer comes to window.__playoraScanResult. */
  startScanMediaStore?: (kind: 'audio' | 'video' | 'photo', requestId: string) => void
  /** Android: build a thumbnail on a background thread; the data URL comes to window.__playoraThumbResult. */
  startMediaThumbnail?: (uri: string, requestId: string) => void
  /** Android: query MediaStore for audio, video or photo files. Returns a JSON string or an array. */
  queryMediaStore?: (kind: 'audio' | 'video' | 'photo') => Promise<string | NativeMediaItem[]> | string | NativeMediaItem[]
  /** Android: scan MediaStore and return { items, error, diagnostics } as JSON. */
  scanMediaStore?: (kind: 'audio' | 'video' | 'photo') => Promise<string> | string
  /** Android: permission, volume and server diagnostics as JSON. */
  getMediaDiagnostics?: () => Promise<string> | string
  /** Android: real thumbnail (data URL) for a content URI. */
  getMediaThumbnail?: (uri: string) => Promise<string | null> | string | null
  /** Android: open this app's system settings page. */
  openAppSettings?: () => void
  /** Android: open the Storage Access Framework tree picker. Returns JSON { name, uri }. */
  pickDocumentTree?: () => Promise<string | { name: string; uri: string } | null>
  /** iOS: open the document picker. Returns JSON list of items. */
  pickIosDocuments?: () => Promise<string | NativeMediaItem[]> | string | NativeMediaItem[]
  /** Turn a native content URI into a URL the WebView can play or read. */
  getMediaStreamUrl?: (uri: string) => Promise<string> | string
  /** Send the current media state to home-screen widgets. */
  updateWidget?: (payload: string) => void
  /** Switch the Android Auto / driving interface on or off. */
  setDrivingMode?: (on: boolean) => void
  /** Start a cast session (Chromecast) to a device id or name. */
  cast?: (payload: string) => void
  /** Scan the local network for DLNA / UPnP / SMB / FTP devices. Returns JSON. */
  scanNetwork?: (type: 'dlna' | 'upnp' | 'smb' | 'ftp' | 'chromecast') => Promise<string> | string
  /** Android: system music volume, 0..1. */
  getVolume?: () => Promise<number> | number
  setVolume?: (value: number) => void
  /** Android: current screen brightness 0..1 (player value or phone system brightness). */
  getScreenBrightness?: () => Promise<number> | number
  /** Android: screen brightness 0..1, or -1 for the system default. */
  setScreenBrightness?: (value: number) => void
  /** Android: 'auto' follows phone rotation, 'landscape' / 'portrait' lock, 'default' returns to portrait. */
  setOrientation?: (mode: string) => void
  /** Android: hide the system bars (status + navigation) for full-screen video playback, or restore them. */
  setImmersive?: (enabled: boolean) => void
  /** Android: keep the status bar visible with a transparent background and draw the video behind it. */
  setVideoEdgeToEdge?: (enabled: boolean) => void
  /** Android: true shows the transparent status bar over the video (controls visible), false hides it. */
  setVideoStatusBarVisible?: (visible: boolean) => void
  /** Android: cached thumbnail data URL for a content URI (null when nothing is cached yet). */
  getCachedThumbnail?: (uri: string) => string | null
  /** Android: remove the cached thumbnail for a changed video file. */
  invalidateMediaThumbnail?: (uri: string) => void
  /** Android: notification permission for the background playback notification (Android 13+). */
  requestNotificationPermission?: () => void
  /** Android: start / update the foreground media playback service and notification. */
  startMediaSession?: (title: string, playing: boolean, hasPrev: boolean, hasNext: boolean) => void
  updateMediaSession?: (title: string, playing: boolean, hasPrev: boolean, hasNext: boolean) => void
  stopMediaSession?: () => void
  /** Android: save a PNG data URL to the gallery. Returns a message or null. */
  saveScreenshot?: (dataUrl: string, name: string) => Promise<string | null> | string | null
  /** Android: HTTP request on a background thread. Returns JSON { status, body }. */
  httpRequest?: (method: string, url: string, headersJson: string, body: string) => string
  /** Android: HTTP request on a background thread. The answer arrives at window.__playoraHttpResult(id, json). */
  startHttpRequest?: (method: string, url: string, headersJson: string, body: string, requestId: string) => void
  /** Android: extract embedded subtitle tracks (MKV/MP4/WebM) as cues. Answer goes to window.__playoraSubsResult. */
  startExtractSubtitles?: (videoUrl: string, requestId: string) => void
  /** Android: OpenSubtitles movie hash and file size. Answer goes to window.__playoraHashResult. */
  subtitleFileHash?: (videoUrl: string, requestId: string) => void
  /** Android: turn the system Picture-in-Picture window on or off for the current video. */
  setPipEnabled?: (enabled: boolean, width: number, height: number) => void
  /** Android: open the system Picture-in-Picture window now. */
  enterPip?: () => void
  /** Android: full media session (notification / lock screen / Bluetooth) update. */
  updateMediaSessionFull?: (payloadJson: string) => void
  /** Android: file actions (share, delete, rename, private folder, convert audio, trim, tags). Answer goes to window.__playoraFileResult. */
  startFileAction?: (payloadJson: string, requestId: string) => void
  /** Android: ask a running file action (Convert to MP3) to stop safely. */
  cancelFileAction?: (requestId: string) => void
}

export function getNative(): PlayoraNativeBridge | null {
  if (typeof window === 'undefined') return null
  const n = (window as any).PlayoraNative as PlayoraNativeBridge | undefined
  return n && typeof n === 'object' ? n : null
}

export function isNative(): boolean {
  const n = getNative()
  if (!n) return false
  // Handle both property and method forms (Android @JavascriptInterface exposes methods)
  const isNativeVal = typeof n.isNative === 'function' ? (n.isNative as any)() : n.isNative
  const platformVal = typeof n.platform === 'function' ? (n.platform as any)() : n.platform
  return !!(isNativeVal === true || isNativeVal === 'true' || platformVal)
}

export function nativePlatform(): 'android' | 'ios' | 'web' {
  const n = getNative()
  if (!n) return 'web'
  const platformVal = typeof n.platform === 'function' ? (n.platform as any)() : n.platform
  if (platformVal === 'ios') return 'ios'
  if (platformVal === 'android') return 'android'
  const isNativeVal = typeof n.isNative === 'function' ? (n.isNative as any)() : n.isNative
  return isNativeVal ? 'android' : 'web'
}

export function hasNative(fn: keyof PlayoraNativeBridge): boolean {
  const n = getNative()
  return !!n && typeof n[fn] === 'function'
}

async function call<T>(fn: keyof PlayoraNativeBridge, ...args: any[]): Promise<T | null> {
  const n = getNative()
  const f = n && (n[fn] as any)
  if (typeof f !== 'function') return null
  try {
    const res = await f.apply(n, args)
    return (res ?? null) as T | null
  } catch {
    return null
  }
}

function parseList(raw: unknown): NativeMediaItem[] {
  if (Array.isArray(raw)) return raw as NativeMediaItem[]
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const v = JSON.parse(raw)
      return Array.isArray(v) ? v : []
    } catch { return [] }
  }
  return []
}

let nativeReqSeq = 0
const scanWaiters = new Map<string, (raw: string | null) => void>()
const thumbWaiters = new Map<string, (raw: string | null) => void>()

function ensureNativeCallbacks() {
  const w = window as any
  if (typeof w.__playoraScanResult !== 'function') {
    w.__playoraScanResult = (id: string, raw: string) => {
      const fn = scanWaiters.get(id)
      if (fn) { scanWaiters.delete(id); fn(typeof raw === 'string' ? raw : null) }
    }
  }
  if (typeof w.__playoraThumbResult !== 'function') {
    w.__playoraThumbResult = (id: string, raw: string | null) => {
      const fn = thumbWaiters.get(id)
      if (fn) { thumbWaiters.delete(id); fn(typeof raw === 'string' ? raw : null) }
    }
  }
}

/**
 * Ask for media permission without blocking the screen. Uses the async Android bridge when
 * present (dialog answer arrives through window.__playoraPermissionResult), with a polling
 * fallback and a timeout so no caller can hang.
 */
export async function nativeRequestPermission(kind: MediaScanKind = 'all'): Promise<boolean> {
  const n = getNative()
  if (!n) return false
  if (typeof n.hasMediaPermission === 'function' && typeof n.launchMediaPermission === 'function') {
    try {
      if (await n.hasMediaPermission(kind)) return true
    } catch { /* continue and ask */ }
    return new Promise<boolean>((resolve) => {
      let settled = false
      let poll = 0
      let timeout = 0
      const finish = (ok: boolean) => {
        if (settled) return
        settled = true
        window.clearInterval(poll)
        window.clearTimeout(timeout)
        resolve(ok)
      }
      const w = window as any
      w.__playoraPermissionResult = (k: string, allowed: boolean) => {
        if (k === kind || kind === 'all' || k === 'all') finish(!!allowed)
      }
      poll = window.setInterval(async () => {
        try {
          if (await n.hasMediaPermission!(kind)) finish(true)
        } catch { /* ignore */ }
      }, 700)
      timeout = window.setTimeout(() => finish(false), 180000)
      try {
        n.launchMediaPermission!(kind)
      } catch {
        finish(false)
      }
    })
  }
  const ok = await call<boolean>('requestMediaPermission', kind)
  return ok === true
}

export const nativeQueryMediaStore = async (kind: 'audio' | 'video' | 'photo') => parseList(await call<string | NativeMediaItem[]>('queryMediaStore', kind))

export const nativeOpenSettings = () => call<void>('openAppSettings')

/** Real thumbnail data URL. Runs on a native background thread when the new bridge exists. */
export async function nativeMediaThumbnail(uri: string): Promise<string | null> {
  const n = getNative()
  if (n && typeof n.startMediaThumbnail === 'function') {
    ensureNativeCallbacks()
    return new Promise<string | null>((resolve) => {
      const id = 't-' + (++nativeReqSeq) + '-' + Date.now()
      let done = false
      const finish = (raw: string | null) => {
        if (done) return
        done = true
        window.clearTimeout(timer)
        thumbWaiters.delete(id)
        resolve(typeof raw === 'string' && raw.startsWith('data:image') ? raw : null)
      }
      const timer = window.setTimeout(() => finish(null), 30000)
      thumbWaiters.set(id, finish)
      try {
        n.startMediaThumbnail!(uri, id)
      } catch {
        finish(null)
      }
    })
  }
  const raw = await call<string>('getMediaThumbnail', uri)
  return typeof raw === 'string' && raw.startsWith('data:image') ? raw : null
}

export async function nativeGetDiagnostics(): Promise<NativeScanDiagnostics | null> {
  const raw = await call<string>('getMediaDiagnostics')
  if (!raw) return null
  try {
    const v = JSON.parse(raw)
    return v && typeof v === 'object' ? (v as NativeScanDiagnostics) : null
  } catch { return null }
}

function parseScanResult(raw: string | null): NativeScanResult | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  try {
    const v = JSON.parse(raw)
    const items = Array.isArray(v?.items) ? (v.items as NativeMediaItem[]) : []
    const error = typeof v?.error === 'string' ? v.error : ''
    const diagnostics = v?.diagnostics && typeof v.diagnostics === 'object' ? (v.diagnostics as NativeScanDiagnostics) : null
    return { items, error, diagnostics }
  } catch {
    return null
  }
}

/** Fresh MediaStore scan. Runs on a native background thread when the new bridge exists. */
export async function nativeScanMedia(kind: 'audio' | 'video' | 'photo'): Promise<NativeScanResult> {
  const n = getNative()
  if (n && typeof n.startScanMediaStore === 'function') {
    ensureNativeCallbacks()
    const raw = await new Promise<string | null>((resolve) => {
      const id = kind + '-' + (++nativeReqSeq) + '-' + Date.now()
      let done = false
      const finish = (v: string | null) => {
        if (done) return
        done = true
        window.clearTimeout(timer)
        scanWaiters.delete(id)
        resolve(v)
      }
      const timer = window.setTimeout(() => finish(null), 90000)
      scanWaiters.set(id, finish)
      try {
        n.startScanMediaStore!(kind, id)
      } catch {
        finish(null)
      }
    })
    const parsed = parseScanResult(raw)
    if (parsed) return parsed
    return { items: [], error: 'scan_timeout', diagnostics: null }
  }
  if (hasNative('scanMediaStore')) {
    const raw = await call<string>('scanMediaStore', kind)
    const parsed = parseScanResult(typeof raw === 'string' ? raw : null)
    if (parsed) return parsed
  }
  // Older shell without scanMediaStore
  const items = parseList(await call<string | NativeMediaItem[]>('queryMediaStore', kind))
  return { items, error: items.length ? '' : 'empty', diagnostics: null }
}
export const nativePickTree = async (): Promise<{ name: string; uri: string } | null> => {
  const n = getNative()
  if (!n || typeof n.pickDocumentTree !== 'function') return null
  return new Promise((resolve) => {
    (window as any).__playoraTreeResult = (result: any) => {
      delete (window as any).__playoraTreeResult
      if (result && result.uri) resolve(result)
      else resolve(null)
    }
    try {
      n.pickDocumentTree!()
    } catch {
      delete (window as any).__playoraTreeResult
      resolve(null)
    }
    // Timeout fallback
    setTimeout(() => {
      if ((window as any).__playoraTreeResult) {
        delete (window as any).__playoraTreeResult
        resolve(null)
      }
    }, 120000)
  })
}
export const nativePickIosDocuments = async () => parseList(await call<string | NativeMediaItem[]>('pickIosDocuments'))
export const nativeStreamUrl = (uri: string) => call<string>('getMediaStreamUrl', uri)
export const nativeUpdateWidget = (payload: Record<string, unknown>) => call<void>('updateWidget', JSON.stringify(payload))

export interface HttpResult {
  status: number
  body: string
  error?: string
}

/** HTTP request that works in the Android WebView (no CORS) and falls back to fetch on the web. */
const httpWaiters = new Map<string, (raw: string) => void>()
let httpSeq = 0

export async function httpRequest(method: string, url: string, headers: Record<string, string> = {}, body?: string): Promise<HttpResult> {
  const n = getNative()
  // New Android bridge: the request runs on a native worker thread and the answer comes back
  // later. The WebView thread is never blocked, so taps, scrolling and video stay responsive.
  if (n && typeof n.startHttpRequest === 'function') {
    return new Promise<HttpResult>((resolve) => {
      const w = window as any
      if (typeof w.__playoraHttpResult !== 'function') {
        w.__playoraHttpResult = (id: string, raw: string) => {
          const fn = httpWaiters.get(id)
          if (fn) { httpWaiters.delete(id); fn(typeof raw === 'string' ? raw : '') }
        }
      }
      const id = 'h-' + (++httpSeq) + '-' + Date.now()
      let done = false
      const finish = (raw: string) => {
        if (done) return
        done = true
        window.clearTimeout(timer)
        httpWaiters.delete(id)
        let out: HttpResult = { status: 0, body: '', error: 'No response from the native network bridge.' }
        try {
          const v = JSON.parse(raw)
          if (v && typeof v === 'object') {
            out = {
              status: Number(v.status) || 0,
              body: typeof v.body === 'string' ? v.body : '',
              error: typeof v.error === 'string' ? v.error : undefined,
            }
          }
        } catch { /* keep the error */ }
        resolve(out)
      }
      const timer = window.setTimeout(() => finish(''), 65000)
      httpWaiters.set(id, finish)
      try { n.startHttpRequest!(method, url, JSON.stringify(headers), body || '', id) } catch { finish('') }
    })
  }
  if (n && typeof n.httpRequest === 'function') {
    try {
      const raw = await n.httpRequest(method, url, JSON.stringify(headers), body || '')
      if (typeof raw === 'string' && raw) {
        try {
          const v = JSON.parse(raw)
          if (v && typeof v === 'object') return { status: Number(v.status) || 0, body: typeof v.body === 'string' ? v.body : '', error: v.error }
        } catch { /* fall through */ }
      }
      return { status: 0, body: '', error: 'No response from the native network bridge.' }
    } catch (e: any) {
      return { status: 0, body: '', error: e?.message || 'Request failed.' }
    }
  }
  try {
    const res = await fetch(url, { method, headers, body: body !== undefined ? body : undefined })
    return { status: res.status, body: await res.text() }
  } catch (e: any) {
    return { status: 0, body: '', error: e?.message || 'Network request failed.' }
  }
}

export async function httpGetText(url: string, headers: Record<string, string> = {}): Promise<string> {
  const res = await httpRequest('GET', url, headers)
  return res.status >= 200 && res.status < 300 ? res.body : ''
}

export interface NativeSubtitleHash { hash: string; size: number }
let hashSeq = 0
const hashWaiters = new Map<string, (v: NativeSubtitleHash | null) => void>()

/**
 * OpenSubtitles movie hash + file size for a video URL (Android only).
 * The hash is the little-endian sum of the first and last 64 KiB of the file.
 */
export function nativeSubtitleHash(url: string): Promise<NativeSubtitleHash | null> {
  const n = getNative()
  if (!n || typeof n.subtitleFileHash !== 'function' || !url) return Promise.resolve(null)
  const w = window as any
  if (typeof w.__playoraHashResult !== 'function') {
    w.__playoraHashResult = (id: string, raw: string | null) => {
      const fn = hashWaiters.get(id)
      if (!fn) return
      hashWaiters.delete(id)
      let out: NativeSubtitleHash | null = null
      try {
        const v = typeof raw === 'string' ? JSON.parse(raw) : null
        if (v && typeof v.hash === 'string' && v.hash.length === 16 && typeof v.size === 'number' && v.size > 0) {
          out = { hash: v.hash.toLowerCase(), size: v.size }
        }
      } catch { out = null }
      fn(out)
    }
  }
  return new Promise((resolve) => {
    const id = 'hash-' + (++hashSeq) + '-' + Date.now()
    let done = false
    const finish = (v: NativeSubtitleHash | null) => {
      if (done) return
      done = true
      window.clearTimeout(timer)
      hashWaiters.delete(id)
      resolve(v)
    }
    const timer = window.setTimeout(() => finish(null), 15000)
    hashWaiters.set(id, finish)
    try { n.subtitleFileHash!(url, id) } catch { finish(null) }
  })
}

export function nativeSetPipEnabled(enabled: boolean, width = 16, height = 9): void {
  const n = getNative()
  if (n && typeof n.setPipEnabled === 'function') {
    try { n.setPipEnabled(enabled, width, height) } catch { /* ignore */ }
  }
}

export function nativeEnterPip(): boolean {
  const n = getNative()
  if (n && typeof n.enterPip === 'function') {
    try { n.enterPip(); return true } catch { return false }
  }
  return false
}

export function nativeUpdateMediaSessionFull(payload: Record<string, unknown>): void {
  const n = getNative()
  if (n && typeof n.updateMediaSessionFull === 'function') {
    try { n.updateMediaSessionFull(JSON.stringify(payload)) } catch { /* ignore */ }
  }
}
export const nativeSetDrivingMode = (on: boolean) => call<void>('setDrivingMode', on)
export const nativeCast = (payload: Record<string, unknown>) => call<void>('cast', JSON.stringify(payload))
export const nativeScanNetwork = async (type: 'dlna' | 'upnp' | 'smb' | 'ftp' | 'chromecast') => {
  const raw = await call<string>('scanNetwork', type)
  return parseList(raw)
}
export const nativeGetVolume = () => call<number>('getVolume')
export const nativeSetVolume = (value: number) => call<void>('setVolume', value)
export const nativeGetScreenBrightness = () => call<number>('getScreenBrightness')
export const nativeSetScreenBrightness = (value: number) => call<void>('setScreenBrightness', value)
export const nativeSetOrientation = (mode: 'auto' | 'landscape' | 'portrait' | 'default') => call<void>('setOrientation', mode)
export const nativeSetImmersive = (enabled: boolean) => call<void>('setImmersive', enabled)
export const nativeSetVideoEdgeToEdge = (enabled: boolean) => call<void>('setVideoEdgeToEdge', enabled)
export const nativeSetVideoStatusBarVisible = (visible: boolean) => call<void>('setVideoStatusBarVisible', visible)

/** Synchronous cached thumbnail lookup (no generation). Returns null in the browser or when not cached. */
export function nativeGetCachedThumbnail(uri: string): string | null {
  const n = getNative()
  if (!n || typeof n.getCachedThumbnail !== 'function' || !uri) return null
  try {
    const raw = n.getCachedThumbnail(uri)
    return typeof raw === 'string' && raw.startsWith('data:image') ? raw : null
  } catch { return null }
}

export function nativeInvalidateMediaThumbnail(uri: string): void {
  const n = getNative()
  if (!n || typeof n.invalidateMediaThumbnail !== 'function' || !uri) return
  try { n.invalidateMediaThumbnail(uri) } catch { /* ignore */ }
}
export const nativeRequestNotificationPermission = () => call<void>('requestNotificationPermission')
export const nativeStartMediaSession = (title: string, playing: boolean, hasPrev: boolean, hasNext: boolean) =>
  call<void>('startMediaSession', title, playing, hasPrev, hasNext)
export const nativeUpdateMediaSession = (title: string, playing: boolean, hasPrev: boolean, hasNext: boolean) =>
  call<void>('updateMediaSession', title, playing, hasPrev, hasNext)
export const nativeStopMediaSession = () => call<void>('stopMediaSession')
export const nativeSaveScreenshot = (dataUrl: string, name: string) => call<string>('saveScreenshot', dataUrl, name)
