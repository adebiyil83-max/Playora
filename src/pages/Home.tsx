import { useState } from 'react'
import { useStore, DASHBOARD_WIDGETS } from '../store'
import { useNavigate } from 'react-router-dom'
import { formatTime } from '../utils/format'
import { Play, Music2, Video as VideoIcon, Car, Search, Archive, Wifi, Moon, Sparkles, Settings2, ArrowUp, ArrowDown, EyeOff, RotateCcw, ListMusic, X, Plus, Film, Tv, Clapperboard, Heart, Folder } from 'lucide-react'
import { buildSeries, videoCategoryOf } from '../utils/videoOrg'
import { folderShortcuts } from '../utils/folders'
import Cover from '../components/Cover'

const WIDGET_LABELS: Record<string, string> = {
  quick: 'Quick actions',
  recent: 'Recently played',
  continue: 'Continue watching',
  added: 'Recently added music',
  favourites: 'Favourite tracks',
  playlists: 'Playlists',
  queues: 'Saved queues',
}

export default function Home() {
  const tracks = useStore(s => s.tracks)
  const videos = useStore(s => s.videos)
  const playlists = useStore(s => s.playlists)
  const savedQueues = useStore(s => s.savedQueues)
  const player = useStore(s => s.player)
  const settings = useStore(s => s.settings)
  const setSettings = useStore(s => s.setSettings)
  const playTrack = useStore(s => s.playTrack)
  const playVideo = useStore(s => s.playVideo)
  const setIsPlaying = useStore(s => s.setIsPlaying)
  const navigate = useNavigate()
  const [edit, setEdit] = useState(false)

  const currentTrack = tracks.find(t => t.id === player.currentTrackId) || null
  const recentTracks = [...tracks].sort((a, b) => (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0)).slice(0, 8)
  // Continue Watching: unfinished videos that were started, newest first.
  const recentVideos = videos
    .filter(v => !v.watched && (v.position || 0) > 2 && !!v.lastWatchedAt)
    .sort((a, b) => (b.lastWatchedAt || 0) - (a.lastWatchedAt || 0))
    .slice(0, 8)
  const favTracks = tracks.filter(t => t.favorite).slice(0, 8)
  const favVideoCount = videos.filter(v => v.favorite).length
  const favoriteCount = tracks.filter(t => t.favorite).length + favVideoCount
  const folders = folderShortcuts(tracks, videos)
  const videoCounts = { movie: 0, series: 0, short: 0 }
  for (const v of videos) videoCounts[videoCategoryOf(v)]++
  const seriesCount = buildSeries(videos).length
  const recentAdded = [...tracks].sort((a, b) => b.addedAt - a.addedAt).slice(0, 8)

  const order = settings.dashboardWidgets.filter(id => WIDGET_LABELS[id])
  const hidden = (Object.keys(WIDGET_LABELS) as string[]).filter(id => !order.includes(id))

  const move = (id: string, dir: -1 | 1) => {
    const arr = [...order]
    const i = arr.indexOf(id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= arr.length) return
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
    setSettings({ dashboardWidgets: arr })
  }
  const hide = (id: string) => setSettings({ dashboardWidgets: order.filter(x => x !== id) })
  const show = (id: string) => setSettings({ dashboardWidgets: [...order, id] })
  const resetLayout = () => setSettings({ dashboardWidgets: [...DASHBOARD_WIDGETS] })

  const Section = ({ title, children, empty }: any) => (
    <div className="section">
      <div className="section-header">
        <div className="section-title">{title}</div>
      </div>
      {empty ? <div className="empty"><h3>{empty}</h3></div> : children}
    </div>
  )

  const widget = (id: string) => {
    if (id === 'quick') return (
      <div key={id} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 12, marginBottom: 24 }}>
        <QuickCard icon={<Music2 />} label="Music" count={tracks.length + (tracks.length === 1 ? ' track' : ' tracks')} onClick={() => navigate('/music')} color="#16a34a" />
        <QuickCard icon={<VideoIcon />} label="Videos" count={videos.length + (videos.length === 1 ? ' video' : ' videos')} onClick={() => navigate('/videos')} color="#0d9488" />
        <QuickCard icon={<Heart />} label="Favourites" count={favoriteCount === 0 ? 'No favourites yet' : `${favoriteCount} ${favoriteCount === 1 ? 'favourite' : 'favourites'}`} onClick={() => navigate('/favourites')} color="#15803d" />
        <QuickCard icon={<Car />} label="Driving Mode" count="Large buttons + voice" onClick={() => navigate('/driving')} color="#0f766e" />
      </div>
    )
    if (id === 'recent') return (
      <Section key={id} title="Recently played" empty={recentTracks.length === 0 ? 'No recently played tracks' : null}>
        <div className="grid">
          {recentTracks.map(t => (
            <div key={t.id} className="card media-card" onClick={() => playTrack(t.id, recentTracks.map(x => x.id))}>
              <div className="media-thumb"><Cover src={t.cover} alt={t.name + ' artwork'} /><div className="play-overlay"><Play size={28} color="white" /></div></div>
              <div className="media-info"><div className="media-title">{t.name}</div><div className="media-sub">{t.artist}</div></div>
            </div>
          ))}
        </div>
      </Section>
    )
    if (id === 'continue') return (
      <Section key={id} title="Continue watching" empty={recentVideos.length === 0 ? 'No unfinished videos yet. Start a video and it will appear here.' : null}>
        <div className="grid">
          {recentVideos.map(v => {
            const pct = v.duration > 0 ? Math.min(100, ((v.position || 0) / v.duration) * 100) : 0
            return (
              <div key={v.id} className="card media-card" onClick={() => { playVideo(v.id); navigate('/video/' + v.id) }}>
                <div className="media-thumb vp-card-thumb" style={{ aspectRatio: '16/9' }}>
                  {v.thumbnail ? <img src={v.thumbnail} alt={v.name} loading="lazy" /> : <div className="thumb-fallback"><VideoIcon size={26} color="var(--accent)" /></div>}
                  <div className="play-overlay"><Play size={28} color="white" /></div>
                  {v.duration > 0 && <span style={{ position: 'absolute', right: 6, bottom: 8, background: 'rgba(0,0,0,.78)', color: '#fff', fontSize: 11, padding: '1px 6px', borderRadius: 6 }}>{formatTime(v.duration)}</span>}
                  <span className="vp-card-progress"><span style={{ width: pct + '%' }} /></span>
                </div>
                <div className="media-info">
                  <div className="media-title">{v.name}</div>
                  <div className="media-sub">Resume at {formatTime(v.position || 0)}{v.duration > 0 ? ` of ${formatTime(v.duration)}` : ''}</div>
                </div>
              </div>
            )
          })}
        </div>
      </Section>
    )
    if (id === 'added') return (
      <Section key={id} title="Recently added" empty={recentAdded.length === 0 ? 'No music yet — add some files' : null}>
        <div className="grid">
          {recentAdded.map(t => (
            <div key={t.id} className="card media-card" onClick={() => playTrack(t.id, recentAdded.map(x => x.id))}>
              <div className="media-thumb"><Cover src={t.cover} alt={t.name + ' artwork'} /><div className="play-overlay"><Play size={28} color="white" /></div></div>
              <div className="media-info"><div className="media-title">{t.name}</div><div className="media-sub">{t.artist}</div></div>
            </div>
          ))}
        </div>
      </Section>
    )
    if (id === 'favourites') return (
      <Section key={id} title="Favourite tracks" empty={favTracks.length === 0 ? 'No favourites yet' : null}>
        <div className="grid">
          {favTracks.map(t => (
            <div key={t.id} className="card media-card" onClick={() => playTrack(t.id, favTracks.map(x => x.id))}>
              <div className="media-thumb"><Cover src={t.cover} alt={t.name + ' artwork'} /><div className="play-overlay"><Play size={28} color="white" /></div></div>
              <div className="media-info"><div className="media-title">{t.name}</div><div className="media-sub">{t.artist}</div></div>
            </div>
          ))}
        </div>
      </Section>
    )
    if (id === 'playlists') return (
      <Section key={id} title="Playlists" empty={playlists.length === 0 ? 'Create a playlist to get started' : null}>
        <div className="grid">
          {playlists.map(p => (
            <div key={p.id} className="card media-card" onClick={() => navigate('/playlists')}>
              <div className="media-thumb" style={{ background: p.artwork ? undefined : 'linear-gradient(135deg,#16a34a,#0d9488)' }}>{p.artwork ? <img src={p.artwork} alt="" /> : <span style={{ fontSize: 40 }}>♫</span>}</div>
              <div className="media-info"><div className="media-title">{p.name}</div><div className="media-sub">{p.trackIds.length} tracks</div></div>
            </div>
          ))}
        </div>
      </Section>
    )
    if (id === 'queues') return (
      <Section key={id} title="Saved queues" empty={savedQueues.length === 0 ? 'Save a playback queue from the full player to see it here' : null}>
        <div className="grid">
          {savedQueues.map(q => (
            <div key={q.id} className="card media-card" onClick={() => { useStore.getState().loadQueue(q.id); navigate('/playlists') }}>
              <div className="media-thumb" style={{ background: 'linear-gradient(135deg,#0f766e,#16a34a)' }}><ListMusic size={36} /></div>
              <div className="media-info"><div className="media-title">{q.name}</div><div className="media-sub">{q.trackIds.length} tracks</div></div>
            </div>
          ))}
        </div>
      </Section>
    )
    return null
  }

  return (
    <div className="fade-in">
      <div className="row" style={{ marginBottom: 20, alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <h1 style={{ fontSize: 28, fontWeight: 800, marginBottom: 4 }}>Good day</h1>
          <p style={{ color: 'var(--fg-muted)' }}>Music. Videos. Your World.</p>
        </div>
        <button className="btn btn-ghost" onClick={() => setEdit(e => !e)}><Settings2 size={15} /> {edit ? 'Done' : 'Customise dashboard'}</button>
      </div>

      {currentTrack && !player.isPlaying && (
        <div className="card" style={{ marginBottom: 16, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', borderColor: 'var(--accent)' }}>
          <div className="thumb" style={{ width: 42, height: 42, borderRadius: 8, overflow: 'hidden', display: 'grid', placeItems: 'center', background: 'var(--bg-hover)' }}>
            <Cover src={currentTrack.cover} alt="" />
          </div>
          <div style={{ flex: 1, minWidth: 140 }}>
            <div style={{ fontWeight: 600, fontSize: 14 }}>Continue where you stopped</div>
            <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{currentTrack.name} — {currentTrack.artist}{player.position > 3 ? ' · resumes at ' + Math.floor(player.position) + 's' : ''}</div>
          </div>
          <button className="btn btn-primary" onClick={() => setIsPlaying(true)}><Play size={15} /> Resume</button>
        </div>
      )}

      <div className="home-cats" aria-label="Video categories">
        <button className="home-cat" onClick={() => navigate('/videos?view=movies')}>
          <span className="hc-icon"><Film size={18} /></span>
          <span style={{ minWidth: 0, textAlign: 'left' }}><span className="hc-label" style={{ display: 'block' }}>Movies</span><span className="hc-count">{videoCounts.movie} {videoCounts.movie === 1 ? 'movie' : 'movies'}</span></span>
        </button>
        <button className="home-cat" onClick={() => navigate('/videos?view=series')}>
          <span className="hc-icon"><Tv size={18} /></span>
          <span style={{ minWidth: 0, textAlign: 'left' }}><span className="hc-label" style={{ display: 'block' }}>Series</span><span className="hc-count">{seriesCount} {seriesCount === 1 ? 'show' : 'shows'} · {videoCounts.series} ep</span></span>
        </button>
        <button className="home-cat" onClick={() => navigate('/videos?view=shorts')}>
          <span className="hc-icon"><Clapperboard size={18} /></span>
          <span style={{ minWidth: 0, textAlign: 'left' }}><span className="hc-label" style={{ display: 'block' }}>Short Videos</span><span className="hc-count">{videoCounts.short} {videoCounts.short === 1 ? 'clip' : 'clips'}</span></span>
        </button>
      </div>

      {folders.length > 0 && (
        <div className="home-folders" aria-label="Folder shortcuts">
          <div className="home-folders-title"><Folder size={13} /> Folders</div>
          <div className="folder-chip-row">
            {folders.map(f => (
              <button key={f.key} className="folder-chip" onClick={() => navigate('/folders/' + f.key)}>
                <Folder size={15} /> {f.label} <span className="fc-count">{f.count}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 20 }}>
        <button className="btn btn-ghost" style={{ padding: '7px 12px' }} onClick={() => navigate('/search')}><Search size={14} /> Advanced Search</button>
        <button className="btn btn-ghost" style={{ padding: '7px 12px' }} onClick={() => navigate('/backup')}><Archive size={14} /> Backup</button>
        <button className="btn btn-ghost" style={{ padding: '7px 12px' }} onClick={() => navigate('/network')}><Wifi size={14} /> Network</button>
        <button className="btn btn-ghost" style={{ padding: '7px 12px' }} onClick={() => navigate('/sleep')}><Moon size={14} /> Sleep</button>
        <button className="btn btn-ghost" style={{ padding: '7px 12px' }} onClick={() => navigate('/memories')}><Sparkles size={14} /> Memories</button>
      </div>

      {edit && (
        <div className="card" style={{ marginBottom: 16, borderColor: 'var(--accent)' }}>
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            <strong style={{ fontSize: 13 }}>Dashboard layout</strong>
            <button className="btn btn-ghost" style={{ padding: '5px 10px', fontSize: 12 }} onClick={resetLayout}><RotateCcw size={13} /> Restore default layout</button>
          </div>
          <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>Use the arrows to change the order, or hide a section. Hidden sections can be added back below.</div>
          <div style={{ display: 'grid', gap: 6 }}>
            {order.map((id, i) => (
              <div key={id} className="row" style={{ gap: 8, padding: '6px 8px', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)' }}>
                <span style={{ flex: 1, fontSize: 13 }}>{WIDGET_LABELS[id]}</span>
                <button className="btn-icon" disabled={i === 0} onClick={() => move(id, -1)} aria-label={'Move ' + WIDGET_LABELS[id] + ' up'}><ArrowUp size={14} /></button>
                <button className="btn-icon" disabled={i === order.length - 1} onClick={() => move(id, 1)} aria-label={'Move ' + WIDGET_LABELS[id] + ' down'}><ArrowDown size={14} /></button>
                <button className="btn-icon" onClick={() => hide(id)} aria-label={'Hide ' + WIDGET_LABELS[id]}><EyeOff size={14} /></button>
              </div>
            ))}
          </div>
          {hidden.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 6 }}>Hidden sections:</div>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {hidden.map(id => (
                  <button key={id} className="chip" onClick={() => show(id)}><Plus size={12} style={{ verticalAlign: 'middle' }} /> {WIDGET_LABELS[id]}</button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {order.length === 0 && !edit && (
        <div className="empty">
          <h3>Your dashboard is empty</h3>
          <p>Press "Customise dashboard" and add the sections you want.</p>
          <button className="btn btn-primary" style={{ marginTop: 8 }} onClick={() => setEdit(true)}><Settings2 size={15} /> Customise dashboard</button>
        </div>
      )}
      {order.map(id => widget(id))}

      {order.length > 0 && order[order.length - 1] === 'queues' && savedQueues.length > 0 && (
        <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: -12, marginBottom: 12 }}><X size={11} style={{ verticalAlign: 'middle' }} /> Tap a saved queue to load and play it.</div>
      )}
    </div>
  )
}

function QuickCard({ icon, label, count, onClick, color }: any) {
  return (
    <div className="card" onClick={onClick} style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 12 }}>
      <div style={{ width: 44, height: 44, borderRadius: 12, background: color, color: 'white', display: 'grid', placeItems: 'center' }}>{icon}</div>
      <div><div style={{ fontWeight: 700 }}>{label}</div><div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{count}</div></div>
    </div>
  )
}
