// Bridge to a native Android / iOS shell (WebView) when PLAYORA runs inside one.
// The web build detects the bridge and uses it. Without the shell, the web app keeps
// its browser folder/file access and the Status page shows the native items as "Requires native".
// The JS interface is documented in NATIVE_BRIDGE.md.

export interface NativeMediaItem {
  id: string
  name: string
  path?: string
  uri: string
  artist?: string
  album?: string
  title?: string
  duration?: number
  size?: number
  mime?: string
  lastModified?: number
}

export interface PlayoraNativeBridge {
  isNative?: boolean
  platform?: 'android' | 'ios'
  /** Android: request READ_MEDIA_AUDIO / READ_MEDIA_VIDEO (or storage) at the moment it is needed. */
  requestMediaPermission?: (kind: 'audio' | 'video' | 'all') => Promise<boolean> | boolean
  /** Android: query MediaStore for audio or video files. Returns a JSON string or an array. */
  queryMediaStore?: (kind: 'audio' | 'video') => Promise<string | NativeMediaItem[]> | string | NativeMediaItem[]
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
  return !!n && (n.isNative === true || !!n.platform)
}

export function nativePlatform(): 'android' | 'ios' | 'web' {
  const n = getNative()
  if (!n) return 'web'
  if (n.platform === 'ios') return 'ios'
  if (n.platform === 'android') return 'android'
  return n.isNative ? 'android' : 'web'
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
export const nativePickTree = async () => {
  const raw = await call<string | { name: string; uri: string } | null>('pickDocumentTree')
  if (!raw) return null
  if (typeof raw === 'string') { try { return JSON.parse(raw) } catch { return null } }
  return raw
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
