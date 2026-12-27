import { useNavigate } from 'react-router-dom'
import {
  Music2, Video as VideoIcon, Sliders, Subtitles as SubIcon, Compass, Sparkles, Gauge, Bell,
  Accessibility as AccIcon, Shield, Cpu, Layers, Home as HomeIcon, Users, Mic,
  Search, Car, Wifi, Archive, Moon, Headphones, PictureInPicture2, CalendarClock, AudioWaveform,
  Share2, Palette, Brain, ListMusic,
} from 'lucide-react'

const modules = [
  { path: '/organiser', label: 'PLAYORA Organiser', icon: <Layers size={20} /> },
  { path: '/share', label: 'PLAYORA Share', icon: <Share2 size={20} /> },
  { path: '/studio', label: 'PLAYORA Studio', icon: <AudioWaveform size={20} /> },
  { path: '/modes', label: 'PLAYORA Modes', icon: <Sliders size={20} /> },
  { path: '/intelligence', label: 'PLAYORA Intelligence', icon: <Brain size={20} /> },
  { path: '/schedules', label: 'Playback Scheduling', icon: <CalendarClock size={20} /> },
  { path: '/personalise', label: 'Personalise', icon: <Palette size={20} /> },
  { path: '/music-discovery', label: 'Music Discovery', icon: <Compass size={20} /> },
  { path: '/search', label: 'Advanced Search', icon: <Search size={20} /> },
  { path: '/driving', label: 'Driving Mode', icon: <Car size={20} /> },
  { path: '/network', label: 'Network & Devices', icon: <Wifi size={20} /> },
  { path: '/backup', label: 'Backup & Recovery', icon: <Archive size={20} /> },
  { path: '/sleep', label: 'PLAYORA Sleep', icon: <Moon size={20} /> },
  { path: '/soundcheck', label: 'PLAYORA SoundCheck', icon: <Headphones size={20} /> },
  { path: '/mini', label: 'PLAYORA Mini', icon: <PictureInPicture2 size={20} /> },
  { path: '/memories', label: 'PLAYORA Memories', icon: <Sparkles size={20} /> },
  { path: '/audio-studio', label: 'Audio Studio', icon: <Music2 size={20} /> },
  { path: '/audiophile', label: 'Audiophile Engine', icon: <Sliders size={20} /> },
  { path: '/video-studio', label: 'Video Studio', icon: <VideoIcon size={20} /> },
  { path: '/subtitles', label: 'Subtitle Centre', icon: <SubIcon size={20} /> },
  { path: '/discovery', label: 'Media Discovery', icon: <Compass size={20} /> },
  { path: '/creator', label: 'Creator Studio', icon: <Layers size={20} /> },
  { path: '/ai', label: 'PLAYORA AI', icon: <Sparkles size={20} /> },
  { path: '/performance', label: 'Performance Centre', icon: <Gauge size={20} /> },
  { path: '/notifications', label: 'Notification Centre', icon: <Bell size={20} /> },
  { path: '/accessibility', label: 'Accessibility', icon: <AccIcon size={20} /> },
  { path: '/security', label: 'Security & Privacy', icon: <Shield size={20} /> },
  { path: '/audiobooks', label: 'Audiobooks & Learning', icon: <Mic size={20} /> },
  { path: '/lyrics', label: 'Lyrics Studio', icon: <Music2 size={20} /> },
  { path: '/smart-home', label: 'Smart Home', icon: <HomeIcon size={20} /> },
  { path: '/community', label: 'Community', icon: <Users size={20} /> },
  { path: '/exclusive', label: 'Exclusive Modules', icon: <Cpu size={20} /> },
  { path: '/status', label: 'Implementation Status', icon: <ListMusic size={20} /> },
]

export default function More() {
  const navigate = useNavigate()
  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 6 }}>More</h2>
      <p style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>Additional utilities and optional PLAYORA modules. App settings and preferences are in the Settings page.</p>
      <div className="card" style={{ padding: 12, marginBottom: 12, fontSize: 12, color: 'var(--fg-muted)' }}>
        Home screen widgets: touch and hold an empty place on your phone's home screen → Widgets → PLAYORA Music or PLAYORA Video. Each widget can be resized to compact or expanded size.
      </div>
      <div className="grid">
        {modules.map(m => (
          <div key={m.path} className="card media-card" onClick={() => navigate(m.path)} style={{ cursor: 'pointer', textAlign: 'center', padding: 20 }}>
            <div style={{ marginBottom: 8, color: 'var(--accent)' }}>{m.icon}</div>
            <div style={{ fontWeight: 600, fontSize: 13 }}>{m.label}</div>
          </div>
        ))}
      </div>
    </div>
  )
}
