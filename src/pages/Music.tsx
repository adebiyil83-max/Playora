import { useRef, useState, useMemo, useEffect, useDeferredValue } from 'react'
import { useStore } from '../store'
import { formatTime, formatBytes } from '../utils/format'
import { addSessionRoot } from '../utils/device'
import { nativeMediaSupported } from '../utils/nativeMedia'
import type { Track } from '../types'
import Cover from '../components/Cover'
import { MusicActionsMenu } from '../components/FileActions'
import { BulkActionBar, AddToPlaylistDialog, ConfirmDeleteDialog, SelectionCheck } from '../components/BulkSelection'
import { nativeFileAction, nativeFilesAvailable, shareMediaFiles, mimeOfName } from '../utils/fileActions'
import { Heart, Upload, Search, FolderOpen, ArrowLeft, User, Play, Shuffle, ListPlus, AudioLines, LayoutGrid, List, Share2, Trash2, Loader2 } from 'lucide-react'

const MUSIC_LAYOUT_KEY = 'playora-music-layout'
type LayoutMode = 'grid' | 'list'
function readLayout(): LayoutMode {
  try { return localStorage.getItem(MUSIC_LAYOUT_KEY) === 'grid' ? 'grid' : 'list' } catch { return 'list' }
}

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
  const toggleFav = useStore(s => s.toggleFavoriteTrack)
  const playlists = useStore(s => s.playlists)
  const addToPlaylist = useStore(s => s.addToPlaylist)
  const createPlaylist = useStore(s => s.createPlaylist)
  const removeTrack = useStore(s => s.removeTrack)
  const fileRef = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState('')
  // Typing stays instant while the large list filters in the background.
  const dq = useDeferredValue(q)
  const [visibleLimit, setVisibleLimit] = useState(120)
  const [sort, setSort] = useState('name')
  const [view, setView] = useState<View>('songs')
  const [drill, setDrill] = useState<string | null>(null)
  const [layout, setLayoutState] = useState<LayoutMode>(() => readLayout())
  const setLayout = (next: LayoutMode) => {
    setLayoutState(next)
    try { localStorage.setItem(MUSIC_LAYOUT_KEY, next) } catch { /* ignore */ }
  }
  const [toast, setToast] = useState('')
  const flash = (m: string) => { setToast(m); window.setTimeout(() => setToast(''), 3000) }
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [plOpen, setPlOpen] = useState(false)
  const [delOpen, setDelOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const holdTimer = useRef<number | null>(null)
  const holdFired = useRef(false)
  useEffect(() => () => { if (holdTimer.current !== null) window.clearTimeout(holdTimer.current) }, [])

  const matches = (t: Track) => {
    const low = dq.trim().toLowerCase()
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
  }, [tracks, dq, sort, view, drill])

  // Large libraries: render 120 rows first and add more on request, so the first paint is fast.
  useEffect(() => { setVisibleLimit(120) }, [dq, sort, view, drill])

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
  }, [tracks, view, dq])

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
  const selectedTracks = useMemo(() => tracks.filter(t => selectedIds.has(t.id)), [tracks, selectedIds])

  // ---- multi-selection: press and hold a song, then tap more songs ----
  const cancelSelectHold = () => {
    if (holdTimer.current !== null) { window.clearTimeout(holdTimer.current); holdTimer.current = null }
  }
  const enterSelect = (id: string) => {
    setSelectMode(true)
    setSelectedIds(new Set([id]))
  }
  const startSelectHold = (e: React.PointerEvent, id: string) => {
    if ((e.target as HTMLElement).closest?.('button')) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current)
    holdFired.current = false
    holdTimer.current = window.setTimeout(() => {
      holdTimer.current = null
      holdFired.current = true
      try { if (navigator.vibrate) navigator.vibrate(12) } catch { /* ignore */ }
      enterSelect(id)
    }, 500)
  }
  const toggleSelected = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }
  const cancelSelection = () => {
    cancelSelectHold()
    holdFired.current = false
    setSelectMode(false)
    setSelectedIds(new Set())
    setPlOpen(false)
    setDelOpen(false)
  }
  const selectAll = () => setSelectedIds(new Set(filtered.map(t => t.id)))
  const onItemClick = (t: Track, list: Track[]) => {
    if (holdFired.current) { holdFired.current = false; cancelSelectHold(); return }
    if (selectMode) { toggleSelected(t.id); return }
    playTrack(t.id, list.map(x => x.id))
  }
  const shareSelected = async () => {
    const list = selectedTracks
    if (!list.length) return
    setBusy(true)
    const msg = await shareMediaFiles(list.map(t => ({ uri: t.uri, url: t.url, name: t.fileName || t.name, mime: mimeOfName(t.fileName || t.name, 'audio') })))
    setBusy(false)
    if (msg) flash(msg)
  }
  const addSelectedToPlaylist = (playlistId: string) => {
    const list = selectedTracks
    list.forEach(t => addToPlaylist(playlistId, t.id))
    const p = playlists.find(x => x.id === playlistId)
    setPlOpen(false)
    flash(`Added ${list.length} ${list.length === 1 ? 'song' : 'songs'} to ${p?.name || 'playlist'}.`)
  }
  const createAndAddToPlaylist = (name: string) => {
    const id = createPlaylist(name)
    const list = selectedTracks
    list.forEach(t => addToPlaylist(id, t.id))
    setPlOpen(false)
    flash(`Created playlist ${name} with ${list.length} ${list.length === 1 ? 'song' : 'songs'}.`)
  }
  const selectedAllFav = selectedTracks.length > 0 && selectedTracks.every(t => t.favorite)
  const toggleFavSelected = () => {
    const list = selectedTracks
    if (!list.length) return
    const makeFav = !selectedAllFav
    list.forEach(t => { if (!!t.favorite !== makeFav) toggleFav(t.id) })
    flash(makeFav ? `Added ${list.length} ${list.length === 1 ? 'song' : 'songs'} to favourites.` : `Removed ${list.length} ${list.length === 1 ? 'song' : 'songs'} from favourites.`)
  }
  const deleteSelected = async () => {
    const list = [...selectedTracks]
    if (!list.length) return
    setDeleteBusy(true)
    const failed: string[] = []
    let deleted = 0
    let lastError = ''
    for (const t of list) {
      if (t.uri && nativeFilesAvailable()) {
        const res = await nativeFileAction('delete', { uri: t.uri, name: t.fileName || t.name })
        if (!res.ok) { failed.push(t.id); lastError = res.error || lastError; continue }
      }
      removeTrack(t.id)
      deleted++
    }
    setDeleteBusy(false)
    setDelOpen(false)
    if (failed.length) {
      setSelectedIds(new Set(failed))
      flash(`${deleted} deleted. ${failed.length} could not be deleted: ${lastError || 'Android denied permission or the file is protected.'}`)
    } else {
      flash(`Deleted ${deleted} ${deleted === 1 ? 'song' : 'songs'}.`)
      cancelSelection()
    }
  }

  return (
    <div className="fade-in">
      <div className="section-header" style={{ flexWrap: 'wrap', gap: 8 }}>
        <h2 className="section-title" style={{ marginRight: 'auto' }}>Music Library</h2>
        {!selectMode && tracks.length > 0 && <button className="btn btn-ghost" onClick={() => { setSelectMode(true); setSelectedIds(new Set()) }}>Select</button>}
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
        <div className="row" style={{ gap: 4, marginLeft: 'auto' }} role="group" aria-label="Music layout">
          <button type="button" className={'chip' + (layout === 'grid' ? ' active' : '')} onClick={() => setLayout('grid')} aria-label="Grid layout" aria-pressed={layout === 'grid'} title="Grid layout"><LayoutGrid size={14} style={{ verticalAlign: 'middle' }} /> Grid</button>
          <button type="button" className={'chip' + (layout === 'list' ? ' active' : '')} onClick={() => setLayout('list')} aria-label="List layout" aria-pressed={layout === 'list'} title="List layout"><List size={14} style={{ verticalAlign: 'middle' }} /> List</button>
        </div>
      </div>

      {tracks.length === 0 && (
        <div className="card" style={{ padding: 12, marginBottom: 12, fontSize: 13, color: 'var(--fg-muted)' }}>
          {nativeMediaSupported()
            ? 'No music in the library yet. PLAYORA scans the phone once after install and keeps the library updated automatically. If your music is on an SD card, make sure Android Music and audio permission is allowed.'
            : roots.length === 0
              ? 'No music found yet. Use "Add music" to pick songs or a folder, or connect a folder in Settings → Device storage & files.'
              : 'Folders are connected but no music is in the library yet. Use Refresh media library in Settings → Device storage & files.'}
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

      {toast && <div style={{ fontSize: 12, color: 'var(--accent)', marginBottom: 8 }} role="status">{toast}</div>}

      <BulkActionBar show={selectMode} count={selectedTracks.length} total={filtered.length} onSelectAll={selectAll} onCancel={cancelSelection}
        more={(
          <button type="button" role="menuitem" className="btn btn-ghost bulk-btn" style={{ justifyContent: 'flex-start', width: '100%' }} onClick={() => setPlOpen(true)}><ListPlus size={14} /> Add to playlist</button>
        )}>
        <button type="button" className="btn btn-ghost bulk-btn" onClick={() => void shareSelected()} disabled={busy}>{busy ? <Loader2 size={14} /> : <Share2 size={14} />} Share</button>
        <button type="button" className="btn btn-ghost bulk-btn" onClick={toggleFavSelected}><Heart size={14} fill={selectedAllFav ? 'currentColor' : 'none'} /> {selectedAllFav ? 'Remove from favourites' : 'Add to favourites'}</button>
        <button type="button" className="btn btn-ghost bulk-btn" style={{ color: 'var(--danger)' }} onClick={() => setDelOpen(true)}><Trash2 size={14} /> Delete</button>
      </BulkActionBar>

      {showGroups ? (
        groups.length === 0 ? (
          <div className="empty">
            <h3>No {groupLabel.toLowerCase()}s yet</h3>
            <p>Add music or connect a device folder in Settings → Device storage & files.</p>
          </div>
        ) : (
          <div className={layout === 'list' ? 'vp-list' : 'grid'}>
            {groups.map(g => {
              const art = g.cover ? <Cover src={g.cover} alt={g.key} /> : view === 'albums' ? <Cover src={null} alt={g.key} /> : view === 'artists' ? <User size={30} color="#e9d5ff" /> : view === 'folders' ? <FolderOpen size={30} color="#e9d5ff" /> : <AudioLines size={30} color="#e9d5ff" />
              if (layout === 'list') {
                return (
                  <div key={g.key} className="list-row" onClick={() => setDrill(g.key)} style={{ cursor: 'pointer' }}>
                    <div className="thumb">{art}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{g.key}</div>
                      <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{g.count} {g.count === 1 ? 'song' : 'songs'}</div>
                    </div>
                    <button
                      className="btn-icon"
                      aria-label={'Play ' + g.key}
                      title={'Play all ' + g.key}
                      onClick={e => { e.stopPropagation(); playGroup(g.key) }}
                    >
                      <Play size={16} />
                    </button>
                  </div>
                )
              }
              return (
                <div key={g.key} className="card media-card" onClick={() => setDrill(g.key)}>
                  <div className="media-thumb" style={{ position: 'relative' }}>
                    {art}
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
              )
            })}
          </div>
        )
      ) : filtered.length === 0 ? (
        <div className="empty">
          <h3>{tracks.length === 0 ? 'No music yet' : 'Nothing here'}</h3>
          <p>
            {tracks.length === 0
              ? 'Add songs with "Add music", or let PLAYORA scan your device automatically.'
              : 'No tracks match this view or search.'}
          </p>
          {tracks.length === 0 && (
            <div className="row" style={{ gap: 8, justifyContent: 'center', marginTop: 10 }}>
              <button className="btn btn-primary" onClick={() => fileRef.current?.click()}><Upload size={15} /> Add music</button>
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
          <div className={layout === 'grid' ? 'grid' : ''}>
            {filtered.slice(0, visibleLimit).map(t => {
              if (layout === 'grid') {
                return (
                  <div key={t.id} className={'card media-card' + (selectMode ? ' selecting' : '') + (selectedIds.has(t.id) ? ' selected' : '')}
                    onClick={() => onItemClick(t, filtered)}
                    onPointerDown={e => startSelectHold(e, t.id)} onPointerUp={cancelSelectHold} onPointerLeave={cancelSelectHold} onPointerCancel={cancelSelectHold} onPointerMove={cancelSelectHold}
                    onContextMenu={e => { e.preventDefault(); cancelSelectHold(); enterSelect(t.id) }}
                    style={{ cursor: 'pointer' }}>
                    <div className="media-thumb" style={{ position: 'relative' }}>
                      <Cover src={t.cover} alt={t.name + ' artwork'} />
                      <div className="play-overlay"><Play size={28} color="white" /></div>
                      {(selectMode || selectedIds.has(t.id)) && <SelectionCheck selected={selectedIds.has(t.id)} />}
                    </div>
                    <div className="media-info">
                      <div className="media-title" title={t.name}>{t.name}</div>
                      <div className="media-sub">{t.artist} • {t.album}</div>
                      <div className="row" style={{ justifyContent: 'space-between', marginTop: 4 }}>
                        <span style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>{formatTime(t.duration)}</span>
                        <div className="row" style={{ gap: 0 }}>
                          <button className="btn-icon" onClick={e => { e.stopPropagation(); addToQueue(t.id, false); flash(`Added "${t.name}" to the queue`) }} aria-label={'Add ' + t.name + ' to queue'} title="Add to queue">
                            <ListPlus size={15} />
                          </button>
                          <button className="btn-icon" onClick={e => { e.stopPropagation(); toggleFav(t.id) }} style={{ color: t.favorite ? 'var(--danger)' : 'inherit' }} aria-label="Favourite">
                            <Heart size={15} fill={t.favorite ? 'currentColor' : 'none'} />
                          </button>
                          <MusicActionsMenu track={t} onToast={flash} />
                        </div>
                      </div>
                    </div>
                  </div>
                )
              }
              return (
                <div key={t.id} className={'list-row' + (selectMode ? ' selecting' : '') + (selectedIds.has(t.id) ? ' selected' : '')}
                  onClick={() => onItemClick(t, filtered)}
                  onPointerDown={e => startSelectHold(e, t.id)} onPointerUp={cancelSelectHold} onPointerLeave={cancelSelectHold} onPointerCancel={cancelSelectHold} onPointerMove={cancelSelectHold}
                  onContextMenu={e => { e.preventDefault(); cancelSelectHold(); enterSelect(t.id) }}
                  style={{ cursor: 'pointer' }}>
                  {(selectMode || selectedIds.has(t.id)) && <SelectionCheck selected={selectedIds.has(t.id)} />}
                  <div className="thumb">
                    <Cover src={t.cover} alt={t.name + ' artwork'} />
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
                  <MusicActionsMenu track={t} onToast={flash} />
                </div>
              )
            })}
          </div>
        </>
      )}

      {!showGroups && filtered.length > visibleLimit && (
        <div className="show-more-row">
          <button type="button" className="btn btn-ghost" onClick={() => setVisibleLimit(n => n + 120)}>Show more songs ({filtered.length - visibleLimit} left)</button>
        </div>
      )}

      <AddToPlaylistDialog open={plOpen} playlists={playlists} count={selectedTracks.length} kind="songs" onClose={() => setPlOpen(false)} onPick={addSelectedToPlaylist} onCreate={createAndAddToPlaylist} />
      <ConfirmDeleteDialog open={delOpen} count={selectedTracks.length} kind="songs" busy={deleteBusy} onCancel={() => setDelOpen(false)} onConfirm={() => void deleteSelected()} />
    </div>
  )
}
