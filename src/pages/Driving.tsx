import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store'
import { formatTime } from '../utils/format'
import { hasNative, isNative, nativePlatform } from '../utils/native'
import { Play, Pause, SkipBack, SkipForward, Mic, MicOff, Volume2, Volume1, ArrowLeft, Moon, Heart, ShieldCheck } from 'lucide-react'

type SpeechRec = any

function getRecognition(): SpeechRec | null {
  const w = window as any
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition
  if (!Ctor) return null
  try {
    const r = new Ctor()
    r.continuous = true
    r.interimResults = false
    r.lang = 'en-US'
    return r
  } catch { return null }
}

const speechSupported = () => typeof window !== 'undefined' && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)

export default function Driving() {
  const navigate = useNavigate()
  const player = useStore(s => s.player)
  const track = useStore(s => s.tracks.find(t => t.id === player.currentTrackId) || null)
  const tracks = useStore(s => s.tracks)
  const settings = useStore(s => s.settings)
  const setSettings = useStore(s => s.setSettings)
  const togglePlay = useStore(s => s.togglePlay)
  const next = useStore(s => s.next)
  const prev = useStore(s => s.prev)
  const playTrack = useStore(s => s.playTrack)
  const toggleFav = useStore(s => s.toggleFavoriteTrack)

  const [listening, setListening] = useState(false)
  const [heard, setHeard] = useState('')
  const [reply, setReply] = useState('')
  const [wake, setWake] = useState(false)
  const recRef = useRef<SpeechRec | null>(null)
  const wantListen = useRef(false)

  const say = (text: string) => {
    setReply(text)
    try {
      if ('speechSynthesis' in window) {
        const u = new SpeechSynthesisUtterance(text)
        u.rate = 1.05
        window.speechSynthesis.cancel()
        window.speechSynthesis.speak(u)
      }
    } catch {}
  }

  const handleCommand = (raw: string) => {
    const text = raw.toLowerCase().trim()
    setHeard(raw)
    if (!text) return
    const st = useStore.getState()
    if (/\b(next|skip|forward)\b/.test(text)) { st.next(); say('Next track'); return }
    if (/\b(previous|back|last)\b/.test(text)) { st.prev(); say('Previous track'); return }
    if (/\b(pause|stop)\b/.test(text)) { st.setIsPlaying(false); say('Paused'); return }
    if (/\b(resume|play|continue)\b/.test(text) && !/\bplay .+\b/.test(text.replace(/^play$/, ''))) {
      if (st.player.currentTrackId) { st.setIsPlaying(true); say('Playing'); return }
    }
    if (/\b(volume up|louder|turn it up|increase volume)\b/.test(text)) {
      const v = Math.min(1, +(st.settings.volume + 0.1).toFixed(2)); st.setSettings({ volume: v }); say('Volume ' + Math.round(v * 100) + ' percent'); return
    }
    if (/\b(volume down|quieter|turn it down|lower volume)\b/.test(text)) {
      const v = Math.max(0, +(st.settings.volume - 0.1).toFixed(2)); st.setSettings({ volume: v }); say('Volume ' + Math.round(v * 100) + ' percent'); return
    }
    if (/\b(favourite|favorite)\b/.test(text) && st.player.currentTrackId) {
      st.toggleFavoriteTrack(st.player.currentTrackId); say('Favourite toggled'); return
    }
    if (/\b(sleep|bedtime)\b/.test(text)) { st.setSettings({ sleepTimerMinutes: 15 }); say('Sleep timer set to 15 minutes'); return }
    const playMatch = text.match(/^(?:play|put on|start)\s+(.+)$/)
    if (playMatch) {
      const q = playMatch[1].replace(/[.!?]+$/, '').trim()
      const hits = st.tracks.filter(t => `${t.name} ${t.artist} ${t.album}`.toLowerCase().includes(q))
      if (hits.length) {
        st.playTrack(hits[0].id, hits.map(h => h.id))
        say('Playing ' + hits[0].name)
      } else say('I could not find ' + q + ' in your library')
      return
    }
    if (/^(play|resume)$/.test(text)) {
      if (st.player.currentTrackId) { st.setIsPlaying(true); say('Playing') } else say('Nothing to play yet. Open Music first.')
      return
    }
    say('Sorry, I did not understand that command')
  }

  const startListening = () => {
    const rec = recRef.current || getRecognition()
    if (!rec) return
    recRef.current = rec
    wantListen.current = true
    rec.onresult = (ev: any) => {
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        if (ev.results[i].isFinal) handleCommand(ev.results[i][0].transcript)
      }
    }
    rec.onerror = (ev: any) => {
      if (ev?.error === 'not-allowed' || ev?.error === 'service-not-allowed') {
        wantListen.current = false
        setListening(false)
        setReply('Voice control needs a microphone permission. Allow microphone access, or use the large buttons.')
      }
    }
    rec.onend = () => {
      if (wantListen.current) {
        try { rec.start() } catch { setTimeout(() => { if (wantListen.current) { try { rec.start() } catch {} } }, 600) }
      }
    }
    try { rec.start(); setListening(true); setReply('Listening… say "next", "pause", "play <song>"') } catch { setReply('Voice control could not start. Try again.') }
  }

  const stopListening = () => {
    wantListen.current = false
    setListening(false)
    try { recRef.current?.stop() } catch {}
  }

  // native driving mode + screen wake lock
  useEffect(() => {
    if (hasNative('setDrivingMode')) void (window as any).PlayoraNative.setDrivingMode(true)
    let sentinel: any = null
    const reqWake = async () => {
      try {
        const wl = (navigator as any).wakeLock
        if (wl?.request) { sentinel = await wl.request('screen'); setWake(true) }
      } catch { setWake(false) }
    }
    void reqWake()
    const onVis = () => { if (document.visibilityState === 'visible') void reqWake() }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      if (hasNative('setDrivingMode')) void (window as any).PlayoraNative.setDrivingMode(false)
      try { sentinel?.release?.() } catch {}
      wantListen.current = false
      try { recRef.current?.stop() } catch {}
      try { window.speechSynthesis?.cancel() } catch {}
    }
  }, [])

  const btn: React.CSSProperties = { borderRadius: 24, display: 'grid', placeItems: 'center', color: 'white', fontWeight: 700 }

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 70, background: 'radial-gradient(circle at 50% 0%, #1b1338, #05050a 70%)', color: '#fff', display: 'flex', flexDirection: 'column', padding: 18, overflowY: 'auto' }}>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
        <button className="btn btn-ghost" style={{ color: '#fff', background: 'rgba(255,255,255,.12)' }} onClick={() => navigate(-1)}><ArrowLeft size={18} /> Exit driving mode</button>
        <div style={{ fontSize: 12, opacity: 0.75 }}>{isNative() ? `Native driving bridge (${nativePlatform()})` : 'Web driving mode · Android Auto needs the native build'}</div>
      </div>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', maxWidth: 620, width: '100%', margin: '0 auto' }}>
        <div style={{ textAlign: 'center', marginBottom: 18 }}>
          <div style={{ width: 170, height: 170, borderRadius: 28, margin: '0 auto 14px', overflow: 'hidden', background: 'linear-gradient(135deg,#2a1a4a,#1a2a4a)', display: 'grid', placeItems: 'center', boxShadow: '0 0 44px rgba(124,58,237,.45)' }}>
            {track?.cover ? <img src={track.cover} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ fontSize: 64 }}>♪</span>}
          </div>
          <div style={{ fontSize: 26, fontWeight: 800, lineHeight: 1.2 }}>{track ? track.name : 'Nothing is playing'}</div>
          <div style={{ fontSize: 16, opacity: 0.8, marginTop: 4 }}>{track ? track.artist : 'Open Music or the File Manager to start'}</div>
          {track && <div style={{ fontSize: 13, opacity: 0.6, marginTop: 4 }}>{formatTime(player.position)} / {formatTime(player.duration)}</div>}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr 1fr', gap: 14, marginBottom: 16 }}>
          <button aria-label="Previous" onClick={prev} style={{ ...btn, height: 110, background: 'rgba(255,255,255,.1)' }}><SkipBack size={44} /></button>
          <button aria-label={player.isPlaying ? 'Pause' : 'Play'} onClick={togglePlay} style={{ ...btn, height: 110, background: 'linear-gradient(135deg,#7c3aed,#3b82f6)', boxShadow: '0 0 30px rgba(124,58,237,.6)' }}>
            {player.isPlaying ? <Pause size={54} /> : <Play size={54} />}
          </button>
          <button aria-label="Next" onClick={next} style={{ ...btn, height: 110, background: 'rgba(255,255,255,.1)' }}><SkipForward size={44} /></button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 16 }}>
          <button onClick={() => setSettings({ volume: Math.max(0, +(settings.volume - 0.1).toFixed(2)) })} style={{ ...btn, height: 70, background: 'rgba(255,255,255,.1)', display: 'flex', gap: 10 }}>
            <Volume1 size={28} /> Volume down
          </button>
          <button onClick={() => setSettings({ volume: Math.min(1, +(settings.volume + 0.1).toFixed(2)) })} style={{ ...btn, height: 70, background: 'rgba(255,255,255,.1)', display: 'flex', gap: 10 }}>
            <Volume2 size={28} /> Volume up
          </button>
          <button onClick={() => track && toggleFav(track.id)} style={{ ...btn, height: 64, background: 'rgba(255,255,255,.08)', display: 'flex', gap: 10, opacity: track ? 1 : 0.4 }}>
            <Heart size={24} fill={track?.favorite ? 'currentColor' : 'none'} /> Favourite
          </button>
          <button onClick={() => setSettings({ sleepTimerMinutes: settings.sleepTimerMinutes ? null : 15 })} style={{ ...btn, height: 64, background: 'rgba(255,255,255,.08)', display: 'flex', gap: 10 }}>
            <Moon size={24} /> {settings.sleepTimerMinutes ? `Sleep: ${settings.sleepTimerMinutes} min` : 'Sleep 15 min'}
          </button>
        </div>

        <div style={{ background: 'rgba(255,255,255,.08)', borderRadius: 20, padding: 14 }}>
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ fontSize: 14 }}><Mic size={16} style={{ verticalAlign: 'middle' }} /> Voice commands</div>
            {speechSupported() ? (
              <button onClick={listening ? stopListening : startListening} style={{ ...btn, height: 54, padding: '0 22px', display: 'flex', gap: 10, background: listening ? '#dc2626' : 'linear-gradient(135deg,#7c3aed,#3b82f6)' }}>
                {listening ? <MicOff size={22} /> : <Mic size={22} />} {listening ? 'Stop listening' : 'Start voice control'}
              </button>
            ) : (
              <span style={{ fontSize: 12, opacity: 0.75 }}>Voice recognition is not available in this browser. Use Chrome or Edge on Android, or the native build.</span>
            )}
          </div>
          {heard && <div style={{ marginTop: 8, fontSize: 13, opacity: 0.85 }}>Heard: “{heard}”</div>}
          {reply && <div style={{ marginTop: 4, fontSize: 13, color: '#c4b5fd' }}>{reply}</div>}
          <div style={{ marginTop: 8, fontSize: 11, opacity: 0.65 }}>
            Try: “next”, “previous”, “pause”, “play”, “volume up”, “volume down”, “play” plus a song name, “favourite”, “sleep”. Voice is processed by your browser or device speech service. Audio stays on this device unless the browser sends it for recognition.
          </div>
        </div>

        <div className="row" style={{ gap: 8, marginTop: 12, fontSize: 11, opacity: 0.7, flexWrap: 'wrap' }}>
          <ShieldCheck size={13} /> Bluetooth headset buttons use Media Session. Keep your eyes on the road and use voice or steering-wheel controls when driving.
          {wake && <span>· Screen wake lock is on</span>}
          {hasNative('setDrivingMode') && <span>· Native driving interface is on</span>}
        </div>

        {tracks.length === 0 && (
          <div style={{ marginTop: 12, fontSize: 13, textAlign: 'center', opacity: 0.8 }}>Your library is empty. Exit driving mode and add music in the File Manager.</div>
        )}
        {tracks.length > 0 && !track && (
          <button className="btn btn-primary" style={{ marginTop: 12, justifyContent: 'center' }} onClick={() => playTrack(tracks[0].id, tracks.slice(0, 100).map(t => t.id))}>
            <Play size={16} /> Play my library
          </button>
        )}
      </div>
    </div>
  )
}
