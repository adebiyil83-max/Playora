import { useEffect, useRef, useState } from 'react'
import { Routes, Route, useNavigate, useLocation, Navigate } from 'react-router-dom'
import { useStore } from './store'
import BottomNav from './components/BottomNav'
import PlayerBar from './components/PlayerBar'
import Home from './pages/Home'
import Music from './pages/Music'
import Videos from './pages/Videos'
import Photos from './pages/Photos'
import Playlists from './pages/Playlists'
import Settings from './pages/Settings'
import AudioPlayerFull, { type PlayerTab } from './components/AudioPlayerFull'
import ArtworkEnricher from './components/ArtworkEnricher'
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
import Favourites from './pages/Favourites'
import FolderPage from './pages/FolderPage'
import { ensureDefaultProfile } from './utils/userProfiles'
import { hasNative, nativeSetImmersive, nativeSetOrientation, nativeSetVideoEdgeToEdge } from './utils/native'
import SplashScreen from './components/SplashScreen'
import { hydrateCachedThumbnails } from './utils/nativeMedia'

export default function App() {
  // Narrow subscriptions: a volume or subtitle change must not reload the complete page tree.
  const appLock = useStore(s => s.settings.appLock)
  const appLockPin = useStore(s => s.settings.appLockPin)
  const theme = useStore(s => s.settings.theme)
  const accent = useStore(s => s.settings.accent)
  const fontScale = useStore(s => s.settings.fontScale)
  const customAccent = useStore(s => s.settings.customAccent)
  const lowMemoryMode = useStore(s => s.settings.lowMemoryMode)
  const [fullPlayerTab, setFullPlayerTab] = useState<PlayerTab | null>(null)
  const [unlocked, setUnlocked] = useState(false)
  const [showSplash, setShowSplash] = useState(true)
  const location = useLocation()
  const lockActive = !!appLock && /^\d{4,6}$/.test(appLockPin || '') && !unlocked

  // Smart Home remote control: another PLAYORA tab/window sends play, pause, next, prev, volume.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return
    let ch: BroadcastChannel | null = null
    try {
      ch = new BroadcastChannel('playora-room')
      ch.onmessage = (e) => {
        const cmd = String(e.data || '')
        const st = useStore.getState()
        if (cmd === 'play') st.setIsPlaying(true)
        else if (cmd === 'pause') st.setIsPlaying(false)
        else if (cmd === 'next') st.next()
        else if (cmd === 'prev') st.prev()
        else if (cmd === 'vol+') st.setSettings({ volume: Math.min(1, Math.round((st.settings.volume + 0.05) * 100) / 100) })
        else if (cmd === 'vol-') st.setSettings({ volume: Math.max(0, Math.round((st.settings.volume - 0.05) * 100) / 100) })
      }
    } catch { /* ignore */ }
    return () => { try { ch?.close() } catch { /* ignore */ } }
  }, [])

  // Outside the video player: show the Android system bars and keep the app in portrait.
  // The player turns immersive mode on and restores these when it closes.
  useEffect(() => {
    if (/^\/video\//.test(location.pathname)) return
    if (hasNative('setImmersive')) { try { nativeSetImmersive(false) } catch { /* ignore */ } }
    if (hasNative('setVideoEdgeToEdge')) { try { nativeSetVideoEdgeToEdge(false) } catch { /* ignore */ } }
    if (hasNative('setOrientation')) { try { nativeSetOrientation('default') } catch { /* ignore */ } }
    // Leaving the player: clear the video-only insets so the normal page layout has no extra padding
    // or empty strip at the screen edge, then ask the page to measure the window again.
    const root = document.documentElement
    root.style.setProperty('--vp-inset-top', '0px')
    root.style.setProperty('--vp-inset-bottom', '0px')
    root.style.setProperty('--vp-inset-left', '0px')
    root.style.setProperty('--vp-inset-right', '0px')
    root.classList.remove('in-video-player')
    const t1 = window.setTimeout(() => { try { window.dispatchEvent(new Event('resize')) } catch { /* ignore */ } }, 60)
    const t2 = window.setTimeout(() => { try { window.dispatchEvent(new Event('resize')) } catch { /* ignore */ } }, 320)
    return () => { window.clearTimeout(t1); window.clearTimeout(t2) }
  }, [location.pathname])

  // Show cached movie thumbnails immediately at start, in small background chunks.
  useEffect(() => {
    const t = window.setTimeout(() => { void hydrateCachedThumbnails().catch(() => { /* ignore */ }) }, 900)
    return () => window.clearTimeout(t)
  }, [])

  // Real system bar insets from the Android shell (CSS pixels), used when the video player draws
  // edge-to-edge behind the transparent status bar. They only affect the player controls.
  useEffect(() => {
    const w = window as any
    const apply = (top: number, bottom: number, left: number, right: number) => {
      const root = document.documentElement
      root.style.setProperty('--vp-inset-top', Math.max(0, Number(top) || 0) + 'px')
      root.style.setProperty('--vp-inset-bottom', Math.max(0, Number(bottom) || 0) + 'px')
      root.style.setProperty('--vp-inset-left', Math.max(0, Number(left) || 0) + 'px')
      root.style.setProperty('--vp-inset-right', Math.max(0, Number(right) || 0) + 'px')
    }
    w.__playoraInsets = apply
    return () => { if (w.__playoraInsets === apply) delete w.__playoraInsets }
  }, [])

  useEffect(() => {
    // make sure a user profile exists for the multi-profile feature (does not change data)
    try { ensureDefaultProfile() } catch {}
  }, [])

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    document.documentElement.setAttribute('data-accent', accent)
    document.documentElement.style.fontSize = (16 * (fontScale || 1)) + 'px'
  }, [theme, accent, fontScale])

  // custom accent colour from PLAYORA Personalise
  useEffect(() => {
    const root = document.documentElement
    if (customAccent && /^#[0-9a-fA-F]{6}$/.test(customAccent)) {
      root.style.setProperty('--accent', customAccent)
      root.style.setProperty('--accent-glow', customAccent + '59')
    } else {
      root.style.removeProperty('--accent')
      root.style.removeProperty('--accent-glow')
    }
  }, [customAccent])

  // low-memory mode: reduce animations
  useEffect(() => {
    document.documentElement.classList.toggle('low-mem', !!lowMemoryMode)
  }, [lowMemoryMode])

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

  const splash = showSplash ? <SplashScreen onDone={() => setShowSplash(false)} /> : null

  if (lockActive) return <>{splash}<AppLock pin={appLockPin} onUnlock={() => setUnlocked(true)} /></>

  return (
    <>
    {splash}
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
                <Route path="/photos" element={<Photos />} />
                <Route path="/playlists" element={<Playlists />} />
                <Route path="/favourites" element={<Favourites />} />
                <Route path="/folders/:key" element={<FolderPage />} />
                <Route path="/settings" element={<Settings />} />
                {routes}
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </div>
            <AudioEngine />
            <ArtworkEnricher />
            <DeviceScanner />
            <DeviceOnboarding />
            <MediaAutoScanner />
            <QuickControl />
            <Scheduler />
            <FloatingVideo />
            <PlayerBar onOpenFull={(tab) => setFullPlayerTab(tab || 'player')} />
            <BottomNav />
            {fullPlayerTab && <AudioPlayerFull initialTab={fullPlayerTab} onClose={() => setFullPlayerTab(null)} />}</>
        } />
      </Routes>
    </div>
    </>
  )
}

