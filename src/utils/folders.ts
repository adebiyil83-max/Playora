// Home folder shortcuts. PLAYORA only lists media that is already in its library, which
// comes from the Android media library (MediaStore) or folders the user added. No file is
// read from a folder that PLAYORA has no permission to access.
import type { Track, VideoItem } from '../types'

export type FolderKey = 'recent' | 'downloads' | 'received' | 'dcim' | 'camera' | 'screenshots' | 'movies' | 'music'

export interface FolderShortcut {
  key: FolderKey
  label: string
  count: number
}

export const FOLDER_LABELS: Record<FolderKey, string> = {
  recent: 'Recent Files',
  downloads: 'Downloads',
  received: 'Received',
  dcim: 'DCIM',
  camera: 'Camera',
  screenshots: 'Screenshots',
  movies: 'Movies',
  music: 'Music',
}

const FOLDER_ORDER: FolderKey[] = ['recent', 'downloads', 'received', 'dcim', 'camera', 'screenshots', 'movies', 'music']

/** Classify a media path (and optional Android bucket/folder name) into a short folder category. */
export function folderCategoryOf(rawPath?: string, folder?: string): FolderKey | null {
  const p = ('/' + (rawPath || '') + '/' + (folder || '') + '/')
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .toLowerCase()
  const has = (re: RegExp) => re.test(p)
  if (has(/(?:^|\/)screen[ _-]?shots?(?:\/|$)/)) return 'screenshots'
  if (has(/(?:^|\/)camera(?:\/|$)/)) return 'camera'
  if (has(/(?:^|\/)dcim(?:\/|$)/)) return 'dcim'
  if (has(/(?:^|\/)downloads?(?:\/|$)/)) return 'downloads'
  if (has(/(?:^|\/)(received|bluetooth|telegram|whatsapp|signal|shareit|xender|inshots|snapdrop)(?:\/|$)/)) return 'received'
  if (has(/(?:^|\/)(movies?|films?)(?:\/|$)/)) return 'movies'
  if (has(/(?:^|\/)(music|audio|podcasts?)(?:\/|$)/)) return 'music'
  return null
}

interface MediaRef {
  path: string
  folder?: string
  addedAt: number
  lastModified?: number
}

function refsOf(tracks: Track[], videos: VideoItem[]): { tracks: MediaRef[]; videos: MediaRef[] } {
  return {
    tracks: tracks.map(t => ({ path: t.path || t.fileName || '', addedAt: t.addedAt, lastModified: t.lastModified })),
    videos: videos.map(v => ({ path: v.path || v.fileName || '', folder: v.folder && v.folder !== 'All' ? v.folder : '', addedAt: v.addedAt, lastModified: v.lastModified })),
  }
}

/** Folder shortcuts that have at least one accessible media item. */
export function folderShortcuts(tracks: Track[], videos: VideoItem[]): FolderShortcut[] {
  const refs = refsOf(tracks, videos)
  const counts: Record<FolderKey, number> = { recent: 0, downloads: 0, received: 0, dcim: 0, camera: 0, screenshots: 0, movies: 0, music: 0 }
  const total = refs.tracks.length + refs.videos.length
  if (total > 0) counts.recent = total
  for (const r of [...refs.tracks, ...refs.videos]) {
    const key = folderCategoryOf(r.path, r.folder)
    if (key) counts[key]++
  }
  return FOLDER_ORDER.filter(k => counts[k] > 0).map(k => ({ key: k, label: FOLDER_LABELS[k], count: counts[k] }))
}

function matchesFolder(key: FolderKey, r: MediaRef): boolean {
  if (key === 'recent') return true
  return folderCategoryOf(r.path, r.folder) === key
}

function recency(r: MediaRef): number {
  return Math.max(r.lastModified || 0, r.addedAt || 0)
}

/** Media items inside one folder shortcut. "Recent Files" is the newest media, newest first. */
export function folderMedia(key: FolderKey, tracks: Track[], videos: VideoItem[]): { tracks: Track[]; videos: VideoItem[] } {
  const videoRefs = new Map(videos.map(v => [v.id, { path: v.path || v.fileName || '', folder: v.folder && v.folder !== 'All' ? v.folder : '', addedAt: v.addedAt, lastModified: v.lastModified, id: v.id }]))
  const trackRefs = new Map(tracks.map(t => [t.id, { path: t.path || t.fileName || '', addedAt: t.addedAt, lastModified: t.lastModified, id: t.id }]))
  const pickedVideos = videos.filter(v => {
    const r = videoRefs.get(v.id)!
    return matchesFolder(key, r)
  })
  const pickedTracks = tracks.filter(t => {
    const r = trackRefs.get(t.id)!
    return matchesFolder(key, r)
  })
  if (key === 'recent') {
    const limit = 60
    return {
      videos: [...pickedVideos].sort((a, b) => recency(videoRefs.get(b.id)!) - recency(videoRefs.get(a.id)!)).slice(0, limit),
      tracks: [...pickedTracks].sort((a, b) => recency(trackRefs.get(b.id)!) - recency(trackRefs.get(a.id)!)).slice(0, limit),
    }
  }
  return { videos: pickedVideos, tracks: pickedTracks }
}

export function isFolderKey(key: string | undefined): key is FolderKey {
  return !!key && (FOLDER_ORDER as string[]).includes(key)
}
