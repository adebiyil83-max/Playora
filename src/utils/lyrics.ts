// Lyrics lookup through LRCLIB (https://lrclib.net), a free and open lyrics API.
// It returns plain lyrics and time-synchronised (LRC) lyrics. No API key is needed.
import type { Track } from '../types'
import { httpGetText } from './native'

export interface LyricLine { time: number | null; text: string }
export interface LyricsResult { lines: LyricLine[]; synced: boolean; source: string; name?: string }

const USER_AGENT = 'PLAYORA v4.3.0 (Android music and video player)'

/** Parse LRC or plain text lyrics. Handles multiple time tags on one line and [mm:ss.xx] / [mm:ss.xxx]. */
export function parseLyrics(text: string): { lines: LyricLine[]; synced: boolean } {
  const raw = (text || '').replace(/^\uFEFF/, '').replace(/\r/g, '')
  const timed: LyricLine[] = []
  const plain: LyricLine[] = []
  const re = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
  for (const line of raw.split('\n')) {
    const clean = line.trim()
    if (!clean) continue
    if (/^\[(ti|ar|al|by|offset|tool|re|ve|au|length):/i.test(clean)) continue
    const times: number[] = []
    let m: RegExpExecArray | null
    re.lastIndex = 0
    let lastEnd = 0
    while ((m = re.exec(clean)) !== null) {
      let frac = m[3] || '0'
      if (frac.length === 1) frac += '00'
      if (frac.length === 2) frac += '0'
      times.push(+m[1] * 60 + +m[2] + (+frac) / 1000)
      lastEnd = re.lastIndex
    }
    const rest = clean.slice(lastEnd).trim()
    if (times.length) {
      for (const t of times) timed.push({ time: t, text: rest || '♪' })
    } else {
      // metadata line or plain lyric
      const words = clean.replace(/^\[[^\]]+\]\s*/, '')
      if (words) plain.push({ time: null, text: words })
    }
  }
  if (timed.length) {
    timed.sort((a, b) => (a.time || 0) - (b.time || 0))
    return { lines: timed, synced: true }
  }
  return { lines: plain, synced: false }
}

const cacheKey = (trackId: string) => 'playora-lyrics-cache-v2:' + trackId
const manualKey = (trackId: string) => 'playora-lyrics-manual-v2:' + trackId

export function loadManualLyrics(trackId: string): LyricsResult | null {
  try {
    const raw = localStorage.getItem(manualKey(trackId))
    if (!raw) return null
    const v = JSON.parse(raw)
    if (!v || typeof v.text !== 'string') return null
    const parsed = parseLyrics(v.text)
    if (!parsed.lines.length) return null
    return { ...parsed, source: 'Manual file', name: v.name }
  } catch { return null }
}

export function saveManualLyrics(trackId: string, text: string, name: string): LyricsResult | null {
  try { localStorage.setItem(manualKey(trackId), JSON.stringify({ text: text.slice(0, 200000), name })) } catch { /* ignore */ }
  const parsed = parseLyrics(text)
  if (!parsed.lines.length) return null
  return { ...parsed, source: 'Manual file', name }
}

export function clearManualLyrics(trackId: string): void {
  try { localStorage.removeItem(manualKey(trackId)) } catch { /* ignore */ }
}

function readCache(trackId: string, ttlMs = 7 * 24 * 3600 * 1000): LyricsResult | null {
  try {
    const raw = localStorage.getItem(cacheKey(trackId))
    if (!raw) return null
    const v = JSON.parse(raw)
    if (!v || !Array.isArray(v.lines) || !v.lines.length) return null
    if (v.ts && Date.now() - v.ts > ttlMs) return null
    return { lines: v.lines, synced: !!v.synced, source: v.source || 'LRCLIB' }
  } catch { return null }
}

function writeCache(trackId: string, result: LyricsResult): void {
  try { localStorage.setItem(cacheKey(trackId), JSON.stringify({ ...result, ts: Date.now() })) } catch { /* ignore */ }
}

function pickLine(obj: any): { synced: string; plain: string } {
  return { synced: String(obj?.syncedLyrics || ''), plain: String(obj?.plainLyrics || '') }
}

