import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useStore } from '../store'
import { formatTime, parseSrt } from '../utils/format'
import { nextEpisode, previousEpisode, seriesInfoOf, episodeLabel } from '../utils/videoOrg'
import {
  hasNative, nativeCast, nativeGetVolume, nativeSetVolume, nativeSetScreenBrightness, nativeSetOrientation,
  nativeStartMediaSession, nativeUpdateMediaSession, nativeStopMediaSession,
  nativeRequestNotificationPermission, nativeSaveScreenshot,
} from '../utils/native'
import {
  ensureMediaActionHandler, setPlayerActionHandler, backgroundAudioActive, backgroundAudioExists,
  takeBackgroundAudio, startBackgroundAudio, stopBackgroundAudio,
} from '../components/backgroundAudio'
import {
  X, Play, Pause, Maximize, Minimize, Lock, RotateCcw, ArrowLeft, ChevronLeft, ChevronRight, Sun, MoreVertical,
  AudioLines, CheckCircle2, Circle, BookmarkPlus, Bookmark, SkipForward, SkipBack, Cast, ListVideo, Camera,
  PictureInPicture2, Layers, Moon, Repeat, SlidersHorizontal, FlipHorizontal, Smartphone,
  VolumeX, Volume2, Headphones, Gauge, FastForward, Monitor, AlignLeft, Info, ZoomIn, Subtitles as SubIcon,
} from 'lucide-react'

type Cue = { start: number; end: number; text: string }
type Panel = 'speed' | 'cc' | 'audio' | 'aspect' | 'subsync' | 'eq' | null
type Side = 'left' | 'center' | 'right'

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]
const ZOOMS = [1, 1.25, 1.5, 2]

