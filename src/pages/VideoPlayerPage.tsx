import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useStore } from '../store'
import { formatTime, parseSrt } from '../utils/format'
import { nextEpisode, previousEpisode, seriesInfoOf, episodeLabel } from '../utils/videoOrg'
import { isRemotePlaybackSupported } from '../utils/network'
import { hasNative, nativeCast } from '../utils/native'
import {
  X, Play, Pause, Maximize, Minimize, Lock, Unlock, Settings as Gear, RotateCcw, Subtitles as SubIcon,
  AudioLines, CheckCircle2, Circle, BookmarkPlus, Bookmark, SkipForward, SkipBack, Cast, ListVideo, Camera,
  PictureInPicture2, Layers, Moon, Repeat, SlidersHorizontal, FlipHorizontal, Smartphone,
  VolumeX, Volume2, Headphones, Gauge, Rewind, FastForward, Monitor, AlignLeft, Info,
} from 'lucide-react'

type Cue = { start: number; end: number; text: string }

export default function VideoPlayerPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const video = useStore(s => s.videos.find(v => v.id === id) || null)
  const videos = useStore(s => s.videos)
  const allBookmarks = useStore(s => s.videoBookmarks)
  const addVideoBookmark = useStore(s => s.addVideoBookmark)
  const removeVideoBookmark = useStore(s => s.removeVideoBookmark)
  const toggleWatched = useStore(s => s.toggleVideoWatched)
  const updateVideo = useStore(s => s.updateVideo)
  const playVideo = useStore(s => s.playVideo)
  const settings = useStore(s => s.settings)
  const setSettings = useStore(s => s.setSettings)
  const setFloatingVideo = useStore(s => s.setFloatingVideo)
  const vref = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState(0)
  const [speed, setSpeed] = useState(1)
  const [showControls, setShowControls] = useState(true)
  const [locked, setLocked] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [subtitleText, setSubtitleText] = useState('')
  const [showSettings, setShowSettings] = useState(false)
  const [cinema, setCinema] = useState(false)
  const [captureMsg, setCaptureMsg] = useState('')
  const [resumePrompt, setResumePrompt] = useState<number | null>(null)
  const vc = settings.videoColour
  const sp = settings.subtitlePrefs
  const [activeSub, setActiveSub] = useState<string>('')
  const [audioTracks, setAudioTracks] = useState<{ index: number; label: string }[]>([])
  const [activeAudio, setActiveAudio] = useState(0)
  const [mediaError, setMediaError] = useState('')
  const [nextUp, setNextUp] = useState<{ id: string; label: string } | null>(null)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [castNote, setCastNote] = useState('')
  const [nightMode, setNightMode] = useState(false)
  const [mirror, setMirror] = useState(false)
  const [aspect, setAspect] = useState<'contain' | 'cover' | 'fill'>('contain')
  const [muted, setMuted] = useState(false)
  const [bgPlay, setBgPlay] = useState(false)
  const [abA, setAbA] = useState<number | null>(null)
  const [abB, setAbB] = useState<number | null>(null)
  const [showInfo, setShowInfo] = useState(false)
  const [showFeatures, setShowFeatures] = useState(false)
  const [vol, setVol] = useState(1)
  const [bassBoost, setBassBoost] = useState(0)
  const [showEq, setShowEq] = useState(false)
  const audioCtxRef = useRef<any>(null)
  const audioSourceRef = useRef<any>(null)
  const audioBassRef = useRef<any>(null)
  const audioGainRef = useRef<any>(null)
  const cuesRef = useRef<Cue[]>([])
  const hideTimer = useRef<any>(null)
  const lastSaveRef = useRef(0)
  const touchStart = useRef<{ x: number; y: number } | null>(null)
  const normalSpeedRef = useRef(1)
  const pressRegionRef = useRef<'left' | 'center' | 'right'>('center')
  const holdTimerRef = useRef<any>(null)
  const isHoldingRef = useRef(false)
  const pendingSingleRef = useRef<any>(null)
  const lastTapRef = useRef<{ time: number; region: 'left' | 'center' | 'right' } | null>(null)

  const bookmarks = useMemo(() => allBookmarks.filter(b => b.videoId === id).sort((a, b) => a.time - b.time), [allBookmarks, id])
  const series = useMemo(() => (video ? seriesInfoOf(video) : null), [video?.id, video?.name])
  const prevEp = useMemo(() => (video ? previousEpisode(videos, video) : null), [video?.id, videos])
  const nextEp = useMemo(() => (video ? nextEpisode(videos, video) : null), [video?.id, videos])
  const castSupported = isRemotePlaybackSupported() || hasNative('cast')

  // subtitle options: auto-detected sibling subtitles + any manually chosen one
  const subtitleOptions: { name: string; url: string }[] = (() => {
    if (!video) return []
    const list = [...(video.availableSubtitles || [])]
    if (video.subtitleUrl && !list.some(s => s.url === video.subtitleUrl)) {
      list.unshift({ name: video.subtitleName || 'Selected subtitle', url: video.subtitleUrl })
    }
    return list
  })()

  // load cues when the active subtitle changes
  useEffect(() => {
    cuesRef.current = []
    setSubtitleText('')
    if (!activeSub) return
    let alive = true
    fetch(activeSub)
      .then(r => r.text())
      .then(t => { if (alive) cuesRef.current = parseSrt(t) })
      .catch(() => {})
    return () => { alive = false }
  }, [activeSub])

  const goToVideo = (targetId: string) => {
    const cur = useStore.getState().videos.find(v => v.id === video?.id)
    if (cur && !cur.watched) updateVideo(cur.id, { watched: true, position: 0, lastWatchedAt: Date.now() })
    setNextUp(null); setCountdown(null)
    playVideo(targetId)
    navigate('/video/' + targetId, { replace: true })
  }

  useEffect(() => {
    if (!video) return
    const v = vref.current
    if (!v) return
    v.src = video.url
    setMediaError('')
    setPlaying(false)
    setPosition(video.position || 0)
    setResumePrompt(null)
    setActiveSub(video.subtitleUrl || '')
    setAudioTracks([])
    cuesRef.current = []
    setNextUp(null); setCountdown(null); setCastNote('')
    v.load()
    const videoId = video.id
    const onMeta = () => {
      const d = v.duration || 0
      setDuration(d)
      const at = (v as any).audioTracks
      if (at && at.length > 0) {
        const list: { index: number; label: string }[] = []
        let enabled = 0
        for (let i = 0; i < at.length; i++) {
          list.push({ index: i, label: at[i].label || at[i].language || 'Audio ' + (i + 1) })
          if (at[i].enabled) enabled = i
        }
        setAudioTracks(list)
        setActiveAudio(enabled)
      }
      if (video.position > 3 && (!d || video.position < d - 2)) {
        v.currentTime = video.position
        setResumePrompt(video.position)
      } else {
        v.play().then(() => setPlaying(true)).catch(() => {})
      }
    }
    const onTime = () => {
      const t = v.currentTime
      setPosition(t)
      const curSettings = useStore.getState().settings
      const off = (curSettings.subtitleOffset || 0) - (curSettings.videoAudioOffsetMs || 0) / 1000
      const cue = cuesRef.current.find(c => t >= c.start + off && t <= c.end + off)
      setSubtitleText(cue ? cue.text : '')
      const now = Date.now()
      if (now - lastSaveRef.current > 2000) {
        lastSaveRef.current = now
        updateVideo(videoId, { position: t, lastWatchedAt: now })
      }
    }
    const onEnd = () => {
      setPlaying(false)
      updateVideo(videoId, { position: 0, watched: true, lastWatchedAt: Date.now() })
      const st = useStore.getState()
      const cur = st.videos.find(x => x.id === videoId)
      const nxt = cur ? nextEpisode(st.videos, cur) : null
      if (nxt && st.settings.autoNextEpisode) {
        const info = seriesInfoOf(nxt)
        setNextUp({ id: nxt.id, label: info ? episodeLabel(nxt) + ' · ' + nxt.name.replace(/\.[^.]+$/, '') : nxt.name })
        setCountdown(8)
      }
    }
    const onErr = () => { setPlaying(false); setMediaError('This file cannot be decoded by this browser. The format may be unsupported here.') }
    v.addEventListener('loadedmetadata', onMeta)
    v.addEventListener('timeupdate', onTime)
    v.addEventListener('ended', onEnd)
    v.addEventListener('error', onErr)
    return () => {
      v.removeEventListener('loadedmetadata', onMeta)
      v.removeEventListener('timeupdate', onTime)
      v.removeEventListener('ended', onEnd)
      v.removeEventListener('error', onErr)
      if (v.currentTime > 0) updateVideo(videoId, { position: v.currentTime, lastWatchedAt: Date.now() })
      try { v.pause(); v.removeAttribute('src'); v.load() } catch {}
    }
  }, [video?.id])

  // next-episode countdown
  useEffect(() => {
    if (nextUp === null || countdown === null) return
    if (countdown <= 0) { goToVideo(nextUp.id); return }
    const t = window.setTimeout(() => setCountdown(c => (c === null ? null : c - 1)), 1000)
    return () => window.clearTimeout(t)
  }, [nextUp, countdown])

  useEffect(() => { if (vref.current) vref.current.playbackRate = speed; normalSpeedRef.current = speed }, [speed])

  if (!video) {
    return <div className="empty"><h3>Video not found</h3><button className="btn btn-primary" onClick={() => navigate('/videos')}>Back</button></div>
  }

  const togglePlay = () => {
    const v = vref.current
    if (!v) return
    if (v.paused) { v.play().then(() => setPlaying(true)).catch(() => {}); setResumePrompt(null) } else { v.pause(); setPlaying(false) }
  }

  const resume = (from: number) => {
    const v = vref.current
    if (!v) return
    v.currentTime = from
    setResumePrompt(null)
    v.play().then(() => setPlaying(true)).catch(() => {})
  }

  const toggleFullscreen = () => {
    const el = vref.current?.parentElement
    if (!el) return
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().then(() => setFullscreen(true)).catch(() => {})
    } else {
      document.exitFullscreen?.().then(() => setFullscreen(false)).catch(() => {})
    }
  }

  const togglePip = async () => {
    const v = vref.current as any
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture()
      else await v.requestPictureInPicture()
    } catch { setCaptureMsg('Picture-in-picture is not available in this browser for this video.') }
  }

  const captureFrame = () => {
    const v = vref.current
    if (!v || !v.videoWidth) { setCaptureMsg('Start the video for a moment, then capture the frame again.'); return }
    try {
      const c = document.createElement('canvas')
      c.width = v.videoWidth; c.height = v.videoHeight
      const ctx = c.getContext('2d')
      if (!ctx) return
      ctx.filter = `brightness(${vc.brightness}) contrast(${vc.contrast}) saturate(${vc.saturation}) hue-rotate(${vc.hue}deg)`
      ctx.drawImage(v, 0, 0, c.width, c.height)
      const a = document.createElement('a')
      a.href = c.toDataURL('image/png')
      a.download = (video.name.replace(/[\\/:*?"<>|]/g, '_') || 'video') + '-' + Math.floor(position) + 's.png'
      a.click()
      setCaptureMsg('Frame saved as a PNG image.')
    } catch { setCaptureMsg('This browser blocked the frame capture.') }
  }

  const floatPlayer = () => {
    const v = vref.current
    if (v) { v.pause(); if (v.currentTime > 0) updateVideo(video.id, { position: v.currentTime, lastWatchedAt: Date.now() }) }
    setPlaying(false)
    setFloatingVideo(video.id)
    navigate('/videos')
  }

  const startCast = async () => {
    setCastNote('')
    if (hasNative('cast')) {
      try { await nativeCast({ action: 'cast', videoId: video.id, title: video.name, url: video.url }); setCastNote('Cast request sent to the native bridge.'); return } catch {}
    }
    const v = vref.current as any
    try {
      if (v?.remote?.prompt) { await v.remote.prompt(); setCastNote('Cast dialog opened. Choose a device.') }
      else setCastNote('Casting is not available in this browser. Use Chrome on a computer, or the native build.')
    } catch (e: any) {
      if (e?.name !== 'AbortError' && e?.name !== 'NotAllowedError') setCastNote('The browser could not open the cast dialog.')
    }
  }

  const seek = (delta: number) => {
    const v = vref.current
    if (!v) return
    v.currentTime = Math.max(0, Math.min(duration, v.currentTime + delta))
  }

  const toggleMute = () => {
    const v = vref.current
    if (!v) return
    v.muted = !v.muted
    setMuted(v.muted)
  }

  const ensureAudioGraph = () => {
    const v = vref.current
    if (!v || audioCtxRef.current) return
    try {
      const ctx = new (window as any).AudioContext()
      const source = ctx.createMediaElementSource(v)
      const bass = ctx.createBiquadFilter(); bass.type = 'lowshelf'; bass.frequency.value = 200
      const gain = ctx.createGain()
      source.connect(bass); bass.connect(gain); gain.connect(ctx.destination)
      audioCtxRef.current = ctx; audioSourceRef.current = source; audioBassRef.current = bass; audioGainRef.current = gain
    } catch {}
  }

  const toggleOrientation = async () => {
    const el = vref.current?.parentElement
    try {
      if (!document.fullscreenElement) await el?.requestFullscreen?.()
      const so: any = (screen as any).orientation
      if (so && typeof so.lock === 'function') await so.lock('landscape').catch(() => {})
      setFullscreen(true)
    } catch {}
  }

  const markA = () => setAbA(position)
  const markB = () => setAbB(position)
  const clearAB = () => { setAbA(null); setAbB(null) }

  const cycleAspect = () => setAspect(a => a === 'contain' ? 'cover' : a === 'cover' ? 'fill' : 'contain')

  const toggleBgPlay = () => setBgPlay(b => !b)

  // A-B loop enforcement
  useEffect(() => {
    const v = vref.current
    if (!v) return
    const onTime = () => {
      if (abA !== null && abB !== null && v.currentTime >= abB) {
        v.currentTime = abA
      }
    }
    v.addEventListener('timeupdate', onTime)
    return () => v.removeEventListener('timeupdate', onTime)
  }, [abA, abB])

  // apply volume/bass to video audio graph
  useEffect(() => {
    if (audioGainRef.current) audioGainRef.current.gain.value = vol
    if (audioBassRef.current) audioBassRef.current.gain.value = bassBoost * 2
    if (vref.current) vref.current.volume = vol
  }, [vol, bassBoost])

  // background play: keep playing when tab hidden if enabled
  useEffect(() => {
    if (!bgPlay) return
    const onVis = () => { /* browser may still pause; attempt resume */
      if (document.visibilityState === 'visible') {
        vref.current?.play().catch(() => {})
      }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [bgPlay])

  // night mode: dim screen
  // (handled in render)

  // apply mirror/aspect to video element
  useEffect(() => {
    const v = vref.current
    if (!v) return
    v.style.transform = mirror ? 'scaleX(-1)' : ''
    v.style.objectFit = aspect === 'fill' ? 'fill' : aspect
  }, [mirror, aspect])

  const resetHide = () => {
    setShowControls(true)
    if (hideTimer.current) clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => { if (!vref.current?.paused) setShowControls(false) }, 3000)
  }

  const regionOf = (x: number) => {
    const w = window.innerWidth
    if (x < w / 3) return 'left'
    if (x > (2 * w) / 3) return 'right'
    return 'center'
  }

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0]
    touchStart.current = { x: t.clientX, y: t.clientY }
    pressRegionRef.current = regionOf(t.clientX)
    isHoldingRef.current = false
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current)
    holdTimerRef.current = setTimeout(() => {
      isHoldingRef.current = true
      // hold to play at 2x
      if (vref.current) vref.current.playbackRate = 2
      setSpeed(2)
    }, 400)
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    if (holdTimerRef.current) { clearTimeout(holdTimerRef.current); holdTimerRef.current = null }
    if (!touchStart.current) return
    const t = e.changedTouches[0]
    const dx = t.clientX - touchStart.current.x
    const dy = t.clientY - touchStart.current.y
    const region = pressRegionRef.current
    const wasHolding = isHoldingRef.current
    isHoldingRef.current = false
    touchStart.current = null
    if (wasHolding) {
      // restore previous speed
      const prev = normalSpeedRef.current
      setSpeed(prev)
      if (vref.current) vref.current.playbackRate = prev
      return
    }
    // ignore swipes for tap detection
    if (Math.abs(dx) > 12 || Math.abs(dy) > 12) {
      if (useStore.getState().settings.gestures?.swipeSeek && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) seek(dx > 0 ? 10 : -10)
      return
    }
    // tap / double-tap detection
    const now = Date.now()
    const prev = lastTapRef.current
    if (prev && now - prev.time < 300 && prev.region === region) {
      // double tap
      lastTapRef.current = null
      if (pendingSingleRef.current) { clearTimeout(pendingSingleRef.current); pendingSingleRef.current = null }
      if (locked) return
      if (region === 'center') togglePlay()
      else if (region === 'left') seek(-10)
      else seek(10)
      return
    }
    lastTapRef.current = { time: now, region }
    if (pendingSingleRef.current) clearTimeout(pendingSingleRef.current)
    pendingSingleRef.current = setTimeout(() => {
      // single tap: show/hide controls only (never pause)
      setShowControls(s => {
        const next = !s
        if (next) setTimeout(resetHide, 0)
        else if (hideTimer.current) clearTimeout(hideTimer.current)
        return next
      })
      pendingSingleRef.current = null
    }, 300)
  }

  const handleSubtitleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (!f) return
    const url = URL.createObjectURL(f)
    const list = [...(video.availableSubtitles || []), { name: f.name, url }]
    updateVideo(video.id, { subtitleUrl: url, subtitleName: f.name, availableSubtitles: list })
    setActiveSub(url)
    e.target.value = ''
  }

  const chooseSubtitle = (url: string) => {
    setActiveSub(url)
    const opt = subtitleOptions.find(s => s.url === url)
    updateVideo(video.id, { subtitleUrl: url || null, subtitleName: opt?.name })
  }

  const chooseAudio = (index: number) => {
    const v = vref.current as any
    const at = v?.audioTracks
    if (!at || at.length <= index) return
    for (let i = 0; i < at.length; i++) at[i].enabled = i === index
    setActiveAudio(index)
  }

  const jumpTo = (time: number) => {
    const v = vref.current
    if (!v) return
    v.currentTime = Math.max(0, Math.min(duration || time, time))
    setPosition(v.currentTime)
  }

  const close = () => {
    const v = vref.current
    if (v && v.currentTime > 0) updateVideo(video.id, { position: v.currentTime, lastWatchedAt: Date.now() })
    navigate('/videos')
  }

  const lightBtn: React.CSSProperties = { color: 'white' }

  const FeatureBtn = ({ icon: Icon, label, onClick, active }: { icon: any; label: string; onClick: () => void; active?: boolean }) => (
    <button onClick={(e) => { e.stopPropagation(); onClick() }} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, color: '#fff', background: active ? 'rgba(124,58,237,.55)' : 'rgba(255,255,255,.12)', border: 'none', borderRadius: 999, padding: '8px 4px', minWidth: 56, cursor: 'pointer' }}>
      <span style={{ width: 34, height: 34, borderRadius: '50%', display: 'grid', placeItems: 'center', background: active ? 'var(--accent)' : 'rgba(0,0,0,.45)' }}><Icon size={16} /></span>
      <span style={{ fontSize: 10, lineHeight: 1.1, textAlign: 'center' }}>{label}</span>
    </button>
  )

  return (
    <div style={{ background: '#000', minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <div
        className="video-player-wrap"
        style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative', filter: `brightness(${nightMode ? Math.max(0.4, vc.brightness * 0.6) : vc.brightness}) contrast(${vc.contrast}) saturate(${vc.saturation}) hue-rotate(${vc.hue}deg)`, background: cinema ? '#000' : undefined, padding: cinema ? '24px 0' : undefined, touchAction: 'none' }}
        onMouseMove={resetHide}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <video ref={vref} playsInline muted={muted} style={{ width: '100%', maxHeight: cinema ? '68vh' : '80vh', objectFit: aspect === 'fill' ? 'fill' : aspect, transform: mirror ? 'scaleX(-1)' : undefined }} />
        {subtitleText && (
          <div style={{ position: 'absolute', ...(sp.position === 'top' ? { top: 64 } : sp.position === 'center' ? { top: '44%' } : { bottom: 60 }), left: 0, right: 0, textAlign: 'center', color: 'white', fontSize: sp.fontSize, textShadow: '0 2px 4px #000', padding: sp.background ? '4px 10px' : '0 12px', background: sp.background ? 'rgba(0,0,0,.6)' : undefined, margin: sp.background ? '0 18px' : undefined, borderRadius: 6, pointerEvents: 'none', zIndex: 2 }}>
            {subtitleText}
          </div>
        )}
        {mediaError && (
          <div style={{ position: 'absolute', color: 'white', background: 'rgba(0,0,0,.75)', padding: 12, borderRadius: 10, fontSize: 13, maxWidth: 340, textAlign: 'center', zIndex: 3 }}>
            {mediaError}
            <div style={{ marginTop: 8 }}>
              <button className="btn btn-ghost" onClick={(e) => { e.stopPropagation(); close() }} style={{ color: '#fff' }}>Back to videos</button>
            </div>
          </div>
        )}
        {resumePrompt !== null && (
          <div style={{ position: 'absolute', background: 'rgba(0,0,0,.82)', color: '#fff', padding: 16, borderRadius: 12, textAlign: 'center', zIndex: 3 }} onClick={e => e.stopPropagation()}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>Continue watching?</div>
            <div style={{ fontSize: 12, opacity: .8, marginBottom: 10 }}>You stopped at {formatTime(resumePrompt)}</div>
            <div className="row" style={{ gap: 8, justifyContent: 'center' }}>
              <button className="btn btn-primary" onClick={() => resume(resumePrompt)}><Play size={14} /> Resume</button>
              <button className="btn btn-ghost" style={{ color: '#fff' }} onClick={() => resume(0)}><RotateCcw size={14} /> Start over</button>
            </div>
          </div>
        )}
        {nextUp && countdown !== null && (
          <div style={{ position: 'absolute', right: 16, bottom: 76, background: 'rgba(10,10,15,.92)', color: '#fff', padding: 14, borderRadius: 12, zIndex: 4, maxWidth: 320, border: '1px solid var(--accent)' }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 12, opacity: .75, marginBottom: 2 }}><ListVideo size={13} style={{ verticalAlign: 'middle' }} /> Next episode in {countdown}s</div>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>{nextUp.label}</div>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn btn-primary" onClick={() => goToVideo(nextUp.id)}><Play size={14} /> Play now</button>
              <button className="btn btn-ghost" style={{ color: '#fff' }} onClick={() => { setNextUp(null); setCountdown(null) }}>Cancel</button>
            </div>
          </div>
        )}
        {showControls && (
          <>
            <div style={{ position: 'absolute', top: 0, left: 0, right: 0, padding: '10px 14px', background: 'linear-gradient(rgba(0,0,0,.75), transparent)', zIndex: 6, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }} onClick={e => e.stopPropagation()}>
              <span style={{ color: '#fff', fontWeight: 600, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '85%' }}>{video.name}</span>
              <button className="btn-icon" onClick={close} style={{ color: '#fff' }} aria-label="Close player"><X size={18} /></button>
            </div>
            {showFeatures && (
              <div style={{ position: 'absolute', left: 0, right: 0, bottom: 70, background: 'rgba(0,0,0,.78)', padding: 10, zIndex: 5, maxHeight: '42vh', overflowY: 'auto', backdropFilter: 'blur(6px)' }} onClick={e => e.stopPropagation()}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8 }}>
                  <FeatureBtn icon={Moon} label={nightMode ? 'Night ON' : 'Night Mode'} onClick={() => setNightMode(n => !n)} active={nightMode} />
                  <FeatureBtn icon={Repeat} label="A-B Repeat" onClick={() => { if (abA === null) markA(); else if (abB === null) markB(); else clearAB() }} active={abA !== null} />
                  <FeatureBtn icon={Layers} label="Pop-up Play" onClick={floatPlayer} />
                  <FeatureBtn icon={SlidersHorizontal} label="Equalizer" onClick={() => { ensureAudioGraph(); setShowEq(e => !e) }} active={showEq} />
                  <FeatureBtn icon={FlipHorizontal} label={mirror ? 'Unmirror' : 'Mirror'} onClick={() => setMirror(m => !m)} active={mirror} />
                  <FeatureBtn icon={Smartphone} label="Landscape" onClick={toggleOrientation} />
                  <FeatureBtn icon={muted ? VolumeX : Volume2} label={muted ? 'Unmute' : 'Mute'} onClick={toggleMute} active={muted} />
                  <FeatureBtn icon={Headphones} label={bgPlay ? 'BG Play ON' : 'Background Play'} onClick={toggleBgPlay} active={bgPlay} />
                  <FeatureBtn icon={Gauge} label={speed + 'x Speed'} onClick={() => setSpeed(s => s === 2 ? 0.5 : Math.round((s + 0.25) * 100) / 100)} />
                  <FeatureBtn icon={SubIcon} label={activeSub ? 'CC: On' : 'CC: Off'} onClick={() => chooseSubtitle(activeSub ? '' : (subtitleOptions[0]?.url || ''))} active={!!activeSub} />
                  <FeatureBtn icon={AudioLines} label="Audio Track" onClick={() => { if (audioTracks.length > 1) chooseAudio((activeAudio + 1) % audioTracks.length) }} />
                  <FeatureBtn icon={locked ? Unlock : Lock} label={locked ? 'Unlock' : 'Screen Lock'} onClick={() => setLocked(l => !l)} active={locked} />
                  <FeatureBtn icon={Camera} label="Screenshot" onClick={captureFrame} />
                  <FeatureBtn icon={fullscreen ? Minimize : Maximize} label={fullscreen ? 'Exit FS' : 'Fullscreen'} onClick={toggleFullscreen} active={fullscreen} />
                  <FeatureBtn icon={Rewind} label="Seek -10" onClick={() => seek(-10)} />
                  <FeatureBtn icon={FastForward} label="Seek +10" onClick={() => seek(10)} />
                  <FeatureBtn icon={SkipBack} label="Prev Video" onClick={() => { const target = prevEp || videos[Math.max(0, videos.findIndex(v => v.id === video.id) - 1)]; if (target) goToVideo(target.id) }} />
                  <FeatureBtn icon={SkipForward} label="Next Video" onClick={() => { const target = nextEp || videos[Math.min(videos.length - 1, videos.findIndex(v => v.id === video.id) + 1)]; if (target) goToVideo(target.id) }} />
                  <FeatureBtn icon={Monitor} label={'Aspect: ' + aspect} onClick={cycleAspect} />
                  <FeatureBtn icon={AlignLeft} label="Sub Sync +" onClick={() => useStore.getState().setSettings({ subtitleOffset: (useStore.getState().settings.subtitleOffset || 0) + 0.5 })} />
                  <FeatureBtn icon={Info} label="Video Info" onClick={() => setShowInfo(true)} />
                  <FeatureBtn icon={Gear} label="Settings" onClick={() => setShowSettings(s => !s)} />
                </div>
                {showEq && (
                  <div style={{ marginTop: 8, padding: 8, background: 'rgba(0,0,0,.5)', borderRadius: 8 }}>
                    <div style={{ fontSize: 12, color: '#fff', marginBottom: 4 }}>Volume</div>
                    <input className="range" type="range" min={0} max={1} step={0.01} value={vol} onChange={e => setVol(+e.target.value)} style={{ width: '100%' }} />
                    <div style={{ fontSize: 12, color: '#fff', margin: '6px 0 4px' }}>Bass boost</div>
                    <input className="range" type="range" min={0} max={12} step={1} value={bassBoost} onChange={e => setBassBoost(+e.target.value)} style={{ width: '100%' }} />
                  </div>
                )}
                {abA !== null && abB !== null && (
                  <div style={{ marginTop: 6, fontSize: 11, color: '#fff' }}>A-B loop: {formatTime(abA)} → {formatTime(abB)}</div>
                )}
              </div>
            )}
            <div className="video-controls" style={{ opacity: 1, transition: 'opacity .2s' }} onClick={e => e.stopPropagation()}>
              <button className="btn-icon" onClick={togglePlay} style={lightBtn} aria-label="Play or pause">
                {playing ? <Pause /> : <Play />}
              </button>
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <span style={{ color: '#fff', fontSize: 12, minWidth: 40 }}>{formatTime(position)}</span>
                <input className="range" type="range" min={0} max={duration || 0} step={0.1} value={position} aria-label="Seek"
                  onChange={e => { if (vref.current) vref.current.currentTime = +e.target.value }}
                  style={{ flex: 1, background: `linear-gradient(to right, var(--accent) 0%, var(--accent) ${duration > 0 ? (position / duration) * 100 : 0}%, rgba(255,255,255,.22) ${duration > 0 ? (position / duration) * 100 : 0}%, rgba(255,255,255,.22) 100%)` }} />
                <span style={{ color: '#fff', fontSize: 12, minWidth: 40, textAlign: 'right' }}>{formatTime(duration)}</span>
              </div>
              <button className="btn-icon" onClick={() => setShowFeatures(s => !s)} style={lightBtn} title="Shortcuts" aria-label="Shortcuts"><Gear /></button>
              <button className="btn-icon" onClick={togglePip} style={lightBtn} title="Picture in picture" aria-label="Picture in picture"><PictureInPicture2 size={18} /></button>
              <button className="btn-icon" onClick={floatPlayer} style={lightBtn} title="Float this video over other PLAYORA pages" aria-label="Float video"><Layers size={18} /></button>
              {castSupported && <button className="btn-icon" onClick={startCast} style={lightBtn} title="Cast to a device" aria-label="Cast"><Cast size={18} /></button>}
              <button className="btn-icon" onClick={() => setLocked(l => !l)} style={lightBtn} aria-label="Lock controls">
                {locked ? <Lock /> : <Unlock />}
              </button>
              <button className="btn-icon" onClick={toggleFullscreen} style={lightBtn} aria-label="Fullscreen">
                {fullscreen ? <Minimize /> : <Maximize />}
              </button>
              <button className="btn-icon" onClick={close} style={lightBtn} aria-label="Close player">
                <X />
              </button>
            </div>
          </>
        )}

        {showInfo && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.7)', zIndex: 20, display: 'grid', placeItems: 'center' }} onClick={() => setShowInfo(false)}>
            <div style={{ background: 'var(--bg-elev)', color: 'var(--fg)', padding: 16, borderRadius: 12, maxWidth: 420, width: '90%' }} onClick={e => e.stopPropagation()}>
              <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 8 }}>Video information</div>
              <div style={{ fontSize: 13, lineHeight: 1.6 }}>
                <div><strong>Name:</strong> {video.name}</div>
                <div><strong>Duration:</strong> {formatTime(duration || video.duration)}</div>
                <div><strong>Resolution:</strong> {video.width && video.height ? `${video.width}×${video.height}` : 'Unknown'}</div>
                <div><strong>Format:</strong> {video.format || 'Unknown'}</div>
                <div><strong>Size:</strong> {video.size ? (video.size / 1024 / 1024).toFixed(2) + ' MB' : 'Unknown'}</div>
                <div><strong>Folder:</strong> {video.folder}</div>
                <div><strong>Path:</strong> {video.path || '—'}</div>
              </div>
              <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
                <button className="btn btn-primary" onClick={() => setShowInfo(false)}>Close</button>
              </div>
            </div>
          </div>
        )}
      </div>

      {showSettings && (
        <div style={{ padding: 16, background: 'var(--bg-elev)', color: 'var(--fg)' }} onClick={e => e.stopPropagation()}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <strong style={{ fontSize: 14 }}>{video.name}</strong>
            {series && <span className="chip">{series.series} · {episodeLabel(video)}</span>}
            <button className="btn btn-ghost" style={{ marginLeft: 'auto', padding: '6px 10px' }} onClick={() => toggleWatched(video.id)}>
              {video.watched ? <CheckCircle2 size={14} /> : <Circle size={14} />} {video.watched ? 'Watched' : 'Mark watched'}
            </button>
          </div>

          {series && (prevEp || nextEp) && (
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
              {prevEp && <button className="btn btn-ghost" onClick={() => goToVideo(prevEp.id)}><SkipBack size={14} /> Previous: {episodeLabel(prevEp)}</button>}
              {nextEp && <button className="btn btn-ghost" onClick={() => goToVideo(nextEp.id)}><SkipForward size={14} /> Next: {episodeLabel(nextEp)}</button>}
            </div>
          )}

          <div className="row" style={{ marginBottom: 10 }}>
            <label style={{ fontSize: 13 }}>Speed</label>
            <select className="select" style={{ width: 100 }} value={speed} onChange={e => setSpeed(+e.target.value)}>
              {[0.5, 0.75, 1, 1.25, 1.5, 2].map(s => <option key={s} value={s}>{s}x</option>)}
            </select>
          </div>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Video colour and cinema</div>
          {([
            ['Brightness', 'brightness', 0.3, 1.8, 0.05],
            ['Contrast', 'contrast', 0.5, 2, 0.05],
            ['Saturation', 'saturation', 0, 2, 0.05],
            ['Hue', 'hue', -180, 180, 5],
          ] as const).map(([label, key, min, max, step]) => (
            <div key={key} className="row" style={{ marginBottom: 6 }}>
              <label style={{ fontSize: 13, width: 90 }}>{label}</label>
              <input className="range" type="range" min={min} max={max} step={step} value={(vc as any)[key]} onChange={e => setSettings({ videoColour: { ...vc, [key]: +e.target.value } })} style={{ width: 160 }} aria-label={label} />
              <span style={{ fontSize: 11, width: 46 }}>{Number((vc as any)[key]).toFixed(2)}</span>
            </div>
          ))}
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <button className={'chip' + (cinema ? ' active' : '')} onClick={() => setCinema(!cinema)}>Cinema mode</button>
            <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={captureFrame}><Camera size={13} /> Capture frame (PNG)</button>
            <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => setSettings({ videoColour: { brightness: 1, contrast: 1, saturation: 1, hue: 0 } })}>Reset colour</button>
            <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={floatPlayer}>Float over other pages</button>
          </div>
          {captureMsg && <div style={{ fontSize: 12, color: 'var(--accent)', marginBottom: 8 }}>{captureMsg}</div>}

          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Subtitle preferences</div>
          <div className="row" style={{ marginBottom: 6, flexWrap: 'wrap' }}>
            <label style={{ fontSize: 13 }}>Text size</label>
            <input className="range" type="range" min={12} max={34} step={1} value={sp.fontSize} onChange={e => setSettings({ subtitlePrefs: { ...sp, fontSize: +e.target.value } })} style={{ width: 140 }} aria-label="Subtitle text size" />
            <span style={{ fontSize: 11 }}>{sp.fontSize}px</span>
          </div>
          <div className="row" style={{ gap: 6, marginBottom: 6, flexWrap: 'wrap' }}>
            {(['bottom', 'center', 'top'] as const).map(p => (
              <button key={p} className={'chip' + (sp.position === p ? ' active' : '')} onClick={() => setSettings({ subtitlePrefs: { ...sp, position: p } })}>Subtitles: {p}</button>
            ))}
            <button className={'chip' + (sp.background ? ' active' : '')} onClick={() => setSettings({ subtitlePrefs: { ...sp, background: !sp.background } })}>Text background</button>
          </div>
          <div className="row" style={{ marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
            <label style={{ fontSize: 13 }}>Audio sync profile</label>
            <select className="select" style={{ width: 150 }} value={settings.videoAudioOffsetMs} onChange={e => setSettings({ videoAudioOffsetMs: +e.target.value })} aria-label="Audio sync profile">
              <option value={0}>Normal (0 ms)</option>
              <option value={-250}>Audio behind -250 ms</option>
              <option value={-100}>Audio behind -100 ms</option>
              <option value={100}>Audio ahead +100 ms</option>
              <option value={250}>Audio ahead +250 ms</option>
              <option value={500}>Audio ahead +500 ms</option>
            </select>
            <span style={{ fontSize: 11, color: 'var(--fg-muted)' }}>Browsers use one clock for picture and sound. This profile shifts subtitle timing to match an audio delay set on your device or in the native player.</span>
          </div>

          <div className="row" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
            <label style={{ fontSize: 13 }} className="row"><SubIcon size={14} /> Subtitles</label>
            <select className="select" style={{ maxWidth: 240 }} value={activeSub} onChange={e => chooseSubtitle(e.target.value)}>
              <option value="">Off</option>
              {subtitleOptions.map(s => <option key={s.url} value={s.url}>{s.name}</option>)}
            </select>
            <label className="btn btn-ghost" style={{ cursor: 'pointer' }}>
              Load .srt / .vtt file
              <input type="file" accept=".srt,.vtt" style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }} onChange={handleSubtitleFile} />
            </label>
          </div>
          <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginBottom: 10 }}>
            {subtitleOptions.length === 0
              ? 'No subtitle files found next to this video. Subtitles with the same name (for example Movie.srt or Movie.en.srt) load automatically when they are in the same folder.'
              : `Found ${subtitleOptions.length} subtitle file(s) for this video.`}
          </div>

          <div className="row" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
            <label style={{ fontSize: 13 }} className="row"><AudioLines size={14} /> Audio track</label>
            {audioTracks.length > 1 ? (
              <select className="select" style={{ maxWidth: 240 }} value={activeAudio} onChange={e => chooseAudio(+e.target.value)}>
                {audioTracks.map(t => <option key={t.index} value={t.index}>{t.label}</option>)}
              </select>
            ) : (
              <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
                {audioTracks.length === 1 ? 'This file has one audio track.' : 'Audio track selection is not available in this browser for this file.'}
              </span>
            )}
          </div>

          <div style={{ paddingTop: 10, borderTop: '1px solid var(--border)', marginBottom: 10 }}>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
              <strong style={{ fontSize: 13 }}><Bookmark size={14} style={{ verticalAlign: 'middle' }} /> Chapters &amp; scene bookmarks</strong>
              <button className="btn btn-ghost" style={{ padding: '6px 10px' }} onClick={() => addVideoBookmark(video.id, position, `Bookmark at ${formatTime(position)}`)}>
                <BookmarkPlus size={14} /> Bookmark this moment ({formatTime(position)})
              </button>
            </div>
            {bookmarks.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>No bookmarks in this video. Add one at any moment and jump back later.</div>
            ) : bookmarks.map(b => (
              <div key={b.id} className="row" style={{ gap: 8, padding: '4px 0' }}>
                <button className="btn btn-ghost" style={{ padding: '5px 10px' }} onClick={() => jumpTo(b.time)}><Play size={12} /> {formatTime(b.time)}</button>
                <span style={{ flex: 1, fontSize: 12 }}>{b.label}</span>
                <button className="btn-icon" onClick={() => removeVideoBookmark(b.id)} aria-label={'Delete ' + b.label}><X size={14} /></button>
              </div>
            ))}
          </div>

          {castNote && <div style={{ fontSize: 12, color: 'var(--accent)', marginBottom: 8 }}>{castNote}</div>}
          <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
            Swipe left/right to seek ±10s. Tap to play/pause. Fullscreen, picture-in-picture{castSupported ? ', cast' : ''} and episode controls are in the control bar.
            {nextEp ? ' When this episode ends, the next episode starts automatically after a short countdown.' : ''}
          </div>
        </div>
      )}
    </div>
  )
}
