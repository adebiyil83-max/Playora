import { useState } from 'react'
import { useStore } from '../store'
import { formatTime } from '../utils/format'
import Cover from './Cover'
import { Zap, Play, Pause, SkipBack, SkipForward, Volume2, Timer, X, Heart } from 'lucide-react'

/** PLAYORA Quick Control: a small floating panel that works on every page. */
export default function QuickControl() {
  const enabled = useStore(s => s.settings.quickControl)
  const [open, setOpen] = useState(false)
  const player = useStore(s => s.player)
  const settings = useStore(s => s.settings)
  const track = useStore(s => s.tracks.find(t => t.id === player.currentTrackId) || null)
  const setSettings = useStore(s => s.setSettings)
  const togglePlay = useStore(s => s.togglePlay)
  const prev = useStore(s => s.prev)
  const next = useStore(s => s.next)
  const toggleFav = useStore(s => s.toggleFavoriteTrack)

  if (!enabled) return null

  return (
    <>
      {open && (
        <div
          className="card"
          style={{
            position: 'fixed', right: 'max(12px, env(safe-area-inset-right, 0px))', bottom: 'calc(150px + env(safe-area-inset-bottom, 0px))', width: 'min(290px, calc(100vw - 24px))', zIndex: 45, padding: 14,
            boxShadow: 'var(--shadow)', borderColor: 'var(--accent)',
          }}
        >
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
            <strong style={{ fontSize: 13 }}><Zap size={14} style={{ verticalAlign: 'middle' }} /> Quick Control</strong>
            <button className="btn-icon" onClick={() => setOpen(false)} aria-label="Close quick control"><X size={16} /></button>
          </div>
          {track ? (
            <>
              <div className="row" style={{ gap: 10, marginBottom: 8 }}>
                <div className="thumb" style={{ width: 40, height: 40, borderRadius: 8, overflow: 'hidden', background: 'var(--bg-hover)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                  <Cover src={track.cover} alt="" />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{track.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--fg-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{track.artist} · {formatTime(player.position)} / {formatTime(player.duration)}</div>
                </div>
                <button className="btn-icon" style={{ color: track.favorite ? 'var(--danger)' : 'inherit' }} onClick={() => toggleFav(track.id)} aria-label="Favourite">
                  <Heart size={15} fill={track.favorite ? 'currentColor' : 'none'} />
                </button>
              </div>
              <div className="row" style={{ justifyContent: 'center', gap: 10, marginBottom: 8 }}>
                <button className="btn btn-ghost" onClick={prev} aria-label="Previous"><SkipBack size={16} /></button>
                <button className="btn btn-primary" onClick={togglePlay} aria-label="Play or pause" style={{ padding: '8px 16px' }}>
                  {player.isPlaying ? <Pause size={16} /> : <Play size={16} />}
                </button>
                <button className="btn btn-ghost" onClick={next} aria-label="Next"><SkipForward size={16} /></button>
              </div>
              <div className="row" style={{ gap: 8, marginBottom: 8 }}>
                <Volume2 size={15} />
                <input className="range" type="range" min={0} max={1} step={0.01} value={settings.volume} aria-label="Volume" onChange={e => setSettings({ volume: +e.target.value })} />
              </div>
            </>
          ) : (
            <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>Nothing is playing. Start a song and control it here from any page.</div>
          )}
          <div className="row" style={{ gap: 8 }}>
            <Timer size={15} />
            <select className="select" style={{ padding: '6px 8px', fontSize: 12 }} value={settings.sleepTimerMinutes ?? ''} aria-label="Sleep timer" onChange={e => setSettings({ sleepTimerMinutes: e.target.value ? +e.target.value : null })}>
              <option value="">Sleep timer off</option>
              {[5, 10, 15, 30, 45, 60].map(m => <option key={m} value={m}>Sleep in {m} min</option>)}
            </select>
          </div>
        </div>
      )}
      <button
        onClick={() => setOpen(o => !o)}
        aria-label="Quick Control"
        title="PLAYORA Quick Control"
        style={{
          position: 'fixed', right: 16, bottom: 124, width: 46, height: 46, borderRadius: '50%', zIndex: 46,
          background: 'linear-gradient(135deg,var(--accent),var(--accent-2))', color: 'white',
          display: 'grid', placeItems: 'center', boxShadow: '0 6px 18px var(--accent-glow)',
        }}
      >
        <Zap size={20} />
      </button>
    </>
  )
}
