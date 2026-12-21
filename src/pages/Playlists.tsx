import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store'
import { Plus, Trash2, Music2, Play, X, ImagePlus, ListMusic, ArrowUpDown, Video as VideoIcon } from 'lucide-react'
import type { Playlist } from '../types'

async function readArtwork(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file (JPG, PNG, WebP).')
  const dataUrl = await new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(String(r.result))
    r.onerror = () => rej(new Error('Could not read that image.'))
    r.readAsDataURL(file)
  })
  // shrink to a small square so the library stays light
  return new Promise<string>((res, rej) => {
    const img = new Image()
    img.onload = () => {
      try {
        const size = 256
        const c = document.createElement('canvas')
        c.width = size; c.height = size
        const g = c.getContext('2d')
        if (!g) { res(dataUrl); return }
        const s = Math.min(img.width, img.height)
        g.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size)
        res(c.toDataURL('image/jpeg', 0.78))
      } catch { res(dataUrl) }
    }
    img.onerror = () => rej(new Error('Could not read that image.'))
    img.src = dataUrl
  })
}

export default function Playlists() {
  const playlists = useStore(s => s.playlists)
  const tracks = useStore(s => s.tracks)
  const videos = useStore(s => s.videos)
  const playVideo = useStore(s => s.playVideo)
  const removeVideoFromPlaylist = useStore(s => s.removeVideoFromPlaylist)
  const navigate = useNavigate()
  const savedQueues = useStore(s => s.savedQueues)
  const createPlaylist = useStore(s => s.createPlaylist)
  const deletePlaylist = useStore(s => s.deletePlaylist)
  const renamePlaylist = useStore(s => s.renamePlaylist)
  const setPlaylistArtwork = useStore(s => s.setPlaylistArtwork)
  const addToPlaylist = useStore(s => s.addToPlaylist)
  const removeFromPlaylist = useStore(s => s.removeFromPlaylist)
  const playTrack = useStore(s => s.playTrack)
  const loadQueue = useStore(s => s.loadQueue)
  const deleteQueue = useStore(s => s.deleteQueue)
  const [newName, setNewName] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [addingTrack, setAddingTrack] = useState(false)
  const [msg, setMsg] = useState('')
  const artRef = useRef<HTMLInputElement>(null)

  const sel = playlists.find(p => p.id === selected)
  const selVideos = sel ? (sel.videoIds || []).map(vid => videos.find(v => v.id === vid)).filter(Boolean) as NonNullable<ReturnType<typeof videos.find>>[] : []

  const setArt = async (p: Playlist, file: File | undefined) => {
    if (!file) return
    try {
      const url = await readArtwork(file)
      setPlaylistArtwork(p.id, url)
      setMsg('Playlist artwork updated.')
    } catch (e: any) { setMsg(e?.message || 'Could not set the artwork.') }
  }

  return (
    <div className="fade-in">
      <div className="section-header">
        <h2 className="section-title">Playlists</h2>
      </div>

      <div className="row" style={{ marginBottom: 16, gap: 8 }}>
        <input className="input" placeholder="New playlist name" value={newName} onChange={e => setNewName(e.target.value)} />
        <button className="btn btn-primary" onClick={() => { if (newName.trim()) { createPlaylist(newName.trim()); setNewName('') } }}>
          <Plus size={16} /> Create
        </button>
      </div>

      {msg && <div className="card" style={{ marginBottom: 10, padding: 10, fontSize: 12, color: 'var(--accent)' }}>{msg}</div>}

      {playlists.length === 0 ? (
        <div className="empty"><h3>No playlists yet</h3><p>Create one above.</p></div>
      ) : (
        <div className="grid" style={{ marginBottom: 20 }}>
          {playlists.map(p => (
            <div key={p.id} className="card media-card" onClick={() => setSelected(p.id)}>
              <div className="media-thumb" style={{ background: p.artwork ? undefined : 'linear-gradient(135deg,#16a34a,#0d9488)' }}>
                {p.artwork ? <img src={p.artwork} alt="" /> : <span style={{ fontSize: 40 }}>♫</span>}
              </div>
              <div className="media-info"><div className="media-title">{p.name}</div><div className="media-sub">{p.trackIds.length} songs{(p.videoIds || []).length > 0 ? ` · ${(p.videoIds || []).length} videos` : ''}</div></div>
            </div>
          ))}
        </div>
      )}

      {sel && (
        <div className="card" style={{ marginTop: 12, marginBottom: 20 }}>
          <div className="row" style={{ gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
            <div style={{ width: 72, height: 72, borderRadius: 'var(--radius-sm)', overflow: 'hidden', background: 'linear-gradient(135deg,#16a34a,#0d9488)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
              {sel.artwork ? <img src={sel.artwork} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ fontSize: 28 }}>♫</span>}
            </div>
            <input className="input" style={{ width: 'auto', flex: 1, minWidth: 140 }} value={sel.name} onChange={e => renamePlaylist(sel.id, e.target.value)} aria-label="Playlist name" />
            <button className="btn-icon" onClick={() => { deletePlaylist(sel.id); setSelected(null) }} aria-label="Delete playlist"><Trash2 size={16} /></button>
            <button className="btn-icon" onClick={() => setSelected(null)} aria-label="Close playlist"><X size={16} /></button>
          </div>
          <div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
            <button className="btn btn-ghost" onClick={() => artRef.current?.click()}><ImagePlus size={14} /> Set artwork</button>
            <input ref={artRef} type="file" accept="image/*" style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }} onChange={e => { void setArt(sel, e.target.files?.[0]); e.target.value = '' }} />
            {sel.artwork && <button className="btn btn-ghost" onClick={() => setPlaylistArtwork(sel.id, null)}>Remove artwork</button>}
          </div>

          <div className="row" style={{ marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
            <button className="btn btn-ghost" onClick={() => setAddingTrack(a => !a)}>
              <Plus size={14} /> {addingTrack ? 'Done' : 'Add tracks'}
            </button>
            {sel.trackIds.length > 0 && (
              <>
                <button className="btn btn-primary" onClick={() => playTrack(sel.trackIds[0], sel.trackIds)}>
                  <Play size={14} /> Play all
                </button>
                <button className="btn btn-ghost" onClick={() => { const sh = [...sel.trackIds].sort(() => Math.random() - 0.5); playTrack(sh[0], sh) }}>
                  Shuffle
                </button>
              </>
            )}
          </div>

          {addingTrack && (
            <div style={{ maxHeight: 260, overflowY: 'auto', marginBottom: 12, border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)' }}>
              {tracks.map(t => (
                <div key={t.id} className="list-row" onClick={() => addToPlaylist(sel.id, t.id)}>
                  <div className="thumb"><Music2 size={16} color="var(--fg-muted)" /></div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{t.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{t.artist}</div>
                  </div>
                  {sel.trackIds.includes(t.id) && <span style={{ color: 'var(--success)', fontSize: 12 }}>✓</span>}
                </div>
              ))}
            </div>
          )}

          {sel.trackIds.length === 0 ? (
            <div className="empty"><h3>Empty playlist</h3><p>Add tracks above.</p></div>
          ) : (
            <div>
              {sel.trackIds.map((tid) => {
                const t = tracks.find(x => x.id === tid)
                if (!t) return null
                return (
                  <div key={tid} className="list-row" onClick={() => playTrack(tid, sel.trackIds)}>
                    <div className="thumb"><Music2 size={16} color="var(--fg-muted)" /></div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{t.name}</div>
                      <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{t.artist}</div>
                    </div>
                    <button className="btn-icon" onClick={e => { e.stopPropagation(); removeFromPlaylist(sel.id, tid) }} aria-label={'Remove ' + t.name}><X size={14} /></button>
                  </div>
                )
              })}
            </div>
          )}
          {selVideos.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--fg-muted)', marginBottom: 6 }}><VideoIcon size={12} style={{ verticalAlign: 'middle' }} /> Videos in this playlist</div>
              {selVideos.map(v => (
                <div key={v.id} className="list-row" onClick={() => { playVideo(v.id); navigate('/video/' + v.id) }} style={{ cursor: 'pointer' }}>
                  <div className="thumb"><VideoIcon size={16} color="var(--fg-muted)" /></div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{v.folder || 'Video'}</div>
                  </div>
                  <Play size={14} />
                  <button className="btn-icon" onClick={e => { e.stopPropagation(); removeVideoFromPlaylist(sel.id, v.id) }} aria-label={'Remove ' + v.name}><X size={14} /></button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {savedQueues.length > 0 && (
        <div className="card">
          <h3 style={{ marginBottom: 8 }}><ListMusic size={16} style={{ verticalAlign: 'middle' }} /> Saved playback queues</h3>
          <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>Queues you saved from the full player. Load one to restore its order and start position.</div>
          <div style={{ display: 'grid', gap: 6 }}>
            {savedQueues.map(q => (
              <div key={q.id} className="row" style={{ gap: 8, padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 120 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{q.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{q.trackIds.length} tracks · {new Date(q.createdAt).toLocaleDateString()}</div>
                </div>
                <button className="btn btn-ghost" onClick={() => loadQueue(q.id)}><Play size={13} /> Load and play</button>
                <button className="btn-icon" onClick={() => deleteQueue(q.id)} aria-label={'Delete queue ' + q.name}><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 8 }}><ArrowUpDown size={11} style={{ verticalAlign: 'middle' }} /> To reorder a queue, open the full player and use the Queue tab (drag or arrows).</div>
        </div>
      )}
    </div>
  )
}
