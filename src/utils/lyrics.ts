// Lyrics lookup through LRCLIB (https://lrclib.net), a free and open lyrics API.
// It returns plain lyrics and time-synchronised (LRC) lyrics. No API key is needed.
import type { Track } from '../types'
import { httpGetText } from './native'

export interface LyricLine { time: number | null; text: string }
export interface LyricsResult { lines: LyricLine[]; synced: boolean; source: string; name?: string }

const USER_AGENT = 'PLAYORA v4.4.0 (Android music and video player)'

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

const cacheKey = (trackId: string) => 'playora-lyrics-cache-v3:' + trackId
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

function normText(s: string): string {
  return (s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
}

/** Remove common video/audio noise from a song title before searching. */
function cleanSongTitle(raw: string): string {
  let t = (raw || '').replace(/\.[^.]+$/, '')
  t = t.replace(/\s*[\(\[][^)\]]*(official|video|lyrics|lyric|audio|remaster|hd|4k|mv|visuali[sz]er|live|performance)[^)\]]*[\)\]]/gi, ' ')
  t = t.replace(/\s*[-–]\s*(topic|official\s*(music)?\s*video|official\s*audio|lyric\s*video|lyrics|audio)\s*$/gi, ' ')
  t = t.replace(/\s+/g, ' ').trim()
  return t || (raw || '').trim()
}

/** Clean common artist suffixes such as " - Topic" or featured artists. */
function cleanSongArtist(raw: string): string {
  return (raw || '').replace(/\s*-\s*topic\s*$/i, '').replace(/\s*\(?\s*(feat\.?|ft\.?|featuring)\s+.*$/i, '').replace(/\s+/g, ' ').trim()
}

/** How well a search result matches the song (lower is better). */
function mismatchScore(item: any, title: string, artist: string): number {
  let score = 0
  const t = normText(String(item?.trackName || ''))
  const a = normText(String(item?.artistName || ''))
  const wantT = normText(title)
  const wantA = normText(artist)
  if (wantT) {
    if (t === wantT) score += 0
    else if (t.includes(wantT) || wantT.includes(t)) score += 4
    else score += 12
  }
  if (wantA) {
    if (a === wantA) score += 0
    else if (a.includes(wantA) || wantA.includes(a)) score += 3
    else score += 10
  }
  return score
}

/**
 * Find lyrics for a song by title and artist using LRCLIB.
 * Tries the exact /api/get signature first, then several search queries and picks the
 * best match (synced lyrics preferred, then closest duration and title/artist match).
 */
export async function fetchLyrics(track: Track, force = false): Promise<LyricsResult | null> {
  if (!track || !track.name) return null
  const manual = loadManualLyrics(track.id)
  if (manual) return manual
  if (!force) {
    const cached = readCache(track.id)
    if (cached) return cached
  }
  const rawTitle = track.name.replace(/\.[^.]+$/, '').trim()
  const title = cleanSongTitle(rawTitle)
  const artist = track.artist && track.artist !== 'Unknown Artist' ? cleanSongArtist(track.artist) : ''
  const headers = { 'User-Agent': USER_AGENT, Accept: 'application/json' }
  const base = 'https://lrclib.net/api/'

  const urls: string[] = []
  if (artist) {
    const q = new URLSearchParams()
    q.set('artist_name', artist)
    q.set('track_name', title)
    if (track.album && track.album !== 'Unknown Album') q.set('album_name', track.album)
    if (track.duration > 0) q.set('duration', String(Math.round(track.duration)))
    urls.push(base + 'get?' + q.toString())
  }
  const search = (params: Record<string, string>) => base + 'search?' + new URLSearchParams(params).toString()
  if (artist) urls.push(search({ track_name: title, artist_name: artist }))
  urls.push(search({ track_name: title }))
  if (rawTitle && cleanSongTitle(rawTitle) !== rawTitle) urls.push(search({ track_name: rawTitle }))
  if (artist) urls.push(search({ q: artist + ' ' + title }))
  urls.push(search({ q: title }))

  let best: { synced: string; plain: string; score: number } | null = null
  let instrumental = false
  for (const url of urls) {
    let data: any
    try {
      const body = await httpGetText(url, headers)
      if (!body) continue
      data = JSON.parse(body)
    } catch { continue }
    const list: any[] = Array.isArray(data) ? data : (data && typeof data === 'object' ? [data] : [])
    for (const item of list) {
      if (!item || typeof item !== 'object') continue
      const l = pickLine(item)
      if (!l.synced.trim() && !l.plain.trim()) {
        if (item.instrumental === true) instrumental = true
        continue
      }
      const hasSynced = !!l.synced.trim() && parseLyrics(l.synced).lines.length > 0
      const durDiff = track.duration > 0 && item.duration
        ? Math.min(120, Math.abs(Number(item.duration) - track.duration))
        : 60
      const score = (hasSynced ? 0 : 1000) + durDiff + mismatchScore(item, title, artist)
      if (!best || score < best.score) best = { synced: l.synced, plain: l.plain, score }
    }
    // A close exact match needs no more requests.
    if (best && best.score < 25) break
  }

  if (best) {
    const r = resultFrom(best.synced, best.plain)
    if (r) { writeCache(track.id, r); return r }
  }
  if (instrumental) {
    return { lines: [{ time: null, text: '♪ Instrumental track (no sung lyrics)' }], synced: false, source: 'LRCLIB' }
  }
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
  return ans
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
