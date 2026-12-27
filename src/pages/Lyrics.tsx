import { useStore } from '../store'
import LyricsPanel from '../components/LyricsPanel'
import { useNavigate } from 'react-router-dom'
import { Play } from 'lucide-react'

/**
 * Lyrics Studio: shows lyrics for the song that is playing in the music player.
 * Synced lyrics follow the music. The same panel is available inside the full music player.
 */
export default function Lyrics() {
  const trackId = useStore(s => s.player.currentTrackId)
  const track = useStore(s => s.tracks.find(t => t.id === trackId) || null)
  const isPlaying = useStore(s => s.player.isPlaying)
  const togglePlay = useStore(s => s.togglePlay)
  const navigate = useNavigate()

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 6 }}>Lyrics</h2>
      <p style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 12 }}>
        Lyrics are found automatically from LRCLIB using the song title and artist. Synced lyrics highlight and scroll with the music.
      </p>
      {track ? (
        <>
          <div className="row" style={{ gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
            <button className="btn btn-primary" onClick={togglePlay}><Play size={14} /> {isPlaying ? 'Pause music' : 'Play music'}</button>
            <button className="btn btn-ghost" onClick={() => navigate('/music')}>Open Music</button>
          </div>
          <div className="card">
            <LyricsPanel maxHeight={460} />
          </div>
        </>
      ) : (
        <div className="card">
          <div className="empty">
            <h3>No song is playing</h3>
            <p>Play a song from the Music page. Its lyrics appear here and in the music player's Lyrics tab.</p>
            <button className="btn btn-primary" style={{ marginTop: 8 }} onClick={() => navigate('/music')}>Open Music</button>
          </div>
        </div>
      )}
    </div>
  )
}
