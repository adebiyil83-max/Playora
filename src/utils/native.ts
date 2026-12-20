// Bridge to a native Android / iOS shell (WebView) when PLAYORA runs inside one.
// The web build detects the bridge and uses it. Without the shell, the web app keeps
// its browser folder/file access and the Status page shows the native items as "Requires native".
// The JS interface is documented in NATIVE_BRIDGE.md.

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
  /** Android: request READ_MEDIA_AUDIO / READ_MEDIA_VIDEO (or storage) at the moment it is needed. */
  requestMediaPermission?: (kind: 'audio' | 'video' | 'all') => Promise<boolean> | boolean
  /** Android: query MediaStore for audio or video files. Returns a JSON string or an array. */
  queryMediaStore?: (kind: 'audio' | 'video') => Promise<string | NativeMediaItem[]> | string | NativeMediaItem[]
  /** Android: scan MediaStore and return { items, error, diagnostics } as JSON. */
  scanMediaStore?: (kind: 'audio' | 'video') => Promise<string> | string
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

export const nativeRequestPermission = (kind: 'audio' | 'video' | 'all' = 'all') => call<boolean>('requestMediaPermission', kind)
export const nativeQueryMediaStore = async (kind: 'audio' | 'video') => parseList(await call<string | NativeMediaItem[]>('queryMediaStore', kind))

export const nativeOpenSettings = () => call<void>('openAppSettings')
export const nativeMediaThumbnail = (uri: string) => call<string>('getMediaThumbnail', uri)

export async function nativeGetDiagnostics(): Promise<NativeScanDiagnostics | null> {
  const raw = await call<string>('getMediaDiagnostics')
  if (!raw) return null
  try {
    const v = JSON.parse(raw)
    return v && typeof v === 'object' ? (v as NativeScanDiagnostics) : null
  } catch { return null }
}

/** Fresh MediaStore scan. Uses the detailed scanMediaStore bridge when available. */
export async function nativeScanMedia(kind: 'audio' | 'video'): Promise<NativeScanResult> {
  if (hasNative('scanMediaStore')) {
    const raw = await call<string>('scanMediaStore', kind)
    if (typeof raw === 'string' && raw.trim()) {
      try {
        const v = JSON.parse(raw)
        const items = Array.isArray(v?.items) ? (v.items as NativeMediaItem[]) : []
        return {
          items,
          error: typeof v?.error === 'string' ? v.error : '',
          diagnostics: v?.diagnostics && typeof v.diagnostics === 'object' ? (v.diagnostics as NativeScanDiagnostics) : null,
        }
      } catch { /* fall through */ }
    }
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
export const nativeSetDrivingMode = (on: boolean) => call<void>('setDrivingMode', on)
export const nativeCast = (payload: Record<string, unknown>) => call<void>('cast', JSON.stringify(payload))
export const nativeScanNetwork = async (type: 'dlna' | 'upnp' | 'smb' | 'ftp' | 'chromecast') => {
  const raw = await call<string>('scanNetwork', type)
  return parseList(raw)
}
