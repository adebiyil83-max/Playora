import { useRef, useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store'
import { formatTime, formatBytes } from '../utils/format'
import { addSessionRoot } from '../utils/device'
import { nativeMediaSupported } from '../utils/nativeMedia'
import type { Track } from '../types'
import { Heart, Trash2, Upload, Search, ArrowLeft, Play, Shuffle, ListPlus } from 'lucide-react'
import TrackArt from '../components/TrackArt'
import { mediaContentUri, nativeDeleteMedia } from '../utils/native'

const VIEWS = [
  { id: 'songs', label: 'All Songs' },
  { id: 'albums', label: 'Albums' },
  { id: 'artists', label: 'Artists' },
  { id: 'genres', label: 'Genres' },
  { id: 'folders', label: 'Folders' },
  { id: 'added', label: 'Recently Added' },
  { id: 'played', label: 'Recently Played' },
  { id: 'fav', label: 'Favourites' },
] as const
type View = typeof VIEWS[number]['id']

function groupKey(t: Track, view: View): string {
  if (view === 'albums') return t.album || 'Unknown Album'
  if (view === 'artists') return t.artist || 'Unknown Artist'
  if (view === 'genres') return t.genre || 'Unknown'
  const p = t.path || ''
  if (!p) return 'Imported files'
  const i = p.lastIndexOf('/')
  return i >= 0 ? p.slice(0, i) : 'Root folder'
}

const GROUP_VIEWS: View[] = ['albums', 'artists', 'genres', 'folders']

export default function Music() {
  const tracks = useStore(s => s.tracks)
  const roots = useStore(s => s.deviceRoots)
  const playTrack = useStore(s => s.playTrack)
  const addToQueue = useStore(s => s.addToQueue)
  const removeTrack = useStore(s => s.removeTrack)
  const toggleFav = useStore(s => s.toggleFavoriteTrack)
  const navigate = useNavigate()
  const fileRef = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState('')
  const [sort, setSort] = useState('name')
  const [view, setView] = useState<View>('songs')
  const [drill, setDrill] = useState<string | null>(null)
  const [toast, setToast] = useState('')
  const flash = (m: string, ms = 2200) => { setToast(m); window.setTimeout(() => setToast(''), ms) }

  const deleteFile = async (t: Track) => {
    if (!window.confirm(`Delete "${t.name}" from your phone?\n\nThis removes the music file from the device. Android will ask you to confirm.`)) return
    const uri = mediaContentUri(t.url)
    if (!uri) { flash('This song is not a file on the phone.', 4000); return }
    flash('Waiting for Android to confirm the deletion…', 30000)
    const res = await nativeDeleteMedia(uri)
    if (res.ok) {
      removeTrack(t.id)
      flash('Deleted: ' + t.name, 5000)
      void import('../utils/nativeMedia').then(m => m.importNativeMedia('audio', { userInitiated: true })).catch(() => {})
    } else {
      flash(res.message || 'The file was not deleted.', 5000)
    }
  }

  const matches = (t: Track) => {
    const low = q.trim().toLowerCase()
    if (!low) return true
    return [t.name, t.artist, t.album, t.genre, t.fileName || ''].some(x => (x || '').toLowerCase().includes(low))
  }

  const filtered = useMemo(() => {
    let list = tracks.filter(matches)
    if (drill && GROUP_VIEWS.includes(view)) {
      list = list.filter(t => groupKey(t, view) === drill)
    } else if (view === 'fav') {
      list = list.filter(t => t.favorite)
    }
    const arr = [...list]
    if (view === 'added') arr.sort((a, b) => b.addedAt - a.addedAt)
    else if (view === 'played') arr.sort((a, b) => (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0))
    else if (sort === 'name') arr.sort((a, b) => a.name.localeCompare(b.name))
    else if (sort === 'artist') arr.sort((a, b) => a.artist.localeCompare(b.artist) || a.name.localeCompare(b.name))
    else if (sort === 'recent') arr.sort((a, b) => b.addedAt - a.addedAt)
    else if (sort === 'played') arr.sort((a, b) => (b.playCount || 0) - (a.playCount || 0))
    if (view === 'played') return arr.filter(t => t.lastPlayedAt).slice(0, 40)
    if (view === 'added') return arr.slice(0, 60)
    return arr
  }, [tracks, q, sort, view, drill])

  const groups = useMemo(() => {
    if (!GROUP_VIEWS.includes(view)) return []
    const map = new Map<string, { key: string; count: number; cover: string | null }>()
    tracks.filter(matches).forEach(t => {
      const k = groupKey(t, view)
      const g = map.get(k)
      if (g) { g.count++; if (!g.cover && t.cover) g.cover = t.cover }
      else map.set(k, { key: k, count: 1, cover: t.cover })
    })
    return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key))
  }, [tracks, view, q])

  const pickFiles = (files: FileList | null) => {
    if (files?.length) addSessionRoot(files, { name: 'Selected files' })
  }

  const playList = (list: Track[], shuffle = false) => {
    if (!list.length) return
    const ids = list.map(t => t.id)
    if (shuffle) {
      const sh = [...ids].sort(() => Math.random() - 0.5)
      playTrack(sh[0], sh)
    } else playTrack(ids[0], ids)
  }

  const playGroup = (key: string) => {
    const list = tracks.filter(t => groupKey(t, view) === key)
    playList(list)
  }

  const showGroups = GROUP_VIEWS.includes(view) && !drill
  const groupLabel = view === 'albums' ? 'Album' : view === 'artists' ? 'Artist' : view === 'genres' ? 'Genre' : 'Folder'

  return (
    <div className="fade-in">
      <div className="section-header" style={{ flexWrap: 'wrap', gap: 8 }}>
        <h2 className="section-title" style={{ marginRight: 'auto' }}>Music Library</h2>
        <button className="btn btn-primary" onClick={() => fileRef.current?.click()}>
          <Upload size={16} /> Add music
        </button>
        <input ref={fileRef} type="file" multiple accept="audio/*,.srt,.vtt" style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }} onChange={e => { pickFiles(e.target.files); e.target.value = '' }} />
      </div>

      {/* library views */}
      <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        {VIEWS.map(v => (
          <button key={v.id} className={'chip' + (view === v.id ? ' active' : '')} onClick={() => { setView(v.id); setDrill(null) }}>{v.label}</button>
        ))}
      </div>

      <div className="row" style={{ gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        <div className="searchbar" style={{ flex: 1, maxWidth: 'none', margin: 0 }}>
          <Search size={16} />
          <input placeholder="Search songs, artists, albums, genres, files…" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        {!showGroups && (
          <select className="select" style={{ width: 150 }} value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort">
            <option value="name">Sort: Name</option>
            <option value="artist">Sort: Artist</option>
            <option value="recent">Sort: Recently added</option>
            <option value="played">Sort: Most played</option>
          </select>
        )}
      </div>

      {tracks.length === 0 && (
        <div className="card" style={{ padding: 12, marginBottom: 12, fontSize: 13, color: 'var(--fg-muted)' }}>
          {nativeMediaSupported()
            ? 'No music in the library yet. PLAYORA scans the phone once after install and keeps the library updated automatically. If your music is on an SD card, make sure Android Music and audio permission is allowed.'
            : roots.length === 0
              ? 'No music found yet. Add your music folder in Settings → Device storage & files. PLAYORA scans it automatically.'
              : 'Folders are connected but no music is in the library yet. Press Refresh media library in Settings.'}
        </div>
      )}

      {drill && !showGroups && (
        <div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-ghost" onClick={() => setDrill(null)}><ArrowLeft size={15} /> {groupLabel}s</button>
          <strong>{drill}</strong>
          <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{filtered.length} tracks</span>
          <div className="row" style={{ gap: 6, marginLeft: 'auto' }}>
            <button className="btn btn-primary" style={{ padding: '7px 12px' }} onClick={() => playList(filtered)}><Play size={14} /> Play {groupLabel.toLowerCase()}</button>
            <button className="btn btn-ghost" style={{ padding: '7px 12px' }} onClick={() => playList(filtered, true)}><Shuffle size={14} /> Shuffle</button>
          </div>
        </div>
      )}

      {toast && <div style={{ fontSize: 12, color: 'var(--accent)', marginBottom: 8 }}>{toast}</div>}

      {showGroups ? (
        groups.length === 0 ? (
          <div className="empty">
            <h3>No {groupLabel.toLowerCase()}s yet</h3>
            <p>Add music or connect a device folder in Settings → Device storage &amp; files.</p>
          </div>
        ) : (
          <div className="grid">
            {groups.map(g => (
              <div key={g.key} className="card media-card" onClick={() => setDrill(g.key)}>
                <div className="media-thumb" style={{ position: 'relative' }}>
                  <TrackArt cover={g.cover} />
                  <button
                    className="btn-icon"
                    aria-label={'Play ' + g.key}
                    title={'Play all ' + g.key}
                    onClick={e => { e.stopPropagation(); playGroup(g.key) }}
                    style={{ position: 'absolute', right: 8, bottom: 8, background: 'linear-gradient(135deg,var(--accent),var(--accent-2))', color: '#fff', width: 36, height: 36, display: 'grid', placeItems: 'center' }}
                  >
                    <Play size={18} />
                  </button>
                </div>
                <div className="media-info">
                  <div className="media-title">{g.key}</div>
                  <div className="media-sub">{g.count} {g.count === 1 ? 'song' : 'songs'}</div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : filtered.length === 0 ? (
        <div className="empty">
          <h3>{tracks.length === 0 ? 'No music yet' : 'Nothing here'}</h3>
          <p>
            {tracks.length === 0
              ? 'Add your device Music folder to scan it automatically, or pick files with "Add music".'
              : 'No tracks match this view or search.'}
          </p>
          {tracks.length === 0 && (
            <div className="row" style={{ gap: 8, justifyContent: 'center', marginTop: 10 }}>
              <button className="btn btn-primary" onClick={() => { navigate('/settings'); }}><Upload size={15} /> Scan device in Settings</button>
              <button className="btn btn-ghost" onClick={() => fileRef.current?.click()}><Upload size={15} /> Add music</button>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{filtered.length} tracks</span>
            {filtered.length > 0 && !(drill && GROUP_VIEWS.includes(view)) && (
              <>
                <button className="btn btn-ghost" style={{ padding: '6px 10px', marginLeft: 'auto' }} onClick={() => playList(filtered)}><Play size={13} /> Play all</button>
                <button className="btn btn-ghost" style={{ padding: '6px 10px' }} onClick={() => playList(filtered, true)}><Shuffle size={13} /> Shuffle</button>
              </>
            )}
          </div>
          <div>
            {filtered.map(t => (
              <div key={t.id} className="list-row" onClick={() => playTrack(t.id, filtered.map(x => x.id))} style={{ cursor: 'pointer' }}>
                <div className="thumb">
                  <TrackArt cover={t.cover} track={t} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--fg-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {t.artist} • {t.album}{t.genre && t.genre !== 'Unknown' ? ' • ' + t.genre : ''}
                    {' · '}
                    {[t.format ? t.format.toUpperCase() : null, t.size ? formatBytes(t.size) : null].filter(Boolean).join(' ') || 'File'}
                  </div>
                </div>
                <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{formatTime(t.duration)}</div>
                <button className="btn-icon" onClick={e => { e.stopPropagation(); addToQueue(t.id, false); flash(`Added "${t.name}" to the queue`) }} aria-label={'Add ' + t.name + ' to queue'} title="Add to queue">
                  <ListPlus size={16} />
                </button>
                <button className="btn-icon" onClick={e => { e.stopPropagation(); toggleFav(t.id) }} style={{ color: t.favorite ? 'var(--danger)' : 'inherit' }} aria-label="Favourite">
                  <Heart size={16} fill={t.favorite ? 'currentColor' : 'none'} />
                </button>
                <button
                  className="btn-icon"
                  onClick={e => { e.stopPropagation(); if (t.source === 'device') void deleteFile(t); else removeTrack(t.id) }}
                  aria-label={t.source === 'device' ? 'Delete file from phone' : 'Remove from library'}
                  title={t.source === 'device' ? 'Delete file from phone' : 'Remove from library'}
                  style={t.source === 'device' ? { color: 'var(--danger)' } : undefined}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
