import { useRef, useState, useMemo, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useStore } from '../store'
import { formatTime, formatDuration } from '../utils/format'
import { addSessionRoot } from '../utils/device'
import { nativeMediaSupported } from '../utils/nativeMedia'
import {
  buildSeries, episodeLabel, nextEpisode, seriesInfoOf, videoCategoryOf,
} from '../utils/videoOrg'
import { VideoActionsMenu } from '../components/FileActions'
import { BulkActionBar, AddToPlaylistDialog, ConfirmDeleteDialog, SelectionCheck } from '../components/BulkSelection'
import { nativeFileAction, nativeFilesAvailable, shareMediaFiles, mimeOfName } from '../utils/fileActions'
import VideoThumb from '../components/VideoThumb'
import SeriesActionsMenu from '../components/SeriesActionsMenu'
import type { VideoCategory, VideoItem } from '../types'
import {
  Play, Heart, Trash2, Upload, Search, FolderOpen, ArrowLeft,
  CheckCircle2, Circle, Clock, ListVideo, ListPlus, Tv, Layers, Film, Clapperboard, ShieldCheck,
  LayoutGrid, List, Share2, Loader2,
} from 'lucide-react'

const VIDEO_LAYOUT_KEY = 'playora-video-layout'
type LayoutMode = 'grid' | 'list'
function readLayout(): LayoutMode {
  try { return localStorage.getItem(VIDEO_LAYOUT_KEY) === 'list' ? 'list' : 'grid' } catch { return 'grid' }
}

const VIEWS = [
  { id: 'all', label: 'All Videos' },
  { id: 'movies', label: 'Movies' },
  { id: 'series', label: 'Series' },
  { id: 'shorts', label: 'Short Videos' },
  { id: 'folders', label: 'Folders' },
  { id: 'watchlist', label: 'Watchlist' },
  { id: 'collections', label: 'Collections' },
  { id: 'added', label: 'Recently Added' },
  { id: 'watched', label: 'Recently Watched' },
  { id: 'fav', label: 'Favourites' },
] as const
type View = typeof VIEWS[number]['id']

const CATEGORY_VIEWS: { id: View; label: string; icon: React.ReactNode }[] = [
  { id: 'all', label: 'All', icon: <Layers size={15} /> },
  { id: 'movies', label: 'Movies', icon: <Film size={15} /> },
  { id: 'series', label: 'Series', icon: <Tv size={15} /> },
  { id: 'shorts', label: 'Short Videos', icon: <Clapperboard size={15} /> },
]

const CATEGORY_LABEL: Record<VideoCategory, string> = { movie: 'Movie', series: 'Series', short: 'Short video' }

function folderKey(v: VideoItem): string {
  if (v.path) {
    const i = v.path.lastIndexOf('/')
    return i >= 0 ? v.path.slice(0, i) : 'Root folder'
  }
  return v.folder && v.folder !== 'All' ? v.folder : 'Imported files'
}

