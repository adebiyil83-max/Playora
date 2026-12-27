// Song lyrics through LRCLIB (https://lrclib.net) - a free, open lyrics service
// with no account or API key. Synced (LRC) lyrics are used when available.
import { httpRequest } from './http'

export interface LyricLine { time: number; text: string }

export interface SavedLyrics {
  syncedText: string
  plainText: string
  source: string
  offsetMs: number
  manual: boolean
  updatedAt: number
  fileName?: string
}

const CACHE_KEY = 'playora-lyrics-cache-v1'
const MAX_CACHE = 160
const LRCLIB = 'https://lrclib.net/api'
const HEADERS = { 'Lrclib-Client': 'PLAYORA v4.2.0 (Android app)', 'Accept': 'application/json' }

function readCache(): Record<string, SavedLyrics> {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    const v = raw ? JSON.parse(raw) : {}
    return v && typeof v === 'object' ? v : {}
  } catch { return {} }
}

function writeCache(map: Record<string, SavedLyrics>) {
  try {
    const keys = Object.keys(map)
    if (keys.length > MAX_CACHE) {
      keys.sort((a, b) => (map[a].updatedAt || 0) - (map[b].updatedAt || 0))
      for (const k of keys.slice(0, keys.length - MAX_CACHE)) delete map[k]
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(map))
  } catch { /* storage full */ }
}

export function lyricsKey(track: { id?: string; name?: string; artist?: string }): string {
  return track.id ? 'id:' + track.id : ('meta:' + (track.artist || '') + '|' + (track.name || '')).toLowerCase()
}

export function getSavedLyrics(track: { id?: string; name?: string; artist?: string }): SavedLyrics | null {
  const map = readCache()
  return map[lyricsKey(track)] || null
}

export function saveLyrics(track: { id?: string; name?: string; artist?: string }, data: Partial<SavedLyrics>): SavedLyrics {
  const key = lyricsKey(track)
  const map = readCache()
  const prev = map[key]
  const next: SavedLyrics = {
    syncedText: data.syncedText ?? prev?.syncedText ?? '',
    plainText: data.plainText ?? prev?.plainText ?? '',
    source: data.source ?? prev?.source ?? 'LRCLIB',
    offsetMs: data.offsetMs ?? prev?.offsetMs ?? 0,
    manual: data.manual ?? prev?.manual ?? false,
    updatedAt: Date.now(),
    fileName: data.fileName ?? prev?.fileName,
  }
  map[key] = next
  writeCache(map)
  return next
}

export function deleteSavedLyrics(track: { id?: string; name?: string; artist?: string }) {
  const map = readCache()
  delete map[lyricsKey(track)]
  writeCache(map)
}

/** Parses LRC text. Supports [mm:ss.xx], several time tags per line and [offset:ms]. */
export function parseLrc(text: string): LyricLine[] {
  const out: LyricLine[] = []
  let offsetSec = 0
  const off = text.match(/\[offset:\s*([+-]?\d+)\s*\]/i)
  if (off) offsetSec = (+off[1] || 0) / 1000
  const timeTag = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const tags: number[] = []
    let m: RegExpExecArray | null
    timeTag.lastIndex = 0
    while ((m = timeTag.exec(raw)) !== null) {
      const frac = m[3] ? +('0.' + m[3].padEnd(3, '0')) : 0
      tags.push(+m[1] * 60 + +m[2] + frac)
    }
    if (!tags.length) continue
    const lineText = raw.replace(timeTag, '').replace(/\[[a-zA-Z]+:[^\]]*\]/g, '').trim()
    if (!lineText) continue
    for (const t of tags) out.push({ time: Math.max(0, t - offsetSec), text: lineText })
  }
  return out.sort((a, b) => a.time - b.time)
}

export function hasTimedLines(text: string): boolean {
  return /\[\d{1,3}:\d{1,2}/.test(text || '')
}

interface FetchOutcome { syncedText: string; plainText: string; source: string }

async function queryLrclib(track: { name: string; artist: string; album?: string; duration?: number }): Promise<FetchOutcome | null> {
  const title = (track.name || '').trim()
  const artist = (track.artist || '').trim().replace(/^unknown artist$/i, '')
  if (!title) return null
  const params: string[] = ['track_name=' + encodeURIComponent(title)]
  if (artist) params.push('artist_name=' + encodeURIComponent(artist))
  if (track.album && !/unknown album/i.test(track.album)) params.push('album_name=' + encodeURIComponent(track.album))
  if (track.duration && track.duration > 0) params.push('duration=' + Math.round(track.duration))
  const got = await httpRequest({ url: LRCLIB + '/get?' + params.join('&'), headers: HEADERS })
  if (got.ok && got.text) {
    try {
      const j = JSON.parse(got.text)
      const synced = typeof j?.syncedLyrics === 'string' ? j.syncedLyrics : ''
      const plain = typeof j?.plainLyrics === 'string' ? j.plainLyrics : ''
      if (synced || plain) return { syncedText: synced, plainText: plain, source: 'LRCLIB' }
    } catch { /* try search below */ }
  }
  // Search fallback: helpful when the title or duration does not match exactly.
  const q = [artist, title].filter(Boolean).join(' ')
  const search = await httpRequest({ url: LRCLIB + '/search?q=' + encodeURIComponent(q), headers: HEADERS })
  if (!search.ok || !search.text) return null
  let rows: any[] = []
  try { rows = JSON.parse(search.text) } catch { rows = [] }
  if (!Array.isArray(rows) || !rows.length) return null
  const norm = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const wantTitle = norm(title)
  const wantArtist = norm(artist)
  const scored = rows.filter(r => r && (r.syncedLyrics || r.plainLyrics)).map(r => {
    let score = 0
    if (norm(r.trackName).includes(wantTitle) || wantTitle.includes(norm(r.trackName))) score += 3
    if (wantArtist && (norm(r.artistName).includes(wantArtist) || wantArtist.includes(norm(r.artistName)))) score += 2
    if (r.syncedLyrics) score += 1
    if (track.duration && r.duration && Math.abs(r.duration - track.duration) < 3) score += 2
    return { r, score }
  }).sort((a, b) => b.score - a.score)
  if (!scored.length) return null
  const best = scored[0].r
  return { syncedText: best.syncedLyrics || '', plainText: best.plainLyrics || '', source: 'LRCLIB' }
}

export class LyricsNetworkError extends Error {}

/**
 * Loads lyrics for a track: first the saved copy (including manually loaded files),
 * then LRCLIB. Returns the saved lyrics or null when none exist.
 */
export async function loadLyricsForTrack(track: { id?: string; name: string; artist?: string; album?: string; duration?: number }, opts: { force?: boolean } = {}): Promise<SavedLyrics | null> {
  const saved = getSavedLyrics(track)
  if (saved && saved.manual && !opts.force) return saved
  if (saved && (saved.syncedText || saved.plainText) && !opts.force) return saved
  const got = await queryLrclib({ name: track.name, artist: track.artist || '', album: track.album, duration: track.duration })
  if (got && (got.syncedText || got.plainText)) {
    return saveLyrics(track, {
      syncedText: got.syncedText,
      plainText: got.plainText,
      source: got.source,
      manual: false,
      offsetMs: saved?.offsetMs ?? 0,
    })
  }
  if (saved && saved.manual) return saved
  return null
}

export function activeLyricIndex(lines: LyricLine[], positionSec: number, offsetMs = 0): number {
  const t = positionSec + (offsetMs || 0) / 1000
  let idx = -1
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].time <= t + 0.15) idx = i
    else break
  }
  return idx
}
