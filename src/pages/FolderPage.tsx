import { useNavigate, useParams } from 'react-router-dom'
import { useStore } from '../store'
import { ArrowLeft, Film, Folder, Image as ImageIcon, Music2, Play, Video as VideoIcon } from 'lucide-react'
import Cover from '../components/Cover'
import { formatTime, formatDuration } from '../utils/format'
import { FOLDER_LABELS, folderMedia, isFolderKey } from '../utils/folders'

export default function FolderPage() {
  const { key } = useParams()
  const navigate = useNavigate()
  const tracksAll = useStore(s => s.tracks)
  const videosAll = useStore(s => s.videos)
  const photosAll = useStore(s => s.photos)
  const playTrack = useStore(s => s.playTrack)
  const playVideo = useStore(s => s.playVideo)

  const valid = isFolderKey(key)
  const label = valid ? FOLDER_LABELS[key] : 'Folder'
  const media = valid ? folderMedia(key, tracksAll, videosAll, photosAll) : { tracks: [], videos: [], photos: [] }
  const total = media.tracks.length + media.videos.length + media.photos.length

  return (
    <div className="fade-in">
      <div className="fav-head">
        <button type="button" className="btn btn-ghost" onClick={() => navigate('/')} style={{ padding: '7px 11px' }} aria-label="Back to Home">
          <ArrowLeft size={15} /> Home
        </button>
        <h2 className="section-title" style={{ marginRight: 'auto' }}><Folder size={19} style={{ verticalAlign: 'middle', color: 'var(--accent)' }} /> {label}</h2>
        <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{total} {total === 1 ? 'file' : 'files'}</span>
      </div>

      <div style={{ fontSize: 11.5, color: 'var(--fg-muted)', marginBottom: 14 }}>
        Media in this folder that PLAYORA can access: your device media library and folders you added. Tap a file to play it.
      </div>

      {!valid ? (
        <div className="empty">
          <h3>Folder not found</h3>
          <p>Go back to Home and choose a folder shortcut.</p>
        </div>
      ) : total === 0 ? (
        <div className="empty">
          <Folder size={34} style={{ color: 'var(--accent)', marginBottom: 8 }} />
          <h3>No media in {label}</h3>
          <p>PLAYORA found no music, videos or photos it can access in this folder. Check that storage permission is allowed, or refresh the media library in Settings.</p>
        </div>
      ) : (
        <>
          {media.photos.length > 0 && (
            <div className="section">
              <div className="section-header">
                <div className="section-title" style={{ fontSize: 16 }}><ImageIcon size={16} style={{ verticalAlign: 'middle' }} /> Photos</div>
                <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{media.photos.length}</span>
              </div>
              <div className="photo-grid">
                {media.photos.map(p => (
                  <button key={p.id} type="button" className="photo-card" onClick={() => navigate('/photos')} aria-label={'Open photo ' + p.name}>
                    <div className="photo-thumb"><img src={p.url} alt={p.name} loading="lazy" decoding="async" draggable={false} /></div>
                  </button>
                ))}
              </div>
            </div>
          )}
          {media.videos.length > 0 && (
            <div className="section">
              <div className="section-header">
                <div className="section-title" style={{ fontSize: 16 }}><VideoIcon size={16} style={{ verticalAlign: 'middle' }} /> Videos</div>
                <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{media.videos.length}</span>
              </div>
              <div className="grid">
                {media.videos.map(v => (
                  <div key={v.id} className="card media-card" onClick={() => { playVideo(v.id); navigate('/video/' + v.id) }}>
                    <div className="media-thumb vp-card-thumb" style={{ aspectRatio: '16/9' }}>
                      {v.thumbnail ? <img src={v.thumbnail} alt={v.name} loading="lazy" /> : <div className="thumb-fallback"><Film size={26} color="var(--accent)" /></div>}
                      <div className="play-overlay"><Play size={28} color="white" /></div>
                      {v.duration > 0 && <span style={{ position: 'absolute', right: 6, bottom: 8, background: 'rgba(0,0,0,.78)', color: '#fff', fontSize: 11, padding: '1px 6px', borderRadius: 6 }}>{formatDuration(v.duration)}</span>}
                    </div>
                    <div className="media-info">
                      <div className="media-title">{v.name}</div>
                      <div className="media-sub">{v.fileName || v.folder || 'Video'}{v.duration > 0 ? ' · ' + formatDuration(v.duration) : ''}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {media.tracks.length > 0 && (
            <div className="section">
              <div className="section-header">
                <div className="section-title" style={{ fontSize: 16 }}><Music2 size={16} style={{ verticalAlign: 'middle' }} /> Music</div>
                <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{media.tracks.length}</span>
              </div>
              <div>
                {media.tracks.map(t => (
                  <div key={t.id} className="list-row" onClick={() => playTrack(t.id, media.tracks.map(x => x.id))} style={{ cursor: 'pointer' }}>
                    <div className="thumb"><Cover src={t.cover} alt={t.name + ' artwork'} /></div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.name}</div>
                      <div style={{ fontSize: 12, color: 'var(--fg-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.artist}{t.fileName ? ' · ' + t.fileName : ''}</div>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{formatTime(t.duration)}</div>
                    <button
                      type="button"
                      className="btn-icon"
                      onClick={e => { e.stopPropagation(); playTrack(t.id, media.tracks.map(x => x.id)) }}
                      aria-label={'Play ' + t.name}
                      title="Play"
                    >
                      <Play size={16} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
