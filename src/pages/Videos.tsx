import { useRef, useState, useMemo, useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store'
import { formatTime } from '../utils/format'
import { addSessionRoot } from '../utils/device'
import {
  nativeMediaSupported, importNativeMedia, getNativeScanState, subscribeNativeScan, nativeOpenSettings,
} from '../utils/nativeMedia'
import { buildSeries, episodeLabel, isMovie, nextEpisode, seriesInfoOf } from '../utils/videoOrg'
import type { VideoItem } from '../types'
import {
  Play, Heart, Trash2, Upload, Search, Video as VideoIcon, FolderOpen, ArrowLeft, RefreshCw,
  CheckCircle2, Circle, Clock, ListVideo, Tv, Layers,
} from 'lucide-react'

const VIEWS = [
  { id: 'all', label: 'All Videos' },
  { id: 'series', label: 'Series' },
  { id: 'movies', label: 'Movies' },
  { id: 'folders', label: 'Folders' },
  { id: 'watchlist', label: 'Watchlist' },
  { id: 'collections', label: 'Collections' },
  { id: 'added', label: 'Recently Added' },
  { id: 'watched', label: 'Recently Watched' },
  { id: 'fav', label: 'Favourites' },
  { id: 'continue', label: 'Continue Watching' },
] as const
type View = typeof VIEWS[number]['id']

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
  const toggleFav = useStore(s => s.toggleFavoriteVideo)
  const toggleWatched = useStore(s => s.toggleVideoWatched)
  const addToWatchlist = useStore(s => s.addToWatchlist)
  const removeFromWatchlist = useStore(s => s.removeFromWatchlist)
  const addToCollection = useStore(s => s.addToCollection)
  const removeFromCollection = useStore(s => s.removeFromCollection)
  const playVideo = useStore(s => s.playVideo)
  const navigate = useNavigate()
  const fileRef = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState('')
  const [view, setView] = useState<View>('all')
  const [drill, setDrill] = useState<string | null>(null)
  const [formatF, setFormatF] = useState('')
  const [statusF, setStatusF] = useState<'all' | 'unwatched' | 'watched' | 'progress'>('all')
  const [sort, setSort] = useState<'name' | 'date' | 'duration' | 'size'>('name')
  const [toAdd, setToAdd] = useState('')
  const [scanning, setScanning] = useState(false)
  const scanState = useSyncExternalStore(subscribeNativeScan, getNativeScanState, getNativeScanState)
  const scanningProgress = scanning || scanState.phase === 'requesting' || scanState.phase === 'scanning' || scanState.phase === 'enriching'
  const rescan = async () => {
    if (scanning) return
    setScanning(true)
    try { await importNativeMedia('video', { userInitiated: true }) } catch { /* scan state shows the reason */ } finally { setScanning(false) }
  }

  const inWatchlist = (id: string) => watchlist.some(w => w.videoId === id)

  const matches = (v: VideoItem) => {
    const low = q.trim().toLowerCase()
    if (!low) return true
    return [v.name, v.fileName || '', v.folder || '', v.path || ''].some(x => (x || '').toLowerCase().includes(low))
  }

  const formats = useMemo(() => Array.from(new Set(videos.map(v => (v.format || '').toLowerCase()).filter(Boolean))).sort(), [videos])
  const series = useMemo(() => buildSeries(videos.filter(matches)), [videos, q])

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
    let list = videos.filter(matches)
    if (view === 'series' && drill) {
      const grp = series.find(g => g.name === drill)
      list = grp ? grp.videos : []
    } else if (view === 'folders' && drill) list = list.filter(v => folderKey(v) === drill)
    else if (view === 'movies') list = list.filter(isMovie)
    else if (view === 'fav') list = list.filter(v => v.favorite)
    else if (view === 'watchlist') list = list.filter(v => inWatchlist(v.id))
    else if (view === 'continue') list = list.filter(v => v.position > 2 && v.lastWatchedAt && !v.watched)
    else if (view === 'collections' && drill) {
      const col = collections.find(c => c.id === drill)
      list = col ? list.filter(v => col.videoIds.includes(v.id)) : []
    }
    if (view === 'added') return [...list].sort((a, b) => b.addedAt - a.addedAt).slice(0, 60)
    if (view === 'watched') return [...list].filter(v => v.lastWatchedAt).sort((a, b) => (b.lastWatchedAt || 0) - (a.lastWatchedAt || 0)).slice(0, 40)
    if (view === 'continue') return [...list].sort((a, b) => (b.lastWatchedAt || 0) - (a.lastWatchedAt || 0))
    if (view === 'series' && drill) return list
    return applyFilters(list)
  }, [videos, q, view, drill, formatF, statusF, sort, series, watchlist, collections])

  const folders = useMemo(() => {
    const map = new Map<string, number>()
    videos.filter(matches).forEach(v => { const k = folderKey(v); map.set(k, (map.get(k) || 0) + 1) })
    return Array.from(map.entries()).map(([key, count]) => ({ key, count })).sort((a, b) => a.key.localeCompare(b.key))
  }, [videos, q])

  const pickFiles = (files: FileList | null) => {
    if (files?.length) addSessionRoot(files, { name: 'Selected files' })
  }

  const openVideo = (v: VideoItem, _queue?: VideoItem[]) => {
    playVideo(v.id)
    navigate('/video/' + v.id)
  }

  const showGroups = (view === 'series' || view === 'folders' || view === 'collections') && !drill
  const showFilters = !showGroups && view !== 'series'
  const activeSeries = view === 'series' && drill ? series.find(g => g.name === drill) : null

  return (
    <div className="fade-in">
      <div className="section-header" style={{ flexWrap: 'wrap', gap: 8 }}>
        <h2 className="section-title" style={{ marginRight: 'auto' }}>Video Library</h2>
        <button className="btn btn-ghost" onClick={() => navigate('/files')} title="Open File Manager and scan device folders">
          <FolderOpen size={16} /> File Manager
        </button>
        <button className="btn btn-primary" onClick={() => fileRef.current?.click()}>
          <Upload size={16} /> Add videos
        </button>
        {nativeMediaSupported() && (
          <button className="btn btn-ghost" disabled={scanning} onClick={rescan} title="Scan the device media library again">
            <RefreshCw size={16} /> {scanning ? 'Scanning…' : 'Rescan device'}
          </button>
        )}
        <input ref={fileRef} type="file" multiple accept="video/*,.srt,.vtt" style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }} onChange={e => { pickFiles(e.target.files); e.target.value = '' }} />
      </div>

      {nativeMediaSupported() && (scanningProgress || scanState.message) && (
        <div className="card" style={{ padding: 12, marginBottom: 12, borderColor: scanState.phase === 'error' || (scanState.phase === 'done' && !scanState.ok) ? 'var(--danger)' : 'var(--accent)' }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <RefreshCw size={14} className={scanningProgress ? 'spin' : undefined} style={{ color: scanState.phase === 'error' || (scanState.phase === 'done' && !scanState.ok) ? 'var(--danger)' : 'var(--accent)' }} />
            <strong style={{ fontSize: 13, color: '#fff' }}>
              {scanningProgress ? scanState.message : scanState.phase === 'error' || !scanState.ok ? 'Video scan: needs attention' : 'Video scan complete'}
            </strong>
            {!scanningProgress && scanState.message && (
              <span style={{ fontSize: 12, color: scanState.ok ? 'var(--success)' : 'var(--danger)' }}>{scanState.message}</span>
            )}
            {scanningProgress && (
              <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
                {scanState.progress.total > 0 ? `${scanState.progress.done} / ${scanState.progress.total} thumbnails · ` : ''}
                {scanState.found.video} video{scanState.found.video === 1 ? '' : 's'} found
              </span>
            )}
          </div>
          {scanningProgress && scanState.phase !== 'enriching' && (
            <div style={{ height: 4, borderRadius: 4, background: 'var(--bg-hover)', marginTop: 8, overflow: 'hidden' }}>
              <div style={{ width: '35%', height: '100%', background: 'var(--accent)', animation: 'scanSlide 1.1s ease-in-out infinite' }} />
            </div>
          )}
          {scanningProgress && scanState.phase === 'enriching' && scanState.progress.total > 0 && (
            <div style={{ height: 4, borderRadius: 4, background: 'var(--bg-hover)', marginTop: 8, overflow: 'hidden' }}>
              <div style={{ width: Math.round((scanState.progress.done / scanState.progress.total) * 100) + '%', height: '100%', background: 'var(--accent)', transition: 'width .2s' }} />
            </div>
          )}
          {!scanningProgress && scanState.detail && (
            <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 6, lineHeight: 1.5 }}>Diagnostics: {scanState.detail}</div>
          )}
          {!scanningProgress && scanState.permissionDenied && (
            <button className="btn btn-primary" style={{ marginTop: 8, padding: '7px 12px', fontSize: 12 }} onClick={() => { void nativeOpenSettings() }}>
              Open Android settings
            </button>
          )}
        </div>
      )}
      <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        {VIEWS.map(v => (
          <button key={v.id} className={'chip' + (view === v.id ? ' active' : '')} onClick={() => { setView(v.id); setDrill(null) }}>{v.label}</button>
        ))}
      </div>

      <div className="row" style={{ gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <div className="searchbar" style={{ flex: 1, maxWidth: 'none', margin: 0 }}>
          <Search size={16} />
          <input placeholder="Search videos, files, folders, series…" value={q} onChange={e => setQ(e.target.value)} />
        </div>
      </div>

      {showFilters && videos.length > 0 && (
        <div className="row" style={{ gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
          <select className="select" style={{ width: 'auto', padding: '7px 10px', fontSize: 12 }} value={formatF} onChange={e => setFormatF(e.target.value)} aria-label="Filter by format">
            <option value="">Format: All</option>
            {formats.map(f => <option key={f} value={f}>{f.toUpperCase()}</option>)}
          </select>
          <select className="select" style={{ width: 'auto', padding: '7px 10px', fontSize: 12 }} value={statusF} onChange={e => setStatusF(e.target.value as any)} aria-label="Filter by watch status">
            <option value="all">Status: All</option>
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

      {videos.length === 0 && (
        <div className="card" style={{ padding: 12, marginBottom: 12, fontSize: 13, color: 'var(--fg-muted)' }}>
          {nativeMediaSupported()
            ? 'No videos in the library yet. PLAYORA scans the phone automatically when it opens. Press "Rescan device" to scan again. If your videos are on an SD card, make sure Android Photos and videos permission is allowed.'
            : roots.length === 0
              ? 'No videos found yet. Open the File Manager and add your Movies or DCIM folder (or an SD card folder). PLAYORA scans it automatically.'
              : 'Folders are connected but no videos are in the library yet. Press Rescan in the File Manager.'}
        </div>
      )}

      {drill && !showGroups && view !== 'collections' && (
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
              <p>Name files like "Show Name S01E02.mp4" (or "S01E02", "1x02", "Season 1 Episode 2"). PLAYORA groups them into series, seasons and episodes automatically.</p>
            </div>
          ) : (
            <div className="grid">
              {series.map(g => {
                const total = g.videos.length
                const pct = total ? Math.round((g.watchedCount / total) * 100) : 0
                return (
                  <div key={g.name} className="card media-card" onClick={() => setDrill(g.name)}>
                    <div className="media-thumb" style={{ aspectRatio: '16/9', position: 'relative' }}>
                      {g.videos.find(v => v.thumbnail)?.thumbnail ? <img src={g.videos.find(v => v.thumbnail)!.thumbnail!} alt="" /> : <Tv size={30} color="var(--fg-muted)" />}
                      <span style={{ position: 'absolute', right: 6, top: 6, background: 'rgba(0,0,0,.7)', color: '#fff', fontSize: 11, padding: '2px 7px', borderRadius: 999 }}>{g.seasons.length} season{g.seasons.length === 1 ? '' : 's'}</span>
                    </div>
                    <div className="media-info">
                      <div className="media-title">{g.name}</div>
                      <div className="media-sub">{g.watchedCount} of {total} watched</div>
                      <div style={{ height: 4, borderRadius: 4, background: 'var(--bg-hover)', marginTop: 6, overflow: 'hidden' }}>
                        <div style={{ width: pct + '%', height: '100%', background: 'var(--accent)' }} />
                      </div>
                      {g.next && <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 4 }}>Next: {episodeLabel(g.next)}</div>}
                    </div>
                  </div>
                )
              })}
            </div>
          )
        ) : (
          folders.length === 0 ? (
            <div className="empty"><h3>No folders yet</h3><p>Add videos or connect a device folder in the File Manager.</p></div>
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
                        {v.thumbnail ? <img src={v.thumbnail} alt={v.name} loading="lazy" /> : <div className="thumb-fallback"><VideoIcon size={26} color="#e879f9" /></div>}
                        <div className="play-overlay"><Play size={28} color="white" /></div>
                        <span className="vp-card-progress"><span style={{ width: (v.watched ? 100 : v.duration > 0 ? Math.min(100, (v.position / v.duration) * 100) : 0) + '%' }} /></span>
                      </div>
                      <div className="media-info" onClick={() => openVideo(v, filtered)}>
                        <div className="media-title">{v.name}</div>
                        <div className="media-sub">{[v.duration > 0 ? formatTime(v.duration) : null, v.position > 2 ? 'Resume at ' + formatTime(v.position) : v.watched ? 'Completed' : 'Not started'].filter(Boolean).join(' • ')}</div>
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
          {activeSeries.seasons.map(s => (
            <div key={s.season} style={{ marginBottom: 16 }}>
              <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>Season {s.season}</div>
              {s.videos.map((v, idx) => {
                const next = nextEpisode(videos, v)
                return (
                  <div key={v.id} className="list-row" onClick={() => openVideo(v, s.videos)}>
                    <div className="thumb" style={{ width: 76, height: 44, position: 'relative' }}>
                      {v.thumbnail ? <img src={v.thumbnail} alt="" /> : <VideoIcon size={18} color="var(--fg-muted)" />}
                      <span style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: 'rgba(0,0,0,.25)', color: '#fff' }}><Play size={16} /></span>
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{episodeLabel(v)}</div>
                      <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
                        {v.duration ? formatTime(v.duration) : 'Duration unknown'}
                        {v.position > 2 && !v.watched ? ` · Resume at ${formatTime(v.position)}` : ''}
                        {v.watched ? ' · Watched' : ''}
                      </div>
                    </div>
                    {idx === 0 && <span style={{ fontSize: 10, color: 'var(--fg-muted)' }}>S{String(s.season).padStart(2, '0')}</span>}
                    <button className="btn-icon" onClick={e => { e.stopPropagation(); toggleWatched(v.id) }} title={v.watched ? 'Mark as not watched' : 'Mark as watched'} aria-label="Toggle watched" style={{ color: v.watched ? 'var(--success)' : 'inherit' }}>
                      {v.watched ? <CheckCircle2 size={17} /> : <Circle size={17} />}
                    </button>
                    {next && <button className="btn-icon" title="Play next episode" aria-label="Play next episode" onClick={e => { e.stopPropagation(); openVideo(next, activeSeries.videos) }}><ListVideo size={16} /></button>}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty">
          <h3>{videos.length === 0 ? 'No videos yet' : 'Nothing here'}</h3>
          <p>
            {videos.length === 0
              ? 'Add your device Movies folder to scan it automatically, or pick files with "Add videos".'
              : view === 'continue' ? 'Start a video and it will appear here so you can resume it.'
                : view === 'fav' ? 'Tap the heart on a video to add it to favourites.'
                  : view === 'watchlist' ? 'Open a video card and press the watchlist button (clock) to add it here.'
                    : view === 'movies' ? 'No movies found. Files that do not look like TV episodes appear here.'
                      : 'No videos match this view, filter or search.'}
          </p>
          {videos.length === 0 && (
            <div className="row" style={{ gap: 8, justifyContent: 'center', marginTop: 10 }}>
              <button className="btn btn-primary" onClick={() => navigate('/files')}><RefreshCw size={15} /> Open File Manager</button>
              <button className="btn btn-ghost" onClick={() => fileRef.current?.click()}><Upload size={15} /> Add videos</button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid">
          {filtered.map(v => (
            <div key={v.id} className="card media-card" onClick={() => openVideo(v, filtered)} style={{ cursor: 'pointer' }}>
              <div className="media-thumb vp-card-thumb" style={{ aspectRatio: '16/9', position: 'relative' }}>
                {v.thumbnail ? <img src={v.thumbnail} alt={v.name} loading="lazy" /> : <div className="thumb-fallback"><VideoIcon size={26} color="#e879f9" /><span>{(v.format || 'VIDEO').toUpperCase()}</span></div>}
                <div className="play-overlay"><Play size={28} color="white" /></div>
                {v.duration > 0 && (
                  <span style={{ position: 'absolute', right: 6, bottom: 8, background: 'rgba(0,0,0,.78)', color: '#fff', fontSize: 11, padding: '1px 6px', borderRadius: 6 }}>{formatTime(v.duration)}</span>
                )}
                {v.watched && (
                  <span style={{ position: 'absolute', left: 6, top: 6, background: 'rgba(34,197,94,.9)', color: '#fff', fontSize: 10, padding: '2px 6px', borderRadius: 6 }}>Completed</span>
                )}
                {!v.watched && seriesInfoOf(v) && (
                  <span style={{ position: 'absolute', left: 6, top: 6, background: 'rgba(0,0,0,.7)', color: '#fff', fontSize: 10, padding: '2px 6px', borderRadius: 6 }}>Series</span>
                )}
                <span className="vp-card-progress"><span style={{ width: (v.watched ? 100 : v.duration > 0 ? Math.min(100, (v.position / v.duration) * 100) : 0) + '%' }} /></span>
              </div>
              <div className="media-info">
                <div className="media-title" title={v.name}>{v.name}</div>
                <div className="media-sub">
                  {[v.duration > 0 ? formatTime(v.duration) : null, v.width && v.height ? `${v.width}×${v.height}` : null, v.format ? v.format.toUpperCase() : null].filter(Boolean).join(' • ') || 'Video'}
                </div>
                <div className="media-sub">
                  {v.watched ? 'Completed' : v.position > 2 ? `Resume at ${formatTime(v.position)}` + (v.duration > 0 ? ' · ' + Math.round((v.position / v.duration) * 100) + '% watched' : '') : v.lastWatchedAt ? 'Last watched: not started' : 'Not started'}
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
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
