import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useStore } from '../store'
import { formatBytes, formatTime, formatDuration } from '../utils/format'
import { searchLibrary, defaultFilters, type SearchFilters } from '../utils/search'
import { Search as SearchIcon, Play, Music2, Video as VideoIcon, Heart, X, SlidersHorizontal } from 'lucide-react'

export default function Search() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const tracks = useStore(s => s.tracks)
  const videos = useStore(s => s.videos)
  const playTrack = useStore(s => s.playTrack)
  const playVideo = useStore(s => s.playVideo)
  const toggleFavTrack = useStore(s => s.toggleFavoriteTrack)
  const toggleFavVideo = useStore(s => s.toggleFavoriteVideo)
  const [q, setQ] = useState(params.get('q') || '')
  // Typing stays smooth on a large library: the text field updates at once, the search runs next.
  const dq = useDeferredValue(q)
  const [trackLimit, setTrackLimit] = useState(80)
  const [videoLimit, setVideoLimit] = useState(60)
  const [f, setF] = useState<SearchFilters>({ ...defaultFilters })
  const [showAdvanced, setShowAdvanced] = useState(false)
  useEffect(() => { setTrackLimit(80); setVideoLimit(60) }, [dq, f.kind, f.field, f.artist, f.album, f.genre, f.folder, f.format, f.minDuration, f.maxDuration, f.minSizeMB, f.maxSizeMB, f.sort])

  const setField = <K extends keyof SearchFilters>(k: K, v: SearchFilters[K]) => setF(prev => ({ ...prev, [k]: v }))

  const formats = useMemo(() => {
    const set = new Set<string>()
    tracks.forEach(t => t.format && set.add(t.format.toLowerCase()))
    videos.forEach(v => v.format && set.add(v.format.toLowerCase()))
    return Array.from(set).sort()
  }, [tracks, videos])

  const artists = useMemo(() => Array.from(new Set(tracks.map(t => t.artist).filter(Boolean))).sort(), [tracks])
  const albums = useMemo(() => Array.from(new Set(tracks.map(t => t.album).filter(Boolean))).sort(), [tracks])
  const genres = useMemo(() => Array.from(new Set(tracks.map(t => t.genre).filter(Boolean))).sort(), [tracks])

  const result = useMemo(() => searchLibrary(tracks, videos, { ...f, q: dq }), [tracks, videos, f, dq])
  const activeFilters = [f.artist, f.album, f.genre, f.folder, f.format].filter(Boolean).length +
    (f.minDuration > 0 ? 1 : 0) + (f.maxDuration > 0 ? 1 : 0) + (f.minSizeMB > 0 ? 1 : 0) + (f.maxSizeMB > 0 ? 1 : 0)

  const resetAll = () => { setQ(''); setF({ ...defaultFilters }); setParams({}) }

  const submitTop = (value: string) => {
    setQ(value)
    if (value.trim()) setParams({ q: value })
    else setParams({})
  }

  return (
    <div className="fade-in">
      <div className="section-header" style={{ flexWrap: 'wrap', gap: 8 }}>
        <h2 className="section-title" style={{ marginRight: 'auto' }}>Advanced Search</h2>
        <button className="btn btn-ghost" onClick={() => setShowAdvanced(s => !s)}>
          <SlidersHorizontal size={15} /> Filters{activeFilters ? ` (${activeFilters})` : ''}
        </button>
        {(q || activeFilters > 0 || f.kind !== 'all' || f.sort !== 'relevance') && (
          <button className="btn btn-ghost" onClick={resetAll}><X size={15} /> Clear</button>
        )}
      </div>

      <div className="searchbar" style={{ maxWidth: 'none', margin: '0 0 12px' }}>
        <SearchIcon size={16} />
        <input
          placeholder="Search title, artist, album, genre, folder, file name…"
          value={q}
          onChange={e => submitTop(e.target.value)}
          aria-label="Search query"
        />
      </div>

      <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        {([
          { id: 'all', label: 'All media' },
          { id: 'music', label: 'Music only' },
          { id: 'videos', label: 'Videos only' },
        ] as const).map(k => (
          <button key={k.id} className={'chip' + (f.kind === k.id ? ' active' : '')} onClick={() => setField('kind', k.id)}>{k.label}</button>
        ))}
        <span style={{ width: 1, background: 'var(--border)', margin: '0 4px' }} />
        <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Match in</label>
        <select className="select" style={{ width: 'auto', padding: '6px 8px', fontSize: 12 }} value={f.field} onChange={e => setField('field', e.target.value as SearchFilters['field'])} aria-label="Search field">
          <option value="any">Any field</option>
          <option value="title">Title</option>
          <option value="artist">Artist</option>
          <option value="album">Album</option>
          <option value="genre">Genre</option>
          <option value="folder">Folder</option>
        </select>
      </div>

      {showAdvanced && (
        <div className="card" style={{ marginBottom: 14, display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))' }}>
          <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Artist
            <input className="input" style={{ marginTop: 4 }} list="search-artists" value={f.artist} onChange={e => setField('artist', e.target.value)} placeholder="Any artist" />
            <datalist id="search-artists">{artists.map(a => <option key={a} value={a} />)}</datalist>
          </label>
          <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Album
            <input className="input" style={{ marginTop: 4 }} list="search-albums" value={f.album} onChange={e => setField('album', e.target.value)} placeholder="Any album" />
            <datalist id="search-albums">{albums.map(a => <option key={a} value={a} />)}</datalist>
          </label>
          <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Genre
            <input className="input" style={{ marginTop: 4 }} list="search-genres" value={f.genre} onChange={e => setField('genre', e.target.value)} placeholder="Any genre" />
            <datalist id="search-genres">{genres.map(a => <option key={a} value={a} />)}</datalist>
          </label>
          <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Folder
            <input className="input" style={{ marginTop: 4 }} value={f.folder} onChange={e => setField('folder', e.target.value)} placeholder="Folder name or path" />
          </label>
          <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>File format
            <select className="select" style={{ marginTop: 4 }} value={f.format} onChange={e => setField('format', e.target.value)}>
              <option value="">Any format</option>
              {formats.map(x => <option key={x} value={x}>{x.toUpperCase()}</option>)}
            </select>
          </label>
          <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Duration from (seconds)
            <input className="input" style={{ marginTop: 4 }} type="number" min={0} value={f.minDuration || ''} onChange={e => setField('minDuration', Math.max(0, +e.target.value || 0))} placeholder="0" />
          </label>
          <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Duration to (seconds)
            <input className="input" style={{ marginTop: 4 }} type="number" min={0} value={f.maxDuration || ''} onChange={e => setField('maxDuration', Math.max(0, +e.target.value || 0))} placeholder="No limit" />
          </label>
          <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Size from (MB)
            <input className="input" style={{ marginTop: 4 }} type="number" min={0} step="0.1" value={f.minSizeMB || ''} onChange={e => setField('minSizeMB', Math.max(0, +e.target.value || 0))} placeholder="0" />
          </label>
          <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Size to (MB)
            <input className="input" style={{ marginTop: 4 }} type="number" min={0} step="0.1" value={f.maxSizeMB || ''} onChange={e => setField('maxSizeMB', Math.max(0, +e.target.value || 0))} placeholder="No limit" />
          </label>
          <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Sort by
            <select className="select" style={{ marginTop: 4 }} value={f.sort} onChange={e => setField('sort', e.target.value as SearchFilters['sort'])}>
              <option value="relevance">Best match</option>
              <option value="name">Name</option>
              <option value="artist">Artist</option>
              <option value="duration">Duration</option>
              <option value="size">File size</option>
              <option value="recent">Recently added</option>
            </select>
          </label>
        </div>
      )}

      <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 10 }}>
        {result.total} results — {result.tracks.length} music, {result.videos.length} videos. The index covers every file in your PLAYORA library.
      </div>

      {result.total === 0 ? (
        <div className="empty">
          <h3>{tracks.length + videos.length === 0 ? 'Your library is empty' : 'No matches'}</h3>
          <p>{tracks.length + videos.length === 0 ? 'Add or scan your media in Settings → Device storage & files, then search again.' : 'Change the words or clear some filters.'}</p>
          {tracks.length + videos.length === 0 && <button className="btn btn-primary" style={{ marginTop: 10 }} onClick={() => navigate('/settings')}>Open Settings</button>}
        </div>
      ) : (
        <>
          {result.tracks.length > 0 && (
            <div className="section">
              <div className="section-title" style={{ marginBottom: 8 }}><Music2 size={16} style={{ verticalAlign: 'middle' }} /> Music ({result.tracks.length})</div>
              {result.tracks.slice(0, trackLimit).map(t => (
                <div key={t.id} className="list-row" onClick={() => playTrack(t.id, result.tracks.map(x => x.id))}>
                  <div className="thumb">{t.cover ? <img src={t.cover} alt="" /> : <Music2 size={18} color="var(--fg-muted)" />}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.name}</div>
                    <div style={{ fontSize: 12, color: 'var(--fg-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {[t.artist, t.album, t.genre !== 'Unknown' ? t.genre : null, t.format ? t.format.toUpperCase() : null, t.size ? formatBytes(t.size) : null].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{formatTime(t.duration)}</span>
                  <button className="btn-icon" onClick={e => { e.stopPropagation(); toggleFavTrack(t.id) }} style={{ color: t.favorite ? 'var(--danger)' : 'inherit' }} aria-label="Favourite">
                    <Heart size={15} fill={t.favorite ? 'currentColor' : 'none'} />
                  </button>
                </div>
              ))}
              {result.tracks.length > trackLimit && (
                <div className="show-more-row">
                  <button type="button" className="btn btn-ghost" onClick={() => setTrackLimit(n => n + 100)}>Show more music ({result.tracks.length - trackLimit} left)</button>
                </div>
              )}
              {result.tracks.length > 1 && (
                <button className="btn btn-primary" style={{ marginTop: 8 }} onClick={() => playTrack(result.tracks[0].id, result.tracks.map(x => x.id))}><Play size={14} /> Play all music results</button>
              )}
            </div>
          )}

          {result.videos.length > 0 && (
            <div className="section">
              <div className="section-title" style={{ marginBottom: 8 }}><VideoIcon size={16} style={{ verticalAlign: 'middle' }} /> Videos ({result.videos.length})</div>
              <div className="grid">
                {result.videos.slice(0, videoLimit).map(v => (
                  <div key={v.id} className="card media-card" onClick={() => { playVideo(v.id); navigate('/video/' + v.id) }}>
                    <div className="media-thumb" style={{ aspectRatio: '16/9' }}>
                      {v.thumbnail ? <img src={v.thumbnail} alt="" /> : <VideoIcon size={30} />}
                      <div className="play-overlay"><Play size={26} color="white" /></div>
                    </div>
                    <div className="media-info">
                      <div className="media-title">{v.name}</div>
                      <div className="media-sub">{[v.format ? v.format.toUpperCase() : null, v.size ? formatBytes(v.size) : null, v.duration ? formatDuration(v.duration) : null].filter(Boolean).join(' · ') || 'Video'}</div>
                    </div>
                    <div className="row" style={{ padding: '0 8px 8px' }}>
                      <button className="btn-icon" onClick={e => { e.stopPropagation(); toggleFavVideo(v.id) }} style={{ color: v.favorite ? 'var(--danger)' : 'inherit' }} aria-label="Favourite">
                        <Heart size={14} fill={v.favorite ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              {result.videos.length > videoLimit && (
                <div className="show-more-row">
                  <button type="button" className="btn btn-ghost" onClick={() => setVideoLimit(n => n + 60)}>Show more videos ({result.videos.length - videoLimit} left)</button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
