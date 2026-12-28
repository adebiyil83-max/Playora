import { useNavigate } from 'react-router-dom'
import {
  Music2, Video as VideoIcon, Sliders, Subtitles as SubIcon, Compass, Sparkles, Gauge, Bell,
  Accessibility as AccIcon, Shield, Layers, Home as HomeIcon, Users, Mic,
  Search, Car, Wifi, Archive, Moon, Headphones, PictureInPicture2, CalendarClock, AudioWaveform,
  Share2, Palette, Brain, ListMusic, Image as ImageIcon,
} from 'lucide-react'

type ModuleItem = { path: string; label: string; icon: React.ReactNode; note: string }

const GROUPS: { title: string; note: string; items: ModuleItem[] }[] = [
  {
    title: 'Video & subtitles',
    note: 'Tools for your films, subtitles and video files.',
    items: [
      { path: '/photos', label: 'Photos', icon: <ImageIcon size={20} />, note: 'View, zoom, share and delete pictures from the phone photo library. Kept separate from Movies and Music.' },
      { path: '/subtitles', label: 'Subtitle Centre', icon: <SubIcon size={20} />, note: 'Edit, sync and export subtitle files, with an optional second language view.' },
      { path: '/video-studio', label: 'Video Studio', icon: <VideoIcon size={20} />, note: 'Preview colour filters, capture frames and trim clips on your device.' },
      { path: '/discovery', label: 'Media Discovery', icon: <Compass size={20} />, note: 'Smart collections and filters across your music and videos.' },
      { path: '/search', label: 'Advanced Search', icon: <Search size={20} />, note: 'Search by title, artist, album, genre, duration, size and type.' },
    ],
  },
  {
    title: 'Audio & playback',
    note: 'Listening modes, sound tools and audio editing.',
    items: [
      { path: '/modes', label: 'PLAYORA Modes', icon: <Sliders size={20} />, note: 'Ten listening modes that save their own volume, EQ and playback settings.' },
      { path: '/sleep', label: 'PLAYORA Sleep', icon: <Moon size={20} />, note: 'Sleep timer with fade-out and generated ambient sounds. Works offline.' },
      { path: '/soundcheck', label: 'PLAYORA SoundCheck', icon: <Headphones size={20} />, note: 'Left/right channel test, tones and a quick hearing check.' },
      { path: '/audiophile', label: 'Audiophile Engine', icon: <Sliders size={20} />, note: 'Spatial audio, balance and playback engine diagnostics.' },
      { path: '/audio-studio', label: 'Audio Studio', icon: <Music2 size={20} />, note: 'Record a clip, trim audio and merge tracks to WAV.' },
      { path: '/studio', label: 'PLAYORA Studio', icon: <AudioWaveform size={20} />, note: 'Multitrack recording, mixer, soundboard and WAV export.' },
      { path: '/audiobooks', label: 'Audiobooks & Learning', icon: <Mic size={20} />, note: 'Bookmarks and A-B loops for long audio and learning tracks.' },
      { path: '/lyrics', label: 'Lyrics', icon: <Music2 size={20} />, note: 'Synced lyrics for the song that is playing now.' },
    ],
  },
  {
    title: 'Playback & automation',
    note: 'Control how and when PLAYORA plays.',
    items: [
      { path: '/driving', label: 'Driving Mode', icon: <Car size={20} />, note: 'Large controls for use in the car.' },
      { path: '/schedules', label: 'Playback Scheduling', icon: <CalendarClock size={20} />, note: 'Start a playlist, queue or favourites at a set time on chosen days.' },
      { path: '/mini', label: 'PLAYORA Mini', icon: <PictureInPicture2 size={20} />, note: 'Compact player and an always-on-top mini window where supported.' },
      { path: '/intelligence', label: 'PLAYORA Intelligence', icon: <Brain size={20} />, note: 'Skip history, smart playlists, listening reports and storage advice.' },
      { path: '/music-discovery', label: 'Music Discovery', icon: <Compass size={20} />, note: 'Find new songs by mood, genre and online search.' },
    ],
  },
  {
    title: 'Library & sharing',
    note: 'Organise, share and personalise your library.',
    items: [
      { path: '/organiser', label: 'PLAYORA Organiser', icon: <Layers size={20} />, note: 'Duplicates, tags, batch metadata, artwork and smart collections.' },
      { path: '/share', label: 'PLAYORA Share', icon: <Share2 size={20} />, note: 'Send files to another device on your Wi-Fi network with QR pairing.' },
      { path: '/memories', label: 'PLAYORA Memories', icon: <Sparkles size={20} />, note: 'Listening history, throwbacks and your top tracks and artists.' },
      { path: '/creator', label: 'Creator Studio', icon: <VideoIcon size={20} />, note: 'Make image slideshows and visualiser videos on your device.' },
      { path: '/personalise', label: 'Personalise', icon: <Palette size={20} />, note: 'Bottom navigation, player buttons, themes, accents and user profiles.' },
      { path: '/ai', label: 'PLAYORA AI', icon: <Sparkles size={20} />, note: 'Natural language search, recommendations and playlist creation.' },
      { path: '/community', label: 'Community', icon: <Users size={20} />, note: 'Share and import playlists as files. Everything stays on this device.' },
    ],
  },
  {
    title: 'Devices & system',
    note: 'Devices, data, privacy and app information.',
    items: [
      { path: '/network', label: 'Network & Devices', icon: <Wifi size={20} />, note: 'Network servers, WebDAV backup targets and device connections.' },
      { path: '/smart-home', label: 'Smart Home', icon: <HomeIcon size={20} />, note: 'Pair other PLAYORA tabs or devices to control playback remotely.' },
      { path: '/backup', label: 'Backup & Recovery', icon: <Archive size={20} />, note: 'Export and restore settings, playlists and history (encrypted).' },
      { path: '/security', label: 'Security & Privacy', icon: <Shield size={20} />, note: 'App lock, encrypted vault and privacy controls.' },
      { path: '/performance', label: 'Performance Centre', icon: <Gauge size={20} />, note: 'Low-memory mode, cache and library health.' },
      { path: '/notifications', label: 'Notification Centre', icon: <Bell size={20} />, note: 'Scans, backups and playback notices.' },
      { path: '/accessibility', label: 'Accessibility', icon: <AccIcon size={20} />, note: 'Large controls, simple layout and text size.' },
      { path: '/status', label: 'Implementation Status', icon: <ListMusic size={20} />, note: 'What works in this build and what needs the Android app.' },
    ],
  },
]

export default function More() {
  const navigate = useNavigate()
  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 4 }}>More</h2>
      <p style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 16 }}>Tools and modules in PLAYORA. Playback settings live in Settings; video and subtitle controls are inside the video player.</p>
      {GROUPS.map(g => (
        <section key={g.title} style={{ marginBottom: 22 }}>
          <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 2 }}>{g.title}</div>
          <div style={{ fontSize: 11.5, color: 'var(--fg-muted)', marginBottom: 10 }}>{g.note}</div>
          <div className="grid">
            {g.items.map(m => (
              <button key={m.path} type="button" className="card media-card" onClick={() => navigate(m.path)} style={{ cursor: 'pointer', textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start', padding: 16 }}>
                <span style={{ color: 'var(--accent)', display: 'inline-flex' }}>{m.icon}</span>
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>{m.label}</span>
                <span style={{ fontSize: 11.5, color: 'var(--fg-muted)', lineHeight: 1.45 }}>{m.note}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
