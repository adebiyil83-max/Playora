// PLAYORA Intelligence: local recommendations, skip detection, reports and smart playlists.
// All calculations run on device with the library and history already stored in PLAYORA.
import type { Track, VideoItem, SkipEvent } from '../types'

interface PlayEvent { id: string; kind: 'audio' | 'video'; ts: number }

export interface Recommendation {
  track: Track
  score: number
  reason: string
}

export function recommendations(tracks: Track[], history: PlayEvent[], limit = 20): Recommendation[] {
  const now = Date.now()
  const recent = history.filter(e => e.kind === 'audio' && now - e.ts < 30 * 24 * 3600 * 1000).slice(-300)
  const byId = new Map(tracks.map(t => [t.id, t]))
  const genreAffinity = new Map<string, number>()
  const artistAffinity = new Map<string, number>()
  recent.forEach((e, i) => {
    const t = byId.get(e.id)
    if (!t) return
    const w = 1 + i / Math.max(1, recent.length)
    if (t.genre && t.genre !== 'Unknown') genreAffinity.set(t.genre, (genreAffinity.get(t.genre) || 0) + w)
    if (t.artist && t.artist !== 'Unknown Artist') artistAffinity.set(t.artist, (artistAffinity.get(t.artist) || 0) + w)
  })
  const listenedGenres = new Set(recent.map(e => byId.get(e.id)?.genre).filter(Boolean) as string[])
  const out: Recommendation[] = []
  for (const t of tracks) {
    if (recent.slice(-20).some(e => e.id === t.id)) continue // do not suggest the very last songs
    let score = 0
    let reason = ''
    const g = t.genre && t.genre !== 'Unknown' ? genreAffinity.get(t.genre) || 0 : 0
    const a = t.artist && t.artist !== 'Unknown Artist' ? artistAffinity.get(t.artist) || 0 : 0
    if (g > 0) { score += g * 1.5; reason = `Because you listen to ${t.genre}` }
    if (a > 0) { score += a * 2; reason = `Because you play ${t.artist}` }
    if (!t.playCount) { score += 2; if (!reason) reason = 'Not played yet' }
    else if (t.favorite) { score += 1; if (!reason) reason = 'One of your favourites' }
    if (t.lastPlayedAt && now - t.lastPlayedAt > 21 * 24 * 3600 * 1000) { score += 1.5; if (!reason) reason = 'You have not played this for a while' }
    if (!listenedGenres.has(t.genre) && t.genre && t.genre !== 'Unknown') { score += 0.5 }
    if (t.playCount > 0 && !t.favorite) score -= 0.4
    if (score > 0) out.push({ track: t, score, reason: reason || 'Suggested from your library' })
  }
  return out.sort((x, y) => y.score - x.score || (y.track.addedAt || 0) - (x.track.addedAt || 0)).slice(0, limit)
}

export function skipCounts(skips: SkipEvent[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const s of skips) m.set(s.id, (m.get(s.id) || 0) + 1)
  return m
}

export function frequentlySkipped(tracks: Track[], skips: SkipEvent[]): { track: Track; skips: number; plays: number }[] {
  const counts = skipCounts(skips)
  const out: { track: Track; skips: number; plays: number }[] = []
  for (const t of tracks) {
    const n = counts.get(t.id) || 0
    if (!n) continue
    // skipped often compared with how often it is played to the end
    if (n >= 2 && n >= (t.playCount || 0)) out.push({ track: t, skips: n, plays: t.playCount || 0 })
  }
  return out.sort((a, b) => b.skips - a.skips)
}

export function forgottenFavourites(tracks: Track[], days = 30): Track[] {
  const cutoff = Date.now() - days * 24 * 3600 * 1000
  return tracks
    .filter(t => t.favorite && (!t.lastPlayedAt || t.lastPlayedAt < cutoff))
    .sort((a, b) => (a.lastPlayedAt || 0) - (b.lastPlayedAt || 0))
    .slice(0, 40)
}

export function similarTracks(tracks: Track[], seed: Track, limit = 12): Track[] {
  const seedYear = seed.year || 0
  return tracks
    .filter(t => t.id !== seed.id)
    .map(t => {
      let score = 0
      if (seed.genre && seed.genre !== 'Unknown' && t.genre === seed.genre) score += 3
      if (seed.artist && seed.artist !== 'Unknown Artist' && t.artist === seed.artist) score += 4
      if (seed.album && seed.album !== 'Unknown Album' && t.album === seed.album) score += 2
      if (seedYear && t.year) {
        const d = Math.abs(t.year - seedYear)
        if (d <= 2) score += 2
        else if (d <= 5) score += 1
      }
      if (seed.language && t.language && seed.language === t.language) score += 1
      if (seed.tags?.length && t.tags?.length && seed.tags.some(x => t.tags!.includes(x))) score += 1
      // same artist or genre is the minimum useful match
      if (score < 2) score = 0
      return { t, score }
    })
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score || (b.t.playCount || 0) - (a.t.playCount || 0))
    .slice(0, limit)
    .map(x => x.t)
}