function resultFrom(lrc: string, plain: string): LyricsResult | null {
  if (lrc && lrc.trim()) {
    const parsed = parseLyrics(lrc)
    if (parsed.lines.length) return { lines: parsed.lines, synced: parsed.synced, source: 'LRCLIB' }
  }
  if (plain && plain.trim()) {
    const parsed = parseLyrics(plain)
    if (parsed.lines.length) return { lines: parsed.lines, synced: false, source: 'LRCLIB' }
  }
  return null
}

/** Find lyrics for a song by title and artist. */
export async function fetchLyrics(track: Track, force = false): Promise<LyricsResult | null> {
  if (!track || !track.name) return null
  const manual = loadManualLyrics(track.id)
  if (manual) return manual
  if (!force) {
    const cached = readCache(track.id)
    if (cached) return cached
  }
  const artist = track.artist && track.artist !== 'Unknown Artist' ? track.artist : ''
  const title = track.name.replace(/\.[^.]+$/, '')
  const cleanTitle = title.replace(/\s*[\(\[][^)\]]*(official|video|lyrics|audio|remaster)[^)\]]*[\)\]]/gi, '').trim() || title
  const headers = { 'User-Agent': USER_AGENT, Accept: 'application/json' }

  // 1. Exact match: /api/get
  try {
    const q = new URLSearchParams()
    if (artist) q.set('artist_name', artist)
    q.set('track_name', cleanTitle)
    if (track.album && track.album !== 'Unknown Album') q.set('album_name', track.album)
    if (track.duration > 0) q.set('duration', String(Math.round(track.duration)))
    if (artist) {
      const body = await httpGetText('https://lrclib.net/api/get?' + q.toString(), headers)
      if (body) {
        const j = JSON.parse(body)
        const r = resultFrom(pickLine(j).synced, pickLine(j).plain)
        if (r) { writeCache(track.id, r); return r }
      }
    }
  } catch { /* try search */ }

  // 2. Search: /api/search
  try {
    const q = new URLSearchParams()
    q.set('track_name', cleanTitle)
    if (artist) q.set('artist_name', artist)
    if (!artist) q.set('q', cleanTitle)
    const body = await httpGetText('https://lrclib.net/api/search?' + q.toString(), headers)
    if (body) {
      const list = JSON.parse(body)
      if (Array.isArray(list) && list.length) {
        // Prefer synced results, then the closest duration.
        const scored = list.map((item: any) => {
          const l = pickLine(item)
          const hasSynced = !!(l.synced && l.synced.trim())
          const durDiff = track.duration > 0 && item?.duration ? Math.abs(item.duration - track.duration) : 999
          return { item, l, score: (hasSynced ? 0 : 1000) + durDiff }
        }).sort((a: any, b: any) => a.score - b.score)
        for (const s of scored) {
          const r = resultFrom(s.l.synced, s.l.plain)
          if (r) { writeCache(track.id, r); return r }
        }
      }
    }
  } catch { /* not found */ }

  // 3. Last try: free text search with the combined words
  try {
    const q = new URLSearchParams({ q: [artist, cleanTitle].filter(Boolean).join(' ') })
    const body = await httpGetText('https://lrclib.net/api/search?' + q.toString(), headers)
    if (body) {
      const list = JSON.parse(body)
      if (Array.isArray(list)) {
        for (const item of list) {
          const l = pickLine(item)
          const r = resultFrom(l.synced, l.plain)
          if (r) { writeCache(track.id, r); return r }
        }
      }
    }
  } catch { /* not found */ }

  return null
}

/** Index of the active lyric line for a playback time (with offset in seconds). */
export function activeLyricIndex(lines: LyricLine[], timeSec: number, offsetSec: number): number {
  if (!lines.length) return -1
  if (lines[0].time === null) return -1
  const t = timeSec + offsetSec
  let lo = 0
  let hi = lines.length - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const lt = lines[mid].time
    if (lt !== null && lt <= t + 0.05) { ans = mid; lo = mid + 1 } else { hi = mid - 1 }
  }
  return ans < 0 ? 0 : ans
}

export const LYRICS_OFFSET_KEY = 'playora-lyrics-offset-v1'
export function loadLyricsOffset(): number {
  try {
    const v = Number(localStorage.getItem(LYRICS_OFFSET_KEY))
    return isFinite(v) ? v : 0
  } catch { return 0 }
}
export function saveLyricsOffset(v: number): void {
  try { localStorage.setItem(LYRICS_OFFSET_KEY, String(v)) } catch { /* ignore */ }
}
