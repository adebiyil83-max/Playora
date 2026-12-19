// Import device media through the native bridge (Android MediaStore / iOS library).
// Permission is requested only when the user presses the scan button.
import { useStore } from '../store'
import { uid } from './format'
import { hasNative, nativeQueryMediaStore, nativeRequestPermission, nativeStreamUrl, type NativeMediaItem } from './native'
import { probeAudio, probeVideo } from './device'
import type { DeviceRoot, Track, VideoItem } from '../types'

export const NATIVE_ROOT_ID = 'native-media'

const extOf = (name: string) => {
  const i = name.lastIndexOf('.')
  return i > 0 ? name.slice(i + 1).toLowerCase() : ''
}

function parseName(fileName: string): { name: string; artist: string } {
  let name = fileName.replace(/\.[^.]+$/, '')
  let artist = 'Unknown Artist'
  if (name.includes(' - ')) {
    const i = name.indexOf(' - ')
    artist = name.slice(0, i).trim() || artist
    name = name.slice(i + 3).trim() || name
  }
  return { name, artist }
}

export function nativeMediaSupported(): boolean {
  return hasNative('queryMediaStore')
}

/** Ask for media permission at this moment, read MediaStore, and add new files to the PLAYORA library. */
export async function importNativeMedia(kind: 'audio' | 'video' | 'all' = 'all'): Promise<string> {
  if (!hasNative('queryMediaStore')) {
    throw new Error('Device media scanning needs the PLAYORA Android or iOS app. In the browser, use "Add folder" or "Select files" instead.')
  }
  const allowed = await nativeRequestPermission(kind)
  if (allowed === false) throw new Error('Storage permission was not granted. PLAYORA can only read media after you allow it.')

  const st = useStore.getState()
  const kinds: ('audio' | 'video')[] = kind === 'all' ? ['audio', 'video'] : [kind]
  const items: { kind: 'audio' | 'video'; item: NativeMediaItem }[] = []
  for (const k of kinds) {
    const list = await nativeQueryMediaStore(k)
    for (const item of list) if (item && (item.uri || item.path)) items.push({ kind: k, item })
  }
  if (!items.length) return 'No music or video files found in the device media library.'

  let root = st.deviceRoots.find(r => r.id === NATIVE_ROOT_ID)
  if (!root) {
    root = { id: NATIVE_ROOT_ID, name: 'Device media library', kind: 'native', addedAt: Date.now(), persistent: false } as DeviceRoot
    st.addDeviceRoot(root)
  }

  const existingTracks = new Set(st.tracks.map(t => t.fileId).filter(Boolean) as string[])
  const existingVideos = new Set(st.videos.map(v => v.fileId).filter(Boolean) as string[])
  const newTracks: Track[] = []
  const newVideos: VideoItem[] = []
  const now = Date.now()

  for (const { kind: k, item } of items) {
    const fid = 'native:' + (item.id || item.uri || item.path || item.name)
    const fileName = item.name || (item.path ? item.path.split('/').pop() || item.name : 'Media')
    const format = extOf(fileName) || (item.mime ? item.mime.split('/').pop() || '' : '')
    let url = item.uri
    const stream = await nativeStreamUrl(item.uri)
    if (stream) url = stream
    const albumArt = item.albumId ? ('content://media/external/audio/albumart/' + item.albumId) : null
    if (k === 'audio') {
      if (existingTracks.has(fid)) continue
      const p = parseName(fileName)
      let dur = typeof item.duration === 'number' ? item.duration : 0
      if (!dur) { try { dur = await probeAudio(url) } catch {} }
      newTracks.push({
        id: uid(),
        name: item.title || p.name,
        artist: item.artist || p.artist,
        album: item.album || 'Unknown Album',
        genre: 'Unknown',
        duration: dur,
        url,
        cover: albumArt,
        addedAt: now,
        lastPlayedAt: null,
        playCount: 0,
        favorite: false,
        source: 'device',
        fileId: fid,
        rootId: NATIVE_ROOT_ID,
        path: item.path || fileName,
        fileName,
        size: item.size,
        format,
        lastModified: item.lastModified,
      })
      existingTracks.add(fid)
    } else {
      if (existingVideos.has(fid)) continue
      const folder = item.path && item.path.includes('/') ? item.path.slice(item.path.lastIndexOf('/', (item.path.lastIndexOf('/') - 1) >= 0 ? item.path.lastIndexOf('/') - 1 : 0) + 1, item.path.lastIndexOf('/')) || 'Device media' : 'Device media'
      let vDur = typeof item.duration === 'number' ? item.duration : 0
      let vThumb: string | null = null
      let vW = 0, vH = 0
      try {
        const info = await probeVideo(url)
        if (info.duration > 0) vDur = info.duration
        if (info.thumb) vThumb = info.thumb
        if (info.width > 0) { vW = info.width; vH = info.height }
      } catch {}
      newVideos.push({
        id: uid(),
        name: item.title || fileName.replace(/\.[^.]+$/, ''),
        duration: vDur,
        url,
        thumbnail: vThumb,
        width: vW || undefined,
        height: vH || undefined,
        folder,
        addedAt: now,
        lastWatchedAt: null,
        position: 0,
        favorite: false,
        subtitleUrl: null,
        source: 'device',
        fileId: fid,
        rootId: NATIVE_ROOT_ID,
        path: item.path || fileName,
        fileName,
        size: item.size,
        format,
        lastModified: item.lastModified,
      })
      existingVideos.add(fid)
    }
  }

  if (newTracks.length || newVideos.length) {
    useStore.setState(s => ({ tracks: [...s.tracks, ...newTracks], videos: [...s.videos, ...newVideos] }))
  }
  useStore.getState().setSettings({ lastScanAt: Date.now() })
  const total = items.length
  const added = newTracks.length + newVideos.length
  return `Device media scan finished: ${total} files found, ${added} new files added to PLAYORA.`
}