function AppLock({ pin, onUnlock }: { pin: string; onUnlock: () => void }) {
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => { inputRef.current?.focus() }, [])
  const tryUnlock = () => {
    if (value === pin) { onUnlock(); return }
    setError('Wrong PIN. Try again.')
    setValue('')
  }
  return (
    <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 20 }}>
      <div className="card" style={{ width: 'min(360px, 100%)', textAlign: 'center', padding: 24 }}>
        <div className="logo" style={{ justifyContent: 'center', marginBottom: 6 }}><span>PLAYORA</span></div>
        <div style={{ fontSize: 13, color: 'var(--fg-muted)', marginBottom: 14 }}>App lock is on. Enter your PIN to continue.</div>
        <input
          ref={inputRef}
          className="input"
          type="password"
          inputMode="numeric"
          maxLength={6}
          value={value}
          placeholder="PIN"
          aria-label="App lock PIN"
          onChange={e => { setValue(e.target.value.replace(/\D/g, '').slice(0, 6)); setError('') }}
          onKeyDown={e => { if (e.key === 'Enter') tryUnlock() }}
          style={{ textAlign: 'center', letterSpacing: 6, marginBottom: 10 }}
        />
        {error && <div style={{ fontSize: 12, color: 'var(--danger)', marginBottom: 8 }} role="alert">{error}</div>}
        <button type="button" className="btn btn-primary" style={{ width: '100%', justifyContent: 'center' }} onClick={tryUnlock} disabled={value.length < 4}>Unlock</button>
      </div>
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
        <div className="logo-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18"><path d="M8.2 5.2v13.6L19.4 12z" fill="#fff"/></svg><i /></div>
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
      <button className="btn btn-ghost" onClick={() => navigate('/settings')} style={{ padding: '6px 10px', display: 'inline-flex', alignItems: 'center', gap: 5 }} aria-label="Open Settings" title="Settings">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
        Settings
      </button>
    </div>
  )
}
