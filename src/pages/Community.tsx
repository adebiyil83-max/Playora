import { useState } from 'react'
import { useStore } from '../store'
import { Users, Share2, Heart, Shield } from 'lucide-react'

export default function Community() {
  const playlists = useStore(s => s.playlists)
  const tracks = useStore(s => s.tracks)

  const [profile, setProfile] = useState(localStorage.getItem('playora-profile') || '')
  const [privacy, setPrivacy] = useState(localStorage.getItem('playora-privacy') || 'private')
  const [reactions, setReactions] = useState<Record<string, number>>(JSON.parse(localStorage.getItem('playora-reactions') || '{}'))

  const saveProfile = () => localStorage.setItem('playora-profile', profile)
  const savePrivacy = (v: string) => { setPrivacy(v); localStorage.setItem('playora-privacy', v) }

  const exportPlaylist = (id: string) => {
    const p = playlists.find(x => x.id === id)
    if (!p) return
    const data = { name: p.name, trackIds: p.trackIds, tracks: p.trackIds.map(tid => tracks.find(t => t.id === tid)).filter(Boolean) }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const u = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = u; a.download = p.name + '.json'; a.click()
  }

  const importPlaylist = (f: File) => {
    const r = new FileReader()
    r.onload = () => {
      try {
        const data: any = JSON.parse(String(r.result))
        const st: any = useStore.getState()
        const id = st.createPlaylist(data.name || 'Imported')
        (data.trackIds || []).forEach((tid: string) => st.addToPlaylist(id, tid))
        alert('Imported playlist: ' + (data.name || 'Imported'))
      } catch { alert('Import failed') }
    }
    r.readAsText(f)
  }

  const react = (id: string) => {
    const next = { ...reactions, [id]: (reactions[id] || 0) + 1 }
    setReactions(next)
    localStorage.setItem('playora-reactions', JSON.stringify(next))
  }

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 16 }}>PLAYORA Community</h2>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Users size={16} style={{ verticalAlign: 'middle' }} /> Profile (local)</h3>
        <input className="input" placeholder="Display name" value={profile} onChange={e => setProfile(e.target.value)} style={{ marginBottom: 8 }} />
        <button className="btn btn-primary" onClick={saveProfile}>Save</button>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Shield size={16} style={{ verticalAlign: 'middle' }} /> Privacy</h3>
        <div className="row" style={{ gap: 6 }}>
          {['private','friends','public'].map(p => (
            <button key={p} className={'chip' + (privacy === p ? ' active' : '')} onClick={() => savePrivacy(p)} style={{ textTransform: 'capitalize' }}>{p}</button>
          ))}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Share2 size={16} style={{ verticalAlign: 'middle' }} /> Share playlists</h3>
        <div style={{ maxHeight: 200, overflowY: 'auto' }}>
          {playlists.map(p => (
            <div key={p.id} className="list-row">
              <div style={{ flex: 1, fontSize: 13 }}>{p.name}</div>
              <button className="btn-icon" onClick={() => exportPlaylist(p.id)} title="Export"><Share2 size={14} /></button>
              <button className="btn-icon" onClick={() => react(p.id)} title="React"><Heart size={14} /> {reactions[p.id] || 0}</button>
            </div>
          ))}
        </div>
        <label className="btn btn-ghost" style={{ cursor: 'pointer', marginTop: 8 }}>
          Import shared playlist
          <input type="file" accept="application/json" style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }} onChange={e => e.target.files?.[0] && importPlaylist(e.target.files[0])} />
        </label>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 8 }}>Collaborative playlists / listening parties</h3>
        <p style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
          Collaborative editing and listening parties require a backend sync service. Local import/export provides offline sharing. Moderation tools apply to local content only.
        </p>
      </div>
    </div>
  )
}