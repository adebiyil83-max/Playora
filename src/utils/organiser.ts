// PLAYORA Organiser helpers: duplicate detection, auto categorisation, tags,
// smart collection rules, missing artwork and storage reports.
import type { Track, VideoItem, SmartRule } from '../types'
import { seriesInfoOf, isMovie } from './videoOrg'

export function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('')
}

export async function sha256Bytes(data: ArrayBuffer | Uint8Array): Promise<string> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      // copy into a fresh buffer so shared views do not throw
      const copy = new Uint8Array(bytes.byteLength)
      copy.set(bytes)
      return toHex(await crypto.subtle.digest('SHA-256', copy.buffer))
    }
  } catch { /* fall through to fallback */ }
  // small non-cryptographic fallback for very old browsers
  let h1 = 0x811c9dc5, h2 = 0x01000193
  for (let i = 0; i < bytes.length; i++) {
    h1 = Math.imul(h1 ^ bytes[i], 0x01000193) >>> 0
    h2 = Math.imul(h2 + bytes[i], 0x85ebca6b) >>> 0
  }
  return 'fnv' + h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0') + bytes.length.toString(16)
}

/** Fingerprint of a file: size + SHA-256 of the first and last 128 KB. Fast on large files. */
export async function fingerprintFile(file: Blob): Promise<string> {
  const part = 128 * 1024
  const head = new Uint8Array(await file.slice(0, part).arrayBuffer())
  const tail = file.size > part ? new Uint8Array(await file.slice(Math.max(part, file.size - part)).arrayBuffer()) : new Uint8Array(0)
  const size = new Uint8Array(8)
  new DataView(size.buffer).setFloat64(0, file.size)
  const all = new Uint8Array(size.length + head.length + tail.length)
  all.set(size, 0)
  all.set(head, size.length)
  all.set(tail, size.length + head.length)
  return 'sha256:' + await sha256Bytes(all)
}

export function metaKey(t: Track): string {
  return [t.artist, t.name, Math.round(t.duration || 0)].map(x => String(x || '').trim().toLowerCase()).join('|')
}

export interface DuplicateGroup {
  key: string
  reason: 'fingerprint' | 'tags'
  tracks: Track[]
}

export function findDuplicateGroups(tracks: Track[]): DuplicateGroup[] {
  const groups: DuplicateGroup[] = []
  const used = new Set<string>()
  const byFp = new Map<string, Track[]>()
  for (const t of tracks) {
    if (!t.fingerprint) continue
    if (!byFp.has(t.fingerprint)) byFp.set(t.fingerprint, [])
    byFp.get(t.fingerprint)!.push(t)
  }
  for (const [key, list] of byFp) {
    if (list.length < 2) continue
    groups.push({ key, reason: 'fingerprint', tracks: list })
    list.forEach(t => used.add(t.id))
  }
  const byMeta = new Map<string, Track[]>()
  for (const t of tracks) {
    if (used.has(t.id)) continue
    const k = metaKey(t)
    if (!byMeta.has(k)) byMeta.set(k, [])
    byMeta.get(k)!.push(t)
  }
  for (const [key, list] of byMeta) {
    if (list.length < 2) continue
    // zero-duration untitled entries are not useful duplicate signals
    if (!list[0].name || list[0].name === 'Unknown') continue
    groups.push({ key, reason: 'tags', tracks: list })
  }
  return groups.sort((a, b) => b.tracks.length - a.tracks.length)
}

const GENRE_RULES: [RegExp, string][] = [
  [/hip[\s_-]?hop|rap\b|trap\b|drill\b/i, 'Hip-Hop'],
  [/r&b|rnb|soul\b|funk\b/i, 'R&B'],
  [/rock|metal|punk|grunge|indie/i, 'Rock'],
  [/pop\b|dance[\s-]?pop|synthpop/i, 'Pop'],
  [/jazz|swing|bebop|blues/i, 'Jazz'],
  [/classical|symphon|sonata|concerto|orchestra|baroque|opera/i, 'Classical'],
  [/electronic|edm|techno|house\b|trance|dubstep|ambient|electro/i, 'Electronic'],
  [/reggae|dancehall|ska\b/i, 'Reggae'],
  [/country|bluegrass|folk\b|acoustic/i, 'Folk'],
  [/gospel|worship|hymn|church/i, 'Gospel'],
  [/afrobeat|amapiano|highlife|afro/i, 'Afrobeat'],
  [/latin|salsa|bachata|reggaeton|cumbia/i, 'Latin'],
  [/soundtrack|ost\b|score\b|theme\b/i, 'Soundtrack'],
  [/podcast|audiobook|lecture|sermon|speech/i, 'Spoken Word'],
]

