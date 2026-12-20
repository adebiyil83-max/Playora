import { useStore } from '../store'
import { Play, Pause, SkipForward, SkipBack, ListMusic, Heart, Shuffle, Repeat, Repeat1, CircleSlash } from 'lucide-react'
import Cover from './Cover'
import type { PlayerTab } from './AudioPlayerFull'

export default function PlayerBar({ onOpenFull }: { onOpenFull: (tab?: PlayerTab) => void }) {
  const currentTrackId = useStore(s => s.player.currentTrackId)
  const isPlaying = useStore(s => s.player.isPlaying)
  const queueLen = useStore(s => s.player.queue.length)
  const shuffle = useStore(s => s.player.shuffle)
  const repeat = useStore(s => s.player.repeat)
  const settings = useStore(s => s.settings)
  const track = useStore(s => s.tracks.find(t => t.id === currentTrackId) || null)
  const togglePlay = useStore(s => s.togglePlay)
  const next = useStore(s => s.next)
  const prev = useStore(s => s.prev)
  const toggleFav = useStore(s => s.toggleFavoriteTrack)
  const toggleShuffle = useStore(s => s.toggleShuffle)
  const cycleRepeat = useStore(s => s.cycleRepeat)
  const recordSkip = useStore(s => s.recordSkip)

  if (!track) return null

  const bg = settings.playerBackground
  const strip = bg === 'ember' ? 'linear-gradient(90deg,#7c2d12,#3b1010)' : bg === 'forest' ? 'linear-gradient(90deg,#14532d,#0b2e1f)' : bg === 'midnight' ? 'linear-gradient(90deg,#1b2a5e,#0b1026)' : 'linear-gradient(90deg,var(--accent),var(--accent-2))'
  const controls = Array.isArray(settings.playerControls) && settings.playerControls.length ? settings.playerControls : ['prev', 'play', 'next', 'queue']

  const skip = () => { recordSkip(track.id); next() }

  const renderControl = (id: string) => {
    if (id === 'prev') return <button key={id} className="btn-icon" onClick={prev} aria-label="Previous"><SkipBack size={20} /></button>
    if (id === 'play') return (
      <button key={id} className="btn-icon" onClick={togglePlay} style={{ background: 'var(--accent)', color: 'white', borderRadius: '50%', width: 40, height: 40, display: 'grid', placeItems: 'center' }} aria-label="Play or pause">
        {isPlaying ? <Pause size={18} /> : <Play size={18} />}
      </button>
    )
    if (id === 'next') return <button key={id} className="btn-icon" onClick={next} aria-label="Next"><SkipForward size={20} /></button>
    if (id === 'queue') return <button key={id} className="btn-icon" onClick={() => onOpenFull('queue')} aria-label="Open queue" title="Queue"><ListMusic size={18} /></button>
    if (id === 'favourite') return <button key={id} className="btn-icon" onClick={() => toggleFav(track.id)} style={{ color: track.favorite ? 'var(--danger)' : 'inherit' }} aria-label="Favourite"><Heart size={18} fill={track.favorite ? 'currentColor' : 'none'} /></button>
    if (id === 'shuffle') return <button key={id} className="btn-icon" onClick={toggleShuffle} style={{ color: shuffle ? 'var(--accent)' : 'inherit' }} aria-label="Shuffle"><Shuffle size={18} /></button>
    if (id === 'repeat') return <button key={id} className="btn-icon" onClick={cycleRepeat} style={{ color: repeat !== 'off' ? 'var(--accent)' : 'inherit' }} aria-label="Repeat">{repeat === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}</button>
    if (id === 'skip') return <button key={id} className="btn-icon" onClick={skip} title="Skip this track" aria-label="Skip this track"><CircleSlash size={18} /></button>
    return null
  }

  return (
    <div className="player-bar">
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2, background: strip, opacity: 0.9 }} />
      <div className="row" style={{ cursor: 'pointer', flex: 1, minWidth: 0 }} onClick={() => onOpenFull('player')} role="button" aria-label="Open full player">
        <div className="thumb" style={{ width: 44, height: 44, borderRadius: 8, background: 'var(--bg-card)', overflow: 'hidden', flexShrink: 0 }}>
          <Cover src={track.cover} alt="" />
        </div>
        <div className="col" style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{track.name}</div>
          <div style={{ fontSize: 12, color: 'var(--fg-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{track.artist}{queueLen > 1 ? ` · ${queueLen} in queue` : ''}</div>
        </div>
      </div>
      <div className="row" style={{ gap: 2, flexWrap: 'nowrap', overflowX: 'auto', maxWidth: '58%' }}>
        {controls.map(renderControl)}
      </div>
    </div>
  )
}