export interface EntertainmentReport {
  totalEvents: number
  musicPlays: number
  videoPlays: number
  listeningSeconds: number
  videoSeconds: number
  skips: number
  topArtists: { name: string; plays: number }[]
  topGenres: { name: string; plays: number }[]
  last7Days: { label: string; count: number }[]
  videosWatched: number
  videosPartial: number
  completionRate: number
}

/** Estimate listening time: each play event counts until the next event, capped at 10 minutes. */
export function personalReport(tracks: Track[], videos: VideoItem[], history: PlayEvent[], skips: SkipEvent[]): EntertainmentReport {
  const byTrack = new Map(tracks.map(t => [t.id, t]))
  const byVideo = new Map(videos.map(v => [v.id, v]))
  const music = history.filter(e => e.kind === 'audio' && byTrack.has(e.id))
  const vid = history.filter(e => e.kind === 'video' && byVideo.has(e.id))
  let listeningSeconds = 0
  for (let i = 0; i < music.length; i++) {
    const cur = byTrack.get(music[i].id)!
    const next = music[i + 1]?.ts
    const gap = next ? Math.min(600, (next - music[i].ts) / 1000) : Math.min(600, cur.duration || 180)
    const dur = cur.duration || gap
    listeningSeconds += Math.max(0, Math.min(dur, gap || dur))
  }
  const videoSeconds = videos.reduce((a, v) => a + (v.watched ? (v.duration || 0) : Math.min(v.duration || 0, v.position || 0)), 0)
  const artistMap = new Map<string, number>()
  const genreMap = new Map<string, number>()
  for (const e of music) {
    const t = byTrack.get(e.id)!
    if (t.artist && t.artist !== 'Unknown Artist') artistMap.set(t.artist, (artistMap.get(t.artist) || 0) + 1)
    if (t.genre && t.genre !== 'Unknown') genreMap.set(t.genre, (genreMap.get(t.genre) || 0) + 1)
  }
  const top = (m: Map<string, number>) => Array.from(m.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, plays]) => ({ name, plays }))
  const last7Days: { label: string; count: number }[] = []
  for (let i = 6; i >= 0; i--) {
    const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i)
    const next = d.getTime() + 24 * 3600 * 1000
    last7Days.push({ label: d.toLocaleDateString([], { weekday: 'short' }), count: history.filter(e => e.ts >= d.getTime() && e.ts < next).length })
  }
  const watched = videos.filter(v => v.watched).length
  const partial = videos.filter(v => !v.watched && v.position > 3).length
  const started = watched + partial
  return {
    totalEvents: history.length,
    musicPlays: music.length,
    videoPlays: vid.length,
    listeningSeconds,
    videoSeconds,
    skips: skips.length,
    topArtists: top(artistMap),
    topGenres: top(genreMap),
    last7Days,
    videosWatched: watched,
    videosPartial: partial,
    completionRate: started ? Math.round((watched / started) * 100) : 0,
  }
}

export function formatLongTime(sec: number): string {
  if (!isFinite(sec) || sec <= 0) return '0 min'
  const h = Math.floor(sec / 3600)
  const m = Math.round((sec % 3600) / 60)
  return h > 0 ? `${h} h ${m} min` : `${m} min`
}

export interface SmartPlaylistIdea {
  id: string
  name: string
  note: string
  pick: (tracks: Track[]) => Track[]
}

export const SMART_PLAYLIST_IDEAS: SmartPlaylistIdea[] = [
  { id: 'unplayed', name: 'Never played', note: 'Tracks with zero plays', pick: t => t.filter(x => !x.playCount) },
  { id: 'forgotten', name: 'Forgotten favourites', note: 'Favourites not played for 30 days', pick: t => forgottenFavourites(t, 30) },
  { id: 'recent', name: 'Recently added', note: 'Tracks added in the last 14 days', pick: t => t.filter(x => Date.now() - x.addedAt < 14 * 24 * 3600 * 1000) },
  { id: 'long', name: 'Long listens', note: 'Tracks longer than 6 minutes', pick: t => t.filter(x => (x.duration || 0) > 360) },
  { id: 'short', name: 'Quick picks', note: 'Tracks shorter than 3 minutes', pick: t => t.filter(x => (x.duration || 0) > 0 && x.duration! < 180) },
  { id: 'top', name: 'Top played', note: 'Your 30 most played tracks', pick: t => [...t].sort((a, b) => (b.playCount || 0) - (a.playCount || 0)).filter(x => (x.playCount || 0) > 0).slice(0, 30) },
  { id: 'noart', name: 'Missing artwork', note: 'Tracks without cover art', pick: t => t.filter(x => !x.cover) },
  { id: 'local', name: 'Device files', note: 'Tracks from connected device folders', pick: t => t.filter(x => x.source === 'device') },
]

export function decadeOf(t: { year?: number }): string {
  if (!t.year || t.year < 1900) return 'Unknown'
  return `${Math.floor(t.year / 10) * 10}s`
}
