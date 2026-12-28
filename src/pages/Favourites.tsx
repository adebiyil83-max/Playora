import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store'
import { Heart, Play, Video as VideoIcon, Music2 } from 'lucide-react'
import Cover from '../components/Cover'
import { formatTime, formatDuration } from '../utils/format'

type Tab = 'all' | 'music' | 'videos'

export default function Favourites() {
  const navigate = useNavigate()
  const tracks = useStore(s => s.tracks)
  const videos = useStore(s => s.videos)
  const playTrack = useStore(s => s.playTrack)
  const playVideo = useStore(s => s.playVideo)
  const toggleFavoriteTrack = useStore(s => s.toggleFavoriteTrack)
  const toggleFavoriteVideo = useStore(s => s.toggleFavoriteVideo)
  const [tab, setTab] = useState<Tab>('all')
  const [visibleLimit, setVisibleLimit] = useState(120)

  const favTracks = tracks.filter(t => t.favorite)
  const favVideos = videos.filter(v => v.favorite)
  const shownTracks = favTracks.slice(0, visibleLimit)
  const shownVideos = favVideos.slice(0, visibleLimit)
  const total = favTracks.length + favVideos.length
  const showMusic = tab !== 'videos'
  const showVideos = tab !== 'music'
  const hasMore = (showVideos && favVideos.length > visibleLimit) || (showMusic && favTracks.length > visibleLimit)

  return (
    <div className="fade-in">
      <div className="fav-head">
        <h2 className="section-title" style={{ marginRight: 'auto' }}><Heart size={20} style={{ verticalAlign: 'middle', color: 'var(--accent)' }} /> Favourites</h2>
        <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{total} {total === 1 ? 'item' : 'items'}</span>
      </div>

      <div className="fav-tabs" role="tablist" aria-label="Favourite types">
        {([['all', `All (${total})`], ['music', `Music (${favTracks.length})`], ['videos', `Videos (${favVideos.length})`]] as [Tab, string][]).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={'chip' + (tab === id ? ' active' : '')} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      {total === 0 && (
        <div className="empty">
          <Heart size={34} style={{ color: 'var(--accent)', marginBottom: 8 }} />
          <h3>No favourites yet</h3>
          <p>Tap the heart on a song or video to add it here. Your favourites stay saved after you close the app.</p>
          <div className="row" style={{ gap: 8, justifyContent: 'center', marginTop: 12 }}>
            <button className="btn btn-primary" onClick={() => navigate('/music')}><Music2 size={15} /> Open Music</button>
            <button className="btn btn-ghost" onClick={() => navigate('/videos')}><VideoIcon size={15} /> Open Videos</button>
          </div>
        </div>
      )}

      {showVideos && favVideos.length > 0 && (
        <div className="section">
          <div className="section-header"><div className="section-title">Videos</div></div>
          <div className="grid">
            {shownVideos.map(v => (
              <div key={v.id} className="card media-card" onClick={() => { playVideo(v.id); navigate('/video/' + v.id) }}>
                <div className="media-thumb vp-card-thumb" style={{ aspectRatio: '16/9' }}>
                  {v.thumbnail ? <img src={v.thumbnail} alt={v.name} loading="lazy" /> : <div className="thumb-fallback"><VideoIcon size={26} color="var(--accent)" /></div>}
                  <div className="play-overlay"><Play size={28} color="white" /></div>
                  {v.duration > 0 && <span style={{ position: 'absolute', right: 6, bottom: 8, background: 'rgba(0,0,0,.78)', color: '#fff', fontSize: 11, padding: '1px 6px', borderRadius: 6 }}>{formatDuration(v.duration)}</span>}
                </div>
                <div className="media-info row" style={{ alignItems: 'flex-start' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="media-title">{v.name}</div>
                    <div className="media-sub">{v.folder || 'Video'}{v.duration > 0 ? ' · ' + formatDuration(v.duration) : ''}</div>
                  </div>
                  <button
                    type="button"
                    className="btn-icon"
                    onClick={e => { e.stopPropagation(); toggleFavoriteVideo(v.id) }}
                    style={{ color: 'var(--danger)', flexShrink: 0 }}
                    aria-label={'Remove ' + v.name + ' from favourites'}
                    title="Remove from favourites"
                  >
                    <Heart size={16} fill="currentColor" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {showMusic && favTracks.length > 0 && (
        <div className="section">
          <div className="section-header"><div className="section-title">Music</div></div>
          <div>
            {shownTracks.map(t => (
              <div key={t.id} className="list-row" onClick={() => playTrack(t.id, favTracks.map(x => x.id))} style={{ cursor: 'pointer' }}>
                <div className="thumb"><Cover src={t.cover} alt={t.name + ' artwork'} /></div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--fg-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.artist}{t.album ? ' • ' + t.album : ''}</div>
                </div>
                <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{formatTime(t.duration)}</div>
                <button
                  type="button"
                  className="btn-icon"
                  onClick={e => { e.stopPropagation(); toggleFavoriteTrack(t.id) }}
                  style={{ color: 'var(--danger)' }}
                  aria-label={'Remove ' + t.name + ' from favourites'}
                  title="Remove from favourites"
                >
                  <Heart size={16} fill="currentColor" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {hasMore && (
        <div className="show-more-row">
          <button type="button" className="btn btn-ghost" onClick={() => setVisibleLimit(n => n + 120)}>Show more favourites</button>
        </div>
      )}

      {total > 0 && tab === 'all' && (
        <div style={{ fontSize: 11.5, color: 'var(--fg-muted)', marginTop: 4 }}>
          Add or remove favourites with the heart button in Music, Videos and the video player.
        </div>
      )}
    </div>
  )
}
