// Album artwork lookup through the iTunes Search API (no key needed) with a local cache.
// Embedded artwork for device files is served by the native Android app first.
import { httpRequest } from './http'
import { useStore } from '../store'

const CACHE_KEY = 'playora-artwork-cache-v1'
const MAX_ITEMS = 400

function readCache(): Record<string, string> {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    const v = raw ? JSON.parse(raw) : {}
    return v && typeof v === 'object' ? v : {}
  } catch { return {} }
}
function writeCache(map: Record<string, string>) {
  try {
    const keys = Object.keys(map)
    if (keys.length > MAX_ITEMS) keys.sort((a, b) => a.localeCompare(b)).slice(0, keys.length - MAX_ITEMS).forEach(k => delete map[k])
    localStorage.setItem(CACHE_KEY, JSON.stringify(map))
  } catch { /* ignore */ }
}

const inflight = new Map<string, Promise<string | null>>()
const attempts = new Set<string>()

function cacheKey(artist: string, title: string) {
  return (artist + '|' + title).toLowerCase().replace(/\s+/g, ' ').trim()
}

export function cachedArtwork(artist: string, title: string): string | null {
  const map = readCache()
  return map[cacheKey(artist, title)] || null
}

/**
 * Finds artwork for a song by artist and title. Returns a URL and caches it.
 * Never runs twice for the same song in one session.
 */
export async function lookupArtwork(artist: string, title: string): Promise<string | null> {
  const a = (artist || '').trim()
  const t = (title || '').trim()
  if (!t || !a || /unknown/i.test(a)) return null
  const key = cacheKey(a, t)
  const hit = readCache()[key]
  if (hit) return hit
  if (attempts.has(key)) return null
  const running = inflight.get(key)
  if (running) return running
  attempts.add(key)
  const p = (async () => {
    try {
      const term = encodeURIComponent(a + ' ' + t)
      const res = await httpRequest({ url: 'https://itunes.apple.com/search?term=' + term + '&entity=song&limit=1', headers: { Accept: 'application/json' } })
      if (!res.ok || !res.text) return null
      const j = JSON.parse(res.text)
      const first = Array.isArray(j?.results) ? j.results[0] : null
      let url = typeof first?.artworkUrl100 === 'string' ? first.artworkUrl100 : ''
      if (!url) return null
      url = url.replace('100x100bb', '500x500bb')
      const map = readCache()
      map[key] = url
      writeCache(map)
      return url
    } catch { return null }
    finally { inflight.delete(key) }
  })()
  inflight.set(key, p)
  return p
}

/** Looks up artwork for a track, stores it on the track and returns the URL. */
export async function ensureTrackArtwork(track: { id: string; name: string; artist: string; cover: string | null }): Promise<string | null> {
  if (track.cover) return track.cover
  const url = await lookupArtwork(track.artist, track.name)
  if (url) {
    try { useStore.getState().updateTrack(track.id, { cover: url }) } catch { /* ignore */ }
  }
  return url
}
