import { useNavigate } from 'react-router-dom'
import { useStore } from '../store'
import { Moon, Headphones, PictureInPicture2, Sparkles, Zap, Activity, Shield, Radio, BarChart3, Compass, ChevronRight, Layers, Share2, AudioWaveform, Sliders, Brain } from 'lucide-react'

export default function Exclusive() {
  const navigate = useNavigate()
  const tracks = useStore(s => s.tracks)
  const playHistory = useStore(s => s.playHistory)
  const settings = useStore(s => s.settings)
  const setSettings = useStore(s => s.setSettings)
  const topTracks = [...tracks].sort((a, b) => (b.playCount || 0) - (a.playCount || 0)).slice(0, 5)

  const modules = [
    { path: '/sleep', title: 'PLAYORA Sleep', icon: <Moon size={22} />, note: 'Sleep timer with fade-out and generated ambient sounds (white, pink, brown noise, ocean). Works offline.', badge: settings.sleepTimerMinutes ? `Timer on: ${settings.sleepTimerMinutes} min` : 'Ready' },
    { path: '/soundcheck', title: 'PLAYORA SoundCheck', icon: <Headphones size={22} />, note: 'Left/right channel tests, frequency sweep, bass and treble tones, quick hearing check, beat tap test.', badge: 'Ready' },
    { path: '/mini', title: 'PLAYORA Mini', icon: <PictureInPicture2 size={22} />, note: 'Compact player panel plus an always-on-top mini window where the browser supports Document Picture-in-Picture.', badge: 'Ready' },
    { path: '/memories', title: 'PLAYORA Memories', icon: <Sparkles size={22} />, note: 'Listening history, "on this day" throwbacks, top tracks and artists, and memory playlists.', badge: playHistory.length + ' plays recorded' },
    { path: '/organiser', title: 'PLAYORA Organiser', icon: <Layers size={22} />, note: 'Duplicate detection with file fingerprints, smart collections, custom tags, batch metadata and artwork editing, missing artwork checks and media activity.', badge: 'Expansion 4.0' },
    { path: '/share', title: 'PLAYORA Share', icon: <Share2 size={22} />, note: 'Direct device-to-device transfer over the local network with QR or text pairing, pause and resume, SHA-256 checks, playlist sharing and suggestions.', badge: 'Expansion 4.0' },
    { path: '/studio', title: 'PLAYORA Studio', icon: <AudioWaveform size={22} />, note: 'Multitrack recording, mixer, soundboard, synthesised sound effects, noise gate and WAV export. Projects are saved in the app.', badge: 'Expansion 4.0' },
    { path: '/modes', title: 'PLAYORA Modes', icon: <Sliders size={22} />, note: 'Night, Cinema, Studio, Party, Focus, Workout, Relax, Audiophile, Driving and Study. Each mode saves its own settings.', badge: 'Expansion 4.0' },
    { path: '/intelligence', title: 'PLAYORA Intelligence', icon: <Brain size={22} />, note: 'Smart recommendations, skip detection, forgotten favourites, similar music, personal reports, smart playlists and storage advice.', badge: 'Expansion 4.0' },
  ]

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 6 }}>Exclusive Modules</h2>
      <p style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 14 }}>Expansion 3.0 modules plus the five Expansion 4.0 modules: Organiser, Share, Studio, Modes and Intelligence. <b>Quick Control</b> is the floating panel below.</p>

      <div className="grid" style={{ marginBottom: 16 }}>
        {modules.map(m => (
          <div key={m.path} className="card media-card" onClick={() => navigate(m.path)} style={{ cursor: 'pointer' }}>
            <div style={{ color: 'var(--accent)', marginBottom: 8 }}>{m.icon}</div>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>{m.title}</div>
            <div style={{ fontSize: 12, color: 'var(--fg-muted)', lineHeight: 1.45 }}>{m.note}</div>
            <div style={{ fontSize: 11, color: 'var(--accent)', marginTop: 8 }}>{m.badge} <ChevronRight size={12} style={{ verticalAlign: 'middle' }} /></div>
          </div>
        ))}
        <div className="card">
          <div style={{ color: 'var(--accent)', marginBottom: 8 }}><Zap size={22} /></div>
          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>PLAYORA Quick Control</div>
          <div style={{ fontSize: 12, color: 'var(--fg-muted)', lineHeight: 1.45, marginBottom: 10 }}>
            A floating button (lightning icon) on every page. Open it for play/pause, next/previous, volume, favourite and the sleep timer without leaving what you are doing. Also available on the lock screen when enabled.
          </div>
          <button className={'chip' + (settings.quickControl ? ' active' : '')} onClick={() => setSettings({ quickControl: !settings.quickControl })}>
            {settings.quickControl ? 'Quick Control is On' : 'Turn Quick Control On'}
          </button>
          <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 8 }}>The button appears near the bottom-right corner while this is on.</div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 12 }}>
        <h3 style={{ marginBottom: 8 }}><Activity size={16} style={{ verticalAlign: 'middle' }} /> Pulse</h3>
        <p style={{ fontSize: 13, color: 'var(--fg-muted)' }}>{playHistory.length} plays recorded in this library.</p>
      </div>

      <div className="grid">
        <LinkCard icon={<Compass size={18} />} title="Discover" note={`Unplayed tracks: ${tracks.filter(t => !t.playCount).length} of ${tracks.length}`} onClick={() => navigate('/discovery')} />
        <LinkCard icon={<Shield size={18} />} title="Vault & Security" note="Encrypted vault, PIN lock and privacy controls" onClick={() => navigate('/security')} />
        <LinkCard icon={<Radio size={18} />} title="Remote" note="Cross-tab remote in Smart Home; DLNA/casting in Network" onClick={() => navigate('/network')} />
        <LinkCard icon={<BarChart3 size={18} />} title="Insights" note={topTracks[0] ? `Top track: ${topTracks[0].name} (${topTracks[0].playCount} plays)` : 'No play data yet'} onClick={() => navigate('/memories')} />
      </div>
    </div>
  )
}

function LinkCard({ icon, title, note, onClick }: { icon: React.ReactNode; title: string; note: string; onClick: () => void }) {
  return (
    <div className="card media-card" onClick={onClick} style={{ cursor: 'pointer', display: 'flex', gap: 10, alignItems: 'center' }}>
      <div style={{ color: 'var(--accent)' }}>{icon}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600, fontSize: 13 }}>{title}</div>
        <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{note}</div>
      </div>
      <ChevronRight size={15} />
    </div>
  )
}