export function guessGenre(t: Track): string {
  if (t.genre && t.genre !== 'Unknown' && t.genre.trim()) return t.genre
  const hay = `${t.name} ${t.album} ${t.artist} ${t.fileName || ''}`.toLowerCase()
  for (const [re, g] of GENRE_RULES) if (re.test(hay)) return g
  return 'Unknown'
}

const MUSIC_TAG_RULES: [RegExp, string][] = [
  [/\blive\b/i, 'live'],
  [/\bremix|mix\b/i, 'remix'],
  [/\bacoustic|unplugged\b/i, 'acoustic'],
  [/\binstrumental|karaoke\b/i, 'instrumental'],
  [/\bcover\b/i, 'cover'],
  [/\bremaster(ed)?\b/i, 'remaster'],
  [/\bdemo\b/i, 'demo'],
  [/\bexplicit|dirty\b/i, 'explicit'],
  [/\bpodcast\b/i, 'podcast'],
  [/\baudiobook\b/i, 'audiobook'],
  [/\bsoundtrack|\bost\b/i, 'soundtrack'],
  [/\bnight|sleep|lullaby\b/i, 'night'],
  [/\bworkout|gym|run\b/i, 'workout'],
  [/\bfocus|study|reading\b/i, 'focus'],
  [/\bparty|club|dance\b/i, 'party'],
]

export function detectMusicTags(text: string): string[] {
  const out = new Set<string>()
  for (const [re, tag] of MUSIC_TAG_RULES) if (re.test(text)) out.add(tag)
  return Array.from(out)
}

export function autoTagsForTrack(t: Track): string[] {
  const found = detectMusicTags(`${t.name} ${t.album} ${t.fileName || ''}`)
  return Array.from(new Set([...(t.tags || []), ...found]))
}

export function autoTagsForVideo(v: VideoItem): string[] {
  const out = new Set<string>(v.tags || [])
  if (seriesInfoOf(v)) out.add('series')
  else if (isMovie(v)) out.add('movie')
  if (/\b4k|2160p\b/i.test(v.name)) out.add('4k')
  if (/\b1080p\b/i.test(v.name)) out.add('1080p')
  if (/\b720p\b/i.test(v.name)) out.add('720p')
  if (v.watched) out.add('watched')
  if (v.subtitleUrl) out.add('subtitled')
  if (detectMusicTags(v.name).includes('explicit')) out.add('explicit')
  return Array.from(out)
}

export function categoriseTrack(t: Track): { genre: string; tags: string[] } {
  return { genre: guessGenre(t), tags: autoTagsForTrack(t) }
}

export function matchesRule(track: Track, video: VideoItem | null, rule: SmartRule): boolean {
  if (rule.kind === 'music' && !video) { /* ok */ }
  if (rule.kind === 'video') { if (!video) return false; return matchesVideoRule(video, rule) }
  if (!video) {
    if (rule.genre && !(track.genre || '').toLowerCase().includes(rule.genre.toLowerCase())) return false
    if (rule.artist && !(track.artist || '').toLowerCase().includes(rule.artist.toLowerCase())) return false
    if (rule.folder && !(track.path || '').toLowerCase().includes(rule.folder.toLowerCase())) return false
    if (rule.tag && !(track.tags || []).some(x => x.toLowerCase() === rule.tag!.toLowerCase())) return false
    if (rule.format && (track.format || '').toLowerCase() !== rule.format.toLowerCase()) return false
    if (rule.minYear && (track.year || 0) < rule.minYear) return false
    if (rule.maxYear && (track.year || 9999) > rule.maxYear) return false
    if (rule.minDuration && (track.duration || 0) < rule.minDuration) return false
    if (rule.maxDuration && (track.duration || 0) > rule.maxDuration) return false
    if (rule.unplayed && (track.playCount || 0) > 0) return false
    if (rule.favourite && !track.favorite) return false
    if (rule.missingArtwork && track.cover) return false
    return true
  }
  return matchesVideoRule(video, rule)
}

