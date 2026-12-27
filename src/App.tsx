import { useEffect, useState } from 'react'
import { Routes, Route, useNavigate } from 'react-router-dom'
import { useStore } from './store'
import BottomNav from './components/BottomNav'
import PlayerBar from './components/PlayerBar'
import Home from './pages/Home'
import Music from './pages/Music'
import Videos from './pages/Videos'
import Playlists from './pages/Playlists'
import Settings from './pages/Settings'
import AudioPlayerFull from './components/AudioPlayerFull'
import AudioEngine from './components/AudioEngine'
import VideoPlayerPage from './pages/VideoPlayerPage'
import More from './pages/More'
import AudioStudio from './pages/AudioStudio'
import Audiophile from './pages/Audiophile'
import VideoStudio from './pages/VideoStudio'
import Subtitles from './pages/Subtitles'
import Discovery from './pages/Discovery'
import Creator from './pages/Creator'
import AI from './pages/AI'
import Performance from './pages/Performance'
import Notifications from './pages/Notifications'
import Accessibility from './pages/Accessibility'
import Security from './pages/Security'
import Audiobooks from './pages/Audiobooks'
import Lyrics from './pages/Lyrics'
import SmartHome from './pages/SmartHome'
import Community from './pages/Community'
import Exclusive from './pages/Exclusive'
import Status from './pages/Status'
import FileManager from './pages/FileManager'
import Search from './pages/Search'
import Backup from './pages/Backup'
import Network from './pages/Network'
import Driving from './pages/Driving'
import Sleep from './pages/Sleep'
import SoundCheck from './pages/SoundCheck'
import Mini from './pages/Mini'
import Memories from './pages/Memories'
import Organiser from './pages/Organiser'
import Schedules from './pages/Schedules'
import Studio from './pages/Studio'
import Modes from './pages/Modes'
import Intelligence from './pages/Intelligence'
import Share from './pages/Share'
import MusicDiscovery from './pages/MusicDiscovery'
import Personalise from './pages/Personalise'
import QuickControl from './components/QuickControl'
import DeviceScanner from './components/DeviceScanner'
import DeviceOnboarding from './components/DeviceOnboarding'
import MediaAutoScanner from './components/MediaAutoScanner'
import Scheduler from './components/Scheduler'
import FloatingVideo from './components/FloatingVideo'
import { ensureDefaultProfile } from './utils/userProfiles'
import { Settings as SettingsIcon } from 'lucide-react'

export default function App() {
  const settings = useStore(s => s.settings)
  const [showFullPlayer, setShowFullPlayer] = useState(false)

  useEffect(() => {
    // make sure a user profile exists for the multi-profile feature (does not change data)
    try { ensureDefaultProfile() } catch {}
  }, [])

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme)
    document.documentElement.setAttribute('data-accent', settings.accent)
    document.documentElement.style.fontSize = (16 * (settings.fontScale || 1)) + 'px'
  }, [settings.theme, settings.accent, settings.fontScale])

  // custom accent colour from PLAYORA Personalise
  useEffect(() => {
    const root = document.documentElement
    if (settings.customAccent && /^#[0-9a-fA-F]{6}$/.test(settings.customAccent)) {
      root.style.setProperty('--accent', settings.customAccent)
      root.style.setProperty('--accent-glow', settings.customAccent + '59')
    } else {
      root.style.removeProperty('--accent')
      root.style.removeProperty('--accent-glow')
    }
  }, [settings.customAccent])

  // low-memory mode: reduce animations
  useEffect(() => {
    document.documentElement.classList.toggle('low-mem', !!settings.lowMemoryMode)
  }, [settings.lowMemoryMode])

  // the sleep timer itself runs in AudioEngine (with fade-out), on every page

  const routes = (
    <>
      <Route path="/more" element={<More />} />
      <Route path="/audio-studio" element={<AudioStudio />} />
      <Route path="/audiophile" element={<Audiophile />} />
      <Route path="/video-studio" element={<VideoStudio />} />
      <Route path="/subtitles" element={<Subtitles />} />
      <Route path="/discovery" element={<Discovery />} />
      <Route path="/creator" element={<Creator />} />
      <Route path="/ai" element={<AI />} />
      <Route path="/performance" element={<Performance />} />
      <Route path="/notifications" element={<Notifications />} />
      <Route path="/accessibility" element={<Accessibility />} />
      <Route path="/security" element={<Security />} />
      <Route path="/audiobooks" element={<Audiobooks />} />
      <Route path="/lyrics" element={<Lyrics />} />
      <Route path="/smart-home" element={<SmartHome />} />
      <Route path="/community" element={<Community />} />
      <Route path="/exclusive" element={<Exclusive />} />
      <Route path="/status" element={<Status />} />
      <Route path="/files" element={<FileManager />} />
      <Route path="/search" element={<Search />} />
      <Route path="/backup" element={<Backup />} />
      <Route path="/network" element={<Network />} />
      <Route path="/sleep" element={<Sleep />} />
      <Route path="/soundcheck" element={<SoundCheck />} />
      <Route path="/mini" element={<Mini />} />
      <Route path="/memories" element={<Memories />} />
      <Route path="/organiser" element={<Organiser />} />
      <Route path="/schedules" element={<Schedules />} />
      <Route path="/studio" element={<Studio />} />
      <Route path="/modes" element={<Modes />} />
      <Route path="/intelligence" element={<Intelligence />} />
      <Route path="/share" element={<Share />} />
      <Route path="/music-discovery" element={<MusicDiscovery />} />
      <Route path="/personalise" element={<Personalise />} />
    </>
  )

  return (
    <div className="app-shell">
      <Routes>
        <Route path="/video/:id" element={<VideoPlayerPage />} />
        <Route path="/driving" element={<Driving />} />
        <Route path="*" element={
          <>
            <TopBar />
            <div className="content">
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/music" element={<Music />} />
                <Route path="/videos" element={<Videos />} />
                <Route path="/playlists" element={<Playlists />} />
                <Route path="/settings" element={<Settings />} />
                {routes}
              </Routes>
            </div>
            <AudioEngine />
            <DeviceScanner />
            <DeviceOnboarding />
            <MediaAutoScanner />
            <QuickControl />
            <Scheduler />
            <FloatingVideo />
            <PlayerBar onOpenFull={() => setShowFullPlayer(true)} />
            <BottomNav />
            {showFullPlayer && <AudioPlayerFull onClose={() => setShowFullPlayer(false)} />}</>
        } />
      </Routes>
    </div>
  )
}

function TopBar() {
  const [q, setQ] = useState('')
  const navigate = useNavigate()
  const go = () => navigate(q.trim() ? '/search?q=' + encodeURIComponent(q.trim()) : '/search')
  return (
    <div className="topbar">
      <div className="logo" style={{ cursor: 'pointer' }} onClick={() => navigate('/')}>
        <div className="logo-mark">▶</div>
        <span>PLAYORA</span>
      </div>
      <div className="searchbar">
        <button onClick={go} aria-label="Open advanced search" style={{ display: 'grid', placeItems: 'center' }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        </button>
        <input
          placeholder="Search music, videos, playlists…"
          value={q}
          onChange={e => setQ(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') go() }}
        />
      </div>
      <button className="btn btn-ghost" onClick={() => navigate('/settings')} style={{ padding: '6px 10px' }} aria-label="Settings" title="Settings"><SettingsIcon size={16} /> Settings</button>
    </div>
  )
}
