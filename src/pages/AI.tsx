import { useState, useEffect } from 'react'
import { useStore } from '../store'
import { Mic, Sparkles, Search } from 'lucide-react'

export default function AI() {
  const tracks = useStore(s => s.tracks)
  const videos = useStore(s => s.videos)
  const playHistory = useStore(s => s.playHistory)
  const createPlaylist = useStore(s => s.createPlaylist)
  const addToPlaylist = useStore(s => s.addToPlaylist)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<any[]>([])
  const [recs, setRecs] = useState<any[]>([])
  const [voiceOn, setVoiceOn] = useState(false)
  const [status, setStatus] = useState('')

  const search = () => {
    const q = query.toLowerCase()
    const r: any[] = []
    tracks.forEach(t => {
      if (t.name.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q) || t.genre.toLowerCase().includes(q)) r.push({ kind: 'track', item: t })
    })
    videos.forEach(v => {
      if (v.name.toLowerCase().includes(q)) r.push({ kind: 'video', item: v })
    })
    setResults(r)
  }

  const recommend = () => {
    // heuristic: most played + recently played + favourites
    const favs = tracks.filter(t => t.favorite)
    const top = [...tracks].sort((a,b) => (b.playCount||0)-(a.playCount||0)).slice(0,8)
    const recent = [...tracks].sort((a,b) => (b.lastPlayedAt||0)-(a.lastPlayedAt||0)).slice(0,8)
    const set = new Set([...favs, ...top, ...recent].map(t => t.id))
    setRecs(tracks.filter(t => set.has(t.id)))
  }

  const generatePlaylist = () => {
    const top = [...tracks].sort((a,b) => (b.playCount||0)-(a.playCount||0)).slice(0,15)
    if (!top.length) { setStatus('No tracks'); return }
    const id = createPlaylist('AI Mix ' + new Date().toLocaleDateString())
    top.forEach(t => addToPlaylist(id, t.id))
    setStatus('Created AI Mix with ' + top.length + ' tracks')
  }

  const categorise = () => {
    // auto-genre from filename keywords
    const updated = tracks.map(t => {
      const low = t.name.toLowerCase()
      let genre = t.genre
      if (low.includes('rock')) genre = 'Rock'
      else if (low.includes('jazz')) genre = 'Jazz'
      else if (low.includes('pop')) genre = 'Pop'
      else if (low.includes('classical')) genre = 'Classical'
      return { ...t, genre }
    })
    useStore.setState({ tracks: updated })
    setStatus('Categorised ' + updated.length + ' tracks')
  }

  const startVoice = () => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SR) { setStatus('Speech recognition not supported'); return }
    const rec = new SR()
    rec.lang = 'en-US'
    rec.onresult = (e: any) => {
      const text = e.results[0][0].transcript.toLowerCase()
      setStatus('Heard: ' + text)
      if (text.includes('play')) useStore.getState().setIsPlaying(true)
      if (text.includes('pause')) useStore.getState().setIsPlaying(false)
      if (text.includes('next')) useStore.getState().next()
      if (text.includes('previous')) useStore.getState().prev()
    }
    rec.start()
    setVoiceOn(true)
    rec.onend = () => setVoiceOn(false)
  }

  useEffect(() => { recommend() }, [tracks.length, playHistory.length])

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 16 }}>PLAYORA AI</h2>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Sparkles size={16} style={{ verticalAlign: 'middle' }} /> Natural language search</h3>
        <div className="row" style={{ gap: 8 }}>
          <input className="input" placeholder="Search anything…" value={query} onChange={e => setQuery(e.target.value)} />
          <button className="btn btn-primary" onClick={search}><Search size={16} /> Search</button>
        </div>
        <div style={{ marginTop: 8, maxHeight: 200, overflowY: 'auto' }}>
          {results.map((r,i) => <div key={i} style={{ fontSize: 13, padding: 4 }}>{r.kind}: {r.item.name}</div>)}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Recommendations</h3>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {recs.slice(0,12).map(t => <span key={t.id} className="chip">{t.name}</span>)}
        </div>
        <div className="row" style={{ gap: 8, marginTop: 10 }}>
          <button className="btn btn-primary" onClick={generatePlaylist}>Generate AI playlist</button>
          <button className="btn btn-ghost" onClick={categorise}>Auto-categorise</button>
        </div>
        {status && <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 6 }}>{status}</div>}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Mic size={16} style={{ verticalAlign: 'middle' }} /> Voice-controlled playback</h3>
        <button className="btn btn-primary" onClick={startVoice} disabled={voiceOn}>{voiceOn ? 'Listening…' : 'Start voice control'}</button>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 8 }}>Subtitle assistance</h3>
        <p style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
          Timing offset and dual-subtitle tools are in the Subtitle Centre. Advanced translation requires an external translation API (optional, user-provided key).
        </p>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Note on advanced AI</h3>
        <p style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
          Deep recommendations, categorisation and translation here use local heuristics. Cloud-grade AI requires an external API key configured by the user; none is bundled.
        </p>
      </div>
    </div>
  )
}