import { useEffect, useState } from 'react'
import { useStore } from '../store'
import { Bell, Smartphone } from 'lucide-react'

export default function Notifications() {
  const tracks = useStore(s => s.tracks)
  const player = useStore(s => s.player)
  const [supported, setSupported] = useState(false)

  useEffect(() => {
    setSupported('mediaSession' in navigator)
  }, [])

  const enableMediaSession = () => {
    if (!('mediaSession' in navigator)) return
    const track = tracks.find(t => t.id === player.currentTrackId)
    if (!track) return
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.name,
      artist: track.artist,
      album: track.album,
      artwork: track.cover ? [{ src: track.cover, sizes: '512x512', type: 'image/jpeg' }] : [],
    })
    navigator.mediaSession.setActionHandler('play', () => useStore.getState().setIsPlaying(true))
    navigator.mediaSession.setActionHandler('pause', () => useStore.getState().setIsPlaying(false))
    navigator.mediaSession.setActionHandler('previoustrack', () => useStore.getState().prev())
    navigator.mediaSession.setActionHandler('nexttrack', () => useStore.getState().next())
    alert('Media Session enabled. Lock-screen controls should appear during playback.')
  }

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 16 }}>Notification Centre</h2>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Bell size={16} style={{ verticalAlign: 'middle' }} /> Lock-screen controls</h3>
        <div style={{ fontSize: 13, marginBottom: 8 }}>Media Session API supported: {supported ? 'Yes' : 'No'}</div>
        <button className="btn btn-primary" onClick={enableMediaSession} disabled={!supported}>Enable lock-screen controls</button>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 8 }}>
          Enables OS-level media controls (play/pause/next/prev) on supported browsers.
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Headset & Bluetooth</h3>
        <p style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
          Headset button events and Bluetooth metadata are handled by the OS/browser Media Session where supported. Web apps cannot directly read raw Bluetooth or headset button presses beyond Media Session.
        </p>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Interruption management</h3>
        <p style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
          Playback pauses on tab visibility loss when low-memory mode is on; resumes on return. Incoming call handling is OS-level.
        </p>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 8 }}><Smartphone size={16} style={{ verticalAlign: 'middle' }} /> Quick Settings</h3>
        <p style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
          Add to home screen (PWA) for quick-launch. Full Quick Settings tiles require native app build.
        </p>
      </div>
    </div>
  )
}