export default function Videos() {
  const videos = useStore(s => s.videos)
  const roots = useStore(s => s.deviceRoots)
  const watchlist = useStore(s => s.watchlist)
  const collections = useStore(s => s.collections)
  const removeVideo = useStore(s => s.removeVideo)
  const updateVideo = useStore(s => s.updateVideo)
  const toggleFav = useStore(s => s.toggleFavoriteVideo)
  const toggleWatched = useStore(s => s.toggleVideoWatched)
  const addToWatchlist = useStore(s => s.addToWatchlist)
  const removeFromWatchlist = useStore(s => s.removeFromWatchlist)
  const addToCollection = useStore(s => s.addToCollection)
  const removeFromCollection = useStore(s => s.removeFromCollection)
  const playlists = useStore(s => s.playlists)
  const addVideoToPlaylist = useStore(s => s.addVideoToPlaylist)
  const createPlaylist = useStore(s => s.createPlaylist)
  const playVideo = useStore(s => s.playVideo)
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const fileRef = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState('')
  const [view, setViewState] = useState<View>(() => {
    const v = searchParams.get('view')
    return VIEWS.some(x => x.id === v) ? (v as View) : 'all'
  })
  const initialDrill = (() => {
    const v = searchParams.get('view')
    if (v === 'series') return searchParams.get('series')
    if (v === 'folders') return searchParams.get('folder')
    if (v === 'collections') return searchParams.get('collection')
    return null
  })()
  const [drill, setDrillState] = useState<string | null>(initialDrill)
  // The open series/folder/collection lives in the URL, so Back from the player returns
  // to the same season/episode list and never to the series overview.
  const setDrill = (next: string | null) => {
    setDrillState(next)
    const p = new URLSearchParams(searchParams)
    p.delete('series'); p.delete('folder'); p.delete('collection')
    if (next) {
      if (view === 'series') p.set('series', next)
      else if (view === 'folders') p.set('folder', next)
      else if (view === 'collections') p.set('collection', next)
    }
    setSearchParams(p, { replace: true })
  }
  const [formatF, setFormatF] = useState('')
  const [statusF, setStatusF] = useState<'all' | 'unwatched' | 'watched' | 'progress'>('all')
  const [sort, setSort] = useState<'name' | 'date' | 'duration' | 'size'>('name')
  const [toAdd, setToAdd] = useState('')
  const [visibleLimit, setVisibleLimit] = useState(60)
  const [toast, setToast] = useState('')
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [plOpen, setPlOpen] = useState(false)
  const [delOpen, setDelOpen] = useState(false)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const selHoldTimer = useRef<number | null>(null)
  const selHoldFired = useRef(false)
  useEffect(() => () => { if (selHoldTimer.current !== null) window.clearTimeout(selHoldTimer.current) }, [])
  const [seriesMenu, setSeriesMenu] = useState<string | null>(null)
  const [epMenu, setEpMenu] = useState<VideoItem | null>(null)
  const [layout, setLayoutState] = useState<LayoutMode>(() => readLayout())
  const setLayout = (next: LayoutMode) => {
    setLayoutState(next)
    try { localStorage.setItem(VIDEO_LAYOUT_KEY, next) } catch { /* ignore */ }
  }
  const holdTimer = useRef<number | null>(null)
  const holdFired = useRef(false)
  useEffect(() => { setVisibleLimit(60) }, [view, drill, q, formatF, statusF, sort])

  // Press and hold a series or an episode to open its action menu (share, playlist, delete...).
  const startHold = (fn: () => void) => {
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current)
    holdFired.current = false
    holdTimer.current = window.setTimeout(() => {
      holdTimer.current = null
      holdFired.current = true
      try { if (navigator.vibrate) navigator.vibrate(12) } catch { /* ignore */ }
      fn()
    }, 500)
  }
  const cancelHold = () => {
    if (holdTimer.current !== null) { window.clearTimeout(holdTimer.current); holdTimer.current = null }
  }
  useEffect(() => () => { if (holdTimer.current !== null) window.clearTimeout(holdTimer.current) }, [])

  // Keep the view in the URL so Home shortcuts and back navigation open the right category.
  const setView = (next: View) => {
    setViewState(next)
    setDrillState(null)
    if (next === 'all') setSearchParams({}, { replace: true })
    else setSearchParams({ view: next }, { replace: true })
  }
  useEffect(() => {
    const v = searchParams.get('view')
    const next: View = VIEWS.some(x => x.id === v) ? (v as View) : 'all'
    setViewState(prev => (prev === next ? prev : next))
    const d = next === 'series' ? searchParams.get('series')
      : next === 'folders' ? searchParams.get('folder')
        : next === 'collections' ? searchParams.get('collection') : null
    setDrillState(d)
  }, [searchParams])

  // Returning from the video player: restore the exact scroll position in the episode list.
  useEffect(() => {
    let raw: string | null = null
    try { raw = sessionStorage.getItem('playora-video-return') } catch { /* ignore */ }
    if (!raw) return
    try {
      const ctx = JSON.parse(raw) as { path?: string; scroll?: number; ts?: number }
      const here = window.location.pathname + window.location.search
      if (!ctx || ctx.ts === undefined || Date.now() - ctx.ts > 20 * 60 * 1000 || ctx.path !== here) return
      const scroll = Number(ctx.scroll) || 0
      const timer = window.setTimeout(() => {
        const sc = document.querySelector('.content') as HTMLElement | null
        if (sc) sc.scrollTop = scroll
        try { sessionStorage.removeItem('playora-video-return') } catch { /* ignore */ }
      }, 140)
      return () => window.clearTimeout(timer)
    } catch { /* ignore */ }
  }, [drill, view])

  const inWatchlist = (id: string) => watchlist.some(w => w.videoId === id)

  const matches = (v: VideoItem) => {
    const low = q.trim().toLowerCase()
    if (!low) return true
    return [v.name, v.fileName || '', v.folder || '', v.path || ''].some(x => (x || '').toLowerCase().includes(low))
  }

  const formats = useMemo(() => Array.from(new Set(videos.map(v => (v.format || '').toLowerCase()).filter(Boolean))).sort(), [videos])
  const searched = useMemo(() => videos.filter(matches), [videos, q])
  const series = useMemo(() => buildSeries(searched.filter(v => videoCategoryOf(v) === 'series')), [searched])

  const counts = useMemo(() => {
    const c = { all: videos.length, movie: 0, series: 0, short: 0 }
    for (const v of videos) c[videoCategoryOf(v)]++
    return c
  }, [videos])

  const applyFilters = (list: VideoItem[]) => {
    let out = list
    if (formatF) out = out.filter(v => (v.format || '').toLowerCase() === formatF)
    if (statusF === 'unwatched') out = out.filter(v => !v.watched)
    else if (statusF === 'watched') out = out.filter(v => v.watched)
    else if (statusF === 'progress') out = out.filter(v => v.position > 2 && !v.watched)
    const arr = [...out]
    if (sort === 'date') arr.sort((a, b) => b.addedAt - a.addedAt)
    else if (sort === 'duration') arr.sort((a, b) => b.duration - a.duration)
    else if (sort === 'size') arr.sort((a, b) => (b.size || 0) - (a.size || 0))
    else arr.sort((a, b) => a.name.localeCompare(b.name))
    return arr
  }

  const filtered = useMemo(() => {
    let list = searched
    if (view === 'series' && drill) {
      const grp = series.find(g => g.name === drill)
      list = grp ? grp.videos : []
    } else if (view === 'folders' && drill) list = list.filter(v => folderKey(v) === drill)
    else if (view === 'movies') list = list.filter(v => videoCategoryOf(v) === 'movie')
    else if (view === 'shorts') list = list.filter(v => videoCategoryOf(v) === 'short')
    else if (view === 'fav') list = list.filter(v => v.favorite)
    else if (view === 'watchlist') list = list.filter(v => inWatchlist(v.id))
    else if (view === 'collections' && drill) {
      const col = collections.find(c => c.id === drill)
      list = col ? list.filter(v => col.videoIds.includes(v.id)) : []
    }
    if (view === 'added') return [...list].sort((a, b) => b.addedAt - a.addedAt).slice(0, 60)
    if (view === 'watched') return [...list].filter(v => v.lastWatchedAt).sort((a, b) => (b.lastWatchedAt || 0) - (a.lastWatchedAt || 0)).slice(0, 40)
    if (view === 'series' && drill) return list
    return applyFilters(list)
  }, [searched, view, drill, formatF, statusF, sort, series, watchlist, collections])

  const folders = useMemo(() => {
    const map = new Map<string, number>()
    searched.forEach(v => { const k = folderKey(v); map.set(k, (map.get(k) || 0) + 1) })
    return Array.from(map.entries()).map(([key, count]) => ({ key, count })).sort((a, b) => a.key.localeCompare(b.key))
  }, [searched])

  const pickFiles = (files: FileList | null) => {
    if (files?.length) addSessionRoot(files, { name: 'Selected files' })
  }

  const openVideo = (v: VideoItem, queue?: VideoItem[]) => {
    // Remember the list position so Back from the player restores the same place.
    try {
      const sc = document.querySelector('.content') as HTMLElement | null
      sessionStorage.setItem('playora-video-return', JSON.stringify({
        path: window.location.pathname + window.location.search,
        scroll: sc ? sc.scrollTop : 0,
        ts: Date.now(),
      }))
    } catch { /* ignore */ }
    playVideo(v.id, queue ? queue.map(x => x.id) : undefined)
    navigate('/video/' + v.id)
  }

  const setCategory = (v: VideoItem, value: string) => {
    updateVideo(v.id, { manualCategory: value === 'auto' ? undefined : (value as VideoCategory) })
  }

  const showGroups = (view === 'series' || view === 'folders' || view === 'collections') && !drill
  const showFilters = !showGroups && view !== 'series'
  const activeSeries = view === 'series' && drill ? series.find(g => g.name === drill) : null

  const emptyText: Record<string, string> = {
    movies: 'No movies yet. Videos that are 30 minutes or longer (and are not series episodes) appear here.',
    series: 'No series detected. Files like "Show Name S01E02.mp4" (also "1x02" or "Season 1 Episode 2") are grouped into series automatically. You can also set any video to Series from its card.',
    shorts: 'No short videos yet. Videos shorter than 30 minutes appear here.',
    fav: 'Tap the heart on a video to add it to favourites.',
    watchlist: 'Open a video card and press the watchlist button (clock) to add it here.',
    folders: 'No folders yet. Add videos or connect a device folder in Settings → Device storage & files.',
  }

  // ---- multi-selection: press and hold a video or an episode, then tap more items ----
  // Works in every video list, including inside a series (its season episode lists).
  const canSelect = !showGroups && !(view === 'collections' && drill) && !(view === 'folders' && drill)
  const selectedVideos = useMemo(() => videos.filter(v => selectedIds.has(v.id)), [videos, selectedIds])
  const cancelSelHold = () => {
    if (selHoldTimer.current !== null) { window.clearTimeout(selHoldTimer.current); selHoldTimer.current = null }
  }
  const enterSelect = (id: string) => {
    setSelectMode(true)
    setSelectedIds(new Set([id]))
  }
  const startSelHold = (e: React.PointerEvent, id: string) => {
    if ((e.target as HTMLElement).closest?.('button, a, select, input')) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (selHoldTimer.current !== null) window.clearTimeout(selHoldTimer.current)
    selHoldFired.current = false
    selHoldTimer.current = window.setTimeout(() => {
      selHoldTimer.current = null
      selHoldFired.current = true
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
    cancelSelHold()
    selHoldFired.current = false
    setSelectMode(false)
    setSelectedIds(new Set())
    setPlOpen(false)
    setDelOpen(false)
  }
  const selectAll = () => setSelectedIds(new Set(filtered.map(v => v.id)))
  const onVideoClick = (v: VideoItem) => {
    if (selHoldFired.current) { selHoldFired.current = false; cancelSelHold(); return }
    if (selectMode) { toggleSelected(v.id); return }
    openVideo(v, filtered)
  }
  const shareSelected = async () => {
    const list = selectedVideos
    if (!list.length) return
    setBulkBusy(true)
    const msg = await shareMediaFiles(list.map(v => ({ uri: v.uri, url: v.url, name: v.fileName || v.name, mime: mimeOfName(v.fileName || v.name, 'video') })))
    setBulkBusy(false)
    if (msg) setToast(msg)
  }
  const addSelectedToPlaylist = (playlistId: string) => {
    const list = selectedVideos
    list.forEach(v => addVideoToPlaylist(playlistId, v.id))
    const p = playlists.find(x => x.id === playlistId)
    setPlOpen(false)
    setToast(`Added ${list.length} ${list.length === 1 ? 'video' : 'videos'} to ${p?.name || 'playlist'}.`)
  }
  const createAndAddVideoToPlaylist = (name: string) => {
    const id = createPlaylist(name)
    const list = selectedVideos
    list.forEach(v => addVideoToPlaylist(id, v.id))
    setPlOpen(false)
    setToast(`Created playlist ${name} with ${list.length} ${list.length === 1 ? 'video' : 'videos'}.`)
  }
  const selectedAllFav = selectedVideos.length > 0 && selectedVideos.every(v => v.favorite)
  const toggleFavSelected = () => {
    const list = selectedVideos
    if (!list.length) return
    const makeFav = !selectedAllFav
    list.forEach(v => { if (!!v.favorite !== makeFav) toggleFav(v.id) })
    setToast(makeFav ? `Added ${list.length} ${list.length === 1 ? 'video' : 'videos'} to favourites.` : `Removed ${list.length} ${list.length === 1 ? 'video' : 'videos'} from favourites.`)
  }
  const deleteSelected = async () => {
    const list = [...selectedVideos]
    if (!list.length) return
    setDeleteBusy(true)
    const failed: string[] = []
    let deleted = 0
    let lastError = ''
    for (const v of list) {
      if (v.uri && nativeFilesAvailable()) {
        const res = await nativeFileAction('delete', { uri: v.uri, name: v.fileName || v.name })
        if (!res.ok) { failed.push(v.id); lastError = res.error || lastError; continue }
      }
      removeVideo(v.id)
      deleted++
    }
    setDeleteBusy(false)
    setDelOpen(false)
    if (failed.length) {
      setSelectedIds(new Set(failed))
      setToast(`${deleted} deleted. ${failed.length} could not be deleted: ${lastError || 'Android denied permission or the file is protected.'}`)
    } else {
      setToast(`Deleted ${deleted} ${deleted === 1 ? 'video' : 'videos'}.`)
      cancelSelection()
    }
  }

  return (
    <div className="fade-in">
      <div className="section-header" style={{ flexWrap: 'wrap', gap: 8 }}>
        <h2 className="section-title" style={{ marginRight: 'auto' }}>Video Library</h2>
        {canSelect && !selectMode && videos.length > 0 && <button className="btn btn-ghost" onClick={() => { setSelectMode(true); setSelectedIds(new Set()) }}>Select</button>}
        <button className="btn btn-primary" onClick={() => fileRef.current?.click()}>
          <Upload size={16} /> Add videos
        </button>
        <input ref={fileRef} type="file" multiple accept="video/*,.srt,.vtt" style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }} onChange={e => { pickFiles(e.target.files); e.target.value = '' }} />
      </div>

      <div className="cat-bar" role="tablist" aria-label="Video categories">
        {CATEGORY_VIEWS.map(c => (
          <button key={c.id} role="tab" aria-selected={view === c.id} className={'cat-tab' + (view === c.id ? ' active' : '')} onClick={() => setView(c.id)}>
            {c.icon} {c.label}
            <span style={{ opacity: .75, fontSize: 11 }}>
              {c.id === 'all' ? counts.all : c.id === 'movies' ? counts.movie : c.id === 'series' ? counts.series : counts.short}
            </span>
          </button>
        ))}
      </div>

      <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
        <div className="searchbar" style={{ marginLeft: 0, maxWidth: 280, flex: '1 1 180px', padding: '6px 12px' }}>
          <Search size={15} />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search videos…" aria-label="Search videos" />
        </div>
        {VIEWS.filter(v => !CATEGORY_VIEWS.some(c => c.id === v.id)).map(v => (
          <button key={v.id} className={'chip' + (view === v.id ? ' active' : '')} onClick={() => setView(v.id)}>{v.label}</button>
        ))}
        {view !== 'folders' && view !== 'collections' && (
          <div className="row" style={{ gap: 4, marginLeft: 'auto' }} role="group" aria-label="Video layout">
            <button type="button" className={'chip' + (layout === 'grid' ? ' active' : '')} onClick={() => setLayout('grid')} aria-label="Grid layout" aria-pressed={layout === 'grid'} title="Grid layout"><LayoutGrid size={14} style={{ verticalAlign: 'middle' }} /> Grid</button>
            <button type="button" className={'chip' + (layout === 'list' ? ' active' : '')} onClick={() => setLayout('list')} aria-label="List layout" aria-pressed={layout === 'list'} title="List layout"><List size={14} style={{ verticalAlign: 'middle' }} /> List</button>
          </div>
        )}
      </div>

      {showFilters && (
        <div className="row" style={{ gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
          <select className="select" style={{ width: 'auto', padding: '7px 10px', fontSize: 12 }} value={formatF} onChange={e => setFormatF(e.target.value)} aria-label="Filter by format">
            <option value="">All formats</option>
            {formats.map(f => <option key={f} value={f}>{f.toUpperCase()}</option>)}
          </select>
          <select className="select" style={{ width: 'auto', padding: '7px 10px', fontSize: 12 }} value={statusF} onChange={e => setStatusF(e.target.value as any)} aria-label="Filter by watch status">
            <option value="all">Any status</option>
            <option value="unwatched">Unwatched</option>
            <option value="watched">Watched</option>
            <option value="progress">In progress</option>
          </select>
          <select className="select" style={{ width: 'auto', padding: '7px 10px', fontSize: 12 }} value={sort} onChange={e => setSort(e.target.value as any)} aria-label="Sort videos">
            <option value="name">Sort: Name</option>
            <option value="date">Sort: Recently added</option>
            <option value="duration">Sort: Duration</option>
            <option value="size">Sort: File size</option>
          </select>
          <span style={{ fontSize: 12, color: 'var(--fg-muted)', alignSelf: 'center' }}>{filtered.length} shown</span>
        </div>
      )}

      {toast && <div className="card" style={{ padding: 10, marginBottom: 12, fontSize: 13, color: 'var(--accent)' }} role="status">{toast}</div>}

      <BulkActionBar show={selectMode && canSelect} count={selectedVideos.length} total={filtered.length} onSelectAll={selectAll} onCancel={cancelSelection}
        more={(
          <button type="button" role="menuitem" className="btn btn-ghost bulk-btn" style={{ justifyContent: 'flex-start', width: '100%' }} onClick={() => setPlOpen(true)}><ListPlus size={14} /> Add to playlist</button>
        )}>
        <button type="button" className="btn btn-ghost bulk-btn" onClick={() => void shareSelected()} disabled={bulkBusy}>{bulkBusy ? <Loader2 size={14} /> : <Share2 size={14} />} Share</button>
        <button type="button" className="btn btn-ghost bulk-btn" onClick={toggleFavSelected}><Heart size={14} fill={selectedAllFav ? 'currentColor' : 'none'} /> {selectedAllFav ? 'Remove from favourites' : 'Add to favourites'}</button>
        <button type="button" className="btn btn-ghost bulk-btn" style={{ color: 'var(--danger)' }} onClick={() => setDelOpen(true)}><Trash2 size={14} /> Delete</button>
      </BulkActionBar>

      {videos.length === 0 && (
        <div className="card" style={{ padding: 12, marginBottom: 12, fontSize: 13, color: 'var(--fg-muted)' }}>
          {nativeMediaSupported()
            ? 'No videos in the library yet. PLAYORA scans the phone once after install and keeps the library updated automatically. If your videos are on an SD card, make sure Android Photos and videos permission is allowed. To scan again, open Settings → Device storage & files → Refresh media library.'
            : roots.length === 0
              ? 'No videos found yet. Use "Add videos" to pick files or a folder, or connect a folder in Settings → Device storage & files.'
              : 'Folders are connected but no videos are in the library yet. Use Refresh media library in Settings → Device storage & files.'}
        </div>
      )}

      {view === 'series' && !drill && showGroups ? null : drill && !showGroups && view !== 'collections' && (
        <div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-ghost" onClick={() => setDrill(null)}><ArrowLeft size={15} /> {view === 'series' ? 'Series' : 'Folders'}</button>
          <strong>{drill}</strong>
          <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{filtered.length} videos</span>
          {activeSeries && activeSeries.next && (
            <button className="btn btn-primary" style={{ marginLeft: 'auto' }} onClick={() => openVideo(activeSeries.next!, activeSeries.videos)}>
              <Play size={14} /> Play next episode
            </button>
          )}
        </div>
      )}

      {showGroups ? (
        view === 'collections' ? (
          <div className="grid">
            {collections.length === 0 && (
              <div className="empty" style={{ gridColumn: '1/-1' }}>
                <h3>No collections yet</h3>
                <p>Create a video collection in the Media Discovery page, then add your videos here.</p>
                <button className="btn btn-primary" style={{ marginTop: 8 }} onClick={() => navigate('/discovery')}><Layers size={15} /> Open Media Discovery</button>
              </div>
            )}
            {collections.map(c => (
              <div key={c.id} className="card media-card" onClick={() => { setDrill(c.id); setQ('') }}>
                <div className="media-thumb" style={{ aspectRatio: '16/9' }}><Layers size={30} color="var(--fg-muted)" /></div>
                <div className="media-info">
                  <div className="media-title">{c.name}</div>
                  <div className="media-sub">{c.videoIds.length} videos · {c.trackIds.length} songs</div>
                </div>
              </div>
            ))}
          </div>
        ) : view === 'series' ? (
          series.length === 0 ? (
            <div className="empty">
              <h3>No series detected</h3>
              <p>{emptyText.series}</p>
            </div>
          ) : (
            <>
            <div style={{ fontSize: 11.5, color: 'var(--fg-muted)', marginBottom: 10 }}>Press and hold a series for actions: Share, Add to Playlist, Add to Favourites, Rename, Properties and Delete.</div>
            <div className={layout === 'list' ? 'vp-list' : 'grid'}>
              {series.map(g => {
                const total = g.videos.length
                const pct = total ? Math.round((g.watchedCount / total) * 100) : 0
                const onOpen = () => { if (holdFired.current) { holdFired.current = false; cancelHold(); return } setDrill(g.name) }
                const onDown = (e: React.PointerEvent) => { if (e.pointerType === 'mouse' && e.button !== 0) return; startHold(() => setSeriesMenu(g.name)) }
                const onCtx = (e: React.MouseEvent) => { e.preventDefault(); cancelHold(); setSeriesMenu(g.name) }
                if (layout === 'list') {
                  return (
                    <div key={g.name} className="list-row"
                      onClick={onOpen} onPointerDown={onDown} onPointerUp={cancelHold} onPointerLeave={cancelHold} onPointerCancel={cancelHold} onPointerMove={cancelHold}
                      onContextMenu={onCtx} title="Tap to open. Press and hold for actions." style={{ cursor: 'pointer' }}>
                      <div className="thumb" style={{ width: 88, height: 50, position: 'relative' }}>
                        <VideoThumb video={g.videos.find(v => v.thumbnail) || g.videos[0]} size={18} />
                        <span style={{ position: 'absolute', right: 3, top: 3, background: 'rgba(0,0,0,.72)', color: '#fff', fontSize: 9, padding: '1px 5px', borderRadius: 999 }}>{g.seasons.length}S</span>
                        <span className="vp-card-progress"><span style={{ width: pct + '%' }} /></span>
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{g.name}</div>
                        <div style={{ fontSize: 12, color: 'var(--fg-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {g.seasons.length} season{g.seasons.length === 1 ? '' : 's'} · {g.watchedCount} of {total} watched{g.next ? ' · Next: ' + episodeLabel(g.next) : ''}
                        </div>
                      </div>
                      <Play size={16} color="var(--fg-muted)" />
                    </div>
                  )
                }
                return (
                  <div key={g.name} className="card media-card"
                    onClick={onOpen} onPointerDown={onDown} onPointerUp={cancelHold} onPointerLeave={cancelHold} onPointerCancel={cancelHold} onPointerMove={cancelHold}
                    onContextMenu={onCtx}
                    title="Tap to open. Press and hold for actions.">
                    <div className="media-thumb" style={{ aspectRatio: '16/9', position: 'relative' }}>
                      <VideoThumb video={g.videos.find(v => v.thumbnail) || g.videos[0]} size={30} />
                      <span style={{ position: 'absolute', right: 6, top: 6, background: 'rgba(0,0,0,.72)', color: '#fff', fontSize: 11, padding: '2px 7px', borderRadius: 999 }}>{g.seasons.length} season{g.seasons.length === 1 ? '' : 's'}</span>
                      <div className="play-overlay"><Play size={28} color="white" /></div>
                      <span className="vp-card-progress"><span style={{ width: pct + '%' }} /></span>
                    </div>
                    <div className="media-info">
                      <div className="media-title">{g.name}</div>
                      <div className="media-sub">{g.watchedCount} of {total} watched</div>
                      {g.next && <div style={{ fontSize: 11, color: 'var(--accent)', marginTop: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Next: {episodeLabel(g.next)}</div>}
                    </div>
                  </div>
                )
              })}
            </div>
            </>
          )
        ) : (
          folders.length === 0 ? (
            <div className="empty"><h3>No folders yet</h3><p>{emptyText.folders}</p></div>
          ) : (
            <div className="grid">
              {folders.map(g => (
                <div key={g.key} className="card media-card" onClick={() => setDrill(g.key)}>
                  <div className="media-thumb" style={{ aspectRatio: '16/9' }}><FolderOpen size={30} color="var(--fg-muted)" /></div>
                  <div className="media-info">
                    <div className="media-title">{g.key}</div>
                    <div className="media-sub">{g.count} {g.count === 1 ? 'video' : 'videos'}</div>
                  </div>
                </div>
              ))}
            </div>
          )
        )
      ) : view === 'collections' && drill ? (
        (() => {
          const col = collections.find(c => c.id === drill)
          if (!col) return <div className="empty"><h3>Collection not found</h3></div>
          const others = videos.filter(v => !col.videoIds.includes(v.id))
          return (
            <div>
              <div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
                <button className="btn btn-ghost" onClick={() => setDrill(null)}><ArrowLeft size={15} /> Collections</button>
                <strong>{col.name}</strong>
                <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{filtered.length} videos</span>
              </div>
              <div className="card" style={{ marginBottom: 12 }}>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <select className="select" style={{ flex: 1, minWidth: 160, maxWidth: 360 }} value={toAdd} onChange={e => setToAdd(e.target.value)} aria-label="Video to add to collection">
                    <option value="">Choose a video to add…</option>
                    {others.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                  </select>
                  <button className="btn btn-primary" disabled={!toAdd} onClick={() => { if (toAdd) { addToCollection(col.id, undefined, toAdd); setToAdd('') } }}>Add to collection</button>
                </div>
              </div>
              {filtered.length === 0 ? (
                <div className="empty"><h3>This collection has no videos yet</h3><p>Use the list above to add videos.</p></div>
              ) : (
                <div className="grid">
                  {filtered.map(v => (
                    <div key={v.id} className="card media-card">
                      <div className="media-thumb vp-card-thumb" style={{ aspectRatio: '16/9' }} onClick={() => openVideo(v, filtered)}>
                        <VideoThumb video={v} size={26} />
                        <div className="play-overlay"><Play size={28} color="white" /></div>
                        <span className="vp-card-progress"><span style={{ width: (v.watched ? 100 : v.duration > 0 ? Math.min(100, (v.position / v.duration) * 100) : 0) + '%' }} /></span>
                      </div>
                      <div className="media-info" onClick={() => openVideo(v, filtered)}>
                        <div className="media-title">{v.name}</div>
                        <div className="media-sub">{[v.duration > 0 ? formatDuration(v.duration) : null, v.position > 2 ? 'Resume at ' + formatTime(v.position) : v.watched ? 'Completed' : 'Not started'].filter(Boolean).join(' • ')}</div>
                      </div>
                      <div className="row" style={{ padding: '0 8px 8px' }}>
                        <button className="btn-icon" onClick={() => removeFromCollection(col.id, undefined, v.id)} title="Remove from collection" aria-label="Remove from collection"><Trash2 size={14} /></button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })()
      ) : view === 'series' && drill && activeSeries ? (
        <div>
          <div style={{ fontSize: 11.5, color: 'var(--fg-muted)', marginBottom: 10 }}>Press and hold an episode to select it, then tap more episodes. Use Select All or Select season, then Share, Add to Favourites, Delete or More (Add to playlist). Each episode card also has its own three-dot menu: Convert to MP3, Rename, Properties and Delete.</div>
          {activeSeries.seasons.map(s => (
            <div key={s.season} style={{ marginBottom: 18 }}>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>Season {s.season}</div>
                <div className="row" style={{ gap: 8, marginLeft: 'auto' }}>
                  {selectMode && canSelect && (
                    <button type="button" className="btn btn-ghost" style={{ padding: '4px 9px', fontSize: 11.5 }} onClick={() => setSelectedIds(prev => { const n = new Set(prev); s.videos.forEach(x => n.add(x.id)); return n })}>Select season</button>
                  )}
                  <span style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{s.videos.length} episode{s.videos.length === 1 ? '' : 's'}</span>
                </div>
              </div>
              <div className={layout === 'grid' ? 'grid' : ''}>
              {s.videos.map(v => {
                const next = nextEpisode(videos, v)
                const info = seriesInfoOf(v)
                const epTitle = (info ? `S${String(info.season).padStart(2, '0')}E${String(info.episode).padStart(2, '0')}` : '') + (info?.episodeTitle ? ' · ' + info.episodeTitle : (!info ? episodeLabel(v) : ''))
                const open = () => {
                  if (selHoldFired.current) { selHoldFired.current = false; cancelSelHold(); return }
                  if (selectMode) { toggleSelected(v.id); return }
                  openVideo(v, activeSeries.videos)
                }
                // Press and hold an episode to start selecting episodes (tap more to add them).
                const down = (e: React.PointerEvent) => { if ((e.target as HTMLElement).closest?.('button')) return; startSelHold(e, v.id) }
                const ctx = (e: React.MouseEvent) => { e.preventDefault(); cancelSelHold(); enterSelect(v.id) }
                const selCls = (selectMode ? ' selecting' : '') + (selectedIds.has(v.id) ? ' selected' : '')
                if (layout === 'grid') {
                  return (
                    <div key={v.id} className={'card media-card' + selCls}
                      onClick={open} onPointerDown={down} onPointerUp={cancelSelHold} onPointerLeave={cancelSelHold} onPointerCancel={cancelSelHold} onPointerMove={cancelSelHold}
                      onContextMenu={ctx} style={{ cursor: 'pointer' }} title="Tap to play. Press and hold to select.">
                      <div className="media-thumb vp-card-thumb" style={{ aspectRatio: '16/9', position: 'relative' }}>
                        <VideoThumb video={v} size={26} />
                        <div className="play-overlay"><Play size={28} color="white" /></div>
                        {(selectMode || selectedIds.has(v.id)) && <SelectionCheck selected={selectedIds.has(v.id)} />}
                        {v.duration > 0 && (
                          <span style={{ position: 'absolute', right: 6, bottom: 8, background: 'rgba(0,0,0,.78)', color: '#fff', fontSize: 11, padding: '1px 6px', borderRadius: 6 }}>{formatDuration(v.duration)}</span>
                        )}
                        {v.watched && (
                          <span style={{ position: 'absolute', left: 6, top: 6, background: 'var(--accent)', color: 'var(--accent-ink)', fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 6 }}>Watched</span>
                        )}
                        {v.position > 2 && !v.watched && v.duration > 0 && (
                          <span className="vp-card-progress"><span style={{ width: Math.min(100, (v.position / v.duration) * 100) + '%' }} /></span>
                        )}
                      </div>
                      <div className="media-info">
                        <div className="media-title" title={epTitle}>{epTitle || v.name}</div>
                        <div className="media-sub">{v.name}</div>
                        <div className="row" style={{ gap: 2, marginTop: 4 }}>
                          <button className="btn-icon" onClick={e => { e.stopPropagation(); toggleWatched(v.id) }} title={v.watched ? 'Mark as not watched' : 'Mark as watched'} aria-label="Toggle watched" style={{ color: v.watched ? 'var(--success)' : 'inherit' }}>
                            {v.watched ? <CheckCircle2 size={15} /> : <Circle size={15} />}
                          </button>
                          {next && <button className="btn-icon" title="Play next episode" aria-label="Play next episode" onClick={e => { e.stopPropagation(); openVideo(next, activeSeries.videos) }}><ListVideo size={15} /></button>}
                          <span style={{ marginLeft: 'auto' }}><VideoActionsMenu video={v} onToast={setToast} /></span>
                        </div>
                      </div>
                    </div>
                  )
                }
                return (
                  <div key={v.id} className={'list-row' + selCls}
                    onClick={open} onPointerDown={down} onPointerUp={cancelSelHold} onPointerLeave={cancelSelHold} onPointerCancel={cancelSelHold} onPointerMove={cancelSelHold}
                    onContextMenu={ctx}
                    style={{ cursor: 'pointer', borderColor: v.watched ? 'transparent' : undefined, touchAction: 'pan-y' }} title="Tap to play. Press and hold to select.">
                    {(selectMode || selectedIds.has(v.id)) && <SelectionCheck selected={selectedIds.has(v.id)} />}
                    <div className="thumb" style={{ width: 88, height: 50, position: 'relative', flexShrink: 0 }}>
                      <VideoThumb video={v} size={18} />
                      <span style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: 'rgba(0,0,0,.28)', color: '#fff' }}><Play size={16} /></span>
                      {v.position > 2 && !v.watched && v.duration > 0 && (
                        <span className="vp-card-progress"><span style={{ width: Math.min(100, (v.position / v.duration) * 100) + '%' }} /></span>
                      )}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {info ? `S${String(info.season).padStart(2, '0')}E${String(info.episode).padStart(2, '0')}` : ''}
                        {info?.episodeTitle ? <span style={{ fontWeight: 400, color: 'var(--fg-muted)' }}> · {info.episodeTitle}</span> : (!info ? episodeLabel(v) : null)}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--fg-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {v.duration ? formatDuration(v.duration) : 'Duration unknown'}
                        {v.position > 2 && !v.watched ? ` · Resume at ${formatTime(v.position)}` : ''}
                        {v.watched ? ' · Watched' : ''}
                      </div>
                    </div>
                    <button className="btn-icon" onClick={e => { e.stopPropagation(); toggleWatched(v.id) }} title={v.watched ? 'Mark as not watched' : 'Mark as watched'} aria-label="Toggle watched" style={{ color: v.watched ? 'var(--success)' : 'inherit' }}>
                      {v.watched ? <CheckCircle2 size={17} /> : <Circle size={17} />}
                    </button>
                    {next && <button className="btn-icon" title="Play next episode" aria-label="Play next episode" onClick={e => { e.stopPropagation(); openVideo(next, activeSeries.videos) }}><ListVideo size={16} /></button>}
                  </div>
                )
              })}
              </div>
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty">
          <h3>{videos.length === 0 ? 'No videos yet' : 'Nothing here'}</h3>
          <p>
            {videos.length === 0
              ? 'Add your device Movies folder to scan it automatically, or pick files with "Add videos".'
              : emptyText[view] || 'No videos match this view, filter or search.'}
          </p>
          {toast && <div className="card" style={{ padding: 10, marginBottom: 12, fontSize: 13, color: 'var(--accent)' }} role="status">{toast}</div>}

      {videos.length === 0 && (
            <div className="row" style={{ gap: 8, justifyContent: 'center', marginTop: 10 }}>
              <button className="btn btn-primary" onClick={() => fileRef.current?.click()}><Upload size={15} /> Add videos</button>
            </div>
          )}
        </div>
      ) : (
        <>
        {toast && <div className="card" style={{ padding: 10, marginBottom: 12, fontSize: 13, color: 'var(--accent)' }} role="status">{toast}</div>}
        <div className={layout === 'list' ? 'vp-list' : 'grid'}>
          {filtered.slice(0, visibleLimit).map(v => {
            const cat = videoCategoryOf(v)
            const info = seriesInfoOf(v)
            const sub = [v.duration > 0 ? formatDuration(v.duration) : null, v.width && v.height ? `${v.width}×${v.height}` : null, v.format ? v.format.toUpperCase() : null].filter(Boolean).join(' • ') || 'Video'
            const state = v.watched ? 'Completed' : v.position > 2 ? `Resume at ${formatTime(v.position)}` + (v.duration > 0 ? ' · ' + Math.round((v.position / v.duration) * 100) + '% watched' : '') : v.lastWatchedAt ? 'Last watched: not started' : 'Not started'
            if (layout === 'list') {
              return (
                <div key={v.id} className={'list-row' + (selectMode ? ' selecting' : '') + (selectedIds.has(v.id) ? ' selected' : '')}
                  onClick={() => onVideoClick(v)}
                  onPointerDown={e => startSelHold(e, v.id)} onPointerUp={cancelSelHold} onPointerLeave={cancelSelHold} onPointerCancel={cancelSelHold} onPointerMove={cancelSelHold}
                  onContextMenu={e => { e.preventDefault(); cancelSelHold(); enterSelect(v.id) }}
                  style={{ cursor: 'pointer', touchAction: 'pan-y' }}>
                  {(selectMode || selectedIds.has(v.id)) && <SelectionCheck selected={selectedIds.has(v.id)} />}
                  <div className="thumb" style={{ width: 96, height: 54, position: 'relative', flexShrink: 0 }}>
                    <VideoThumb video={v} size={18} />
                    {v.duration > 0 && (
                      <span style={{ position: 'absolute', right: 3, bottom: 3, background: 'rgba(0,0,0,.75)', color: '#fff', fontSize: 9.5, padding: '1px 4px', borderRadius: 4 }}>{formatDuration(v.duration)}</span>
                    )}
                    {v.isPrivate && <span className="private-badge"><ShieldCheck size={10} /> Private</span>}
                    <span className="vp-card-progress"><span style={{ width: (v.watched ? 100 : v.duration > 0 ? Math.min(100, (v.position / v.duration) * 100) : 0) + '%' }} /></span>
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div title={v.name} style={{ fontWeight: 600, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v.name}</div>
                    <div style={{ fontSize: 12, color: 'var(--fg-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{sub}</div>
                    <div style={{ fontSize: 11, color: 'var(--fg-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{state}</div>
                    <span className="cat-badge" style={{ marginTop: 3 }}>{CATEGORY_LABEL[cat]}</span>
                  </div>
                  <div className="row" style={{ gap: 0, flexShrink: 0 }}>
                    <button className="btn-icon" onClick={e => { e.stopPropagation(); toggleFav(v.id) }} style={{ color: v.favorite ? 'var(--danger)' : 'inherit' }} aria-label="Favourite" title="Favourite">
                      <Heart size={15} fill={v.favorite ? 'currentColor' : 'none'} />
                    </button>
                    <button className="btn-icon" onClick={e => { e.stopPropagation(); inWatchlist(v.id) ? removeFromWatchlist(v.id) : addToWatchlist(v.id) }} style={{ color: inWatchlist(v.id) ? 'var(--accent)' : 'inherit' }} aria-label="Watchlist" title={inWatchlist(v.id) ? 'Remove from watchlist' : 'Add to watchlist'}>
                      <Clock size={15} fill={inWatchlist(v.id) ? 'currentColor' : 'none'} />
                    </button>
                    <button className="btn-icon" onClick={e => { e.stopPropagation(); toggleWatched(v.id) }} style={{ color: v.watched ? 'var(--success)' : 'inherit' }} aria-label="Toggle watched" title={v.watched ? 'Mark as not watched' : 'Mark as watched'}>
                      {v.watched ? <CheckCircle2 size={15} /> : <Circle size={15} />}
                    </button>
                    {v.source !== 'device' && (
                      <button className="btn-icon" onClick={e => { e.stopPropagation(); removeVideo(v.id) }} aria-label="Remove from library" title="Remove from library">
                        <Trash2 size={14} />
                      </button>
                    )}
                    <VideoActionsMenu video={v} onToast={setToast} />
                  </div>
                </div>
              )
            }
            return (
              <div key={v.id} className={'card media-card' + (selectMode ? ' selecting' : '') + (selectedIds.has(v.id) ? ' selected' : '')}
                onClick={() => onVideoClick(v)}
                onPointerDown={e => startSelHold(e, v.id)} onPointerUp={cancelSelHold} onPointerLeave={cancelSelHold} onPointerCancel={cancelSelHold} onPointerMove={cancelSelHold}
                onContextMenu={e => { e.preventDefault(); cancelSelHold(); enterSelect(v.id) }}
                style={{ cursor: 'pointer' }}>
                <div className="media-thumb vp-card-thumb" style={{ aspectRatio: '16/9', position: 'relative' }}>
                  <VideoThumb video={v} showFormat size={26} />
                  <div className="play-overlay"><Play size={28} color="white" /></div>
                  {(selectMode || selectedIds.has(v.id)) && <SelectionCheck selected={selectedIds.has(v.id)} />}
                  {v.duration > 0 && (
                    <span style={{ position: 'absolute', right: 6, bottom: 8, background: 'rgba(0,0,0,.78)', color: '#fff', fontSize: 11, padding: '1px 6px', borderRadius: 6 }}>{formatDuration(v.duration)}</span>
                  )}
                  {v.isPrivate && (
                    <span className="private-badge"><ShieldCheck size={11} /> Private</span>
                  )}
                  {v.watched && (
                    <span style={{ position: 'absolute', left: 6, top: 6, background: 'var(--accent)', color: 'var(--accent-ink)', fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 6 }}>Completed</span>
                  )}
                  {!v.watched && cat === 'series' && info && (
                    <span style={{ position: 'absolute', left: 6, top: 6, background: 'rgba(0,0,0,.72)', color: '#a7f3c4', fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 6 }}>S{String(info.season).padStart(2, '0')}E{String(info.episode).padStart(2, '0')}</span>
                  )}
                  <span className="vp-card-progress"><span style={{ width: (v.watched ? 100 : v.duration > 0 ? Math.min(100, (v.position / v.duration) * 100) : 0) + '%' }} /></span>
                </div>
                <div className="media-info">
                  <div className="media-title" title={v.name}>{v.name}</div>
                  <div className="media-sub">
                    {[v.duration > 0 ? formatDuration(v.duration) : null, v.width && v.height ? `${v.width}×${v.height}` : null, v.format ? v.format.toUpperCase() : null].filter(Boolean).join(' • ') || 'Video'}
                  </div>
                  <div className="media-sub">
                    {v.watched ? 'Completed' : v.position > 2 ? `Resume at ${formatTime(v.position)}` + (v.duration > 0 ? ' · ' + Math.round((v.position / v.duration) * 100) + '% watched' : '') : v.lastWatchedAt ? 'Last watched: not started' : 'Not started'}
                  </div>
                  <div className="row" style={{ gap: 5, marginTop: 6, flexWrap: 'wrap' }}>
                    <span className="cat-badge">{CATEGORY_LABEL[cat]}</span>
                    <select
                      className="cat-select"
                      aria-label={'Category for ' + v.name}
                      title="Change category"
                      value={v.manualCategory || 'auto'}
                      onClick={e => e.stopPropagation()}
                      onChange={e => { e.stopPropagation(); setCategory(v, e.target.value) }}
                      style={{ marginTop: 0 }}
                    >
                      <option value="auto">Auto</option>
                      <option value="movie">Movie</option>
                      <option value="series">Series</option>
                      <option value="short">Short video</option>
                    </select>
                  </div>
                </div>
                <div className="row" style={{ padding: '0 8px 8px', gap: 2 }}>
                  <button className="btn-icon" onClick={e => { e.stopPropagation(); toggleFav(v.id) }} style={{ color: v.favorite ? 'var(--danger)' : 'inherit' }} aria-label="Favourite" title="Favourite">
                    <Heart size={14} fill={v.favorite ? 'currentColor' : 'none'} />
                  </button>
                  <button className="btn-icon" onClick={e => { e.stopPropagation(); inWatchlist(v.id) ? removeFromWatchlist(v.id) : addToWatchlist(v.id) }} style={{ color: inWatchlist(v.id) ? 'var(--accent)' : 'inherit' }} aria-label="Watchlist" title={inWatchlist(v.id) ? 'Remove from watchlist' : 'Add to watchlist'}>
                    <Clock size={14} fill={inWatchlist(v.id) ? 'currentColor' : 'none'} />
                  </button>
                  <button className="btn-icon" onClick={e => { e.stopPropagation(); toggleWatched(v.id) }} style={{ color: v.watched ? 'var(--success)' : 'inherit' }} aria-label="Toggle watched" title={v.watched ? 'Mark as not watched' : 'Mark as watched'}>
                    {v.watched ? <CheckCircle2 size={15} /> : <Circle size={15} />}
                  </button>
                  {v.source !== 'device' && (
                    <button className="btn-icon" onClick={e => { e.stopPropagation(); removeVideo(v.id) }} aria-label="Remove from library" title="Remove from library">
                      <Trash2 size={14} />
                    </button>
                  )}
                  <span style={{ marginLeft: 'auto' }}><VideoActionsMenu video={v} onToast={setToast} /></span>
                </div>
              </div>
            )
          })}
        </div>
        </>
      )}
      {filtered.length > visibleLimit && (
        <div className="show-more-row">
          <button type="button" className="btn btn-ghost" onClick={() => setVisibleLimit(n => n + 60)}>Show more videos ({filtered.length - visibleLimit} left)</button>
        </div>
      )}

      {seriesMenu && (() => {
        const g = series.find(x => x.name === seriesMenu)
        return g ? <SeriesActionsMenu series={g} onDismiss={() => setSeriesMenu(null)} onToast={m => setToast(m)} /> : null
      })()}
      {epMenu && (
        <VideoActionsMenu key={epMenu.id} video={epMenu} startOpen hideTrigger onDismiss={() => setEpMenu(null)} onToast={m => setToast(m)} />
      )}
      <AddToPlaylistDialog open={plOpen} playlists={playlists} count={selectedVideos.length} kind="videos" onClose={() => setPlOpen(false)} onPick={addSelectedToPlaylist} onCreate={createAndAddVideoToPlaylist} />
      <ConfirmDeleteDialog open={delOpen} count={selectedVideos.length} kind="videos" busy={deleteBusy} onCancel={() => setDelOpen(false)} onConfirm={() => void deleteSelected()} />
    </div>
  )
}
