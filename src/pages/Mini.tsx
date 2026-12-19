import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '../store'
import { formatTime } from '../utils/format'
import { Play, Pause, SkipBack, SkipForward, Heart, Maximize2, X, PictureInPicture2 } from 'lucide-react'

function MiniControls({ compact }: { compact?: boolean }) {
  const player = useStore(s => s.player)
  const track = useStore(s => s.tracks.find(t => t.id === player.currentTrackId) || null)
  const settings = useStore(s => s.settings)
  const togglePlay = useStore(s => s.togglePlay)
  const prev = useStore(s => s.prev)
  const next = useStore(s => s.next)
  const setPosition = useStore(s => s.setPosition)
  const toggleFav = useStore(s => s.toggleFavoriteTrack)
  const setSettings = useStore(s => s.setSettings)

  if (!track) {
    return <div style={{ padding: 14, fontSize: 13, opacity: 0.75 }}>Nothing is playing. Start a song, then come back to PLAYORA Mini.</div>
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: compact ? 12 : 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{ width: 46, height: 46, borderRadius: 10, overflow: 'hidden', background: 'linear-gradient(135deg,#2a1a4a,#1a2a4a)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
          {track.cover ? <img src={track.cover} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : '♪'}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{track.name}</div>
          <div style={{ fontSize: 12, color: 'var(--fg-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{track.artist}</div>
        </div>
        <button className="btn-icon" onClick={() => toggleFav(track.id)} style={{ color: track.favorite ? 'var(--danger)' : 'inherit' }} aria-label="Favourite">
          <Heart size={16} fill={track.favorite ? 'currentColor' : 'none'} />
        </button>
      </div>
      <input className="range" type="range" min={0} max={player.duration || 0} step={0.5} value={player.position} onChange={e => setPosition(+e.target.value)} aria-label="Seek" />
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--fg-muted)' }}>
        <span>{formatTime(player.position)}</span><span>{formatTime(player.duration)}</span>
      </div>
      <div className="row" style={{ justifyContent: 'center', gap: 14 }}>
        <button className="btn-icon" onClick={prev} aria-label="Previous"><SkipBack size={20} /></button>
        <button onClick={togglePlay} aria-label={player.isPlaying ? 'Pause' : 'Play'} style={{ width: 46, height: 46, borderRadius: '50%', background: 'linear-gradient(135deg,var(--accent),var(--accent-2))', color: '#fff', display: 'grid', placeItems: 'center' }}>
          {player.isPlaying ? <Pause size={20} /> : <Play size={20} />}
        </button>
        <button className="btn-icon" onClick={next} aria-label="Next"><SkipForward size={20} /></button>
      </div>
      {!compact && (
        <div className="row" style={{ gap: 8 }}>
          <input className="range" type="range" min={0} max={1} step={0.01} value={settings.volume} onChange={e => setSettings({ volume: +e.target.value })} aria-label="Volume" />
        </div>
      )}
    </div>
  )
}

/** PLAYORA Mini: a compact player panel, and a real always-on-top mini window where the browser allows it. */
export default function Mini() {
  const [pipWin, setPipWin] = useState<Window | null>(null)
  const [msg, setMsg] = useState('')
  const supported = typeof window !== 'undefined' && typeof (window as any).documentPictureInPicture?.requestWindow === 'function'
  const settings = useStore(s => s.settings)

  useEffect(() => {
    if (!pipWin) return
    const onHide = () => setPipWin(null)
    pipWin.addEventListener('pagehide', onHide)
    return () => pipWin.removeEventListener('pagehide', onHide)
  }, [pipWin])

  const openWindow = async () => {
    setMsg('')
    try {
      const dpip = (window as any).documentPictureInPicture
      const w: Window = await dpip.requestWindow({ width: 330, height: 210 })
      // copy theme variables and the main stylesheet
      const style = w.document.createElement('style')
      const root = getComputedStyle(document.documentElement)
      const vars = ['--bg','--bg-elev','--bg-card','--bg-hover','--fg','--fg-muted','--border','--accent','--accent-2','--danger','--radius','--radius-sm','--shadow']
      style.textContent = `:root{${vars.map(v => `${v}:${root.getPropertyValue(v)}`).join(';')}}` +
        `body{margin:0;background:var(--bg-elev);color:var(--fg);font-family:Inter,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;overflow:hidden}` +
        `.range{width:100%;accent-color:var(--accent)}.btn-icon{padding:6px;border-radius:999px;background:none;border:none;color:inherit;cursor:pointer}.row{display:flex;align-items:center;gap:8px}`
      w.document.head.appendChild(style)
      w.document.title = 'PLAYORA Mini'
      setPipWin(w)
    } catch (e: any) {
      setMsg('The browser did not open the mini window. You can still use the compact player below.')
    }
  }

  const closeWindow = () => { try { pipWin?.close() } catch {} ; setPipWin(null) }

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 12 }}><PictureInPicture2 size={18} style={{ verticalAlign: 'middle' }} /> PLAYORA Mini</h2>

      <div className="card" style={{ marginBottom: 16, maxWidth: 360 }}>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>Compact player</div>
        <MiniControls />
      </div>

      <div className="card" style={{ marginBottom: 16, backgroundImage: settings.playerBackground === 'ember' ? 'linear-gradient(135deg,#3b1010,#1a0a0a)' : settings.playerBackground === 'forest' ? 'linear-gradient(135deg,#0b2e1f,#052e16)' : 'linear-gradient(135deg,#1b1338,#0b1026)' }}>
        <h3 style={{ marginBottom: 8 }}><Maximize2 size={16} style={{ verticalAlign: 'middle' }} /> Always-on-top mini window</h3>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 10 }}>
          Opens a small PLAYORA player in a floating window that stays above other windows. This uses the Document Picture-in-Picture API. Chrome and Edge on computers support it. It keeps the same audio session, so playback does not stop.
        </div>
        {supported ? (
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-primary" onClick={openWindow}><PictureInPicture2 size={15} /> Open mini window</button>
            {pipWin && <button className="btn btn-ghost" onClick={closeWindow}><X size={15} /> Close mini window</button>}
          </div>
        ) : (
          <div style={{ fontSize: 12, color: '#f59e0b' }}>This browser does not support floating mini windows. On Android, use the native widget or Android Auto build for system-level mini controls. The compact player above works here.</div>
        )}
        {msg && <div style={{ marginTop: 8, fontSize: 12, color: 'var(--fg-muted)' }}>{msg}</div>}
        <div style={{ marginTop: 8, fontSize: 11, color: 'var(--fg-muted)' }}>Tip: start a song first. You can pause, skip, seek and favourite from the mini window while you use other apps.</div>
      </div>

      {pipWin && createPortal(
        <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <MiniControls compact />
        </div>,
        pipWin.document.body
      )}
    </div>
  )
}
