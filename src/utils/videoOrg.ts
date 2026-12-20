import type { VideoCategory, VideoItem } from '../types'

export interface SeriesInfo {
  series: string
  season: number
  episode: number
  episodeTitle: string
}

function cleanSeriesName(s: string): string {
  return s.replace(/[._]+/g, ' ').replace(/\s*[-–]\s*$/, '').replace(/\s+/g, ' ').trim()
}
function cleanTitle(s: string): string {
  return s.replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Detect a TV episode name. Supports S01E02, s1e2, 1x02, "Season 1 Episode 2". */
export function parseSeries(fileName: string): SeriesInfo | null {
  const base = fileName.replace(/\.[^.]+$/, '')
  const patterns: RegExp[] = [
    /^(.*?)[\s._-]*[Ss](\d{1,3})[\s._-]*[Ee](\d{1,3})(?:[\s._-]+(.*))?$/,
    /^(.*?)[\s._-]+(\d{1,2})x(\d{1,3})(?:[\s._-]+(.*))?$/,
    /^(.*?)[\s._-]+season[\s._-]*(\d{1,3})[\s._-]*episode[\s._-]*(\d{1,3})(?:[\s._-]+(.*))?$/i,
  ]
  for (const re of patterns) {
    const m = base.match(re)
    if (!m) continue
    const series = cleanSeriesName(m[1] || '')
    const season = parseInt(m[2], 10)
    const episode = parseInt(m[3], 10)
    if (!series || !isFinite(season) || !isFinite(episode)) continue
    // avoid matching a plain number as the series name (for example "1080p")
    if (/^\d+$/.test(series)) continue
    return { series, season, episode, episodeTitle: cleanTitle(m[4] || '') }
  }
  return null
}

/** Shortest duration (seconds) for an ordinary video to count as a Movie. */
export const MOVIE_MIN_DURATION = 30 * 60

/**
 * Series detection for a video. A manual Series correction keeps a file in Series even
 * when its name has no episode pattern: the show name is taken from the file name and
 * it becomes season 1, episode 1 unless a number can be read from the name.
 */
export function seriesInfoOf(v: VideoItem): SeriesInfo | null {
  if (v.manualCategory && v.manualCategory !== 'series') return null
  const parsed = parseSeries(v.fileName || v.name)
  if (parsed) return parsed
  if (v.manualCategory !== 'series') return null
  const base = (v.fileName || v.name || 'Video').replace(/\.[^.]+$/, '')
  const epMatch = base.match(/^(.*?)[\s._-]*(?:episode|ep|e)[\s._-]*(\d{1,3})\s*$/i)
  const title = cleanSeriesName(epMatch ? epMatch[1] : base) || 'My Series'
  const episode = epMatch ? Math.max(1, parseInt(epMatch[2], 10) || 1) : 1
  return { series: title, season: 1, episode, episodeTitle: '' }
}

/**
 * Category of a video, using the PLAYORA priority rules:
 * 1. Recognised TV series episodes (or a manual Series choice) -> Series.
 * 2. Other videos of 30 minutes or longer (or a manual Movie choice) -> Movies.
 * 3. Other videos shorter than 30 minutes (or a manual Short video choice) -> Short Videos.
 * Duration alone never makes a video a Series.
 */
export function videoCategoryOf(v: VideoItem): VideoCategory {
  if (v.manualCategory) return v.manualCategory
  if (seriesInfoOf(v)) return 'series'
  if ((v.duration || 0) >= MOVIE_MIN_DURATION) return 'movie'
  return 'short'
}

export function isMovie(v: VideoItem): boolean {
  return videoCategoryOf(v) === 'movie'
}

export interface SeriesGroup {
  name: string
  videos: VideoItem[]
  seasons: { season: number; videos: VideoItem[] }[]
  watchedCount: number
  next: VideoItem | null
}

export function episodeLabel(v: VideoItem): string {
  const info = seriesInfoOf(v)
  if (!info) return v.name
  const s = String(info.season).padStart(2, '0')
  const e = String(info.episode).padStart(2, '0')
  return `S${s}E${e}${info.episodeTitle ? ' · ' + info.episodeTitle : ''}`
}

function sortEpisodes(list: VideoItem[]): VideoItem[] {
  return [...list].sort((a, b) => {
    const A = seriesInfoOf(a)!
    const B = seriesInfoOf(b)!
    return A.season - B.season || A.episode - B.episode || a.name.localeCompare(b.name)
  })
}

export function buildSeries(videos: VideoItem[]): SeriesGroup[] {
  const map = new Map<string, VideoItem[]>()
  for (const v of videos) {
    const info = seriesInfoOf(v)
    if (!info) continue
    const key = info.series.toLowerCase()
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(v)
  }
  const groups: SeriesGroup[] = []
  for (const [, list] of map) {
    const sorted = sortEpisodes(list)
    const name = seriesInfoOf(sorted[0])!.series
    const seasonMap = new Map<number, VideoItem[]>()
    for (const v of sorted) {
      const s = seriesInfoOf(v)!.season
      if (!seasonMap.has(s)) seasonMap.set(s, [])
      seasonMap.get(s)!.push(v)
    }
    const seasons = Array.from(seasonMap.entries()).sort((a, b) => a[0] - b[0]).map(([season, vids]) => ({ season, videos: vids }))
    const watchedCount = sorted.filter(v => v.watched).length
    const firstUnwatched = sorted.find(v => !v.watched && !(v.position > 3)) || sorted.find(v => !v.watched) || null
    groups.push({ name, videos: sorted, seasons, watchedCount, next: firstUnwatched })
  }
  return groups.sort((a, b) => a.name.localeCompare(b.name))
}

/** The episode after the given one, in season/episode order. */
export function nextEpisode(videos: VideoItem[], current: VideoItem): VideoItem | null {
  const info = seriesInfoOf(current)
  if (!info) return null
  const list = sortEpisodes(videos.filter(v => {
    const i = seriesInfoOf(v)
    return i && i.series.toLowerCase() === info.series.toLowerCase()
  }))
  const idx = list.findIndex(v => v.id === current.id)
  if (idx < 0 || idx >= list.length - 1) return null
  return list[idx + 1]
}

export function previousEpisode(videos: VideoItem[], current: VideoItem): VideoItem | null {
  const info = seriesInfoOf(current)
  if (!info) return null
  const list = sortEpisodes(videos.filter(v => {
    const i = seriesInfoOf(v)
    return i && i.series.toLowerCase() === info.series.toLowerCase()
  }))
  const idx = list.findIndex(v => v.id === current.id)
  if (idx <= 0) return null
  return list[idx - 1]
}