export function matchesVideoRule(video: VideoItem, rule: SmartRule): boolean {
  if (rule.kind === 'music') return false
  if (rule.folder && !(video.path || video.folder || '').toLowerCase().includes(rule.folder.toLowerCase())) return false
  if (rule.tag && !(video.tags || []).some(x => x.toLowerCase() === rule.tag!.toLowerCase())) return false
  if (rule.format && (video.format || '').toLowerCase() !== rule.format.toLowerCase()) return false
  if (rule.minYear && (video.year || 0) < rule.minYear) return false
  if (rule.maxYear && (video.year || 9999) > rule.maxYear) return false
  if (rule.minDuration && (video.duration || 0) < rule.minDuration) return false
  if (rule.maxDuration && (video.duration || 0) > rule.maxDuration) return false
  if (rule.unplayed && (video.watched || video.position > 0)) return false
  if (rule.favourite && !video.favorite) return false
  if (rule.missingArtwork && video.thumbnail) return false
  return true
}

export function evaluateRule(rule: SmartRule, tracks: Track[], videos: VideoItem[]): { tracks: Track[]; videos: VideoItem[] } {
  const useTracks = rule.kind !== 'video'
  const useVideos = rule.kind !== 'music'
  return {
    tracks: useTracks ? tracks.filter(t => matchesRule(t, null, rule)) : [],
    videos: useVideos ? videos.filter(v => matchesVideoRule(v, rule)) : [],
  }
}

export function describeRule(rule: SmartRule): string {
  const parts: string[] = []
  parts.push(rule.kind === 'music' ? 'Music' : rule.kind === 'video' ? 'Videos' : 'Music and videos')
  if (rule.genre) parts.push('genre ' + rule.genre)
  if (rule.artist) parts.push('artist ' + rule.artist)
  if (rule.folder) parts.push('folder ' + rule.folder)
  if (rule.tag) parts.push('tag ' + rule.tag)
  if (rule.format) parts.push('format ' + rule.format)
  if (rule.minYear || rule.maxYear) parts.push('year ' + (rule.minYear || '…') + '–' + (rule.maxYear || '…'))
  if (rule.minDuration || rule.maxDuration) parts.push('length ' + (rule.minDuration || 0) + '–' + (rule.maxDuration || '∞') + ' s')
  if (rule.unplayed) parts.push('not played yet')
  if (rule.favourite) parts.push('favourite')
  if (rule.missingArtwork) parts.push('missing artwork')
  return parts.join(' · ')
}

export function missingArtwork(tracks: Track[], videos: VideoItem[]) {
  return {
    tracks: tracks.filter(t => !t.cover),
    videos: videos.filter(v => !v.thumbnail),
  }
}

export interface StorageReport {
  audioBytes: number
  videoBytes: number
  totalBytes: number
  largest: { name: string; kind: 'audio' | 'video'; bytes: number }[]
  duplicateGroups: DuplicateGroup[]
  duplicateFiles: number
  duplicateWaste: number
}

export function storageReport(tracks: Track[], videos: VideoItem[]): StorageReport {
  const audioBytes = tracks.reduce((a, t) => a + (t.size || 0), 0)
  const videoBytes = videos.reduce((a, v) => a + (v.size || 0), 0)
  const largest = [
    ...tracks.filter(t => t.size).map(t => ({ name: t.name, kind: 'audio' as const, bytes: t.size! })),
    ...videos.filter(v => v.size).map(v => ({ name: v.name, kind: 'video' as const, bytes: v.size! })),
  ].sort((a, b) => b.bytes - a.bytes).slice(0, 10)
  const duplicateGroups = findDuplicateGroups(tracks)
  let duplicateFiles = 0
  let duplicateWaste = 0
  for (const g of duplicateGroups) {
    duplicateFiles += g.tracks.length - 1
    const sizes = g.tracks.map(t => t.size || 0).sort((a, b) => a - b)
    for (let i = 0; i < sizes.length - 1; i++) duplicateWaste += sizes[i]
  }
  return { audioBytes, videoBytes, totalBytes: audioBytes + videoBytes, largest, duplicateGroups, duplicateFiles, duplicateWaste }
}
