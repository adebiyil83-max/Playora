import { useStore } from '../store'
import LyricsView from '../components/LyricsView'
import Cover from '../components/Cover'
import { Music2 } from 'lucide-react'

/** Lyrics for the song that is playing now. Full controls, synced highlight and .lrc loading. */
export default function Lyrics() {
  const track = useStore(s => s.tracks.find(t => t.id === s.player.currentTrackId) || null)
  const position = useStore(s => s.player.position)
  const isPlaying = useStore(s => s.player.isPlaying)
  const setPosition = useStore(s => s.setPosition)

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 12 }}>Lyrics</h2>

      {track && (
        <div className="card" style={{ marginBottom: 12, display: 'flex', gap: 12, alignItems: 'center' }}>
          <div style={{ width: 56, height: 56, borderRadius: 10, overflow: 'hidden', flexShrink: 0 }}>
            <Cover src={track.cover} alt={track.name + ' artwork'} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{track.name}</div>
            <div style={{ fontSize: 12, color: 'var(--fg-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {track.artist}{track.album && track.album !== 'Unknown Album' ? ' • ' + track.album : ''}
            </div>
            <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 3 }}>{isPlaying ? 'Now playing' : 'Paused'}</div>
          </div>
          <Music2 size={18} color="var(--accent)" />
        </div>
      )}

      <div className="card">
        <LyricsView track={track} position={position} onSeek={(t) => setPosition(Math.max(0, t))} />
      </div>
    </div>
  )
}
