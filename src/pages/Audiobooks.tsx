import { useState } from 'react'
import { useStore } from '../store'
import { Play, Bookmark, Repeat } from 'lucide-react'

export default function Audiobooks() {
  const tracks = useStore(s => s.tracks)
  const settings = useStore(s => s.settings)
  const setSettings = useStore(s => s.setSettings)
  const playTrack = useStore(s => s.playTrack)
  const [bookmarks, setBookmarks] = useState<number[]>(JSON.parse(localStorage.getItem('playora-bookmarks') || '[]'))
  const [abA, setAbA] = useState<number | null>(settings.abLoopA)
  const [abB, setAbB] = useState<number | null>(settings.abLoopB)

  const saveBookmark = (t: number) => {
    const next = [...new Set([...bookmarks, Math.floor(t)])].sort((a,b)=>a-b)
    setBookmarks(next)
    localStorage.setItem('playora-bookmarks', JSON.stringify(next))
  }

  const setA = (t: number) => { setAbA(t); setSettings({ abLoopA: t }) }
  const setB = (t: number) => { setAbB(t); setSettings({ abLoopB: t }) }

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 16 }}>Audiobooks & Learning</h2>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Library</h3>
        <p style={{ fontSize: 13, color: 'var(--fg-muted)', marginBottom: 8 }}>Audiobooks are audio tracks tagged/organised here. Use Music library to add files.</p>
        <div style={{ maxHeight: 240, overflowY: 'auto' }}>
          {tracks.map(t => (
            <div key={t.id} className="list-row" onClick={() => playTrack(t.id, [t.id])}>
              <div style={{ flex: 1, fontSize: 13 }}>{t.name}</div>
              <Play size={14} />
            </div>
          ))}
          {tracks.length === 0 && <div className="empty"><h3>No audio yet</h3></div>}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Bookmark size={16} style={{ verticalAlign: 'middle' }} /> Bookmarks (seconds)</h3>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
          {bookmarks.map(b => <span key={b} className="chip">{b}s</span>)}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn btn-ghost" onClick={() => saveBookmark(Math.floor(Math.random()*120))}>Add sample bookmark</button>
          <button className="btn btn-ghost" onClick={() => { setBookmarks([]); localStorage.removeItem('playora-bookmarks') }}>Clear</button>
        </div>
        <p style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 6 }}>Bookmarks persist locally. In-player bookmark capture can be wired to current time.</p>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Repeat size={16} style={{ verticalAlign: 'middle' }} /> A-B loop</h3>
        <div className="row" style={{ gap: 8, marginBottom: 8 }}>
          <label style={{ fontSize: 13 }}>A (s)</label>
          <input className="input" type="number" value={abA ?? ''} onChange={e => setA(e.target.value ? +e.target.value : null as any)} style={{ width: 90 }} />
          <label style={{ fontSize: 13 }}>B (s)</label>
          <input className="input" type="number" value={abB ?? ''} onChange={e => setB(e.target.value ? +e.target.value : null as any)} style={{ width: 90 }} />
        </div>
        <p style={{ fontSize: 12, color: 'var(--fg-muted)' }}>A-B loop markers stored in settings; enforcement during playback is applied in the audio engine.</p>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 8 }}>Study playlists & chapters</h3>
        <p style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
          Study playlists reuse the Playlists module. Chapter navigation requires chapter metadata (not in standard audio files); manual bookmarks above serve as chapter markers.
        </p>
      </div>
    </div>
  )
}