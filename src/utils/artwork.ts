// Album artwork helpers: embedded art first, then a free public metadata search (iTunes Search
// API, no key needed), and a PLAYORA default cover when nothing is found. Results are cached in
// the track record (saved in the local library) so artwork is not downloaded again.
import type { Track } from '../types'
import { useStore } from '../store'
import { httpGetText } from './native'

/** Full-bleed default PLAYORA cover (deep charcoal and emerald green with a vinyl record and note). */
export const DEFAULT_COVER: string = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#07140f"/><stop offset="0.55" stop-color="#0f5132"/><stop offset="1" stop-color="#22c55e"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.42" r="0.62">
      <stop offset="0" stop-color="#86efac" stop-opacity="0.45"/><stop offset="1" stop-color="#86efac" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="300" height="300" fill="url(#g)"/>
  <rect width="300" height="300" fill="url(#glow)"/>
  <g fill="none" stroke="#ffffff" stroke-opacity="0.20">
    <circle cx="150" cy="150" r="112" stroke-width="10"/>
    <circle cx="150" cy="150" r="90" stroke-width="2"/>
    <circle cx="150" cy="150" r="72" stroke-width="2"/>
    <circle cx="150" cy="150" r="54" stroke-width="2"/>
  </g>
  <circle cx="150" cy="150" r="38" fill="#04130b" stroke="#ffffff" stroke-opacity="0.55" stroke-width="4"/>
  <circle cx="150" cy="150" r="10" fill="#a3e635"/>
  <path d="M199 70 v86 a20 20 0 1 1 -12 -18 V92 l-44 10 v78 a20 20 0 1 1 -12 -18 V82 z" fill="#ffffff" fill-opacity="0.92"/>
  </svg>`
)

export function isUsableCover(cover: string | null | undefined): boolean {
  if (!cover) return false
  const c = cover.trim()
  if (!c) return false
  if (c.startsWith('content://')) return false
  return true
}

/** Album art from Android MediaStore (albumart content URI) is exposed through the loopback server. */
export function resolveCover(track: Pick<Track, 'cover'>): string {
  return isUsableCover(track.cover) ? (track.cover as string) : DEFAULT_COVER
}

const triedKey = 'playora-artwork-tried-v1'
function loadTried(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(triedKey) || '{}') || {} } catch { return {} }
}
function saveTried(map: Record<string, number>) {
  try {
    // keep the map small
    const keys = Object.keys(map)
    if (keys.length > 1200) keys.sort((a, b) => map[a] - map[b]).slice(0, 400).forEach(k => delete map[k])
    localStorage.setItem(triedKey, JSON.stringify(map))
  } catch { /* ignore */ }
}

function normalizeTitle(title: string): string {
  return title
    .replace(/\.[^.]+$/, '')
    .replace(/^\d{1,3}[\s._-]+/, '')
    .replace(/\s*[\(\[][^)\]]*(official|video|lyrics|audio|remix|feat\.?|ft\.?|version|remaster)[^)\]]*[\)\]]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Find album artwork online by artist and title. Uses the iTunes Search API (free, no key). */
export async function lookupArtwork(track: Pick<Track, 'name' | 'artist' | 'album'>): Promise<string | null> {
  const title = normalizeTitle(track.name)
  if (!title) return null
  const artist = track.artist && track.artist !== 'Unknown Artist' ? track.artist : ''
  const term = [artist, title].filter(Boolean).join(' ')
  try {
    const url = 'https://itunes.apple.com/search?term=' + encodeURIComponent(term) + '&entity=song&limit=3'
    let body = await httpGetText(url, { Accept: 'application/json' })
    if (!body) {
      const res = await fetch(url)
      if (res.ok) body = await res.text()
    }
    if (!body) return null
    const json = JSON.parse(body)
    const results: any[] = Array.isArray(json?.results) ? json.results : []
    if (!results.length) return null
    // Prefer a result whose title looks like the song.
    const lowTitle = title.toLowerCase()
    const best = results.find(r => String(r.trackName || '').toLowerCase().includes(lowTitle) || lowTitle.includes(String(r.trackName || '').toLowerCase())) || results[0]
    const art = String(best?.artworkUrl100 || best?.artworkUrl60 || '')
    if (!art) return null
    return art.replace(/\/\d+x\d+bb\./, '/600x600bb.').replace('100x100bb', '600x600bb')
  } catch { return null }
}

let enrichRunning = false
/** Background job: fetch missing artwork for tracks that do not have a usable cover. */
export async function enrichMissingArtwork(): Promise<void> {
  if (enrichRunning) return
  enrichRunning = true
  try {
    const tried = loadTried()
    const week = 7 * 24 * 3600 * 1000
    const tracks = useStore.getState().tracks
    const todo = tracks.filter(t => {
      if (isUsableCover(t.cover)) return false
      const at = tried[t.id] || 0
      return Date.now() - at > week
    }).slice(0, 12)
    for (const t of todo) {
      tried[t.id] = Date.now()
      saveTried(tried)
      const art = await lookupArtwork(t)
      if (art) {
        const cur = useStore.getState().tracks.find(x => x.id === t.id)
        if (cur && !isUsableCover(cur.cover)) useStore.getState().updateTrack(t.id, { cover: art })
      }
      // small pause so the search service is not flooded
      await new Promise(r => window.setTimeout(r, 350))
    }
  } finally {
    enrichRunning = false
  }
}
