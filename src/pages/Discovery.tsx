import { useState } from 'react'
import { useStore } from '../store'
import { Heart, Eye, FolderPlus } from 'lucide-react'

export default function Discovery() {
  const videos = useStore(s => s.videos)
  const tracks = useStore(s => s.tracks)
  const collections = useStore(s => s.collections)
  const createCollection = useStore(s => s.createCollection)
  const addToCollection = useStore(s => s.addToCollection)
  const watchlist = useStore(s => s.watchlist)
  const addToWatchlist = useStore(s => s.addToWatchlist)
  const removeFromWatchlist = useStore(s => s.removeFromWatchlist)
  const [newCol, setNewCol] = useState('')
  const [selectedCol, setSelectedCol] = useState<string | null>(null)

  // group videos by folder
  const folders = Array.from(new Set(videos.map(v => v.folder || 'All')))
  // simple series detection: name like "Show S01E02"
  const seriesMap: Record<string, any[]> = {}
  videos.forEach(v => {
    const m = v.name.match(/^(.+?)\s*S(\d+)E(\d+)/i)
    if (m) {
      const key = m[1].trim()
      if (!seriesMap[key]) seriesMap[key] = []
      seriesMap[key].push(v)
    }
  })

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 16 }}>Media Discovery</h2>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Collections</h3>
        <div className="row" style={{ gap: 8, marginBottom: 10 }}>
          <input className="input" placeholder="New collection name" value={newCol} onChange={e => setNewCol(e.target.value)} />
          <button className="btn btn-primary" onClick={() => { if (newCol.trim()) { createCollection(newCol.trim()); setNewCol('') } }}><FolderPlus size={16} /> Create</button>
        </div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {collections.map(c => (
            <button key={c.id} className={'chip' + (selectedCol === c.id ? ' active' : '')} onClick={() => setSelectedCol(c.id)}>
              {c.name} ({c.trackIds.length + c.videoIds.length})
            </button>
          ))}
        </div>
        {selectedCol && (
          <div style={{ marginTop: 10 }}>
            <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 6 }}>Add videos/tracks to selected collection:</div>
            <div style={{ maxHeight: 200, overflowY: 'auto' }}>
              {videos.map(v => (
                <div key={v.id} className="list-row" onClick={() => addToCollection(selectedCol, undefined, v.id)}>
                  <div style={{ flex: 1, fontSize: 13 }}>{v.name}</div>
                  {collections.find(c=>c.id===selectedCol)?.videoIds.includes(v.id) && <span style={{ color: 'var(--success)' }}>✓</span>}
                </div>
              ))}
              {tracks.map(t => (
                <div key={t.id} className="list-row" onClick={() => addToCollection(selectedCol, t.id)}>
                  <div style={{ flex: 1, fontSize: 13 }}>{t.name}</div>
                  {collections.find(c=>c.id===selectedCol)?.trackIds.includes(t.id) && <span style={{ color: 'var(--success)' }}>✓</span>}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Series & seasons (auto-detected)</h3>
        {Object.keys(seriesMap).length === 0 ? (
          <div className="empty"><h3>No series detected</h3><p>Name files like "Show Name S01E02" to auto-group.</p></div>
        ) : (
          Object.entries(seriesMap).map(([name, eps]) => (
            <div key={name} style={{ marginBottom: 12 }}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>{name}</div>
              <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{eps.length} episodes</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                {eps.sort((a,b) => a.name.localeCompare(b.name)).map(e => (
                  <span key={e.id} className="chip">{e.name}</span>
                ))}
              </div>
            </div>
          ))
        )}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Folders</h3>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {folders.map(f => <span key={f} className="chip">{f} ({videos.filter(v=>(v.folder||'All')===f).length})</span>)}
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 8 }}>Watchlist</h3>
        {watchlist.length === 0 ? <div className="empty"><h3>Empty watchlist</h3></div> : (
          <div>
            {watchlist.map(w => {
              const v = videos.find(x => x.id === w.videoId)
              if (!v) return null
              return (
                <div key={w.id} className="list-row">
                  <div style={{ flex: 1, fontSize: 13 }}>{v.name}</div>
                  <button className="btn-icon" onClick={() => removeFromWatchlist(v.id)}><Eye size={14} /></button>
                </div>
              )
            })}
          </div>
        )}
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 8 }}>Add to watchlist from the Videos page (heart → watchlist). Tip: use the watchlist button below to add all favourites.</div>
        <button className="btn btn-ghost" style={{ marginTop: 8 }} onClick={() => videos.filter(v=>v.favorite).forEach(v=>addToWatchlist(v.id))}>
          <Heart size={14} /> Add favourites to watchlist
        </button>
      </div>
    </div>
  )
}