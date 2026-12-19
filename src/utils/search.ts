import type { Track, VideoItem } from '../types'

export interface SearchFilters {
  q: string
  kind: 'all' | 'music' | 'videos'
  field: 'any' | 'title' | 'artist' | 'album' | 'genre' | 'folder'
  artist: string
  album: string
  genre: string
  folder: string
  format: string
  minDuration: number // seconds, 0 = no limit
  maxDuration: number
  minSizeMB: number
  maxSizeMB: number
  sort: 'relevance' | 'name' | 'artist' | 'duration' | 'size' | 'recent'
}

export const defaultFilters: SearchFilters = {
  q: '', kind: 'all', field: 'any', artist: '', album: '', genre: '', folder: '',
  format: '', minDuration: 0, maxDuration: 0, minSizeMB: 0, maxSizeMB: 0, sort: 'relevance',
}

const folderOf = (path?: string) => {
  if (!path) return ''
  const i = path.lastIndexOf('/')
  return i >= 0 ? path.slice(0, i) : ''
}

const includes = (value: string | undefined | null, needle: string) =>
  !needle.trim() || (value || '').toLowerCase().includes(needle.trim().toLowerCase())

export interface SearchResult {
  tracks: Track[]
  videos: VideoItem[]
  total: number
}

export function searchLibrary(tracks: Track[], videos: VideoItem[], f: SearchFilters): SearchResult {
  const q = f.q.trim().toLowerCase()
  const sizeOK = (bytes?: number) => {
    const mb = (bytes || 0) / (1024 * 1024)
    if (f.minSizeMB > 0 && mb < f.minSizeMB) return false
    if (f.maxSizeMB > 0 && mb > f.maxSizeMB) return false
    return true
  }
  const durOK = (dur: number) => {
    if (f.minDuration > 0 && (dur || 0) < f.minDuration) return false
    if (f.maxDuration > 0 && (dur || 0) > f.maxDuration) return false
    return true
  }
  const textOKTrack = (t: Track) => {
    if (!q) return true
    if (f.field === 'title') return includes(t.name, q)
    if (f.field === 'artist') return includes(t.artist, q)
    if (f.field === 'album') return includes(t.album, q)
    if (f.field === 'genre') return includes(t.genre, q)
    if (f.field === 'folder') return includes(folderOf(t.path), q)
    return [t.name, t.artist, t.album, t.genre, t.fileName, t.path].some(x => includes(x, q))
  }
  const textOKVideo = (v: VideoItem) => {
    if (!q) return true
    if (f.field === 'title') return includes(v.name, q)
    if (f.field === 'genre') return false
    if (f.field === 'artist' || f.field === 'album') return false
    if (f.field === 'folder') return includes(folderOf(v.path) || v.folder, q)
    return [v.name, v.fileName, v.folder, v.path].some(x => includes(x, q))
  }

  let tr = f.kind === 'videos' ? [] : tracks.filter(t =>
    textOKTrack(t) &&
    includes(t.artist, f.artist) &&
    includes(t.album, f.album) &&
    includes(t.genre, f.genre) &&
    includes(folderOf(t.path), f.folder) &&
    (!f.format || (t.format || '').toLowerCase() === f.format.toLowerCase()) &&
    durOK(t.duration) &&
    sizeOK(t.size)
  )
  let vi = f.kind === 'music' ? [] : videos.filter(v =>
    textOKVideo(v) &&
    !f.artist.trim() &&
    !f.album.trim() &&
    !f.genre.trim() &&
    includes(folderOf(v.path) || v.folder, f.folder) &&
    (!f.format || (v.format || '').toLowerCase() === f.format.toLowerCase()) &&
    durOK(v.duration) &&
    sizeOK(v.size)
  )

  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
  if (f.sort === 'name') { tr = [...tr].sort(byName); vi = [...vi].sort(byName) }
  else if (f.sort === 'artist') tr = [...tr].sort((a, b) => a.artist.localeCompare(b.artist) || a.name.localeCompare(b.name))
  else if (f.sort === 'duration') { tr = [...tr].sort((a, b) => a.duration - b.duration); vi = [...vi].sort((a, b) => a.duration - b.duration) }
  else if (f.sort === 'size') { tr = [...tr].sort((a, b) => (b.size || 0) - (a.size || 0)); vi = [...vi].sort((a, b) => (b.size || 0) - (a.size || 0)) }
  else if (f.sort === 'recent') { tr = [...tr].sort((a, b) => b.addedAt - a.addedAt); vi = [...vi].sort((a, b) => b.addedAt - a.addedAt) }

  return { tracks: tr, videos: vi, total: tr.length + vi.length }
}
