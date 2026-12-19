// Network media helpers.
// WebDAV works from the browser when the server allows cross-origin requests (CORS).
// Chromecast uses the browser Remote Playback API where the browser supports it.
// DLNA / UPnP / SMB / FTP discovery needs the native bridge (see utils/native.ts).

export interface DavEntry {
  name: string
  url: string
  isDir: boolean
  size?: number
  lastModified?: number
  contentType?: string
  kind: 'dir' | 'audio' | 'video' | 'other'
}

export const isWebDavSupported = () => typeof fetch === 'function' && typeof DOMParser !== 'undefined'

export const isRemotePlaybackSupported = () => {
  try {
    if (typeof document === 'undefined') return false
    const v = document.createElement('video') as any
    return !!v.remote && typeof v.remote.prompt === 'function'
  } catch { return false }
}

export function authHeader(username?: string, password?: string): Record<string, string> {
  if (!username) return {}
  try {
    return { Authorization: 'Basic ' + btoa(unescape(encodeURIComponent(username + ':' + (password || '')))) }
  } catch { return {} }
}

export function normalizeServerUrl(url: string): string {
  const u = url.trim().replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(u)) throw new Error('Enter a full address that starts with http:// or https://')
  return u
}

function extOf(name: string): string {
  const i = name.lastIndexOf('.')
  return i > 0 ? name.slice(i + 1).toLowerCase() : ''
}

const AUDIO = ['mp3', 'wav', 'flac', 'aac', 'ogg', 'oga', 'm4a', 'opus', 'wma', 'aiff', 'aif']
const VIDEO = ['mp4', 'mkv', 'avi', 'mov', 'webm', 'm4v', '3gp', 'ts', 'flv', 'wmv', 'ogv']

function kindOfName(name: string): DavEntry['kind'] {
  const e = extOf(name)
  if (AUDIO.includes(e)) return 'audio'
  if (VIDEO.includes(e)) return 'video'
  return 'other'
}

function safeDecode(s: string): string {
  try { return decodeURIComponent(s) } catch { return s }
}

/** List one WebDAV folder (PROPFIND, Depth 1). */
export async function webdavList(baseUrl: string, path: string, username?: string, password?: string): Promise<DavEntry[]> {
  const root = normalizeServerUrl(baseUrl)
  const dirUrl = path ? root + (path.startsWith('/') ? path : '/' + path) : root + '/'
  const body = '<?xml version="1.0" encoding="utf-8" ?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/><d:getcontenttype/></d:prop></d:propfind>'
  let res: Response
  try {
    res = await fetch(dirUrl, {
      method: 'PROPFIND',
      headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8', ...authHeader(username, password) },
      body,
    })
  } catch {
    throw new Error('The browser could not reach the server. Check the address, your network, and that the server allows CORS (cross-origin requests).')
  }
  if (res.status === 401 || res.status === 403) throw new Error('The server refused the login. Check the username and password.')
  if (res.status === 404) throw new Error('Folder not found on the server.')
  if (res.status === 405) throw new Error('This server does not offer WebDAV at this address.')
  if (!res.ok && res.status !== 207) throw new Error(`The server returned HTTP ${res.status}.`)
  const text = await res.text()
  let doc: Document
  try { doc = new DOMParser().parseFromString(text, 'application/xml') } catch { throw new Error('The server reply was not valid WebDAV XML.') }
  if (doc.getElementsByTagName('parsererror').length) throw new Error('The server reply was not valid WebDAV XML. This address may not be a WebDAV folder.')
  const responses = Array.from(doc.getElementsByTagNameNS('*', 'response'))
  const base = new URL(dirUrl)
  const selfKey = safeDecode(base.pathname).replace(/\/+$/, '')
  const out: DavEntry[] = []
  for (const r of responses) {
    const hrefEl = r.getElementsByTagNameNS('*', 'href')[0]
    if (!hrefEl || !hrefEl.textContent) continue
    let abs: URL
    try { abs = new URL(hrefEl.textContent.trim(), dirUrl) } catch { continue }
    const decodedPath = safeDecode(abs.pathname)
    if (decodedPath.replace(/\/+$/, '') === selfKey) continue
    const name = decodedPath.split('/').filter(Boolean).pop() || ''
    if (!name) continue
    const isDir = r.getElementsByTagNameNS('*', 'collection').length > 0 || decodedPath.endsWith('/')
    const sizeText = r.getElementsByTagNameNS('*', 'getcontentlength')[0]?.textContent || ''
    const modText = r.getElementsByTagNameNS('*', 'getlastmodified')[0]?.textContent || ''
    const mod = modText ? Date.parse(modText) : NaN
    out.push({
      name: safeDecode(name),
      url: abs.toString(),
      isDir,
      size: sizeText ? parseInt(sizeText, 10) || undefined : undefined,
      lastModified: isFinite(mod) ? mod : undefined,
      contentType: r.getElementsByTagNameNS('*', 'getcontenttype')[0]?.textContent || undefined,
      kind: isDir ? 'dir' : kindOfName(name),
    })
  }
  return out.sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1))
}

export async function webdavFetchBlob(url: string, username?: string, password?: string): Promise<Blob> {
  let res: Response
  try {
    res = await fetch(url, { headers: authHeader(username, password) })
  } catch {
    throw new Error('The browser could not download this file. The server may block cross-origin requests (CORS).')
  }
  if (!res.ok) throw new Error(`The server returned HTTP ${res.status}.`)
  return res.blob()
}