function ToolBtn({ icon: Icon, label, onClick, active, badge }: { icon: any; label: string; onClick: () => void; active?: boolean; badge?: string }) {
  return (
    <button type="button" className={'vp-tool' + (active ? ' active' : '')} onClick={(e) => { e.stopPropagation(); onClick() }} title={label} aria-label={label}>
      <span className="vp-tool-circle"><Icon size={16} />{badge && <span className="vp-tool-badge">{badge}</span>}</span>
      <span className="vp-tool-label">{label}</span>
    </button>
  )
}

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
  const wrapRef = useRef<HTMLDivElement>(null)
  const [playing, setPlaying] = useState(false)
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState(0)
  const [speed, setSpeedState] = useState(1)
  const [showControls, setShowControls] = useState(true)
  const [locked, setLocked] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [subtitleText, setSubtitleText] = useState('')
  const [showSettings, setShowSettings] = useState(false)
  const [cinema, setCinema] = useState(false)
  const [captureMsg, setCaptureMsg] = useState('')
  const [resumePrompt, setResumePrompt] = useState<number | null>(null)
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
  const [vol, setVol] = useState(1)
  const [bassBoost, setBassBoost] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [panel, setPanel] = useState<Panel>(null)
  const [holdSpeed, setHoldSpeed] = useState(false)
  const [seekFeedback, setSeekFeedback] = useState<{ side: Side; text: string; id: number } | null>(null)
  const [seekToast, setSeekToast] = useState('')
  const [dragging, setDragging] = useState(false)
  const [dragTime, setDragTime] = useState<number | null>(null)
  const [dragStart, setDragStart] = useState<number | null>(null)
  const [expandedTools, setExpandedTools] = useState(false)
  const [brightness, setBrightness] = useState(1)
  const [gestureHud, setGestureHud] = useState<{ kind: 'bright' | 'vol'; value: number } | null>(null)
  const [swipeSeek, setSwipeSeek] = useState<{ delta: number; target: number; from: number } | null>(null)
  const [orientationLock, setOrientationLock] = useState<'auto' | 'landscape' | 'portrait'>('auto')

  const vc = settings.videoColour
  const sp = settings.subtitlePrefs

  const audioCtxRef = useRef<any>(null)
  const audioSourceRef = useRef<any>(null)
  const audioBassRef = useRef<any>(null)
  const audioGainRef = useRef<any>(null)
  const cuesRef = useRef<Cue[]>([])
  const hideTimer = useRef<number | null>(null)
  const lastSaveRef = useRef(0)
  const touchStart = useRef<{ x: number; y: number } | null>(null)
  const speedRef = useRef(1)
  const pressRegionRef = useRef<Side>('center')
  const holdTimerRef = useRef<number | null>(null)
  const isHoldingRef = useRef(false)
  const pendingSingleRef = useRef<number | null>(null)
  const lastTapRef = useRef<{ time: number; region: Side } | null>(null)
  const draggingRef = useRef(false)
  const dragValueRef = useRef<number | null>(null)
  const dragStartRef = useRef<number | null>(null)
  const durationRef = useRef(0)
  const showControlsRef = useRef(true)
  const lockedRef = useRef(false)
  const panelRef = useRef<Panel>(null)
  const lastTouchEndRef = useRef(0)
  const seekToastTimer = useRef<number | null>(null)
  const dragClearTimer = useRef<number | null>(null)
  const resumeTimer = useRef<number | null>(null)
  const feedbackTimer = useRef<number | null>(null)
  const playingRef = useRef(false)
  const brightnessRef = useRef(1)
  const volRef = useRef(1)
  const bgPlayRef = useRef(false)
  const handedOverRef = useRef(false)
  const bgResumeRef = useRef<number | null>(null)
  const gestureHudTimer = useRef<number | null>(null)
  const swipeSeekRef = useRef<{ delta: number; target: number; from: number } | null>(null)
  const gestureRef = useRef<{ x: number; y: number; startTime: number; mode: 'none' | 'seek' | 'bright' | 'vol'; startVol: number; startBright: number } | null>(null)

  durationRef.current = duration
  showControlsRef.current = showControls
  lockedRef.current = locked
  panelRef.current = panel
  playingRef.current = playing
  volRef.current = vol
  bgPlayRef.current = bgPlay
  brightnessRef.current = brightness

  const bookmarks = useMemo(() => allBookmarks.filter(b => b.videoId === id).sort((a, b) => a.time - b.time), [allBookmarks, id])
  const series = useMemo(() => (video ? seriesInfoOf(video) : null), [video?.id, video?.name])
  const prevEp = useMemo(() => (video ? previousEpisode(videos, video) : null), [video?.id, videos])
  const nextEp = useMemo(() => (video ? nextEpisode(videos, video) : null), [video?.id, videos])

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

  // ---- controls auto-hide: 4 seconds of inactivity while playing ----
  const HIDE_AFTER_MS = 4000
  const clearHide = () => {
    if (hideTimer.current !== null) { window.clearTimeout(hideTimer.current); hideTimer.current = null }
  }
  const scheduleHide = () => {
    clearHide()
    hideTimer.current = window.setTimeout(() => {
      hideTimer.current = null
      if (draggingRef.current) { scheduleHide(); return }
      // An open settings panel keeps the controls visible until the interaction is finished.
      if (panelRef.current) return
      // While paused the controls stay visible.
      if (!playingRef.current) return
      setShowControls(false)
    }, HIDE_AFTER_MS)
  }
  /** Any interaction with the toolbar, panel or timeline keeps the controls visible. */
  const bump = () => {
    if (lockedRef.current) return
    setShowControls(true)
    scheduleHide()
  }
  const openPanel = (p: Exclude<Panel, null>) => {
    setPanel(cur => {
      const next = cur === p ? null : p
      panelRef.current = next
      return next
    })
    bump()
  }
  const toggleControls = () => {
    if (showControlsRef.current && playingRef.current) {
      clearHide()
      setShowControls(false)
    } else {
      setShowControls(true)
      scheduleHide()
    }
  }

  useEffect(() => {
    setShowControls(true)
    scheduleHide()
    return clearHide
  }, [video?.id])

  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [])

  useEffect(() => () => {
    if (hideTimer.current !== null) window.clearTimeout(hideTimer.current)
    if (pendingSingleRef.current !== null) window.clearTimeout(pendingSingleRef.current)
    if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current)
    if (seekToastTimer.current !== null) window.clearTimeout(seekToastTimer.current)
    if (dragClearTimer.current !== null) window.clearTimeout(dragClearTimer.current)
    if (resumeTimer.current !== null) window.clearTimeout(resumeTimer.current)
    if (feedbackTimer.current !== null) window.clearTimeout(feedbackTimer.current)
    try { audioCtxRef.current?.close?.() } catch { /* ignore */ }
  }, [])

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
    // Returning to the player while Background Play is on: take over the detached audio.
    if (backgroundAudioActive(video.id)) {
      const taken = takeBackgroundAudio(video.id)
      if (taken) bgResumeRef.current = taken.position
    } else if (backgroundAudioExists()) {
      stopBackgroundAudio(true)
    }
    handedOverRef.current = false
    v.src = video.url
    v.playbackRate = speedRef.current
    setMediaError('')
    setPlaying(false)
    setPosition(video.position || 0)
    setResumePrompt(null)
    setActiveSub(video.subtitleUrl || '')
    setAudioTracks([])
    cuesRef.current = []
    setNextUp(null); setCountdown(null); setCastNote('')
    setAbA(null); setAbB(null); setPanel(null); panelRef.current = null
    setDragTime(null); setDragStart(null); setDragging(false); draggingRef.current = false
    v.load()
    const videoId = video.id
    const onMeta = () => {
      const d = isFinite(v.duration) ? v.duration : 0
      setDuration(d)
      durationRef.current = d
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
      // Resume automatically from the last watched position (or from Background Play).
      const startAt = bgResumeRef.current !== null ? bgResumeRef.current : (video.position || 0)
      bgResumeRef.current = null
      if (startAt > 3 && (!d || startAt < d - 2)) {
        v.currentTime = startAt
        setResumePrompt(startAt)
        if (resumeTimer.current !== null) window.clearTimeout(resumeTimer.current)
        resumeTimer.current = window.setTimeout(() => setResumePrompt(null), 6000)
      }
      v.play().then(() => { setPlaying(true); scheduleHide() }).catch(() => {})
    }
    const onTime = () => {
      const t = v.currentTime
      if (!draggingRef.current) setPosition(t)
      const curSettings = useStore.getState().settings
      const off = (curSettings.subtitleOffset || 0) - (curSettings.videoAudioOffsetMs || 0) / 1000
      const cue = cuesRef.current.find(c => t >= c.start + off && t <= c.end + off)
      setSubtitleText(cue ? cue.text : '')
      const now = Date.now()
      if (now - lastSaveRef.current > 2000) {
        lastSaveRef.current = now
        const dur = isFinite(v.duration) ? v.duration : 0
        const nearEnd = dur > 0 && t >= dur - 2
        updateVideo(videoId, nearEnd ? { position: t, lastWatchedAt: now } : { position: t, lastWatchedAt: now, watched: false })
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
    const onErr = () => { setPlaying(false); setMediaError('This file cannot be decoded by this player. The format may be unsupported here.') }
    v.addEventListener('loadedmetadata', onMeta)
    v.addEventListener('timeupdate', onTime)
    v.addEventListener('ended', onEnd)
    v.addEventListener('error', onErr)
    return () => {
      v.removeEventListener('loadedmetadata', onMeta)
      v.removeEventListener('timeupdate', onTime)
      v.removeEventListener('ended', onEnd)
      v.removeEventListener('error', onErr)
      const pos = v.currentTime > 0 ? v.currentTime : 0
      if (pos > 0) updateVideo(videoId, { position: pos, lastWatchedAt: Date.now() })
      // Background Play: hand the sound over to a detached audio element when leaving the player.
      if (bgPlayRef.current && v && !v.paused && !handedOverRef.current && video) {
        handedOverRef.current = true
        const list = useStore.getState().videos
        const idx = list.findIndex(x => x.id === video.id)
        const prevT = previousEpisode(list, video) || (idx > 0 ? list[idx - 1] : null)
        const nextT = nextEpisode(list, video) || (idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null)
        startBackgroundAudio({
          videoId: video.id, title: video.name, url: video.url, position: pos, playing: true, speed: speedRef.current,
          nextId: nextT && nextT.id !== video.id ? nextT.id : null,
          prevId: prevT && prevT.id !== video.id ? prevT.id : null,
          onNav: (nid) => navigate('/video/' + nid, { replace: true }),
        })
      }
      try { v.pause(); v.removeAttribute('src'); v.load() } catch { /* ignore */ }
    }
  }, [video?.id])

  // next-episode countdown
  useEffect(() => {
    if (nextUp === null || countdown === null) return
    if (countdown <= 0) { goToVideo(nextUp.id); return }
    const t = window.setTimeout(() => setCountdown(c => (c === null ? null : c - 1)), 1000)
    return () => window.clearTimeout(t)
  }, [nextUp, countdown])

  // A-B loop enforcement
  useEffect(() => {
    const v = vref.current
    if (!v) return
    const onT = () => {
      if (abA !== null && abB !== null && v.currentTime >= abB) {
        v.currentTime = abA
      }
    }
    v.addEventListener('timeupdate', onT)
    return () => v.removeEventListener('timeupdate', onT)
  }, [abA, abB])

  // apply volume/bass. On Android the right-side swipe controls the real system music volume.
  useEffect(() => {
    const nativeVol = hasNative('setVolume')
    if (nativeVol) { try { nativeSetVolume(vol) } catch { /* ignore */ } }
    if (audioGainRef.current) audioGainRef.current.gain.value = nativeVol ? 1 : vol
    if (audioBassRef.current) audioBassRef.current.gain.value = bassBoost * 2
    if (vref.current) vref.current.volume = nativeVol ? 1 : vol
  }, [vol, bassBoost])

  // Read the starting system volume, let the player follow phone rotation, and restore on exit.
  useEffect(() => {
    let alive = true
    if (hasNative('getVolume')) {
      nativeGetVolume().then((v) => {
        if (alive && typeof v === 'number' && isFinite(v)) {
          const nv = Math.max(0, Math.min(1, v))
          volRef.current = nv
          setVol(nv)
        }
      }).catch(() => { /* ignore */ })
    }
    if (hasNative('setOrientation')) { try { nativeSetOrientation('auto') } catch { /* ignore */ } }
    return () => {
      alive = false
      if (hasNative('setScreenBrightness')) { try { nativeSetScreenBrightness(-1) } catch { /* ignore */ } }
      if (hasNative('setOrientation')) { try { nativeSetOrientation('default') } catch { /* ignore */ } }
    }
  }, [])

  useEffect(() => () => {
    if (gestureHudTimer.current !== null) window.clearTimeout(gestureHudTimer.current)
  }, [])

  // Background Play: Android media session and action routing (notification, headset, Bluetooth).
  useEffect(() => {
    if (!bgPlay || !video) return
    ensureMediaActionHandler()
    return () => {
      setPlayerActionHandler(null)
      if (!handedOverRef.current && hasNative('stopMediaSession')) { try { nativeStopMediaSession() } catch { /* ignore */ } }
    }
  }, [bgPlay, video?.id])

  useEffect(() => {
    if (!bgPlay || !video) return
    const list = useStore.getState().videos
    const idx = list.findIndex(x => x.id === video.id)
    const prevT = prevEp || (idx > 0 ? list[idx - 1] : null)
    const nextT = nextEp || (idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null)
    const hasPrev = !!prevT && prevT.id !== video.id
    const hasNext = !!nextT && nextT.id !== video.id
    setPlayerActionHandler((act: string) => {
      const v = vref.current
      if (act === 'play') { v?.play().then(() => { setPlaying(true); scheduleHide() }).catch(() => {}); setResumePrompt(null) }
      else if (act === 'pause') { v?.pause(); setPlaying(false); setShowControls(true) }
      else if (act === 'next' && hasNext && nextT) goToVideo(nextT.id)
      else if (act === 'prev' && hasPrev && prevT) goToVideo(prevT.id)
    })
    if (hasNative('updateMediaSession')) {
      try { nativeUpdateMediaSession(video.name, playing, hasPrev, hasNext) } catch { /* ignore */ }
    }
    return () => { setPlayerActionHandler(null) }
  }, [bgPlay, playing, video?.id, prevEp?.id, nextEp?.id])

  // Returning from the background: continue playback if the user did not pause it.
  useEffect(() => {
    if (!bgPlay) return
    const onVis = () => {
      if (document.visibilityState === 'visible' && playingRef.current) {
        vref.current?.play().catch(() => {})
      }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [bgPlay])

  if (!video) {
    return <div className="empty"><h3>Video not found</h3><button className="btn btn-primary" onClick={() => navigate('/videos')}>Back</button></div>
  }

  const setSpeed = (s: number) => {
    speedRef.current = s
    setSpeedState(s)
    if (vref.current) vref.current.playbackRate = s
  }

  const togglePlay = () => {
    const v = vref.current
    if (!v) return
    if (v.paused) {
      v.play().then(() => { setPlaying(true); scheduleHide() }).catch(() => {})
      setResumePrompt(null)
    } else {
      v.pause()
      setPlaying(false)
      // Paused: keep the title, timeline and all controls visible.
      clearHide()
      setShowControls(true)
    }
  }

  const resume = (from: number) => {
    const v = vref.current
    if (!v) return
    v.currentTime = from
    setPosition(from)
    setResumePrompt(null)
    if (resumeTimer.current !== null) { window.clearTimeout(resumeTimer.current); resumeTimer.current = null }
    v.play().then(() => setPlaying(true)).catch(() => {})
  }

  const toggleFullscreen = () => {
    const el = wrapRef.current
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

  const captureFrame = async () => {
    const v = vref.current
    if (!v || !v.videoWidth) { setCaptureMsg('Start the video for a moment, then capture the frame again.'); bump(); return }
    try {
      const c = document.createElement('canvas')
      c.width = v.videoWidth; c.height = v.videoHeight
      const ctx = c.getContext('2d')
      if (!ctx) return
      ctx.filter = `brightness(${vc.brightness}) contrast(${vc.contrast}) saturate(${vc.saturation}) hue-rotate(${vc.hue}deg)`
      ctx.drawImage(v, 0, 0, c.width, c.height)
      const dataUrl = c.toDataURL('image/png')
      const fileName = (video.name.replace(/[\\/:*?"<>|]/g, '_') || 'video') + '-' + Math.floor(position) + 's.png'
      if (hasNative('saveScreenshot')) {
        try {
          const saved = await nativeSaveScreenshot(dataUrl, fileName)
          if (saved) { setCaptureMsg(typeof saved === 'string' ? saved : 'Screenshot saved.'); bump(); return }
        } catch { /* fall back to the browser download below */ }
      }
      const a = document.createElement('a')
      a.href = dataUrl
      a.download = fileName
      a.click()
      setCaptureMsg('Frame saved as a PNG image.')
      bump()
    } catch { setCaptureMsg('This browser blocked the frame capture.'); bump() }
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
      try { await nativeCast({ action: 'cast', videoId: video.id, title: video.name, url: video.url }); setCastNote('Cast request sent to the native bridge.'); return } catch { /* ignore */ }
    }
    const v = vref.current as any
    try {
      if (v?.remote?.prompt) { await v.remote.prompt(); setCastNote('Cast dialog opened. Choose a device.') }
      else setCastNote('Casting is not available in this browser. Use Chrome on a computer, or the native build.')
    } catch (e: any) {
      if (e?.name !== 'AbortError' && e?.name !== 'NotAllowedError') setCastNote('The browser could not open the cast dialog.')
    }
  }

  const flashFeedback = (side: Side, text: string) => {
    const fb = { side, text, id: Date.now() }
    setSeekFeedback(fb)
    if (feedbackTimer.current !== null) window.clearTimeout(feedbackTimer.current)
    feedbackTimer.current = window.setTimeout(() => {
      setSeekFeedback(cur => (cur && cur.id === fb.id ? null : cur))
    }, 700)
  }

  const seekTo = (target: number) => {
    const v = vref.current
    if (!v) return
    const dur = durationRef.current || (isFinite(v.duration) ? v.duration : 0)
    const t = Math.max(0, Math.min(dur, target))
    v.currentTime = t
    setPosition(t)
  }

  const seek = (delta: number) => {
    const v = vref.current
    if (!v) return
    seekTo(v.currentTime + delta)
  }

  const seekWithFeedback = (delta: number, side: 'left' | 'right') => {
    const v = vref.current
    if (!v) return
    seek(v.currentTime + delta)
    flashFeedback(side, (delta > 0 ? '+' : '-') + Math.abs(delta) + 's')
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
    } catch { /* ignore */ }
  }

  const cycleOrientation = async () => {
    const order: ('auto' | 'landscape' | 'portrait')[] = ['auto', 'landscape', 'portrait']
    const next = order[(order.indexOf(orientationLock) + 1) % order.length]
    setOrientationLock(next)
    if (hasNative('setOrientation')) {
      try { nativeSetOrientation(next) } catch { /* ignore */ }
      setCaptureMsg(next === 'auto' ? 'Orientation: follows phone rotation' : next === 'landscape' ? 'Orientation locked: landscape' : 'Orientation locked: portrait')
    } else {
      const el = wrapRef.current
      const so: any = (screen as any).orientation
      try {
        if (next === 'landscape' && so && typeof so.lock === 'function') {
          if (!document.fullscreenElement) await el?.requestFullscreen?.().catch(() => {})
          await so.lock('landscape')
        } else if (next === 'portrait' && so && typeof so.lock === 'function') {
          await so.lock('portrait')
        } else if (so && typeof so.unlock === 'function') {
          so.unlock()
        }
      } catch { /* the browser only allows orientation lock in fullscreen */ }
      setCaptureMsg(next === 'auto' ? 'Orientation: follows device rotation' : 'Orientation: ' + next)
    }
    bump()
  }

  const toggleBgPlay = () => {
    const next = !bgPlay
    setBgPlay(next)
    const list = useStore.getState().videos
    const idx = list.findIndex(x => x.id === video.id)
    const prevT = prevEp || (idx > 0 ? list[idx - 1] : null)
    const nextT = nextEp || (idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null)
    const hasPrev = !!prevT && prevT.id !== video.id
    const hasNext = !!nextT && nextT.id !== video.id
    if (next) {
      if (hasNative('requestNotificationPermission')) { try { nativeRequestNotificationPermission() } catch { /* ignore */ } }
      if (hasNative('startMediaSession')) { try { nativeStartMediaSession(video.name, playingRef.current, hasPrev, hasNext) } catch { /* ignore */ } }
      setCaptureMsg('Background Play on. Audio continues when you leave the player or turn the screen off.')
    } else {
      stopBackgroundAudio(true)
      if (hasNative('stopMediaSession')) { try { nativeStopMediaSession() } catch { /* ignore */ } }
      setCaptureMsg('Background Play off.')
    }
    bump()
  }

  const prevTarget = prevEp || videos[Math.max(0, videos.findIndex(v => v.id === video.id) - 1)] || null
  const nextTarget = nextEp || videos[Math.min(videos.length - 1, videos.findIndex(v => v.id === video.id) + 1)] || null
  const goPrev = () => { if (prevTarget && prevTarget.id !== video.id) goToVideo(prevTarget.id) }
  const goNext = () => { if (nextTarget && nextTarget.id !== video.id) goToVideo(nextTarget.id) }

  const cycleAB = () => {
    if (abA === null) setAbA(position)
    else if (abB === null) setAbB(position)
    else { setAbA(null); setAbB(null) }
  }

  const cycleZoom = () => {
    setZoom(z => ZOOMS[(ZOOMS.indexOf(z) + 1) % ZOOMS.length])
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
    seekTo(time)
  }

  const close = () => {
    const v = vref.current
    const pos = v ? v.currentTime : position
    if (v && pos > 0) updateVideo(video.id, { position: pos, lastWatchedAt: Date.now() })
    // Background Play: keep the sound going after leaving the video screen.
    if (bgPlay && v && !v.paused) {
      handedOverRef.current = true
      startBackgroundAudio({
        videoId: video.id, title: video.name, url: video.url, position: pos, playing: true, speed: speedRef.current,
        nextId: nextTarget && nextTarget.id !== video.id ? nextTarget.id : null,
        prevId: prevTarget && prevTarget.id !== video.id ? prevTarget.id : null,
        onNav: (nid) => navigate('/video/' + nid, { replace: true }),
      })
    }
    navigate('/videos')
  }

  // ---- timeline dragging: preview time under the finger, seek on release ----
  const beginDrag = () => {
    if (draggingRef.current) return
    const v = vref.current
    const startPos = v ? (v.currentTime || 0) : position
    draggingRef.current = true
    dragValueRef.current = startPos
    dragStartRef.current = startPos
    setDragging(true)
    setDragStart(startPos)
    setDragTime(startPos)
    bump()
  }
  const onDragValue = (val: number) => {
    if (draggingRef.current) {
      dragValueRef.current = val
      setDragTime(val)
    } else {
      seekTo(val)
      bump()
    }
  }
  const finishDrag = () => {
    if (!draggingRef.current) return
    draggingRef.current = false
    setDragging(false)
    const target = dragValueRef.current
    if (target !== null) {
      seekTo(target)
      setSeekToast('Seeked to ' + formatTime(target))
      if (seekToastTimer.current !== null) window.clearTimeout(seekToastTimer.current)
      seekToastTimer.current = window.setTimeout(() => setSeekToast(''), 1400)
    }
    setDragStart(null)
    if (dragClearTimer.current !== null) window.clearTimeout(dragClearTimer.current)
    dragClearTimer.current = window.setTimeout(() => {
      setDragTime(null)
      dragValueRef.current = null
      dragStartRef.current = null
    }, 700)
    bump()
  }

  // ---- tap / double-tap / hold gestures ----
  const regionOf = (x: number): Side => {
    const rect = wrapRef.current?.getBoundingClientRect()
    const left = rect ? rect.left : 0
    const width = rect ? rect.width : window.innerWidth
    const rel = (x - left) / Math.max(1, width)
    if (rel < 1 / 3) return 'left'
    if (rel > 2 / 3) return 'right'
    return 'center'
  }

  const handleDoubleTap = (region: Side) => {
    if (lockedRef.current) return
    if (region === 'center') {
      togglePlay()
      flashFeedback('center', playing ? 'Pause' : 'Play')
    } else if (region === 'left') {
      seekWithFeedback(-10, 'left')
    } else {
      seekWithFeedback(10, 'right')
    }
  }

  const processTap = (region: Side) => {
    // Locked: a tap only reveals the unlock button, so touches cannot interrupt playback.
    if (lockedRef.current) { setShowControls(true); scheduleHide(); return }
    const now = Date.now()
    const prev = lastTapRef.current
    if (prev && now - prev.time < 320 && prev.region === region) {
      lastTapRef.current = null
      if (pendingSingleRef.current !== null) { window.clearTimeout(pendingSingleRef.current); pendingSingleRef.current = null }
      handleDoubleTap(region)
      bump()
      return
    }
    lastTapRef.current = { time: now, region }
    if (pendingSingleRef.current !== null) window.clearTimeout(pendingSingleRef.current)
    pendingSingleRef.current = window.setTimeout(() => {
      pendingSingleRef.current = null
      toggleControls()
    }, 300)
  }

  const startHold = () => {
    if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current)
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null
      isHoldingRef.current = true
      if (vref.current) vref.current.playbackRate = 2
      setHoldSpeed(true)
    }, 400)
  }
  const cancelHold = () => {
    if (holdTimerRef.current !== null) { window.clearTimeout(holdTimerRef.current); holdTimerRef.current = null }
    if (isHoldingRef.current) {
      isHoldingRef.current = false
      setHoldSpeed(false)
      if (vref.current) vref.current.playbackRate = speedRef.current
    }
  }

  const showGestureHud = (kind: 'bright' | 'vol', value: number) => {
    setGestureHud({ kind, value: Math.round(Math.max(0, Math.min(1, value)) * 100) })
    if (gestureHudTimer.current !== null) window.clearTimeout(gestureHudTimer.current)
    gestureHudTimer.current = window.setTimeout(() => setGestureHud(null), 900)
  }

  const onTouchStart = (e: React.TouchEvent) => {
    const target = e.target as HTMLElement
    if (target.closest?.('[data-player-ui]')) return
    const t = e.touches[0]
    if (lockedRef.current) {
      touchStart.current = { x: t.clientX, y: t.clientY }
      gestureRef.current = null
      return
    }
    touchStart.current = { x: t.clientX, y: t.clientY }
    pressRegionRef.current = regionOf(t.clientX)
    isHoldingRef.current = false
    gestureRef.current = {
      x: t.clientX, y: t.clientY,
      startTime: vref.current?.currentTime || 0,
      mode: 'none',
      startVol: volRef.current,
      startBright: brightnessRef.current,
    }
    startHold()
  }

  const onTouchMove = (e: React.TouchEvent) => {
    const g = gestureRef.current
    if (!touchStart.current || lockedRef.current || !g) return
    const t = e.touches[0]
    const dx = t.clientX - g.x
    const dy = t.clientY - g.y
    const rect = wrapRef.current?.getBoundingClientRect()
    const width = Math.max(1, rect ? rect.width : window.innerWidth)
    if (g.mode === 'none') {
      if (Math.abs(dx) < 14 && Math.abs(dy) < 14) return
      cancelHold()
      if (Math.abs(dx) > Math.abs(dy)) {
        g.mode = 'seek'
        clearHide()
        setShowControls(true)
      } else {
        // Left side of the screen = brightness, right side = volume.
        const relX = (g.x - (rect ? rect.left : 0)) / width
        g.mode = relX < 0.5 ? 'bright' : 'vol'
        clearHide()
        setShowControls(true)
      }
    }
    if (g.mode === 'seek') {
      // Continuous seeking: the delta follows the finger second by second.
      const dur = durationRef.current || (vref.current && isFinite(vref.current.duration) ? vref.current.duration : 0)
      const span = Math.min(600, Math.max(60, dur * 0.25))
      const target = Math.max(0, Math.min(dur || 1e9, g.startTime + (dx / width) * span))
      const delta = Math.round(target - g.startTime)
      const next = { delta, target, from: g.startTime }
      swipeSeekRef.current = next
      setSwipeSeek(next)
      return
    }
    const height = Math.max(1, rect ? rect.height : window.innerHeight)
    if (g.mode === 'bright') {
      const next = Math.max(0.05, Math.min(1, g.startBright - dy / (height * 0.7)))
      brightnessRef.current = next
      setBrightness(next)
      if (hasNative('setScreenBrightness')) { try { nativeSetScreenBrightness(next) } catch { /* ignore */ } }
      showGestureHud('bright', next)
      return
    }
    if (g.mode === 'vol') {
      const next = Math.max(0, Math.min(1, g.startVol - dy / (height * 0.7)))
      volRef.current = next
      setVol(next)
      showGestureHud('vol', next)
      return
    }
  }

  const onTouchEnd = (e: React.TouchEvent) => {
    lastTouchEndRef.current = Date.now()
    const target = e.target as HTMLElement
    if (target.closest?.('[data-player-ui]')) return
    const wasHolding = isHoldingRef.current
    cancelHold()
    const g = gestureRef.current
    gestureRef.current = null
    if (!touchStart.current) return
    const t = e.changedTouches[0]
    const dx = t.clientX - touchStart.current.x
    const dy = t.clientY - touchStart.current.y
    const region = pressRegionRef.current
    touchStart.current = null
    if (g && g.mode === 'seek') {
      const sw = swipeSeekRef.current
      swipeSeekRef.current = null
      setSwipeSeek(null)
      if (sw && Math.abs(sw.delta) >= 1) {
        seekTo(sw.target)
        setSeekToast('Seeked to ' + formatTime(sw.target))
        if (seekToastTimer.current !== null) window.clearTimeout(seekToastTimer.current)
        seekToastTimer.current = window.setTimeout(() => setSeekToast(''), 1400)
      }
      bump()
      return
    }
    if (g && (g.mode === 'bright' || g.mode === 'vol')) return
    if (wasHolding) return
    if (Math.abs(dx) > 12 || Math.abs(dy) > 12) return
    processTap(region)
  }

  const onTouchCancel = () => {
    cancelHold()
    touchStart.current = null
    gestureRef.current = null
    swipeSeekRef.current = null
    setSwipeSeek(null)
  }

  const onSurfaceClick = (e: React.MouseEvent) => {
    if (Date.now() - lastTouchEndRef.current < 700) return
    const target = e.target as HTMLElement
    if (target.closest?.('[data-player-ui]')) return
    processTap(regionOf(e.clientX))
  }

  const renderPanel = () => {
    if (!panel) return null
    return (
      <div className="vp-panel" data-player-ui>
        {panel === 'speed' && (
          <div className="vp-panel-row">
            <span className="vp-panel-title">Playback speed</span>
            {SPEEDS.map(s => (
              <button key={s} type="button" className={'vp-chip' + (speed === s ? ' active' : '')} onClick={() => { setSpeed(s); bump() }}>{s}x</button>
            ))}
          </div>
        )}
        {panel === 'cc' && (
          <div className="vp-panel-row">
            <span className="vp-panel-title">Subtitles</span>
            <button type="button" className={'vp-chip' + (!activeSub ? ' active' : '')} onClick={() => { chooseSubtitle(''); bump() }}>Off</button>
            {subtitleOptions.map(s => (
              <button key={s.url} type="button" className={'vp-chip' + (activeSub === s.url ? ' active' : '')} onClick={() => { chooseSubtitle(s.url); bump() }}>{s.name}</button>
            ))}
            <label className="vp-chip" style={{ cursor: 'pointer' }}>
              Load .srt / .vtt
              <input type="file" accept=".srt,.vtt" style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }} onChange={(e) => { handleSubtitleFile(e); bump() }} />
            </label>
            {subtitleOptions.length === 0 && <span className="vp-panel-note">No subtitle file found next to this video. Use "Load .srt / .vtt".</span>}
          </div>
        )}
        {panel === 'audio' && (
          <div className="vp-panel-row">
            <span className="vp-panel-title">Audio track</span>
            {audioTracks.length > 0 ? audioTracks.map(t => (
              <button key={t.index} type="button" className={'vp-chip' + (activeAudio === t.index ? ' active' : '')} onClick={() => { chooseAudio(t.index); bump() }}>{t.label}</button>
            )) : (
              <span className="vp-panel-note">This file has one audio track, or the format does not list audio tracks here.</span>
            )}
          </div>
        )}
        {panel === 'aspect' && (
          <div className="vp-panel-row">
            <span className="vp-panel-title">Aspect ratio</span>
            {(['contain', 'cover', 'fill'] as const).map(a => (
              <button key={a} type="button" className={'vp-chip' + (aspect === a ? ' active' : '')} onClick={() => { setAspect(a); bump() }}>{a === 'contain' ? 'Fit (contain)' : a === 'cover' ? 'Crop (cover)' : 'Stretch (fill)'}</button>
            ))}
          </div>
        )}
        {panel === 'subsync' && (
          <div className="vp-panel-row">
            <span className="vp-panel-title">Subtitle sync</span>
            <button type="button" className="vp-chip" onClick={() => { const cur = useStore.getState().settings.subtitleOffset || 0; setSettings({ subtitleOffset: Math.round((cur - 0.5) * 10) / 10 }); bump() }}>-0.5s</button>
            <span className="vp-panel-value">{((settings.subtitleOffset || 0) >= 0 ? '+' : '') + (settings.subtitleOffset || 0).toFixed(1)}s</span>
            <button type="button" className="vp-chip" onClick={() => { const cur = useStore.getState().settings.subtitleOffset || 0; setSettings({ subtitleOffset: Math.round((cur + 0.5) * 10) / 10 }); bump() }}>+0.5s</button>
            <button type="button" className="vp-chip" onClick={() => { setSettings({ subtitleOffset: 0 }); bump() }}>Reset</button>
          </div>
        )}
        {panel === 'eq' && (
          <div className="vp-panel-eq">
            <label>Volume <input className="range" type="range" min={0} max={1} step={0.01} value={vol} onChange={e => { setVol(+e.target.value); bump() }} /></label>
            <label>Bass boost <input className="range" type="range" min={0} max={12} step={1} value={bassBoost} onChange={e => { setBassBoost(+e.target.value); bump() }} /></label>
          </div>
        )}
      </div>
    )
  }

  const timelineValue = dragTime !== null ? dragTime : position
  const timelineMax = duration || 0
  const timelinePct = timelineMax > 0 ? Math.min(100, Math.max(0, (timelineValue / timelineMax) * 100)) : 0

  return (
    <div style={{ background: '#000', height: '100dvh', minHeight: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', position: 'relative' }}>
      <div
        ref={wrapRef}
        className="video-player-wrap vp-wrap"
        style={{
          flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative',
          filter: `brightness(${Math.max(0.05, (nightMode ? Math.max(0.4, vc.brightness * 0.6) : vc.brightness) * brightness)}) contrast(${vc.contrast}) saturate(${vc.saturation}) hue-rotate(${vc.hue}deg)`,
          background: cinema ? '#000' : undefined,
          touchAction: 'none', userSelect: 'none',
        }}
        onClick={onSurfaceClick}
        onMouseMove={() => { if (!lockedRef.current && showControlsRef.current) bump() }}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchCancel}
      >
        <video
          ref={vref}
          playsInline
          muted={muted}
          style={{
            width: '100%', height: '100%', maxHeight: '100%', objectFit: aspect === 'fill' ? 'fill' : aspect,
            transform: `${mirror ? 'scaleX(-1)' : ''}${zoom !== 1 ? ' scale(' + zoom + ')' : ''}`.trim() || undefined,
            background: '#000',
          }}
        />

        {subtitleText && (
          <div style={{ position: 'absolute', ...(sp.position === 'top' ? { top: 150 } : sp.position === 'center' ? { top: '44%' } : { bottom: 130 }), left: 0, right: 0, textAlign: 'center', color: 'white', fontSize: sp.fontSize, textShadow: '0 2px 4px #000', padding: sp.background ? '4px 10px' : '0 12px', background: sp.background ? 'rgba(0,0,0,.6)' : undefined, margin: sp.background ? '0 18px' : undefined, borderRadius: 6, pointerEvents: 'none', zIndex: 2 }}>
            {subtitleText}
          </div>
        )}

        {/* +10s / -10s feedback and centre play/pause feedback */}
        {seekFeedback && (
          <div key={seekFeedback.id} className={'vp-seek-feedback ' + seekFeedback.side} aria-live="polite">
            {seekFeedback.side === 'center'
              ? (seekFeedback.text === 'Play' ? <Play size={40} fill="#fff" /> : <Pause size={40} fill="#fff" />)
              : seekFeedback.text}
          </div>
        )}
        {holdSpeed && <div className="vp-hold-badge" data-player-ui><FastForward size={16} /> 2x speed · release to restore</div>}
        {seekToast && <div className="vp-seek-toast" aria-live="polite">{seekToast}</div>}

        {/* Continuous swipe-seek feedback: seconds moved and destination time */}
        {swipeSeek && (
          <div className="vp-swipe-feedback" data-player-ui aria-live="polite">
            <div className="vp-swipe-delta">{swipeSeek.delta > 0 ? '+' : ''}{swipeSeek.delta}s</div>
            <div className="vp-swipe-time">{formatTime(swipeSeek.target)}</div>
            <div className="vp-swipe-from">from {formatTime(swipeSeek.from)}</div>
          </div>
        )}

        {/* Brightness (left swipe) and volume (right swipe) indicator */}
        {gestureHud && (
          <div className="vp-gesture-hud" data-player-ui aria-live="polite">
            {gestureHud.kind === 'bright' ? <Sun size={26} /> : (gestureHud.value === 0 ? <VolumeX size={26} /> : <Volume2 size={26} />)}
            <span>{gestureHud.value}%</span>
            <small>{gestureHud.kind === 'bright' ? 'Brightness' : 'Volume'}</small>
          </div>
        )}

        {/* Side controls: video lock on the left, screenshot on the right */}
        {!locked && showControls && (
          <>
            <button type="button" className="vp-side-btn vp-side-left" data-player-ui aria-label="Video Lock" title="Video Lock" onClick={(e) => { e.stopPropagation(); setLocked(true); bump() }}>
              <Lock size={18} />
            </button>
            <button type="button" className="vp-side-btn vp-side-right" data-player-ui aria-label="Screenshot" title="Screenshot" onClick={(e) => { e.stopPropagation(); void captureFrame() }}>
              <Camera size={18} />
            </button>
          </>
        )}

        {mediaError && (
          <div style={{ position: 'absolute', color: 'white', background: 'rgba(0,0,0,.75)', padding: 12, borderRadius: 10, fontSize: 13, maxWidth: 340, textAlign: 'center', zIndex: 8 }} data-player-ui onClick={e => e.stopPropagation()}>
            {mediaError}
            <div style={{ marginTop: 8 }}>
              <button className="btn btn-ghost" onClick={() => close()} style={{ color: '#fff' }}>Back to videos</button>
            </div>
          </div>
        )}

        {resumePrompt !== null && (
          <div className="vp-resume-note" data-player-ui onClick={e => e.stopPropagation()}>
            <RotateCcw size={14} />
            <span>Resumed from {formatTime(resumePrompt)}</span>
            <button type="button" className="vp-chip" onClick={() => resume(0)}>Start over</button>
          </div>
        )}

        {nextUp && countdown !== null && (
          <div style={{ position: 'absolute', right: 16, bottom: 130, background: 'rgba(10,10,15,.92)', color: '#fff', padding: 14, borderRadius: 12, zIndex: 9, maxWidth: 320, border: '1px solid var(--accent)' }} data-player-ui onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 12, opacity: .75, marginBottom: 2 }}><ListVideo size={13} style={{ verticalAlign: 'middle' }} /> Next episode in {countdown}s</div>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>{nextUp.label}</div>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn btn-primary" onClick={() => goToVideo(nextUp.id)}><Play size={14} /> Play now</button>
              <button className="btn btn-ghost" style={{ color: '#fff' }} onClick={() => { setNextUp(null); setCountdown(null) }}>Cancel</button>
            </div>
          </div>
        )}

        {/* Locked: only the unlock button */}
        {locked && showControls && (
          <button type="button" className="vp-unlock" data-player-ui aria-label="Unlock controls" onClick={(e) => { e.stopPropagation(); setLocked(false); setShowControls(true); scheduleHide() }}>
            <Lock size={20} />
            <span>Unlock</span>
          </button>
        )}

        {!locked && showControls && (
          <>
            {/* TOP: title + all video features as compact circular icons with labels */}
            <div className="vp-top" data-player-ui onPointerDown={bump} onTouchStart={bump} onClick={bump}>
              <div className="vp-topbar">
                <button type="button" className="vp-icon-btn" onClick={(e) => { e.stopPropagation(); close() }} aria-label="Back" title="Back"><ArrowLeft size={20} /></button>
                <span className="vp-title" title={video.name}>{video.name}</span>
                <div className="vp-top-actions">
                  {video.height && video.height >= 720 && (
                    <span className="vp-hd-badge" title={(video.height >= 1080 ? 'Full HD ' : 'HD ') + video.width + '×' + video.height}>{video.height >= 1080 ? 'FHD' : 'HD'}</span>
                  )}
                  <button type="button" className="vp-icon-btn" onClick={(e) => { e.stopPropagation(); void startCast() }} aria-label="Cast" title="Cast"><Cast size={18} /></button>
                  <button type="button" className={'vp-icon-btn' + (activeSub ? ' active' : '')} onClick={(e) => { e.stopPropagation(); openPanel('cc') }} aria-label="Subtitles (CC)" title="Subtitles (CC)"><SubIcon size={18} /></button>
                  <button type="button" className="vp-icon-btn" onClick={(e) => { e.stopPropagation(); setShowSettings(true); bump() }} aria-label="Playlist and playback options" title="Playlist and playback options"><ListVideo size={18} /></button>
                  <button type="button" className="vp-icon-btn" onClick={(e) => { e.stopPropagation(); setShowSettings(true); bump() }} aria-label="More options" title="More options"><MoreVertical size={18} /></button>
                </div>
              </div>
              {/* Compact shortcuts: core controls plus the arrow that expands the rest */}
              <div className="vp-tools" role="toolbar" aria-label="Video shortcuts">
                <ToolBtn icon={Lock} label="Video Lock" active={locked} onClick={() => { setLocked(true); bump() }} />
                <ToolBtn icon={muted ? VolumeX : Volume2} label="Mute" active={muted} onClick={() => { toggleMute(); bump() }} />
                <ToolBtn icon={Headphones} label="Background Play" active={bgPlay} onClick={() => { toggleBgPlay() }} />
                <ToolBtn icon={Gauge} label="Playback Speed" onClick={() => openPanel('speed')} badge={speed !== 1 ? speed + 'x' : undefined} />
                <button
                  type="button"
                  className={'vp-tool vp-tool-arrow' + (expandedTools ? ' active' : '')}
                  onClick={(e) => { e.stopPropagation(); setExpandedTools(x => !x); bump() }}
                  aria-label={expandedTools ? 'Hide more settings' : 'Show more settings'}
                  aria-expanded={expandedTools}
                  title={expandedTools ? 'Hide more settings' : 'More settings'}
                >
                  <span className="vp-tool-circle">{expandedTools ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}</span>
                  <span className="vp-tool-label">{expandedTools ? 'Less' : 'More'}</span>
                </button>
              </div>
              {expandedTools && (
                <div className="vp-tools vp-tools-more" role="toolbar" aria-label="More video settings">
                  <ToolBtn icon={Moon} label="Night Mode" active={nightMode} onClick={() => { setNightMode(n => !n); bump() }} />
                  <ToolBtn icon={Repeat} label="A-B Repeat" active={abA !== null} onClick={() => { cycleAB(); bump() }} />
                  <ToolBtn icon={Layers} label="Pop-up Play" onClick={() => floatPlayer()} />
                  <ToolBtn icon={SlidersHorizontal} label="Equalizer" active={panel === 'eq'} onClick={() => { ensureAudioGraph(); openPanel('eq') }} />
                  <ToolBtn icon={FlipHorizontal} label="Mirror" active={mirror} onClick={() => { setMirror(m => !m); bump() }} />
                  <ToolBtn icon={Smartphone} label="Landscape" active={orientationLock !== 'auto'} onClick={() => { void cycleOrientation() }} badge={orientationLock === 'portrait' ? 'P' : orientationLock === 'landscape' ? 'L' : undefined} />
                  <ToolBtn icon={ZoomIn} label="Zoom" active={zoom !== 1} onClick={() => { cycleZoom(); bump() }} badge={zoom !== 1 ? zoom + 'x' : undefined} />
                  <ToolBtn icon={Monitor} label="Aspect Ratio" active={aspect !== 'contain'} onClick={() => openPanel('aspect')} />
                  <ToolBtn icon={AlignLeft} label="Sub Sync" active={(settings.subtitleOffset || 0) !== 0} onClick={() => openPanel('subsync')} />
                  <ToolBtn icon={AudioLines} label="Audio Track" onClick={() => openPanel('audio')} />
                  <ToolBtn icon={Camera} label="Screenshot" onClick={() => { void captureFrame() }} />
                  <ToolBtn icon={Info} label="Video Info" onClick={() => { setShowInfo(true); bump() }} />
                </div>
              )}
              {abA !== null && (
                <div className="vp-ab-note">A-B loop: A {formatTime(abA)}{abB !== null ? ' → B ' + formatTime(abB) : ' · tap A-B Repeat again to set B'}</div>
              )}
              {captureMsg && <div className="vp-ab-note">{captureMsg}</div>}
              {renderPanel()}
            </div>

            {/* BOTTOM: full-width timeline + main controls */}
            <div className="vp-bottom" data-player-ui onPointerDown={bump} onTouchStart={bump} onClick={bump}>
              <div className="vp-timeline-row">
                <span className="vp-time" aria-label="Current time">{formatTime(timelineValue)}</span>
                <div className="vp-timeline">
                  {dragging && dragTime !== null && (
                    <div className="vp-drag-bubble" style={{ left: `clamp(44px, ${timelinePct}%, calc(100% - 44px))` }}>
                      <strong>{formatTime(dragTime)}</strong>
                      {dragStart !== null && <span>{formatTime(dragStart)} → {formatTime(dragTime)}</span>}
                    </div>
                  )}
                  <input
                    className="vp-range"
                    type="range"
                    min={0}
                    max={timelineMax}
                    step={0.1}
                    value={Math.min(timelineValue, timelineMax || 0)}
                    aria-label="Video progress"
                    onPointerDown={(e) => { e.stopPropagation(); beginDrag() }}
                    onPointerUp={finishDrag}
                    onPointerCancel={finishDrag}
                    onBlur={finishDrag}
                    onChange={(e) => onDragValue(+e.target.value)}
                    style={{ background: `linear-gradient(to right, var(--accent) 0%, #e879f9 ${timelinePct}%, rgba(255,255,255,.25) ${timelinePct}%, rgba(255,255,255,.25) 100%)` }}
                  />
                </div>
                <span className="vp-time" style={{ textAlign: 'right' }} aria-label="Total duration">{formatTime(duration)}</span>
              </div>
              <div className="vp-main-controls">
                <button type="button" className="vp-ctrl" onClick={() => { goPrev(); bump() }} aria-label="Previous video" title="Previous video">
                  <SkipBack size={24} />
                </button>
                <button type="button" className="vp-ctrl vp-play" onClick={() => { togglePlay(); bump() }} aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause' : 'Play'}>
                  {playing ? <Pause size={28} fill="#fff" /> : <Play size={28} fill="#fff" />}
                </button>
                <button type="button" className="vp-ctrl" onClick={() => { goNext(); bump() }} aria-label="Next video" title="Next video">
                  <SkipForward size={24} />
                </button>
              </div>
            </div>
          </>
        )}

        {showInfo && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.7)', zIndex: 40, display: 'grid', placeItems: 'center' }} data-player-ui onClick={(e) => { e.stopPropagation(); setShowInfo(false) }}>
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
        <div className="vp-settings-drawer" data-player-ui onClick={e => e.stopPropagation()}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <strong style={{ fontSize: 14, flex: 1, minWidth: 120 }}>{video.name}</strong>
            {series && <span className="chip">{series.series} · {episodeLabel(video)}</span>}
            <button className="btn btn-ghost" style={{ padding: '6px 10px' }} onClick={() => toggleWatched(video.id)}>
              {video.watched ? <CheckCircle2 size={14} /> : <Circle size={14} />} {video.watched ? 'Watched' : 'Mark watched'}
            </button>
            <button className="btn btn-ghost" style={{ padding: '6px 10px' }} onClick={() => setShowSettings(false)}>Close</button>
          </div>

          {series && (prevEp || nextEp) && (
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
              {prevEp && <button className="btn btn-ghost" onClick={goPrev}><SkipBack size={14} /> Previous: {episodeLabel(prevEp)}</button>}
              {nextEp && <button className="btn btn-ghost" onClick={goNext}><SkipForward size={14} /> Next: {episodeLabel(nextEp)}</button>}
            </div>
          )}

          <div className="row" style={{ marginBottom: 10 }}>
            <label style={{ fontSize: 13 }}>Speed</label>
            <select className="select" style={{ width: 100 }} value={speed} onChange={e => setSpeed(+e.target.value)}>
              {SPEEDS.map(s => <option key={s} value={s}>{s}x</option>)}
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
            <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => { void captureFrame() }}><Camera size={13} /> Capture frame (PNG)</button>
            <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => setSettings({ videoColour: { brightness: 1, contrast: 1, saturation: 1, hue: 0 } })}>Reset colour</button>
            <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={floatPlayer}>Float over other pages</button>
            <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => { toggleFullscreen(); bump() }}>{fullscreen ? <Minimize size={13} /> : <Maximize size={13} />} {fullscreen ? 'Exit fullscreen' : 'Fullscreen'}</button>
            <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => { void togglePip(); bump() }}><PictureInPicture2 size={13} /> Picture in picture</button>
            <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => { void startCast(); bump() }}><Cast size={13} /> Cast</button>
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
            Single tap shows or hides the controls; they hide after 4 seconds while playing and stay visible while paused. Swipe left or right on the video to seek continuously. Swipe up or down on the left side for brightness and on the right side for volume. Double-tap the centre to play or pause. Double-tap the left or right side to skip 10 seconds. Press and hold for 2x speed; release to restore.
            {nextEp ? ' When this episode ends, the next episode starts automatically after a short countdown.' : ''}
          </div>
        </div>
      )}
    </div>
  )
}
