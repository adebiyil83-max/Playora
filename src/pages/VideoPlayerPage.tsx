import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useStore } from '../store'
import { formatTime, formatDuration, formatClock } from '../utils/format'
import { nextEpisode, previousEpisode, seriesInfoOf, episodeLabel, buildSeries } from '../utils/videoOrg'
import { refreshNativeStreamUrls } from '../utils/nativeMedia'
import {
  hasNative, nativeCast, nativeGetVolume, nativeSetVolume, nativeGetScreenBrightness, nativeSetScreenBrightness, nativeSetOrientation, nativeSetVideoEdgeToEdge, nativeSetVideoStatusBarVisible,
  nativeStartMediaSession, nativeStopMediaSession, nativeSetPipEnabled, nativeEnterPip,
  nativeRequestNotificationPermission, nativeSaveScreenshot, nativeUpdateMediaSessionFull, nativeUpdateWidget,
  nativeSubtitleHash,
} from '../utils/native'
import {
  parseSubtitle, detectMediaName, subtitleLanguageOf, extractEmbeddedSubtitles, searchOpenSubtitles,
  downloadOpenSubtitle, fetchSubtitleText, loadSubtitleChoice, saveSubtitleChoice,
  getDownloadedSubtitles, saveDownloadedSubtitle, SUBTITLE_LANGUAGES,
  type Cue, type EmbeddedTrack, type SubtitleChoice, type OnlineSubtitle, type DownloadedSubtitle,
} from '../utils/subtitles'
import {
  ensureMediaActionHandler, setPlayerActionHandler, backgroundAudioActive, backgroundAudioExists,
  takeBackgroundAudio, startBackgroundAudio, stopBackgroundAudio,
} from '../components/backgroundAudio'
import {
  X, Play, Pause, Maximize, Minimize, Lock, RotateCcw, ArrowLeft, ChevronLeft, ChevronRight, Sun, MoreVertical,
  AudioLines, CheckCircle2, Circle, BookmarkPlus, Bookmark, SkipForward, SkipBack, Cast, ListVideo, Camera,
  PictureInPicture2, Layers, Moon, Repeat, SlidersHorizontal, FlipHorizontal,
  VolumeX, Volume2, Headphones, Gauge, FastForward, Monitor, AlignLeft, Info, ZoomIn, Subtitles as SubIcon,
  Search, Download, Globe, Palette, Sparkles, Wand2, Languages, FileText, RotateCw, Rewind,
} from 'lucide-react'
import { aiConfigured, translateCuesAi, translateCuesBasic, TRANSLATION_LANGUAGES, translationLanguageLabel } from '../utils/aiSubs'

type Panel = 'speed' | 'cc' | 'audio' | 'aspect' | 'zoom' | 'subsync' | 'eq' | 'enhance' | null
type Side = 'left' | 'center' | 'right'

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]
const ZOOMS = [0.6, 0.8, 1, 1.02, 1.25, 1.5, 2]
const MIN_ZOOM = 0.5
const MAX_ZOOM = 3
const fmtZoom = (z: number) => (Math.round(z * 100) / 100).toFixed(2) + 'x'

type SavedOrient = 'landscape' | 'portrait'
const orientKey = (id: string) => 'playora-video-orient-' + id
function readSavedOrientation(id: string): SavedOrient | null {
  try {
    const v = localStorage.getItem(orientKey(id))
    return v === 'landscape' || v === 'portrait' ? v : null
  } catch { return null }
}
function saveVideoOrientation(id: string, o: SavedOrient): void {
  try { localStorage.setItem(orientKey(id), o) } catch { /* ignore */ }
}

function ToolBtn({ icon: Icon, label, onClick, active, badge, title, lock }: { icon: any; label: string; onClick: () => void; active?: boolean; badge?: string; title?: string; lock?: boolean }) {
  return (
    <button type="button" className={'vp-tool' + (active ? ' active' : '')} onClick={(e) => { e.stopPropagation(); onClick() }} title={title || label} aria-label={title || label}>
      <span className="vp-tool-circle"><Icon size={16} />{badge && <span className="vp-tool-badge">{badge}</span>}{lock && <span className="vp-tool-lock" aria-hidden="true"><Lock size={9} /></span>}</span>
      <span className="vp-tool-label">{label}</span>
    </button>
  )
}

// The Remote Playback API defines "remote" as a getter on HTMLMediaElement.prototype.
// Reading that getter on the prototype itself throws, so only test for the property.
function hasRemotePlayback(): boolean {
  try { return typeof HTMLMediaElement !== 'undefined' && 'remote' in HTMLMediaElement.prototype } catch { return false }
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
  const [subChoice, setSubChoice] = useState<SubtitleChoice>({ kind: 'off' })
  const [embeddedTracks, setEmbeddedTracks] = useState<EmbeddedTrack[]>([])
  const [embeddedLoading, setEmbeddedLoading] = useState(false)
  const [downloadedSubs, setDownloadedSubs] = useState<DownloadedSubtitle[]>([])
  const [subNotice, setSubNotice] = useState('')
  const [onlineOpen, setOnlineOpen] = useState(false)
  const [onlineQuery, setOnlineQuery] = useState('')
  const [onlineYear, setOnlineYear] = useState('')
  const [onlineDetected, setOnlineDetected] = useState('')
  const [fileHash, setFileHash] = useState<{ hash: string; size: number } | null>(null)
  const [onlineSeason, setOnlineSeason] = useState('')
  const [onlineEpisode, setOnlineEpisode] = useState('')
  const [onlineSeries, setOnlineSeries] = useState(false)
  const [onlineLang, setOnlineLang] = useState('en')
  const [onlineResults, setOnlineResults] = useState<OnlineSubtitle[]>([])
  const [onlineBusy, setOnlineBusy] = useState(false)
  const [onlineDownloading, setOnlineDownloading] = useState<number | null>(null)
  const [onlineError, setOnlineError] = useState('')
  const [onlineEmpty, setOnlineEmpty] = useState('')
  const [subSuccess, setSubSuccess] = useState('')
  const [pipActive, setPipActive] = useState(false)
  const [audioTracks, setAudioTracks] = useState<{ index: number; label: string }[]>([])
  const [activeAudio, setActiveAudio] = useState(0)
  const [mediaError, setMediaError] = useState('')
  const [nextUp, setNextUp] = useState<{ id: string; label: string; kind?: 'episode' | 'video' } | null>(null)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [castNote, setCastNote] = useState('')
  const [nightMode, setNightMode] = useState(false)
  const [mirror, setMirror] = useState(false)
  const [aspect, setAspect] = useState<'contain' | 'cover' | 'fill' | 'original'>('contain')
  const [muted, setMuted] = useState(false)
  const [bgPlay, setBgPlay] = useState(false)
  const [abA, setAbA] = useState<number | null>(null)
  const [abB, setAbB] = useState<number | null>(null)
  const [showInfo, setShowInfo] = useState(false)
  const [vol, setVol] = useState(1)
  const [bassBoost, setBassBoost] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [picRect, setPicRect] = useState<{ left: number; top: number; width: number; height: number } | null>(null)
  const [panel, setPanel] = useState<Panel>(null)
  const [holdSpeed, setHoldSpeed] = useState(false)
  const [seekFeedback, setSeekFeedback] = useState<{ side: Side; text: string; id: number } | null>(null)
  const [skipInd, setSkipInd] = useState<{ side: 'left' | 'right'; total: number; target: number; id: number } | null>(null)
  const [subY, setSubYState] = useState<number | null>(null)
  const [subDragging, setSubDragging] = useState(false)
  const [subBlockH, setSubBlockH] = useState(44)
  const [seekToast, setSeekToast] = useState('')
  const [dragging, setDragging] = useState(false)
  const [dragTime, setDragTime] = useState<number | null>(null)
  const [dragStart, setDragStart] = useState<number | null>(null)
  const [expandedTools, setExpandedTools] = useState(false)
  const [brightness, setBrightness] = useState(1)
  const [gestureHud, setGestureHud] = useState<{ kind: 'bright' | 'vol'; value: number } | null>(null)
  const [swipeSeek, setSwipeSeek] = useState<{ delta: number; target: number; from: number } | null>(null)
  const [orientationLock, setOrientationLock] = useState<'auto' | 'landscape' | 'portrait'>('auto')
  const [orientTick, setOrientTick] = useState(0)
  const [translateOpen, setTranslateOpen] = useState<'basic' | 'ai' | null>(null)
  const [translateTarget, setTranslateTarget] = useState('en')
  const [translating, setTranslating] = useState<{ kind: 'basic' | 'ai'; done: number; total: number } | null>(null)
  const [translateNotice, setTranslateNotice] = useState('')
  const [showCast, setShowCast] = useState(false)

  const vc = settings.videoColour
  const sp = settings.subtitlePrefs
  const presetSubY = sp.position === 'top' ? 0.1 : sp.position === 'center' ? 0.5 : 0.9
  const resolvedSubY = subY !== null ? subY : (typeof sp.y === 'number' && isFinite(sp.y) ? sp.y : presetSubY)

  const audioCtxRef = useRef<any>(null)
  const audioSourceRef = useRef<any>(null)
  const audioBassRef = useRef<any>(null)
  const audioGainRef = useRef<any>(null)
  const cuesRef = useRef<Cue[]>([])
  const hideTimer = useRef<number | null>(null)
  const showSettingsRef = useRef(false)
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
  const timelineDragRef = useRef<{ left: number; startPos: number; width: number; startX?: number; lastX?: number; dur?: number; moved?: boolean; target?: number } | null>(null)
  const durationRef = useRef(0)
  const showControlsRef = useRef(true)
  const lockedRef = useRef(false)
  const panelRef = useRef<Panel>(null)
  const lastTouchEndRef = useRef(0)
  const hashCacheRef = useRef<{ url: string; value: { hash: string; size: number } | null; promise: Promise<{ hash: string; size: number } | null> } | null>(null)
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
  const pinchRef = useRef<{ startDist: number; startZoom: number } | null>(null)
  const pinchingRef = useRef(false)
  const skipRef = useRef<{ side: 'left' | 'right'; total: number; startPos: number; last: number } | null>(null)
  const skipTimer = useRef<number | null>(null)
  const subDragRef = useRef<{ startY: number; startClientY: number; moved: boolean } | null>(null)
  const subLayerRef = useRef<HTMLDivElement>(null)
  const subBlockRef = useRef<HTMLDivElement>(null)
  const subYLiveRef = useRef<number | null>(null)
  const dragRafRef = useRef<number | null>(null)
  const noUiFlashRef = useRef(false)
  const noUiFlashTimer = useRef<number | null>(null)
  const subSuccessTimer = useRef<number | null>(null)

  durationRef.current = duration
  showControlsRef.current = showControls
  showSettingsRef.current = showSettings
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

  // All subtitle choices: embedded tracks, sidecar files next to the video, downloaded files.
  const sidecarOptions = (() => {
    if (!video) return []
    const list = [...(video.availableSubtitles || [])]
    if (video.subtitleUrl && !list.some(s => s.url === video.subtitleUrl)) {
      list.unshift({ name: video.subtitleName || 'Selected subtitle', url: video.subtitleUrl })
    }
    return list
  })()
  const embeddedOptions: { key: string; label: string; choice: SubtitleChoice }[] = embeddedTracks.map(t => ({
    key: 'emb:' + t.index,
    label: `${t.label}${t.language && !t.label.toLowerCase().includes(t.language.toLowerCase()) ? ' · ' + t.language : ''} (embedded)`,
    choice: { kind: 'embedded', index: t.index, name: t.label, language: t.language } as SubtitleChoice,
  }))
  const urlOptions: { key: string; label: string; choice: SubtitleChoice }[] = sidecarOptions.map(s => ({
    key: 'url:' + s.url,
    label: `${s.name} · ${subtitleLanguageOf(s.name)}`,
    choice: { kind: 'url', url: s.url, name: s.name, language: subtitleLanguageOf(s.name) },
  }))
  const inlineOptions: { key: string; label: string; choice: SubtitleChoice }[] = downloadedSubs.map((s, i) => ({
    key: 'inline:' + i,
    label: `${s.name}${s.language ? ' · ' + s.language : ''} (downloaded)`,
    choice: { kind: 'inline', name: s.name, text: s.text, language: s.language },
  }))
  const allSubOptions = [...embeddedOptions, ...urlOptions, ...inlineOptions]
  const choiceKey = (c: SubtitleChoice): string => {
    if (c.kind === 'embedded') return 'emb:' + c.index
    if (c.kind === 'url') return 'url:' + c.url
    if (c.kind === 'inline') {
      const idx = downloadedSubs.findIndex(s => s.name === c.name && s.text === c.text)
      return idx >= 0 ? 'inline:' + idx : ''
    }
    return 'off'
  }
  const activeSubKey = choiceKey(subChoice)
  const activeSub = subChoice.kind !== 'off'
  const applySubtitleChoice = (choice: SubtitleChoice) => {
    // Replace the active subtitle. Drop the old cues and text at once, so the old external
    // subtitle can never stay visible together with the new one. Saved subtitle files stay
    // on the phone and remain available in the subtitle menu.
    cuesRef.current = []
    setSubtitleText('')
    setSubChoice(choice)
    if (video) {
      saveSubtitleChoice(video.id, choice)
      if (choice.kind === 'url') updateVideo(video.id, { subtitleUrl: choice.url, subtitleName: choice.name })
    }
  }

  // Show the cue for the current position right after a subtitle source is chosen, even while paused.
  const refreshCueAt = (t: number) => {
    const curSettings = useStore.getState().settings
    const off = (curSettings.subtitleOffset || 0) - (curSettings.videoAudioOffsetMs || 0) / 1000
    const cue = cuesRef.current.find(c => t >= c.start + off && t <= c.end + off)
    setSubtitleText(cue ? cue.text : '')
  }

  // Load subtitle cues for the selected source (embedded track, sidecar file or downloaded text).
  useEffect(() => {
    cuesRef.current = []
    setSubtitleText('')
    if (!video || subChoice.kind === 'off') return
    let alive = true
    const currentTime = vref.current?.currentTime || 0
    if (subChoice.kind === 'embedded') {
      const track = embeddedTracks.find(t => t.index === subChoice.index)
      if (track) { cuesRef.current = track.cues; refreshCueAt(currentTime) }
      return
    }
    if (subChoice.kind === 'inline') {
      cuesRef.current = parseSubtitle(subChoice.text, subChoice.name)
      if (!cuesRef.current.length) setSubNotice('The subtitle file has no readable cues.')
      else refreshCueAt(currentTime)
      return
    }
    const url = subChoice.url
    const name = subChoice.name || ''
    fetchSubtitleText(url)
      .then(text => {
        if (!alive) return
        cuesRef.current = parseSubtitle(text, name)
        refreshCueAt(vref.current?.currentTime || 0)
      })
      .catch(() => { if (alive) setSubNotice('The subtitle file could not be read.') })
    return () => { alive = false }
  }, [subChoice.kind, subChoice.kind === 'embedded' ? subChoice.index : '', subChoice.kind === 'url' ? subChoice.url : '', subChoice.kind === 'inline' ? subChoice.name + ':' + subChoice.text.length + ':' + subChoice.text.charCodeAt(0) + ':' + subChoice.text.charCodeAt(Math.floor(subChoice.text.length / 2)) : '', embeddedTracks, video?.id])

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
      if (subDragRef.current) { scheduleHide(); return }
      // An open settings panel keeps the controls visible until the interaction is finished.
      if (panelRef.current) return
      // An open three-dot feature menu keeps the controls visible until it is closed.
      if (showSettingsRef.current) return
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
  /** Close the floating player panel (subtitles, speed, audio...) and drop its reference. */
  const closePanel = () => {
    panelRef.current = null
    setPanel(null)
  }
  const nudgeSubOffset = (delta: number) => {
    const cur = useStore.getState().settings.subtitleOffset || 0
    setSettings({ subtitleOffset: Math.round((cur + delta) * 10) / 10 })
    bump()
  }

  // One place for Play/Pause commands. Every control (button, double tap, notification,
  // lock screen, PiP, widget) uses these. Each command is idempotent: Play never pauses,
  // Pause never starts playback.
  const playNow = () => {
    const v = vref.current
    if (!v) return
    setResumePrompt(null)
    // Audio focus: only one medium plays at a time unless the user turned this setting off.
    const st = useStore.getState()
    if (st.settings.pauseMusicOnVideo && st.player.isPlaying) st.setIsPlaying(false)
    if (!v.paused && !v.ended) {
      playingRef.current = true
      setPlaying(true)
      if (!noUiFlashRef.current) { setShowControls(true); scheduleHide() }
      return
    }
    try {
      const p = v.play()
      if (p && typeof p.then === 'function') {
        p.then(() => {
          if (!v.paused) {
            playingRef.current = true; setPlaying(true)
            if (!noUiFlashRef.current) { setShowControls(true); scheduleHide() }
          }
        }).catch(() => { /* blocked or not ready */ })
      }
    } catch { /* ignore */ }
  }
  const pauseNow = () => {
    const v = vref.current
    if (!v) return
    if (!v.paused) { try { v.pause() } catch { /* ignore */ } }
    playingRef.current = false
    setPlaying(false)
    if (!noUiFlashRef.current) { clearHide(); setShowControls(true) }
  }
  const togglePlay = () => {
    const v = vref.current
    if (!v) return
    if (v.paused || v.ended) playNow()
    else pauseNow()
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

  // Android status bar during video: always visible with a fully transparent background.
  // The movie plays edge-to-edge behind it (no black strip, no extra top padding, no resize).
  // It stays transparent while playing, paused and with controls shown or hidden. The normal
  // app window is restored when the player closes (or when the floating PiP window opens).
  useEffect(() => {
    if (!hasNative('setVideoEdgeToEdge')) return
    try { nativeSetVideoEdgeToEdge(true) } catch { /* ignore */ }
    return () => { try { nativeSetVideoEdgeToEdge(false) } catch { /* ignore */ } }
  }, [])
  useEffect(() => {
    if (!hasNative('setVideoEdgeToEdge')) return
    try { nativeSetVideoEdgeToEdge(!pipActive) } catch { /* ignore */ }
  }, [pipActive])

  // The Android status bar shows with the controls and hides with them. It is never forced
  // visible while the controls are hidden (the movie fills the whole screen), and it has a
  // transparent background when it shows, so the picture never moves or gets a black strip.
  useEffect(() => {
    if (!hasNative('setVideoStatusBarVisible')) return
    try { nativeSetVideoStatusBarVisible(showControls && !pipActive) } catch { /* ignore */ }
  }, [showControls, pipActive])

  useEffect(() => () => {
    if (hideTimer.current !== null) window.clearTimeout(hideTimer.current)
    if (pendingSingleRef.current !== null) window.clearTimeout(pendingSingleRef.current)
    if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current)
    if (seekToastTimer.current !== null) window.clearTimeout(seekToastTimer.current)
    if (dragClearTimer.current !== null) window.clearTimeout(dragClearTimer.current)
    if (resumeTimer.current !== null) window.clearTimeout(resumeTimer.current)
    if (feedbackTimer.current !== null) window.clearTimeout(feedbackTimer.current)
    if (skipTimer.current !== null) window.clearTimeout(skipTimer.current)
    if (dragRafRef.current !== null) cancelAnimationFrame(dragRafRef.current)
    if (noUiFlashTimer.current !== null) window.clearTimeout(noUiFlashTimer.current)
    if (subSuccessTimer.current !== null) window.clearTimeout(subSuccessTimer.current)
    try { audioCtxRef.current?.close?.() } catch { /* ignore */ }
  }, [])

  const goToVideo = (targetId: string) => {
    const st = useStore.getState()
    const cur = st.videos.find(v => v.id === video?.id)
    if (cur && !cur.watched) updateVideo(cur.id, { watched: true, position: 0, lastWatchedAt: Date.now() })
    // A video opened automatically starts from the beginning, never from an old saved position.
    if (targetId !== video?.id && st.videos.some(v => v.id === targetId)) {
      updateVideo(targetId, { position: 0, watched: false })
    }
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
    playingRef.current = false
    setPlaying(false)
    setPosition(video.position || 0)
    setResumePrompt(null)
    setSubChoice({ kind: 'off' })
    setEmbeddedTracks([])
    setDownloadedSubs(getDownloadedSubtitles(video.id))
    setSubNotice('')
    setOnlineOpen(false); setOnlineResults([]); setOnlineError(''); setOnlineBusy(false); setOnlineDownloading(null)
    setAudioTracks([])
    cuesRef.current = []
    setNextUp(null); setCountdown(null); setCastNote(''); setShowCast(false); setTranslateOpen(null); setTranslateNotice('')
    setAbA(null); setAbB(null); setPanel(null); panelRef.current = null
    setZoom(1); setAspect('contain')
    try {
      const rawY = localStorage.getItem('playora-sub-y-' + video.id)
      const n = rawY === null ? NaN : Number(rawY)
      setSubYState(Number.isFinite(n) && n >= 0 && n <= 1 ? n : null)
    } catch { setSubYState(null) }
    setDragTime(null); setDragStart(null); setDragging(false); draggingRef.current = false
    v.load()
    const videoId = video.id
    const onMeta = () => {
      const d = isFinite(v.duration) ? v.duration : 0
      setDuration(d)
      durationRef.current = d
      // Audio focus: pause music when a video starts (unless the user turned this setting off).
      const musicState = useStore.getState()
      if (musicState.settings.pauseMusicOnVideo && musicState.player.isPlaying) musicState.setIsPlaying(false)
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
      const startAt = !musicState.settings.resumePlayback
        ? 0
        : (bgResumeRef.current !== null ? bgResumeRef.current : (video.position || 0))
      bgResumeRef.current = null
      if (startAt > 3 && (!d || startAt < d - 2)) {
        v.currentTime = startAt
        setResumePrompt(startAt)
        if (resumeTimer.current !== null) window.clearTimeout(resumeTimer.current)
        resumeTimer.current = window.setTimeout(() => setResumePrompt(null), 6000)
      }
      playNow()
    }
    const onTime = () => {
      const t = v.currentTime
      if (!draggingRef.current) setPosition(t)
      const curSettings = useStore.getState().settings
      const off = (curSettings.subtitleOffset || 0) - (curSettings.videoAudioOffsetMs || 0) / 1000
      const cue = cuesRef.current.find(c => t >= c.start + off && t <= c.end + off)
      setSubtitleText(cue ? cue.text : '')
      const now = Date.now()
      // Save the resume point every 5 seconds, not every 2 seconds. Each save copies the video
      // list in the shared store and is written to storage, so a longer gap keeps playback smooth.
      if (now - lastSaveRef.current > 5000) {
        lastSaveRef.current = now
        const dur = isFinite(v.duration) ? v.duration : 0
        const nearEnd = dur > 0 && t >= dur - 2
        updateVideo(videoId, nearEnd ? { position: t, lastWatchedAt: now } : { position: t, lastWatchedAt: now, watched: false })
      }
    }
    const onPlayEv = () => {
      playingRef.current = true
      setPlaying(true)
      // Playing: controls come back for about four seconds, then they hide. A centre double tap
      // changes only the playback state, so it never flashes the complete controls.
      if (!noUiFlashRef.current) { setShowControls(true); scheduleHide() }
    }
    // The picture itself is the source of truth. If Android or the browser pauses the video,
    // the controls, notification and widget follow the real state.
    const onPauseEv = () => {
      if (handedOverRef.current) return
      playingRef.current = false
      setPlaying(false)
      // Paused: controls stay visible until the next tap. Centre double tap does not open them.
      if (!noUiFlashRef.current) { clearHide(); setShowControls(true) }
    }
    const onEnd = () => {
      playingRef.current = false
      setPlaying(false)
      updateVideo(videoId, { position: 0, watched: true, lastWatchedAt: Date.now() })
      const st = useStore.getState()
      const rep = st.settings.videoRepeat || 'off'
      // Repeat One: play the same video again. The completed video is never restarted otherwise.
      if (rep === 'one') {
        try { v.currentTime = 0; void v.play() } catch { /* ignore */ }
        setSeekToast('Repeat One · playing this video again')
        if (seekToastTimer.current !== null) window.clearTimeout(seekToastTimer.current)
        seekToastTimer.current = window.setTimeout(() => setSeekToast(''), 2200)
        return
      }
      const cur = st.videos.find(x => x.id === videoId)
      // Series episodes follow episode order, across seasons. Other videos follow the playback
      // queue that was opened with them.
      let nxt = cur ? nextEpisode(st.videos, cur) : null
      let kind: 'episode' | 'video' = 'episode'
      if (!nxt && cur) {
        const info = seriesInfoOf(cur)
        if (info && rep === 'all') {
          // End of the series with Repeat All: start again at the first episode.
          const grp = buildSeries(st.videos).find(g => g.name.toLowerCase() === info.series.toLowerCase())
          const first = grp?.videos.find(x => x.id !== videoId) || null
          if (first) nxt = first
        }
      }
      if (!nxt) {
        kind = 'video'
        const queue = (st.videoQueue || []).filter(id => id !== videoId)
        const qi = (st.videoQueue || []).indexOf(videoId)
        if (qi >= 0) {
          for (let i = qi + 1; i < (st.videoQueue || []).length; i++) {
            const id = st.videoQueue[i]
            if (id !== videoId && st.videos.some(x => x.id === id)) { nxt = st.videos.find(x => x.id === id) || null; break }
          }
        }
        if (!nxt && qi < 0) {
          const li = st.videos.findIndex(x => x.id === videoId)
          if (li >= 0 && li < st.videos.length - 1) nxt = st.videos[li + 1]
        }
        if (!nxt && rep === 'all' && queue.length) {
          // End of the queue with Repeat All: start again from the beginning of the queue.
          const firstId = queue.find(id => id !== videoId)
          if (firstId) nxt = st.videos.find(x => x.id === firstId) || null
        }
      }
      if (nxt && (st.settings.autoNextEpisode || rep === 'all')) {
        const info = seriesInfoOf(nxt)
        setNextUp({ id: nxt.id, kind, label: info ? episodeLabel(nxt) + ' · ' + nxt.name.replace(/\.[^.]+$/, '') : nxt.name })
        setCountdown(8)
      }
      // No next video and Repeat is off: playback stops normally at the end.
    }
    // A local stream URL can become invalid when Android recreates the app process (the media
    // server picks a new port). On the first error, rebase saved URLs and retry once.
    let urlRetried = false
    const onErr = () => {
      playingRef.current = false
      setPlaying(false)
      const cur = useStore.getState().videos.find(x => x.id === videoId)
      const retry = async () => {
        if (!urlRetried && cur && cur.source === 'device' && cur.url.startsWith('http://127.0.0.1:')) {
          urlRetried = true
          try {
            await refreshNativeStreamUrls()
            const next = useStore.getState().videos.find(x => x.id === videoId)
            if (next && next.url && next.url !== cur.url) {
              setMediaError('')
              v.src = next.url
              v.load()
              playNow()
              return
            }
          } catch { /* fall through to the error message */ }
        }
        setMediaError('This video cannot be played. The file may have moved, or the format is not supported by this player.')
      }
      void retry()
    }
    v.addEventListener('loadedmetadata', onMeta)
    v.addEventListener('timeupdate', onTime)
    v.addEventListener('play', onPlayEv)
    v.addEventListener('pause', onPauseEv)
    v.addEventListener('ended', onEnd)
    v.addEventListener('error', onErr)
    return () => {
      v.removeEventListener('loadedmetadata', onMeta)
      v.removeEventListener('timeupdate', onTime)
      v.removeEventListener('play', onPlayEv)
      v.removeEventListener('pause', onPauseEv)
      v.removeEventListener('ended', onEnd)
      v.removeEventListener('error', onErr)
      const pos = v.currentTime > 0 ? v.currentTime : 0
      if (pos > 0) window.setTimeout(() => updateVideo(videoId, { position: pos, lastWatchedAt: Date.now() }), 30)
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

  // Detect embedded subtitle tracks and restore the saved subtitle choice for this video.
  useEffect(() => {
    if (!video) return
    let alive = true
    const videoId = video.id
    const saved = loadSubtitleChoice(videoId)
    if (saved && (saved.kind === 'url' || saved.kind === 'inline')) {
      setSubChoice(saved)
    }
    setEmbeddedLoading(true)
    void extractEmbeddedSubtitles(video.url).then(tracks => {
      if (!alive) return
      setEmbeddedTracks(tracks)
      setEmbeddedLoading(false)
      const cur = useStore.getState().videos.find(v => v.id === videoId)
      const side = [...(cur?.availableSubtitles || [])]
      if (cur?.subtitleUrl && !side.some(s => s.url === cur.subtitleUrl)) {
        side.unshift({ name: cur.subtitleName || 'Selected subtitle', url: cur.subtitleUrl })
      }
      const sideFirst = side[0]?.url || ''
      if (saved?.kind === 'embedded') {
        if (tracks.some(t => t.index === saved.index)) {
          setSubChoice(saved)
        } else if (tracks.length) {
          const c: SubtitleChoice = { kind: 'embedded', index: tracks[0].index, name: tracks[0].label, language: tracks[0].language }
          setSubChoice(c); saveSubtitleChoice(videoId, c)
        } else if (sideFirst) {
          const c: SubtitleChoice = { kind: 'url', url: sideFirst, name: side[0].name, language: subtitleLanguageOf(side[0].name) }
          setSubChoice(c); saveSubtitleChoice(videoId, c)
        }
      } else if (saved?.kind === 'url' || saved?.kind === 'inline' || saved?.kind === 'off') {
        // Keep the user's saved choice (including Off).
      } else if (tracks.length) {
        // Automatic subtitle detection: turn on the first track (English preferred).
        const pick = tracks.find(t => /\b(en|eng|english)\b/i.test((t.language || '') + ' ' + (t.label || ''))) || tracks[0]
        const c: SubtitleChoice = { kind: 'embedded', index: pick.index, name: pick.label, language: pick.language }
        setSubChoice(c); saveSubtitleChoice(videoId, c)
        setSubNotice(`Embedded subtitles detected: ${pick.label}`)
      } else if (sideFirst) {
        const c: SubtitleChoice = { kind: 'url', url: sideFirst, name: side[0].name, language: subtitleLanguageOf(side[0].name) }
        setSubChoice(c); saveSubtitleChoice(videoId, c)
      }
    })
    return () => { alive = false }
  }, [video?.id])

  // Picture-in-Picture: the Android activity shows this video in the floating window when the
  // user presses Home while it plays. The browser uses the standard HTML5 PiP API.
  useEffect(() => {
    const w = window as any
    const onPip = (active: boolean) => setPipActive(!!active)
    w.__playoraPip = onPip
    return () => {
      if (w.__playoraPip === onPip) delete w.__playoraPip
      nativeSetPipEnabled(false, 16, 9)
    }
  }, [])

  useEffect(() => {
    if (!video) return
    const anyV = vref.current as any
    const w = video.width || anyV?.videoWidth || 16
    const h = video.height || anyV?.videoHeight || 9
    nativeSetPipEnabled(playing, w, h)
  }, [playing, video?.id])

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

  // apply volume/bass/boost. On Android the volume slider controls the real system music volume.
  // Volume boost above 100% is real Web Audio gain (media element -> gain node -> limiter -> output).
  useEffect(() => {
    const nativeVol = hasNative('setVolume')
    if (nativeVol) { try { nativeSetVolume(vol) } catch { /* ignore */ } }
    const boost = Math.max(0, Math.min(1, settings.volumeBoost || 0))
    if (boost > 0 && vol > 0) ensureAudioGraph()
    if (audioGainRef.current) audioGainRef.current.gain.value = 1 + boost
    if (audioBassRef.current) audioBassRef.current.gain.value = bassBoost * 2
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') { try { void audioCtxRef.current.resume() } catch { /* ignore */ } }
    if (vref.current) vref.current.volume = nativeVol ? 1 : vol
  }, [vol, bassBoost, settings.volumeBoost])

  // Follow the phone's physical rotation while the player is open (both landscape directions).
  // The player keeps playing because the Android activity handles configChanges itself.
  useEffect(() => {
    if (!video?.id) return
    const bump = () => {
      setOrientTick(t => t + 1)
      // Remember the orientation this video is actually watched in (survives app restart).
      saveVideoOrientation(video.id, window.innerWidth > window.innerHeight ? 'landscape' : 'portrait')
    }
    window.addEventListener('resize', bump)
    window.addEventListener('orientationchange', bump)
    let so: any = null
    try { so = (screen as any).orientation; so?.addEventListener?.('change', bump) } catch { /* ignore */ }
    return () => {
      window.removeEventListener('resize', bump)
      window.removeEventListener('orientationchange', bump)
      try { so?.removeEventListener?.('change', bump) } catch { /* ignore */ }
    }
  }, [video?.id])

  // Per-video orientation memory: reopen this video in the orientation it was last watched in.
  // This is the orientation chosen for this video, not an automatic rule based on its size.
  useEffect(() => {
    if (!video?.id) return
    const saved = readSavedOrientation(video.id)
    const actual: SavedOrient = window.innerWidth > window.innerHeight ? 'landscape' : 'portrait'
    if (!saved) saveVideoOrientation(video.id, actual)
    setOrientationLock(saved || 'auto')
    if (hasNative('setOrientation')) {
      try { nativeSetOrientation(saved || 'auto') } catch { /* ignore */ }
    }
  }, [video?.id])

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
    // Brightness: use a saved manual value, or follow the phone's system brightness.
    // Following the system removes the window override (BRIGHTNESS_OVERRIDE_NONE), so Android
    // shows the video at the phone's real current brightness. The gesture starts from that value.
    let timer: number | null = null
    const manual = useStore.getState().settings.videoBrightnessManual
    const apply = (b: number | null) => {
      if (alive && typeof b === 'number' && isFinite(b)) {
        const nb = Math.max(0.01, Math.min(1, b))
        brightnessRef.current = nb
        setBrightness(nb)
      }
    }
    if (hasNative('setScreenBrightness')) {
      if (typeof manual === 'number' && isFinite(manual)) {
        const nb = Math.max(0.01, Math.min(1, manual))
        brightnessRef.current = nb
        setBrightness(nb)
        try { nativeSetScreenBrightness(nb) } catch { /* ignore */ }
      } else {
        try { nativeSetScreenBrightness(-1) } catch { /* ignore */ }
        if (hasNative('getScreenBrightness')) {
          timer = window.setTimeout(() => {
            nativeGetScreenBrightness().then(apply).catch(() => { /* ignore */ })
          }, 80)
        }
      }
    } else if (hasNative('getScreenBrightness')) {
      nativeGetScreenBrightness().then(apply).catch(() => { /* ignore */ })
    }
    return () => {
      alive = false
      if (timer !== null) window.clearTimeout(timer)
      if (hasNative('setScreenBrightness')) { try { nativeSetScreenBrightness(-1) } catch { /* ignore */ } }
      if (hasNative('setOrientation')) { try { nativeSetOrientation('default') } catch { /* ignore */ } }
    }
  }, [])

  useEffect(() => () => {
    if (gestureHudTimer.current !== null) window.clearTimeout(gestureHudTimer.current)
  }, [])

  // Android media session action routing: notification, lock screen, headset and Bluetooth.
  // Active whenever a video is open (controls stay working in the background, PiP and with Background Play).
  const navFromSession = (targetId: string) => {
    const st = useStore.getState()
    const cur = st.videos.find(v => v.id === video?.id)
    if (cur && !cur.watched) st.updateVideo(cur.id, { watched: true, position: 0, lastWatchedAt: Date.now() })
    st.playVideo(targetId)
    navigate('/video/' + targetId, { replace: true })
  }

  useEffect(() => {
    if (!video) return
    ensureMediaActionHandler()
    const list = useStore.getState().videos
    const idx = list.findIndex(x => x.id === video.id)
    const prevT = previousEpisode(list, video) || (idx > 0 ? list[idx - 1] : null)
    const nextT = nextEpisode(list, video) || (idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null)
    const hasPrev = !!prevT && prevT.id !== video.id
    const hasNext = !!nextT && nextT.id !== video.id
    setPlayerActionHandler((act: string) => {
      const v = vref.current
      if (act === 'play') playNow()
      else if (act === 'pause' || act === 'stop') pauseNow()
      else if (act === 'toggle') togglePlay()
      else if (act === 'next' && hasNext && nextT) navFromSession(nextT.id)
      else if (act === 'prev' && hasPrev && prevT) navFromSession(prevT.id)
      else if (act.startsWith('seek:') && v) {
        const ms = Number(act.slice(5))
        if (isFinite(ms)) seekTo(ms / 1000)
      }
    })
    return () => {
      setPlayerActionHandler(null)
      if (!handedOverRef.current && hasNative('stopMediaSession')) { try { nativeStopMediaSession() } catch { /* ignore */ } }
    }
  }, [video?.id])

  // Android media notification for the video: title, thumbnail, progress and working buttons.
  useEffect(() => {
    if (!video) return
    const push = () => {
      if (hasNative('updateMediaSessionFull')) {
        const list = useStore.getState().videos
        const idx = list.findIndex(x => x.id === video.id)
        const prevT = previousEpisode(list, video) || (idx > 0 ? list[idx - 1] : null)
        const nextT = nextEpisode(list, video) || (idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null)
        const v = vref.current
        const pos = v && isFinite(v.currentTime) ? v.currentTime : 0
        const dur = durationRef.current || (v && isFinite(v.duration) ? v.duration : 0) || video.duration || 0
        const info = seriesInfoOf(video)
        try {
          nativeUpdateMediaSessionFull({
            title: video.name,
            artist: info ? episodeLabel(video) : 'PLAYORA Video',
            album: video.folder || 'PLAYORA',
            artwork: video.thumbnail || null,
            playing: playingRef.current,
            hasPrev: !!prevT && prevT.id !== video.id,
            hasNext: !!nextT && nextT.id !== video.id,
            positionMs: Math.max(0, Math.round(pos * 1000)),
            durationMs: Math.max(0, Math.round(dur * 1000)),
            isVideo: true,
          })
        } catch { /* ignore */ }
      }
    }
    if (playing && hasNative('requestNotificationPermission')) { try { nativeRequestNotificationPermission() } catch { /* ignore */ } }
    push()
    // A paused video sends one update. The 1-second progress update only runs during playback.
    if (!playing) return
    const iv = window.setInterval(push, 1000)
    return () => window.clearInterval(iv)
  }, [video?.id, playing, video?.thumbnail, prevEp?.id, nextEp?.id])

  // Home-screen video widget: title, thumbnail, progress and buttons.
  useEffect(() => {
    if (!video) return
    const pushWidget = () => {
      const list = useStore.getState().videos
      const idx = list.findIndex(x => x.id === video.id)
      const prevT = previousEpisode(list, video) || (idx > 0 ? list[idx - 1] : null)
      const nextT = nextEpisode(list, video) || (idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null)
      const v = vref.current
      const pos = v && isFinite(v.currentTime) ? v.currentTime : 0
      const dur = durationRef.current || (v && isFinite(v.duration) ? v.duration : 0) || video.duration || 0
      const info = seriesInfoOf(video)
      void nativeUpdateWidget({
        kind: 'video',
        title: video.name,
        artist: info ? episodeLabel(video) : (video.folder || 'PLAYORA Video'),
        album: video.folder || '',
        playing: playingRef.current,
        artwork: video.thumbnail || null,
        hasPrev: !!prevT && prevT.id !== video.id,
        hasNext: !!nextT && nextT.id !== video.id,
        positionMs: Math.max(0, Math.round(pos * 1000)),
        durationMs: Math.max(0, Math.round(dur * 1000)),
      })
    }
    pushWidget()
    if (!playing) return
    const iv = window.setInterval(pushWidget, 2000)
    return () => window.clearInterval(iv)
  }, [video?.id, playing, video?.thumbnail, prevEp?.id, nextEp?.id])

  // Returning from the background: continue playback if the user did not pause it.
  useEffect(() => {
    if (!bgPlay) return
    const onVis = () => {
      if (document.visibilityState === 'visible' && playingRef.current) {
        playNow()
      }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [bgPlay])

  // The visible movie picture inside the player area. Subtitles use this rectangle so they stay
  // on the picture itself, not in the black space below it in portrait or beside it in landscape.
  const recomputePicRect = () => {
    const el = wrapRef.current
    const v = vref.current
    if (!el) { setPicRect(null); return }
    const w = el.clientWidth
    const h = el.clientHeight
    if (w <= 0 || h <= 0) return
    const vw = v?.videoWidth || video?.width || 16
    const vh = v?.videoHeight || video?.height || 9
    let dw = w
    let dh = h
    if (aspect !== 'fill') {
      const s = aspect === 'cover' ? Math.max(w / vw, h / vh) : Math.min(w / vw, h / vh)
      dw = vw * s
      dh = vh * s
    }
    dw *= zoom
    dh *= zoom
    const left = Math.max(0, (w - dw) / 2)
    const top = Math.max(0, (h - dh) / 2)
    const right = Math.min(w, (w + dw) / 2)
    const bottom = Math.min(h, (h + dh) / 2)
    const next = { left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) }
    setPicRect(cur => (cur && Math.abs(cur.left - next.left) < 0.5 && Math.abs(cur.top - next.top) < 0.5 && Math.abs(cur.width - next.width) < 0.5 && Math.abs(cur.height - next.height) < 0.5 ? cur : next))
  }

  useEffect(() => {
    recomputePicRect()
    const el = wrapRef.current
    const v = vref.current
    let ro: ResizeObserver | null = null
    try {
      if (el && typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver(() => recomputePicRect())
        ro.observe(el)
      }
    } catch { /* ignore */ }
    window.addEventListener('resize', recomputePicRect)
    window.addEventListener('orientationchange', recomputePicRect)
    v?.addEventListener('resize', recomputePicRect)
    v?.addEventListener('loadedmetadata', recomputePicRect)
    return () => {
      try { ro?.disconnect() } catch { /* ignore */ }
      window.removeEventListener('resize', recomputePicRect)
      window.removeEventListener('orientationchange', recomputePicRect)
      v?.removeEventListener('resize', recomputePicRect)
      v?.removeEventListener('loadedmetadata', recomputePicRect)
    }
  }, [aspect, zoom, orientTick, video?.id, duration, pipActive])

  if (!video) {
    return <div className="empty"><h3>Video not found</h3><button className="btn btn-primary" onClick={() => navigate('/videos')}>Back</button></div>
  }

  const setSpeed = (s: number) => {
    speedRef.current = s
    setSpeedState(s)
    if (vref.current) vref.current.playbackRate = s
  }

  const resume = (from: number) => {
    const v = vref.current
    if (!v) return
    v.currentTime = from
    setPosition(from)
    setResumePrompt(null)
    if (resumeTimer.current !== null) { window.clearTimeout(resumeTimer.current); resumeTimer.current = null }
    playNow()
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
    if (!v) return
    try {
      if (document.pictureInPictureElement) { await document.exitPictureInPicture(); return }
      if ((document as any).pictureInPictureEnabled && typeof v.requestPictureInPicture === 'function') {
        await v.requestPictureInPicture()
        return
      }
    } catch { /* fall through to the native player */ }
    if (nativeEnterPip()) {
      setCaptureMsg('Picture-in-Picture opened. Tap the floating window to return to PLAYORA.')
    } else if (hasNative('setPipEnabled')) {
      setCaptureMsg('Picture-in-Picture is ready. Press the Home button while the video plays to open the floating window. Tap the window to return to PLAYORA.')
    } else {
      setCaptureMsg('Picture-in-Picture is not available for this video in this browser.')
    }
    bump()
  }

  const captureFrame = async () => {
    const v = vref.current
    if (!v || !v.videoWidth) { setCaptureMsg('Start the video for a moment, then capture the frame again.'); bump(); return }
    try {
      const c = document.createElement('canvas')
      c.width = v.videoWidth; c.height = v.videoHeight
      const ctx = c.getContext('2d')
      if (!ctx) return
      ctx.filter = `brightness(${vc.brightness}) contrast(${vc.contrast}) saturate(${vc.saturation}) hue-rotate(${vc.hue}deg) sepia(${vc.warmth || 0}%)`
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
    setShowCast(true)
    bump()
  }
  const tryCast = async () => {
    const v = vref.current as any
    setCastNote('')
    if (hasNative('cast')) {
      try { await nativeCast({ action: 'cast', videoId: video.id, title: video.name, url: video.url }); setCastNote('The cast request was sent to the device bridge.'); return } catch { /* ignore */ }
    }
    try {
      if (v?.remote?.prompt) { await v.remote.prompt(); setCastNote('Cast dialog opened. Choose a device.') }
      else setCastNote('No cast receiver is available. This build has no Google Cast SDK or receiver, so the device list cannot be shown.')
    } catch (e: any) {
      if (e?.name === 'NotAllowedError') setCastNote('No compatible cast device was found on this Wi-Fi network, or the browser blocked the device list. Connect a Cast device to the same network and try again.')
      else if (e?.name !== 'AbortError') setCastNote('The cast dialog could not open: ' + (e?.message || 'unknown error'))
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
    if (!v) return position
    const dur = durationRef.current || (isFinite(v.duration) ? v.duration : 0)
    const t = Math.max(0, Math.min(dur > 0 ? dur : target, target))
    v.currentTime = t
    // Update the displayed time at once; the next timeupdate confirms the real position.
    setPosition(t)
    return t
  }

  const seekWithFeedback = (delta: number, side: 'left' | 'right') => {
    const v = vref.current
    if (!v) return
    const now = Date.now()
    const prev = skipRef.current
    // Repeated double taps add up: keep the start of this burst and update the total and target.
    const burst = prev && prev.side === side && now - prev.last < 1600
    const startPos = burst ? prev!.startPos : v.currentTime
    const target = seekTo(v.currentTime + delta)
    const total = Math.round(target - startPos)
    skipRef.current = { side, total, startPos, last: now }
    setSkipInd({ side, total, target, id: now })
    if (skipTimer.current !== null) window.clearTimeout(skipTimer.current)
    skipTimer.current = window.setTimeout(() => {
      skipTimer.current = null
      skipRef.current = null
      setSkipInd(null)
    }, 1800)
  }

  const toggleMute = () => {
    const v = vref.current
    if (!v) return
    v.muted = !v.muted
    setMuted(v.muted)
  }

  const videoRepeat = settings.videoRepeat || 'off'
  const repeatLabel = videoRepeat === 'one' ? 'Repeat One' : videoRepeat === 'all' ? 'Repeat All' : 'Repeat Off'
  const cycleVideoRepeat = () => {
    const next = videoRepeat === 'off' ? 'all' : videoRepeat === 'all' ? 'one' : 'off'
    setSettings({ videoRepeat: next })
    setSeekToast('Repeat: ' + (next === 'one' ? 'One' : next === 'all' ? 'All' : 'Off'))
    if (seekToastTimer.current !== null) window.clearTimeout(seekToastTimer.current)
    seekToastTimer.current = window.setTimeout(() => setSeekToast(''), 1600)
    bump()
  }

  /** Drop the manual brightness and follow the phone's system brightness again. */
  const followSystemBrightness = () => {
    setSettings({ videoBrightnessManual: null })
    if (hasNative('setScreenBrightness')) { try { nativeSetScreenBrightness(-1) } catch { /* ignore */ } }
    if (hasNative('getScreenBrightness')) {
      window.setTimeout(() => {
        nativeGetScreenBrightness().then((b) => {
          if (typeof b === 'number' && isFinite(b)) {
            const nb = Math.max(0.01, Math.min(1, b))
            brightnessRef.current = nb
            setBrightness(nb)
          }
        }).catch(() => { /* ignore */ })
      }, 80)
    }
    setCaptureMsg('Brightness follows the phone again.')
    bump()
  }

  const ensureAudioGraph = () => {
    const v = vref.current
    if (!v || audioCtxRef.current) return
    try {
      const ctx = new (window as any).AudioContext()
      const source = ctx.createMediaElementSource(v)
      const bass = ctx.createBiquadFilter(); bass.type = 'lowshelf'; bass.frequency.value = 200
      const gain = ctx.createGain(); gain.gain.value = 1 + Math.max(0, Math.min(1, useStore.getState().settings.volumeBoost || 0))
      const limiter = ctx.createDynamicsCompressor()
      limiter.threshold.value = -1.5; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.003; limiter.release.value = 0.25
      source.connect(bass); bass.connect(gain); gain.connect(limiter); limiter.connect(ctx.destination)
      if (ctx.state === 'suspended') { try { void ctx.resume() } catch { /* ignore */ } }
      audioCtxRef.current = ctx; audioSourceRef.current = source; audioBassRef.current = bass; audioGainRef.current = gain
    } catch { /* ignore */ }
  }

  const setOrientationMode = async (next: 'auto' | 'landscape' | 'portrait') => {
    setOrientationLock(next)
    if (video && next !== 'auto') saveVideoOrientation(video.id, next)
    if (hasNative('setOrientation')) {
      try { nativeSetOrientation(next) } catch { /* ignore */ }
      setCaptureMsg(next === 'auto' ? 'Rotation unlocked: follows phone rotation (both landscape sides)' : next === 'landscape' ? 'Orientation locked: landscape' : 'Orientation locked: portrait')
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
  /**
   * Rotation button: lock the orientation that is active right now. Tap again to unlock and let
   * the phone follow its physical rotation. The video never switches orientation first.
   */
  const toggleOrientation = async () => {
    if (orientationLock !== 'auto') {
      await setOrientationMode('auto')
      return
    }
    const isLandscape = typeof window !== 'undefined' && window.innerWidth > window.innerHeight
    await setOrientationMode(isLandscape ? 'landscape' : 'portrait')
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

  const setZoomLevel = (z: number) => {
    setZoom(Math.round(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z)) * 100) / 100)
  }

  const handleSubtitleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (!f || !video) return
    const reader = new FileReader()
    reader.onload = () => {
      const text = String(reader.result || '')
      if (!parseSubtitle(text, f.name).length) {
        setSubNotice(`"${f.name}" has no readable subtitle lines.`)
        bump()
        return
      }
      const lang = subtitleLanguageOf(f.name)
      const list = saveDownloadedSubtitle(video.id, { name: f.name, language: lang, text })
      setDownloadedSubs(list)
      applySubtitleChoice({ kind: 'inline', name: f.name, text, language: lang })
      setSubNotice(`Subtitle loaded: ${f.name}`)
      bump()
    }
    reader.readAsText(f)
    e.target.value = ''
  }

  const chooseSubtitleByKey = (key: string) => {
    if (key === 'off') { applySubtitleChoice({ kind: 'off' }); return }
    const opt = allSubOptions.find(o => o.key === key)
    if (opt) applySubtitleChoice(opt.choice)
  }

  const cuesToSrt = (cues: Cue[]): string => {
    const ts = (t: number) => {
      const ms = Math.max(0, Math.round(t * 1000))
      const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), sec = Math.floor((ms % 60000) / 1000), r = ms % 1000
      return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0') + ',' + String(r).padStart(3, '0')
    }
    return cues.map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(c.end)}\n${c.text}\n`).join('\n')
  }

  const startTranslate = async (kind: 'basic' | 'ai') => {
    if (!video || translating) return
    const cues = cuesRef.current
    if (!cues.length) { setTranslateNotice('Turn on a subtitle track or download a subtitle first, then translate it.'); return }
    if (kind === 'ai' && !aiConfigured(settings)) { setTranslateNotice('Pro AI Translate is not configured. Add an AI service in Developer options (Settings → About → tap Version 5 times).'); return }
    setTranslateNotice('')
    setTranslating({ kind, done: 0, total: cues.length })
    const progress = (done: number, total: number) => setTranslating({ kind, done, total })
    try {
      if (kind === 'basic') {
        const res = await translateCuesBasic(cues, translateTarget, 'autodetect', progress)
        const changed = res.cues.some((c, i) => c.text !== cues[i].text)
        if (!changed) { setTranslateNotice(res.error || 'The translation service did not return a translation.'); return }
        const text = cuesToSrt(res.cues)
        const label = translationLanguageLabel(translateTarget)
        const name = `${(video.name || 'subtitle').replace(/\.[^.]+$/, '')} [${label}].srt`
        const list = saveDownloadedSubtitle(video.id, { name, language: label, text })
        setDownloadedSubs(list)
        applySubtitleChoice({ kind: 'inline', name, text, language: label })
        setSubNotice(`Basic Translate: subtitle translated to ${label} and loaded.`)
        setTranslateNotice(res.error ? `Translated with a warning: ${res.error}` : `Subtitle translated to ${label} and loaded. Original timing is kept.`)
      } else {
        const out = await translateCuesAi(cues, translateTarget, settings, progress)
        const text = cuesToSrt(out)
        const label = translationLanguageLabel(translateTarget)
        const name = `${(video.name || 'subtitle').replace(/\.[^.]+$/, '')} [AI ${label}].srt`
        const list = saveDownloadedSubtitle(video.id, { name, language: label, text })
        setDownloadedSubs(list)
        applySubtitleChoice({ kind: 'inline', name, text, language: label })
        setSubNotice(`Pro AI Translate: subtitle translated to ${label} and loaded.`)
        setTranslateNotice(`Subtitle translated with AI to ${label} and loaded. Original timing is kept.`)
      }
    } catch (e: any) {
      setTranslateNotice(e?.message || 'Translation failed.')
    } finally {
      setTranslating(null)
    }
  }

  // Online subtitle search (OpenSubtitles.com). Detects the title, season, episode and year
  // from the file name, adds the movie hash when the Android bridge can read the file,
  // and fills the fields so the user can correct them before searching.
  const toggleOnlineSearch = () => {
    if (!video) return
    setOnlineOpen(prev => {
      const next = !prev
      if (next) {
        const info = detectMediaName(video.fileName || video.name || video.path || '')
        setOnlineQuery(info.title)
        setOnlineYear(info.year ? String(info.year) : '')
        setOnlineSeries(!!(info.season && info.episode))
        setOnlineSeason(info.season ? String(info.season) : '')
        setOnlineEpisode(info.episode ? String(info.episode) : '')
        setOnlineDetected(info.title + (info.season && info.episode ? ` · Season ${info.season} · Episode ${info.episode}` : '') + (info.year ? ` · ${info.year}` : ''))
        setOnlineLang(settings.subtitleSearchLanguage || 'en')
        setOnlineError('')
        setOnlineEmpty('')
        setOnlineResults([])
        const url = video.url
        const existing = hashCacheRef.current && hashCacheRef.current.url === url ? hashCacheRef.current : null
        if (existing) {
          setFileHash(existing.value)
        } else {
          const entry: { url: string; value: { hash: string; size: number } | null; promise: Promise<{ hash: string; size: number } | null> } = {
            url, value: null, promise: nativeSubtitleHash(url),
          }
          hashCacheRef.current = entry
          setFileHash(null)
          void entry.promise.then(h => {
            entry.value = h
            if (hashCacheRef.current === entry) setFileHash(h)
          })
        }
      }
      return next
    })
    bump()
  }

  const runOnlineSearch = async () => {
    if (onlineBusy) return
    if (!onlineQuery.trim()) { setOnlineError('Enter a movie or series name.'); return }
    setOnlineBusy(true)
    setOnlineError('')
    setOnlineEmpty('')
    setOnlineResults([])
    let hash = fileHash
    const entry = video && hashCacheRef.current && hashCacheRef.current.url === video.url ? hashCacheRef.current : null
    if (entry) {
      const h = entry.value || await entry.promise
      entry.value = h
      if (h) { hash = h; setFileHash(h) }
    }
    const res = await searchOpenSubtitles({
      proxyUrl: settings.opensubtitlesProxyUrl || '',
      query: onlineQuery,
      languages: onlineLang,
      isSeries: onlineSeries,
      season: onlineSeries && onlineSeason ? +onlineSeason : undefined,
      episode: onlineSeries && onlineEpisode ? +onlineEpisode : undefined,
      year: onlineYear ? +onlineYear : undefined,
      moviehash: hash?.hash,
      moviebytesize: hash?.size,
    })
    setOnlineResults(res.results)
    if (res.error) setOnlineError(res.error)
    else if (res.results.length === 0) setOnlineEmpty(`No subtitles found for "${onlineQuery.trim()}" in this language. Try a shorter title, another year or another language.`)
    setOnlineBusy(false)
  }

  const showSubSuccess = (msg: string) => {
    setSubSuccess(msg)
    if (subSuccessTimer.current !== null) window.clearTimeout(subSuccessTimer.current)
    subSuccessTimer.current = window.setTimeout(() => {
      subSuccessTimer.current = null
      setSubSuccess('')
    }, 1200)
  }

  const downloadOnline = async (item: OnlineSubtitle) => {
    if (!video || onlineDownloading !== null) return
    setOnlineDownloading(item.fileId)
    setOnlineError('')
    setOnlineEmpty('')
    let res: Awaited<ReturnType<typeof downloadOpenSubtitle>>
    try {
      res = await downloadOpenSubtitle({
        proxyUrl: settings.opensubtitlesProxyUrl || '',
        username: settings.opensubtitlesUsername || '',
        password: settings.opensubtitlesPassword || '',
        fileId: item.fileId,
      })
    } catch (e: any) {
      res = { error: e?.message || 'The subtitle could not be downloaded.' }
    }
    setOnlineDownloading(null)
    if (res.error || !res.text) { setOnlineError(res.error || 'The subtitle could not be downloaded. Check your internet connection and try again.'); return }
    const name = res.fileName || item.fileName || (onlineQuery + '.srt')
    const cues = parseSubtitle(res.text, name)
    if (!cues.length) {
      setOnlineError(`The downloaded file (${name}) has no readable subtitle lines. Try another result.`)
      return
    }
    const detected = subtitleLanguageOf(name)
    const lang = detected !== 'Unknown' ? detected : (item.language || onlineLang)
    const list = saveDownloadedSubtitle(video.id, { name, language: lang, text: res.text })
    setDownloadedSubs(list)
    // Replace the previously selected external subtitle: old cues are dropped at once and only
    // the new downloaded subtitle is active. Playback is not interrupted.
    applySubtitleChoice({ kind: 'inline', name, text: res.text, language: lang })
    setSubNotice(`Subtitle downloaded and loaded: ${name}${typeof res.remaining === 'number' ? ` · ${res.remaining} downloads left today` : ''}`)
    setOnlineResults([])
    setOnlineOpen(false)
    closePanel()
    // Brief success message on the video screen, dismissed automatically after about a second.
    showSubSuccess('Subtitle downloaded successfully')
    bump()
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
    closePanel()
    setShowSettings(false)
    setShowInfo(false)
    setShowCast(false)
    // Save progress after the screen changes so Back feels instant.
    if (pos > 0) window.setTimeout(() => updateVideo(video.id, { position: pos, lastWatchedAt: Date.now() }), 30)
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
    if (window.history.length > 1) navigate(-1)
    else navigate('/videos')
  }

  // ---- timeline dragging: precise relative seeking with a live timestamp preview ----
  // A full-width drag moves through the whole video duration; a small finger move changes only a
  // small amount of time. A single tap on the bar still seeks to that exact spot.
  const previewDragTime = (t: number) => {
    dragValueRef.current = t
    if (dragRafRef.current !== null) return
    dragRafRef.current = requestAnimationFrame(() => {
      dragRafRef.current = null
      if (dragValueRef.current !== null) setDragTime(dragValueRef.current)
    })
  }
  const beginTimelineDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lockedRef.current) return
    e.stopPropagation()
    // A previous seek schedules a delayed clear; cancel it so a quick new drag is not wiped.
    if (dragClearTimer.current !== null) { window.clearTimeout(dragClearTimer.current); dragClearTimer.current = null }
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch { /* ignore */ }
    const v = vref.current
    const startPos = v ? (v.currentTime || 0) : position
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const dur = durationRef.current || (v && isFinite(v.duration) ? v.duration : 0)
    const width = Math.max(1, rect.width)
    timelineDragRef.current = { left: rect.left, startPos, width, startX: e.clientX, lastX: e.clientX, dur, moved: false, target: startPos } as any
    draggingRef.current = true
    dragValueRef.current = startPos
    dragStartRef.current = startPos
    setDragging(true)
    setDragStart(startPos)
    setDragTime(startPos)
    bump()
  }
  const moveTimelineDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = timelineDragRef.current as any
    if (!d || !draggingRef.current) return
    e.stopPropagation()
    const dur = durationRef.current || (vref.current && isFinite(vref.current.duration) ? vref.current.duration : 0)
    if (dur <= 0) return
    d.lastX = e.clientX
    if (!d.moved && Math.abs(e.clientX - d.startX) > 4) d.moved = true
    if (!d.moved) return
    // Relative mapping: the grabbed point follows the finger without an initial jump.
    // Full-bar travel = complete duration, so short moves stay small and controlled.
    const delta = ((e.clientX - d.startX) / d.width) * dur
    const target = Math.max(0, Math.min(dur, d.startPos + delta))
    d.target = target
    previewDragTime(target)
  }
  const finishTimelineDrag = (e?: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    if (e) {
      e.stopPropagation()
      try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId) } catch { /* ignore */ }
    }
    const d = timelineDragRef.current as any
    timelineDragRef.current = null
    if (!draggingRef.current) return
    draggingRef.current = false
    setDragging(false)
    const start = dragStartRef.current
    if (!cancelled && d) {
      const dur = durationRef.current || (vref.current && isFinite(vref.current.duration) ? vref.current.duration : 0)
      let target: number | null = null
      if (d.moved) {
        target = dragValueRef.current
      } else if (dur > 0) {
        // Tap-to-seek: map the tapped place on the bar directly to the time.
        const x = e && typeof e.clientX === 'number' && e.clientX > 0 ? e.clientX : d.lastX
        const rel = Math.max(0, Math.min(1, (x - d.left) / d.width))
        target = rel * dur
      }
      if (target !== null && start !== null && Math.abs(target - start) >= 0.25) {
        seekTo(target)
        const delta = Math.round(target - start)
        setSeekToast(`Seeked ${delta >= 0 ? '+' : '\u2212'}${Math.abs(delta)} seconds to ${formatClock(target, dur >= 3600)}`)
        if (seekToastTimer.current !== null) window.clearTimeout(seekToastTimer.current)
        seekToastTimer.current = window.setTimeout(() => setSeekToast(''), 1800)
        dragValueRef.current = target
        setDragTime(target)
      } else if (target !== null) {
        dragValueRef.current = target
        setDragTime(target)
      }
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
  const nudgeTimeline = (delta: number) => {
    const v = vref.current
    if (!v) return
    seekTo((v.currentTime || position) + delta)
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
      // Centre double tap: pause or resume only. No complete controls, seek bar or menus.
      const wasPlaying = !!vref.current && !vref.current.paused && !vref.current.ended
      noUiFlashRef.current = true
      if (noUiFlashTimer.current !== null) window.clearTimeout(noUiFlashTimer.current)
      noUiFlashTimer.current = window.setTimeout(() => { noUiFlashRef.current = false }, 500)
      togglePlay()
      flashFeedback('center', wasPlaying ? 'Pause' : 'Play')
    } else if (region === 'left') {
      seekWithFeedback(-10, 'left')
    } else {
      seekWithFeedback(10, 'right')
    }
  }

  const processTap = (region: Side) => {
    // Locked: a tap only reveals the unlock button, so touches cannot interrupt playback.
    if (lockedRef.current) { setShowControls(true); scheduleHide(); return }
    // A tap on the video outside a floating panel closes the panel without pausing or seeking.
    if (panelRef.current) {
      closePanel()
      clearHide()
      if (playingRef.current) setShowControls(false)
      else setShowControls(true)
      return
    }
    if (showSettingsRef.current) { setShowSettings(false); return }
    const now = Date.now()
    // Controls visible: one tap hides them at once. The tap also starts the double-tap
    // window, so a quick second tap on the same side still runs its own action (centre
    // play/pause, left rewind, right forward). A single tap only hides the controls.
    if (showControlsRef.current) {
      if (pendingSingleRef.current !== null) { window.clearTimeout(pendingSingleRef.current); pendingSingleRef.current = null }
      clearHide()
      setShowControls(false)
      lastTapRef.current = { time: now, region }
      return
    }
    const prev = lastTapRef.current
    if (prev && now - prev.time < 320 && prev.region === region) {
      // Double tap: only its own action runs. The waiting single tap is cancelled, so the
      // complete controls are never opened briefly. The skip/play indicator stays as feedback.
      lastTapRef.current = null
      if (pendingSingleRef.current !== null) { window.clearTimeout(pendingSingleRef.current); pendingSingleRef.current = null }
      handleDoubleTap(region)
      return
    }
    lastTapRef.current = { time: now, region }
    if (pendingSingleRef.current !== null) window.clearTimeout(pendingSingleRef.current)
    // Controls hidden: wait a short moment to tell one tap from two fast taps.
    pendingSingleRef.current = window.setTimeout(() => {
      pendingSingleRef.current = null
      if (!lockedRef.current && !panelRef.current && !showSettingsRef.current) {
        setShowControls(true)
        scheduleHide()
      }
    }, 240)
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
    // Two fingers on the video = pinch to zoom the picture. One finger keeps its normal gestures.
    if (e.touches.length >= 2) {
      cancelHold()
      touchStart.current = null
      gestureRef.current = null
      const a = e.touches[0]
      const b = e.touches[1]
      pinchRef.current = { startDist: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)), startZoom: zoom }
      pinchingRef.current = true
      return
    }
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
    if (pinchingRef.current && e.touches.length >= 2) {
      const p = pinchRef.current
      if (p) {
        const a = e.touches[0]
        const b = e.touches[1]
        const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
        setZoomLevel(p.startZoom * (dist / p.startDist))
      }
      return
    }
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
        // Hold-and-drag seek: keep the complete controls hidden; only the timestamp preview shows.
        clearHide()
      } else {
        // Left side of the screen = brightness, right side = volume. These gestures show only
        // their own percentage indicator and never open the complete player controls.
        const relX = (g.x - (rect ? rect.left : 0)) / width
        g.mode = relX < 0.5 ? 'bright' : 'vol'
        clearHide()
      }
    }
    if (g.mode === 'seek') {
      // Hold-and-drag seek: relative to the touch start. A full-width drag is exactly 15 seconds,
      // so small finger movements change the time only a little. The value never accumulates
      // and never exceeds 15 seconds in one completed drag gesture.
      const dur = durationRef.current || (vref.current && isFinite(vref.current.duration) ? vref.current.duration : 0)
      // 5.5: the drag-to-seek sensitivity is doubled (a full-width drag now covers 30 seconds).
      const MAX_DRAG_SEEK = 30
      const rel = Math.max(-1, Math.min(1, dx / width))
      const target = Math.max(0, Math.min(dur || 1e9, g.startTime + rel * MAX_DRAG_SEEK))
      const delta = Math.round(target - g.startTime)
      const next = { delta, target, from: g.startTime }
      swipeSeekRef.current = next
      setSwipeSeek(next)
      return
    }
    const height = Math.max(1, rect ? rect.height : window.innerHeight)
    if (g.mode === 'bright') {
      // Gradual brightness: the full range needs about two screen heights of finger travel, so
      // a small movement gives a small change and there are no sudden jumps.
      const next = Math.max(0.05, Math.min(1, g.startBright - dy / (height * 2)))
      brightnessRef.current = next
      setBrightness(next)
      if (hasNative('setScreenBrightness')) { try { nativeSetScreenBrightness(next) } catch { /* ignore */ } }
      showGestureHud('bright', next)
      return
    }
    if (g.mode === 'vol') {
      // Smooth volume: about one and a half screen heights for the full range.
      const next = Math.max(0, Math.min(1, g.startVol - dy / (height * 1.5)))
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
    // End of a pinch: never treat the finger lift as a tap, seek or play/pause command.
    if (pinchingRef.current) {
      pinchingRef.current = false
      pinchRef.current = null
      touchStart.current = null
      gestureRef.current = null
      return
    }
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
        const hrs = (durationRef.current || 0) >= 3600
        setSeekToast(`Seeked ${sw.delta >= 0 ? '+' : '\u2212'}${Math.abs(sw.delta)} seconds to ${formatClock(sw.target, hrs)}`)
        if (seekToastTimer.current !== null) window.clearTimeout(seekToastTimer.current)
        seekToastTimer.current = window.setTimeout(() => setSeekToast(''), 1800)
      }
      // The complete controls stay as they were. Resume the auto-hide only if they were visible.
      if (showControlsRef.current && playingRef.current) scheduleHide()
      return
    }
    if (g && (g.mode === 'bright' || g.mode === 'vol')) {
      // Keep a manual brightness choice for later videos and sessions.
      if (g.mode === 'bright') setSettings({ videoBrightnessManual: Math.round(brightnessRef.current * 1000) / 1000 })
      // Resume the auto-hide only if the controls were already visible before the gesture.
      if (showControlsRef.current && playingRef.current) scheduleHide()
      return
    }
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
    pinchRef.current = null
    pinchingRef.current = false
    const d = subDragRef.current
    if (d) {
      subDragRef.current = null
      setSubDragging(false)
    }
  }

  // ---- draggable subtitles: press and hold the text, then drag it up or down ----
  const clampSubCenter = (y: number, layerH: number, blockH: number) => {
    if (layerH <= 0) return y
    const pad = 4
    const minC = Math.min(layerH / 2, pad + blockH / 2)
    const maxC = Math.max(layerH / 2, layerH - pad - blockH / 2)
    const center = Math.max(minC, Math.min(maxC, y * layerH))
    return Math.max(0, Math.min(1, center / layerH))
  }
  const beginSubDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch { /* ignore */ }
    subDragRef.current = { startY: resolvedSubY, startClientY: e.clientY, moved: false }
    subYLiveRef.current = resolvedSubY
    setSubDragging(true)
    // Keep the controls out of the way while the subtitle is being positioned.
    clearHide()
  }
  const moveSubDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = subDragRef.current
    if (!d) return
    e.stopPropagation()
    e.preventDefault()
    const layer = subLayerRef.current
    const block = subBlockRef.current
    if (!layer || !block) return
    const layerH = layer.clientHeight
    if (layerH <= 0) return
    const dy = e.clientY - d.startClientY
    if (Math.abs(dy) > 3) d.moved = true
    const nextY = clampSubCenter(d.startY + dy / layerH, layerH, block.offsetHeight)
    const rounded = Math.round(nextY * 1000) / 1000
    subYLiveRef.current = rounded
    setSubYState(rounded)
  }
  const endSubDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = subDragRef.current
    if (!d) return
    e.stopPropagation()
    subDragRef.current = null
    setSubDragging(false)
    if (!video || !d.moved) return
    const y = Math.max(0, Math.min(1, subYLiveRef.current ?? resolvedSubY))
    setSubYState(y)
    try { localStorage.setItem('playora-sub-y-' + video.id, String(Math.round(y * 1000) / 1000)) } catch { /* ignore */ }
    const pos: 'top' | 'center' | 'bottom' = y < 0.33 ? 'top' : y > 0.66 ? 'bottom' : 'center'
    const curSettings = useStore.getState().settings
    setSettings({ subtitlePrefs: { ...curSettings.subtitlePrefs, y, position: pos } })
  }

  // Keep the measured subtitle block height current so the text never leaves the picture.
  useEffect(() => {
    const b = subBlockRef.current
    if (!b) return
    const update = () => setSubBlockH(h => (Math.abs(h - b.offsetHeight) > 0.5 ? b.offsetHeight : h))
    update()
    let ro: ResizeObserver | null = null
    try { if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(update); ro.observe(b) } } catch { /* ignore */ }
    return () => { try { ro?.disconnect() } catch { /* ignore */ } }
  }, [subtitleText, picRect?.width, picRect?.height, sp.fontSize, sp.background, subY, resolvedSubY])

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
          <div className="vp-cc-panel">
            <div className="vp-sub-head">
              <span className="vp-panel-title">Subtitles</span>
              <div className="vp-sub-toggle">
                <button type="button" className={'vp-chip' + (!activeSub ? ' active' : '')} onClick={() => { chooseSubtitleByKey('off'); setTranslateNotice(''); bump() }}>Off</button>
                <button type="button" className={'vp-chip' + (activeSub ? ' active' : '')} onClick={() => {
                  if (activeSub) return
                  const first = allSubOptions[0]
                  if (first) { applySubtitleChoice(first.choice); setSubNotice('') } else if (!onlineOpen) toggleOnlineSearch()
                  bump()
                }}>On</button>
              </div>
              <button type="button" className="vp-sub-close" onClick={() => { closePanel(); bump() }} aria-label="Close subtitle panel" title="Close"><X size={15} /></button>
            </div>

            <div className="vp-sub-current">
              <div className="vp-panel-note">Current subtitle</div>
              <div className="vp-sub-current-name">{activeSub ? (allSubOptions.find(o => o.key === activeSubKey)?.label || (subChoice.kind === 'embedded' ? (subChoice.name || 'Embedded subtitle') : 'Selected subtitle')) : 'Off'}</div>
              {embeddedLoading && allSubOptions.length === 0 ? (
                <div className="vp-panel-note">Checking embedded subtitles…</div>
              ) : allSubOptions.length > 0 ? (
                <select className="vp-select vp-sub-track" value={activeSubKey} onChange={e => { chooseSubtitleByKey(e.target.value); setSubNotice(''); setTranslateNotice(''); bump() }} aria-label="Subtitle track">
                  <option value="off">No subtitles</option>
                  {allSubOptions.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
                </select>
              ) : (
                <div className="vp-panel-note">No embedded or local subtitle track yet. Download one or open a file below.</div>
              )}
            </div>

            <div className="vp-sub-grid">
              <label className="vp-sub-action">
                <FileText size={16} />
                <span className="vp-sub-action-text"><strong>Open File</strong><small>SRT, VTT, ASS or SSA from the phone</small></span>
                <input type="file" accept=".srt,.vtt,.ass,.ssa,.txt" style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }} onChange={(e) => { handleSubtitleFile(e); bump() }} aria-label="Open subtitle file" />
              </label>
              <button type="button" className={'vp-sub-action' + (onlineOpen ? ' active' : '')} onClick={() => { toggleOnlineSearch(); setTranslateOpen(null) }}>
                <Globe size={16} />
                <span className="vp-sub-action-text"><strong>Online Download</strong><small>Search OpenSubtitles.com</small></span>
              </button>
              <button type="button" className="vp-sub-action" onClick={() => { setTranslateOpen(v => v === 'ai' ? null : 'ai'); setTranslateNotice(''); bump() }} aria-expanded={translateOpen === 'ai'}>
                <Sparkles size={16} />
                <span className="vp-sub-action-text"><strong>AI Generate <span className="vp-pro">PRO</span></strong><small>Not available in this build — needs speech-to-text and audio upload</small></span>
              </button>
              <button type="button" className={'vp-sub-action' + (translateOpen === 'ai' ? ' active' : '')} onClick={() => { setTranslateOpen(v => v === 'ai' ? null : 'ai'); setTranslateNotice(''); bump() }} aria-expanded={translateOpen === 'ai'}>
                <Wand2 size={16} />
                <span className="vp-sub-action-text"><strong>Pro AI Translate <span className="vp-pro">PRO</span></strong><small>{aiConfigured(settings) ? 'AI service is configured' : 'Not configured — set an AI service in Developer options'}</small></span>
              </button>
              <button type="button" className={'vp-sub-action' + (translateOpen === 'basic' ? ' active' : '')} onClick={() => { setTranslateOpen(v => v === 'basic' ? null : 'basic'); setTranslateNotice(''); bump() }} aria-expanded={translateOpen === 'basic'}>
                <Languages size={16} />
                <span className="vp-sub-action-text"><strong>Basic Translate</strong><small>Free machine translation, no key</small></span>
              </button>
            </div>

            {translateOpen && (
              <div className="vp-translate-box">
                <div className="vp-sub-search-row">
                  <span className="vp-panel-note">{translateOpen === 'ai' ? 'Translate with your AI service to:' : 'Translate the current subtitle to:'}</span>
                  <select className="vp-select" value={translateTarget} onChange={e => setTranslateTarget(e.target.value)} aria-label="Translation language">
                    {TRANSLATION_LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}
                  </select>
                  <button type="button" className="vp-chip active vp-search-btn" disabled={!!translating} onClick={() => void startTranslate(translateOpen)}>
                    <Languages size={12} style={{ verticalAlign: 'middle' }} /> {translating ? `${translating.done}/${translating.total}…` : 'Translate and load'}
                  </button>
                </div>
                {translateOpen === 'ai' && !aiConfigured(settings) && (
                  <div className="vp-panel-note">Pro AI Translate needs an OpenAI-compatible service. Add the endpoint, model and key in Developer options (Settings → About → tap Version 5 times). A paid service may charge for requests.</div>
                )}
                <div className="vp-panel-note">The translated subtitle keeps the original timing and is saved with this video. You can switch back to the original track above.</div>
              </div>
            )}
            {translating && (
              <div className="vp-translate-progress" role="progressbar" aria-valuemin={0} aria-valuemax={translating.total} aria-valuenow={translating.done}>
                <span style={{ width: Math.round((translating.done / Math.max(1, translating.total)) * 100) + '%' }} />
              </div>
            )}
            {translateNotice && <div className="vp-panel-note vp-sub-notice">{translateNotice}</div>}
            {subNotice && <div className="vp-panel-note vp-sub-notice">{subNotice}</div>}
            {onlineOpen && (
              <div className="vp-online-search">
                <div className="vp-sub-search-row">
                  <input className="vp-input" placeholder="Movie or series name" value={onlineQuery} onChange={e => setOnlineQuery(e.target.value)} aria-label="Subtitle search title" />
                  <input className="vp-input vp-year" type="number" min={1900} max={2035} placeholder="Year" value={onlineYear} onChange={e => setOnlineYear(e.target.value)} aria-label="Release year" />
                </div>
                <div className="vp-sub-search-row">
                  <select className="vp-select" value={onlineLang} onChange={e => setOnlineLang(e.target.value)} aria-label="Subtitle language">
                    {SUBTITLE_LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}
                  </select>
                  <label className="vp-panel-note vp-check"><input type="checkbox" checked={onlineSeries} onChange={e => setOnlineSeries(e.target.checked)} /> TV episode</label>
                  {onlineSeries && (
                    <>
                      <input className="vp-input vp-ep" type="number" min={1} placeholder="S" value={onlineSeason} onChange={e => setOnlineSeason(e.target.value)} aria-label="Season" />
                      <input className="vp-input vp-ep" type="number" min={1} placeholder="E" value={onlineEpisode} onChange={e => setOnlineEpisode(e.target.value)} aria-label="Episode" />
                    </>
                  )}
                  <button type="button" className="vp-chip active vp-search-btn" disabled={onlineBusy || !onlineQuery.trim()} onClick={() => void runOnlineSearch()} aria-busy={onlineBusy}>
                    {onlineBusy ? <span className="vp-sub-spinner" aria-hidden="true" /> : <Search size={12} style={{ verticalAlign: 'middle' }} />} {onlineBusy ? 'Searching…' : 'Search'}
                  </button>
                </div>
                {onlineDetected && <div className="vp-panel-note" title="Title detected from the file name. You can edit it above.">{onlineDetected}</div>}
                {onlineBusy && (
                  <div className="vp-sub-loading" role="status" aria-live="polite">
                    <span className="vp-sub-spinner" aria-hidden="true" />
                    <span>Searching for subtitles…</span>
                    <span className="vp-sub-progress" aria-hidden="true"><i /></span>
                  </div>
                )}
                {onlineDownloading !== null && !onlineBusy && (
                  <div className="vp-sub-loading" role="status" aria-live="polite">
                    <span className="vp-sub-spinner" aria-hidden="true" />
                    <span>Downloading subtitle…</span>
                    <span className="vp-sub-progress" aria-hidden="true"><i /></span>
                  </div>
                )}
                {onlineError && <div className="vp-panel-note vp-msg-error" role="alert">{onlineError}</div>}
                {onlineEmpty && !onlineBusy && <div className="vp-sub-empty" role="status">{onlineEmpty}</div>}
                {onlineResults.length > 0 && (
                  <div className="vp-online-results" aria-busy={onlineDownloading !== null}>
                    <div className="vp-panel-note">{onlineDownloading !== null ? 'Downloading subtitle… Please wait.' : 'Tap a subtitle to download and use it now.'}</div>
                    {onlineResults.slice(0, 20).map(r => (
                      <button key={r.id} type="button" className="vp-result" disabled={onlineDownloading !== null} onClick={() => void downloadOnline(r)}>
                        <span className="vp-result-top">
                          <span className="vp-result-lang">{r.language}</span>
                          {r.hearingImpaired && <span className="vp-result-tag">HI</span>}
                          {r.hashMatch && <span className="vp-result-tag">Exact file</span>}
                          <span className="vp-result-name">{r.fileName}</span>
                        </span>
                        <span className="vp-result-meta">
                          {r.release ? r.release + ' · ' : ''}{r.format}{r.uploadDate ? ' · ' + r.uploadDate.slice(0, 10) : ''} · {onlineDownloading === r.fileId ? 'Downloading subtitle…' : `${r.downloads} downloads`} <Download size={11} style={{ verticalAlign: 'middle' }} />
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <div className="vp-ss-grid">
            <div className="vp-sub-style">
              <span className="vp-panel-title">Style</span>
              <button type="button" className="vp-chip" onClick={() => setSettings({ subtitlePrefs: { ...sp, fontSize: Math.max(12, sp.fontSize - 2) } })} aria-label="Smaller subtitles">A-</button>
              <span className="vp-panel-note">{sp.fontSize}px</span>
              <button type="button" className="vp-chip" onClick={() => setSettings({ subtitlePrefs: { ...sp, fontSize: Math.min(34, sp.fontSize + 2) } })} aria-label="Bigger subtitles">A+</button>
              {(['#ffffff', '#ffe066', '#7df9ff', '#ffb3c1'] as const).map(c => (
                <button key={c} type="button" onClick={() => setSettings({ subtitlePrefs: { ...sp, color: c } })} aria-label={'Subtitle colour ' + c} title={'Subtitle colour ' + c} style={{ width: 20, height: 20, borderRadius: '50%', background: c, border: (sp.color || '#ffffff') === c ? '2px solid #ffffff' : '2px solid rgba(255,255,255,.25)' }} />
              ))}
              <button type="button" className={'vp-chip' + (sp.position === 'top' ? ' active' : '')} onClick={() => { setSubYState(null); setSettings({ subtitlePrefs: { ...sp, position: sp.position === 'top' ? 'bottom' : 'top', y: null } }) }}>Pos: {sp.position}</button>
              <button type="button" className={'vp-chip' + (sp.background ? ' active' : '')} onClick={() => setSettings({ subtitlePrefs: { ...sp, background: !sp.background } })}>Background</button>
              <button type="button" className="vp-chip" onClick={() => { setSubYState(null); try { if (video) localStorage.removeItem('playora-sub-y-' + video.id) } catch { /* ignore */ } setSettings({ subtitlePrefs: { ...sp, position: 'bottom', y: null } }); bump() }}>Reset position</button>
            </div>
            <div className="vp-panel-note">Press and hold the subtitle on the video, then drag it up or down to place it anywhere inside the picture. The position is saved for this video.</div>
            <div className="vp-sub-style">
              <span className="vp-panel-title">Sync</span>
              <button type="button" className="vp-chip" onClick={() => nudgeSubOffset(-0.5)}>-0.5s</button>
              <span className="vp-panel-value">{((settings.subtitleOffset || 0) >= 0 ? '+' : '') + (settings.subtitleOffset || 0).toFixed(1)}s</span>
              <button type="button" className="vp-chip" onClick={() => nudgeSubOffset(0.5)}>+0.5s</button>
              <button type="button" className="vp-chip" onClick={() => { setSettings({ subtitleOffset: 0 }); bump() }}>Reset</button>
            </div>
            </div>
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
            <span className="vp-panel-title">Fit Screen</span>
            {(['contain', 'cover', 'fill', 'original'] as const).map(a => (
              <button key={a} type="button" className={'vp-chip' + (aspect === a ? ' active' : '')} onClick={() => { setAspect(a); bump() }}>{a === 'contain' ? 'Fit' : a === 'cover' ? 'Fill' : a === 'fill' ? 'Stretch' : 'Original'}</button>
            ))}
            <div className="vp-panel-note" style={{ width: '100%' }}>Fit shows the whole picture. Fill fills the screen and crops the edges. Stretch fills the screen and may change the shape. Original keeps the video's own aspect ratio. Fit is the default and never stretches the movie.</div>
          </div>
        )}
        {panel === 'zoom' && (
          <div className="vp-zoom-panel">
            <div className="vp-panel-row">
              <span className="vp-panel-title">Video zoom</span>
              <span className="vp-panel-value">{fmtZoom(zoom)}</span>
              <button type="button" className="vp-chip" onClick={() => { setZoom(1); bump() }} disabled={zoom === 1}>Reset</button>
            </div>
            <div className="vp-panel-row">
              {ZOOMS.map(z => (
                <button key={z} type="button" className={'vp-chip' + (Math.abs(zoom - z) < 0.005 ? ' active' : '')} onClick={() => { setZoomLevel(z); bump() }}>{fmtZoom(z)}</button>
              ))}
            </div>
            <div className="vp-panel-row">
              <input className="range" type="range" min={MIN_ZOOM} max={MAX_ZOOM} step={0.01} value={zoom} aria-label="Zoom level" onChange={e => { setZoomLevel(+e.target.value); bump() }} />
            </div>
            <div className="vp-panel-note">Zoom changes the displayed picture size only. It does not change playback speed. 1.00x is the normal size. You can also pinch two fingers on the video to zoom. The video stays centred.</div>
          </div>
        )}
        {panel === 'subsync' && (
          <div className="vp-panel-row">
            <span className="vp-panel-title">Subtitle sync</span>
            <button type="button" className="vp-chip" onClick={() => nudgeSubOffset(-0.5)}>-0.5s</button>
            <span className="vp-panel-value">{((settings.subtitleOffset || 0) >= 0 ? '+' : '') + (settings.subtitleOffset || 0).toFixed(1)}s</span>
            <button type="button" className="vp-chip" onClick={() => nudgeSubOffset(0.5)}>+0.5s</button>
            <button type="button" className="vp-chip" onClick={() => { setSettings({ subtitleOffset: 0 }); bump() }}>Reset</button>
          </div>
        )}
        {panel === 'eq' && (
          <div className="vp-panel-eq">
            <label>Volume <input className="range" type="range" min={0} max={1} step={0.01} value={vol} onChange={e => { setVol(+e.target.value); bump() }} /></label>
            <label>
              Boost <span className="vp-panel-value">{Math.round(100 + (settings.volumeBoost || 0) * 100)}%</span>
              <input className="range" type="range" min={0} max={1} step={0.05} value={settings.volumeBoost || 0} aria-label="Volume boost" onChange={e => { setSettings({ volumeBoost: +e.target.value }); ensureAudioGraph(); bump() }} />
            </label>
            {(settings.volumeBoost || 0) > 0 && <div className="vp-panel-note vp-boost-note">Boost is active ({Math.round(100 + (settings.volumeBoost || 0) * 100)}%). Extra gain is applied by the audio engine, with a limiter to reduce clipping. Loud sound can damage your hearing. Use with care.</div>}
            <label>Bass boost <input className="range" type="range" min={0} max={12} step={1} value={bassBoost} onChange={e => { setBassBoost(+e.target.value); bump() }} /></label>
            <div className="vp-panel-note">Volume buttons on the phone still control the main volume. The slider here follows the phone volume on Android.</div>
          </div>
        )}
        {panel === 'enhance' && (
          <div className="vp-enhance-panel">
            <div className="vp-enhance-head">
              <span className="vp-panel-title">Video Enhancer</span>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {([
                  ['Default', { brightness: 1, contrast: 1, saturation: 1, hue: 0, sharpness: 0, warmth: 0 }],
                  ['Vivid', { brightness: 1.06, contrast: 1.12, saturation: 1.3, hue: 0, sharpness: 0.35, warmth: 0 }],
                  ['Cinema', { brightness: 0.96, contrast: 1.1, saturation: 1.05, hue: 0, sharpness: 0.2, warmth: 12 }],
                  ['Bright', { brightness: 1.2, contrast: 1.04, saturation: 1.05, hue: 0, sharpness: 0.15, warmth: 0 }],
                  ['Cool', { brightness: 1, contrast: 1.05, saturation: 1.1, hue: -10, sharpness: 0.25, warmth: 0 }],
                ] as const).map(([label, preset]) => (
                  <button key={label} type="button" className="vp-chip" onClick={() => { setSettings({ videoColour: { ...preset } }); bump() }}>{label}</button>
                ))}
                <button type="button" className="vp-chip" onClick={() => { setSettings({ videoColour: { brightness: 1, contrast: 1, saturation: 1, hue: 0, sharpness: 0, warmth: 0 } }); bump() }}>Reset picture</button>
              </div>
            </div>
            {([
              ['Brightness', 'brightness', 0.4, 1.8, 0.05, ''],
              ['Contrast', 'contrast', 0.5, 2, 0.05, ''],
              ['Saturation', 'saturation', 0, 2, 0.05, ''],
              ['Sharpness', 'sharpness', 0, 1, 0.05, ''],
              ['Warmth', 'warmth', 0, 40, 1, '%'],
              ['Hue', 'hue', -180, 180, 5, '°'],
            ] as const).map(([label, key, min, max, step]) => {
              const val = Number((vc as any)[key] ?? (key === 'sharpness' || key === 'warmth' ? 0 : 1))
              return (
                <label key={key} className="vp-enhance-row">
                  <span>{label}</span>
                  <input className="range" type="range" min={min} max={max} step={step} value={val} aria-label={label} onChange={e => setSettings({ videoColour: { ...vc, [key]: +e.target.value } })} />
                  <span className="vp-panel-value">{key === 'hue' ? Math.round(val) + '°' : key === 'warmth' ? Math.round(val) + '%' : key === 'brightness' || key === 'contrast' || key === 'saturation' ? Math.round(val * 100) + '%' : Math.round(val * 100) + '%'}</span>
                </label>
              )
            })}
            <div className="vp-panel-note">These controls change the picture immediately. Brightness, contrast, colour, sharpness and warmth use the playback engine's own video filters (CSS and SVG filters in the WebView). If the phone is slow, use smaller values or press Default.</div>
          </div>
        )}
      </div>
    )
  }

  const timelineValue = dragTime !== null ? dragTime : position
  const timelineMax = duration || 0
  const timelinePct = timelineMax > 0 ? Math.min(100, Math.max(0, (timelineValue / timelineMax) * 100)) : 0

  const sharp = Math.max(0, Math.min(1, Number(vc.sharpness) || 0))
  const sharpenMatrix = `0 ${(-sharp * 1.6).toFixed(2)} 0 ${(-sharp * 1.6).toFixed(2)} ${(1 + sharp * 6.4).toFixed(2)} ${(-sharp * 1.6).toFixed(2)} 0 ${(-sharp * 1.6).toFixed(2)} 0`
  const landscape = typeof window !== 'undefined' && window.innerWidth > window.innerHeight

  return (
    <div className={'vp-root' + (pipActive ? ' pip-active' : '') + (landscape ? ' vp-landscape' : ' vp-portrait')} data-orient={orientTick} style={{ background: '#000', height: '100dvh', minHeight: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', position: 'relative' }}>
      {sharp > 0 && (
        <svg width="0" height="0" style={{ position: 'absolute', pointerEvents: 'none' }} aria-hidden="true" focusable="false">
          <defs>
            <filter id="playora-sharpen" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
              <feConvolveMatrix order="3" preserveAlpha="true" edgeMode="duplicate" kernelMatrix={sharpenMatrix} />
            </filter>
          </defs>
        </svg>
      )}
      <div
        ref={wrapRef}
        className="video-player-wrap vp-wrap"
        style={{
          flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative',
          // On Android the native window brightness sets the real screen brightness, so the
          // CSS brightness factor stays 1 to avoid dimming the picture twice.
          filter: `brightness(${Math.max(0.05, (nightMode ? Math.max(0.4, vc.brightness * 0.6) : vc.brightness) * (hasNative('setScreenBrightness') ? 1 : brightness))}) contrast(${vc.contrast}) saturate(${vc.saturation}) hue-rotate(${vc.hue}deg) sepia(${vc.warmth || 0}%)`,
          background: cinema ? '#000' : undefined,
          touchAction: panel ? 'pan-y' : 'none', userSelect: 'none',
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
            width: '100%', height: '100%', maxHeight: '100%', objectFit: aspect === 'fill' ? 'fill' : aspect === 'original' ? 'contain' : aspect,
            transform: `${mirror ? 'scaleX(-1)' : ''}${zoom !== 1 ? ' scale(' + zoom + ')' : ''}`.trim() || undefined,
            transformOrigin: 'center center',
            filter: sharp > 0 ? 'url(#playora-sharpen)' : undefined,
            background: '#000',
          }}
        />

        {subtitleText && (() => {
          // Subtitles stay inside the actual visible movie picture, also in portrait when a
          // landscape movie has black space above and below. Press and hold the text to drag it.
          const el = wrapRef.current
          const rect = picRect || (el ? { left: 0, top: 0, width: el.clientWidth, height: el.clientHeight } : null)
          if (!rect) return null
          const layerH = Math.max(1, rect.height)
          const clampedY = clampSubCenter(resolvedSubY, layerH, subBlockH)
          return (
            <div
              ref={subLayerRef}
              data-subtitle-layer
              style={{ position: 'absolute', left: rect.left, top: rect.top, width: rect.width, height: rect.height, overflow: 'hidden', pointerEvents: 'none', zIndex: 2 }}
            >
              <div
                ref={subBlockRef}
                data-subtitle-block=""
                data-player-ui=""
                role="slider"
                aria-label="Subtitle position"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(clampedY * 100)}
                title="Press and hold, then drag up or down to move the subtitle"
                onPointerDown={beginSubDrag}
                onPointerMove={moveSubDrag}
                onPointerUp={endSubDrag}
                onPointerCancel={endSubDrag}
                style={{
                  position: 'absolute', left: '50%', top: (clampedY * 100).toFixed(2) + '%', transform: 'translate(-50%, -50%)',
                  width: 'max-content', maxWidth: 'calc(100% - 16px)', textAlign: 'center',
                  color: sp.color || '#ffffff', fontSize: pipActive ? Math.max(12, Math.round(sp.fontSize * 0.6)) : sp.fontSize,
                  fontWeight: 600, lineHeight: 1.35, whiteSpace: 'pre-line',
                  textShadow: '0 2px 4px #000, 0 0 2px #000, 0 0 6px rgba(0,0,0,.9)',
                  padding: sp.background || subDragging ? '4px 10px' : '0 10px',
                  background: sp.background || subDragging ? 'rgba(0,0,0,.68)' : undefined,
                  borderRadius: 6, pointerEvents: 'auto', touchAction: 'none', userSelect: 'none', cursor: 'grab',
                  outline: subDragging ? '2px solid #ffffff' : undefined, outlineOffset: 2,
                }}
              >
                {subtitleText}
                {subDragging && <span className="vp-sub-drag-hint" aria-hidden="true">Drag up or down</span>}
              </div>
            </div>
          )
        })()}

        {/* Double-tap skip indicator: large translucent half-circle at the edge, with a
            forward/back icon and the accumulated skip amount (for example +10s), like the reference. */}
        {skipInd && (() => {
          const sec = Math.abs(skipInd.total) > 10 ? skipInd.total : (skipInd.side === 'right' ? 10 : -10)
          return (
            <div key={skipInd.id} className={'vp-skip-ind ' + skipInd.side} data-player-ui aria-live="polite">
              <span className="vp-skip-shape" aria-hidden="true" />
              <span className="vp-skip-content">
                <span className="vp-skip-icon">
                  {skipInd.side === 'right' ? <FastForward size={32} fill="currentColor" /> : <Rewind size={32} fill="currentColor" />}
                </span>
                <span className="vp-skip-amount">
                  {sec >= 0 ? '+' : '\u2212'}{Math.abs(sec)} seconds
                </span>
                <span className="vp-skip-time">{formatClock(skipInd.target, (durationRef.current || 0) >= 3600)}</span>
              </span>
            </div>
          )
        })()}

        {/* Centre double-tap play/pause feedback: centred on the screen, never at an edge */}
        {seekFeedback && seekFeedback.side === 'center' && (
          <div key={seekFeedback.id} className="vp-seek-feedback center" aria-live="polite">
            {seekFeedback.text === 'Play'
              ? <Play size={44} fill="#fff" style={{ marginLeft: 4 }} />
              : <Pause size={44} fill="#fff" />}
          </div>
        )}
        {holdSpeed && <div className="vp-hold-badge" data-player-ui><FastForward size={16} /> 2x speed · release to restore</div>}
        {seekToast && <div className="vp-seek-toast" aria-live="polite">{seekToast}</div>}
        {subSuccess && (
          <div className="vp-sub-success" data-player-ui role="status" aria-live="polite">
            <CheckCircle2 size={16} /> {subSuccess}
          </div>
        )}

        {/* Continuous swipe-seek feedback: seconds moved and destination time */}
        {swipeSeek && (
          <div className="vp-swipe-feedback" data-player-ui aria-live="polite">
            <div className="vp-swipe-delta">{swipeSeek.delta > 0 ? '+' : '\u2212'}{Math.abs(swipeSeek.delta)} seconds</div>
            <div className="vp-swipe-time">{formatClock(swipeSeek.target, (durationRef.current || 0) >= 3600)}</div>
            <div className="vp-swipe-from">from {formatClock(swipeSeek.from, (durationRef.current || 0) >= 3600)}</div>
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
          <div style={{ position: 'absolute', right: 16, bottom: 130, background: 'rgba(10,10,12,.9)', color: '#fff', padding: 14, borderRadius: 12, zIndex: 9, maxWidth: 320, border: '1px solid rgba(255,255,255,.25)' }} data-player-ui onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 12, opacity: .75, marginBottom: 2 }}><ListVideo size={13} style={{ verticalAlign: 'middle' }} /> {nextUp.kind === 'video' ? 'Next video' : 'Next episode'} in {countdown}s</div>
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
                  <button type="button" className={'vp-icon-btn' + (videoRepeat !== 'off' ? ' active' : '')} onClick={(e) => { e.stopPropagation(); cycleVideoRepeat() }} aria-label={'Repeat mode: ' + repeatLabel} title={repeatLabel + ' · tap to change'}>
                    <Repeat size={18} />
                    {videoRepeat !== 'off' && <span className="vp-repeat-badge">{videoRepeat === 'one' ? '1' : 'All'}</span>}
                  </button>
                  <button type="button" className={'vp-icon-btn' + (activeSub ? ' active' : '')} onClick={(e) => { e.stopPropagation(); openPanel('cc') }} aria-label="Subtitles (CC)" title="Subtitles (CC)"><SubIcon size={18} /></button>
                  <button type="button" className="vp-icon-btn" onClick={(e) => { e.stopPropagation(); setShowSettings(true); bump() }} aria-label="Playback options and information" title="Playback options and information"><MoreVertical size={18} /></button>
                </div>
              </div>
              {/* Compact shortcuts: core controls plus the arrow that expands the rest */}
              <div className="vp-tools" role="toolbar" aria-label="Video shortcuts">
                <ToolBtn
                  icon={RotateCw}
                  label={orientationLock === 'auto' ? 'Rotate' : 'Unlock'}
                  active={orientationLock !== 'auto'}
                  lock={orientationLock !== 'auto'}
                  badge={orientationLock === 'auto' ? (landscape ? 'L' : 'P') : (orientationLock === 'landscape' ? 'L' : 'P')}
                  title={orientationLock === 'auto'
                    ? `Lock ${landscape ? 'landscape' : 'portrait'} orientation now (currently ${landscape ? 'landscape' : 'portrait'})`
                    : `Rotation locked (${orientationLock}) — tap to unlock and follow the phone`}
                  onClick={() => { void toggleOrientation() }}
                />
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
                  <ToolBtn icon={Cast} label="Cast" onClick={() => { void startCast() }} />
                  <ToolBtn icon={Moon} label="Night Mode" active={nightMode} onClick={() => { setNightMode(n => !n); bump() }} />
                  <ToolBtn icon={Repeat} label="A-B Repeat" active={abA !== null} onClick={() => { cycleAB(); bump() }} />
                  <ToolBtn icon={PictureInPicture2} label="Picture in Picture" active={pipActive} onClick={() => { void togglePip() }} />
                  <ToolBtn icon={Layers} label="Floating Player" onClick={() => floatPlayer()} />
                  <ToolBtn icon={SlidersHorizontal} label="Equalizer" active={panel === 'eq'} onClick={() => { ensureAudioGraph(); openPanel('eq') }} />
                  <ToolBtn icon={Volume2} label="Volume Boost" active={(settings.volumeBoost || 0) > 0} badge={(settings.volumeBoost || 0) > 0 ? Math.round(100 + (settings.volumeBoost || 0) * 100) + '%' : undefined} onClick={() => { ensureAudioGraph(); openPanel('eq') }} />
                  <ToolBtn icon={Palette} label="Enhancer" active={panel === 'enhance'} onClick={() => openPanel('enhance')} />
                  <ToolBtn icon={FlipHorizontal} label="Mirror" active={mirror} onClick={() => { setMirror(m => !m); bump() }} />
                  <ToolBtn icon={ZoomIn} label="Zoom" active={zoom !== 1} onClick={() => openPanel('zoom')} badge={zoom !== 1 ? fmtZoom(zoom) : undefined} />
                  <ToolBtn icon={Monitor} label="Fit Screen" active={aspect !== 'contain'} onClick={() => openPanel('aspect')} badge={aspect === 'cover' ? 'Fill' : aspect === 'fill' ? 'Stretch' : aspect === 'original' ? 'Orig' : undefined} />
                  <ToolBtn icon={AlignLeft} label="Sub Sync" active={(settings.subtitleOffset || 0) !== 0} onClick={() => openPanel('subsync')} />
                  <ToolBtn icon={AudioLines} label="Audio Track" onClick={() => openPanel('audio')} />
                  <ToolBtn icon={Info} label="Video Info" onClick={() => { setShowInfo(true); bump() }} />
                </div>
              )}
              {abA !== null && (
                <div className="vp-ab-note">A-B loop: A {formatTime(abA)}{abB !== null ? ' → B ' + formatTime(abB) : ' · tap A-B Repeat again to set B'}</div>
              )}
              {captureMsg && <div className="vp-ab-note">{captureMsg}</div>}
            </div>

            {/* BOTTOM: full-width timeline + main controls */}
            <div className="vp-bottom" data-player-ui onPointerDown={bump} onTouchStart={bump} onClick={bump}>
              <div className="vp-timeline-row">
                <span className="vp-time" aria-label="Current time">{formatTime(timelineValue, duration >= 3600)}</span>
                <div className="vp-timeline">
                  {dragging && dragTime !== null && (
                    <div className="vp-drag-bubble" style={{ left: `clamp(54px, ${timelinePct}%, calc(100% - 54px))` }}>
                      <strong>{formatClock(dragTime, duration >= 3600)}</strong>
                      {dragStart !== null && (
                        <span>
                          {dragTime - dragStart >= 0 ? '+' : '\u2212'}{Math.abs(Math.round(dragTime - dragStart))} seconds · {formatClock(dragStart, duration >= 3600)} → {formatClock(dragTime, duration >= 3600)}
                        </span>
                      )}
                    </div>
                  )}
                  <div
                    className={'vp-timeline-track' + (dragging ? ' dragging' : '')}
                    role="slider"
                    aria-label="Video progress"
                    aria-valuemin={0}
                    aria-valuemax={Math.round(timelineMax)}
                    aria-valuenow={Math.round(timelineValue)}
                    tabIndex={0}
                    onPointerDown={beginTimelineDrag}
                    onPointerMove={moveTimelineDrag}
                    onPointerUp={(e) => finishTimelineDrag(e)}
                    onPointerCancel={(e) => finishTimelineDrag(e, true)}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowRight') { e.preventDefault(); nudgeTimeline(5) }
                      else if (e.key === 'ArrowLeft') { e.preventDefault(); nudgeTimeline(-5) }
                      else if (e.key === 'PageUp') { e.preventDefault(); nudgeTimeline(30) }
                      else if (e.key === 'PageDown') { e.preventDefault(); nudgeTimeline(-30) }
                    }}
                  >
                    <div className="vp-timeline-rail">
                      <div className="vp-timeline-fill" style={{ width: timelinePct + '%' }} />
                    </div>
                    <div className="vp-timeline-thumb" style={{ left: timelinePct + '%' }} />
                  </div>
                </div>
                <span className="vp-time" style={{ textAlign: 'right' }} aria-label="Total duration">{formatTime(duration, duration >= 3600)}</span>
              </div>
              <div className="vp-main-controls">
                <button type="button" className="vp-ctrl" onClick={() => { goPrev(); bump() }} aria-label="Previous video" title="Previous video">
                  <SkipBack size={22} />
                </button>
                <button type="button" className="vp-ctrl vp-skip-btn" onClick={() => { seekWithFeedback(-10, 'left'); bump() }} aria-label="Back 10 seconds" title="Back 10 seconds">
                  <Rewind size={20} /><span>10</span>
                </button>
                <button type="button" className="vp-ctrl vp-play" onClick={() => { togglePlay(); bump() }} aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause' : 'Play'}>
                  {playing ? <Pause size={28} fill="#fff" /> : <Play size={28} fill="#fff" />}
                </button>
                <button type="button" className="vp-ctrl vp-skip-btn" onClick={() => { seekWithFeedback(10, 'right'); bump() }} aria-label="Forward 10 seconds" title="Forward 10 seconds">
                  <FastForward size={20} /><span>10</span>
                </button>
                <button type="button" className="vp-ctrl" onClick={() => { goNext(); bump() }} aria-label="Next video" title="Next video">
                  <SkipForward size={22} />
                </button>
              </div>
            </div>
          </>
        )}

        {/* Floating compact panel (subtitles, speed, audio...). It stays over the video, not over the whole screen. */}
        {showControls && !locked && panel && renderPanel()}

        {showCast && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.72)', zIndex: 42, display: 'grid', placeItems: 'center' }} data-player-ui onClick={(e) => { e.stopPropagation(); setShowCast(false) }}>
            <div role="dialog" aria-label="Cast" style={{ background: 'var(--bg-elev)', color: 'var(--fg)', padding: 18, borderRadius: 14, maxWidth: 420, width: '90%' }} onClick={e => e.stopPropagation()}>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <strong style={{ fontSize: 16 }}><Cast size={16} style={{ verticalAlign: 'middle' }} /> Cast</strong>
                <button className="btn-icon" onClick={() => setShowCast(false)} aria-label="Close cast"><X size={16} /></button>
              </div>
              {hasNative('cast') || hasRemotePlayback() ? (
                <>
                  <div style={{ fontSize: 13, lineHeight: 1.5, marginBottom: 10 }}>
                    Cast sends this video to a compatible receiver. Choose a device in the system dialog. Available devices depend on the receivers on your Wi-Fi network.
                  </div>
                  <button type="button" className="btn btn-primary" onClick={() => void tryCast()}><Cast size={15} /> Choose a cast device</button>
                </>
              ) : (
                <div style={{ fontSize: 13, lineHeight: 1.6 }}>
                  <div style={{ marginBottom: 8 }}><strong>Casting is not configured in this build.</strong></div>
                  <div style={{ marginBottom: 6 }}>Chromecast and Google Cast need three things that are not in this APK yet:</div>
                  <ol style={{ margin: '0 0 8px 18px', padding: 0 }}>
                    <li>The Google Cast SDK library in the Android build.</li>
                    <li>A Cast receiver App ID (for example the Default Media Receiver, CC1AD845).</li>
                    <li>A media server on your Wi-Fi network for local files. A Chromecast cannot open a file on your phone directly.</li>
                  </ol>
                  <div style={{ color: 'var(--fg-muted)', fontSize: 12 }}>This browser does not offer the Remote Playback API either. Use Chrome on a computer, or add the Cast SDK to the Android build.</div>
                </div>
              )}
              {castNote && <div style={{ fontSize: 12, color: '#fff', marginTop: 10 }}>{castNote}</div>}
            </div>
          </div>
        )}
        {showInfo && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.7)', zIndex: 40, display: 'grid', placeItems: 'center' }} data-player-ui onClick={(e) => { e.stopPropagation(); setShowInfo(false) }}>
            <div style={{ background: 'var(--bg-elev)', color: 'var(--fg)', padding: 16, borderRadius: 12, maxWidth: 420, width: '90%' }} onClick={e => e.stopPropagation()}>
              <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 8 }}>Video information</div>
              <div style={{ fontSize: 13, lineHeight: 1.6 }}>
                <div><strong>Name:</strong> {video.name}</div>
                <div><strong>Duration:</strong> {formatDuration(duration || video.duration, 'long')}</div>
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
        <div className="vp-menu-backdrop" data-player-ui aria-hidden="true" onClick={(e) => { e.stopPropagation(); setShowSettings(false); bump() }} />
      )}
      {showSettings && (
        <div className="vp-settings-drawer" data-player-ui onClick={e => e.stopPropagation()}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <strong style={{ fontSize: 14, flex: 1, minWidth: 120 }}>{video.name}</strong>
            {series && <span className="chip">{series.series} · {episodeLabel(video)}</span>}
            <button className="btn btn-ghost" style={{ padding: '6px 10px' }} onClick={() => toggleWatched(video.id)}>
              {video.watched ? <CheckCircle2 size={14} /> : <Circle size={14} />} {video.watched ? 'Watched' : 'Mark watched'}
            </button>
            <button className="btn btn-ghost" style={{ padding: '6px 10px' }} onClick={() => { setShowSettings(false); bump() }}>Close</button>
          </div>

          {series && (prevEp || nextEp) && (
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
              {prevEp && <button className="btn btn-ghost" onClick={goPrev}><SkipBack size={14} /> Previous: {episodeLabel(prevEp)}</button>}
              {nextEp && <button className="btn btn-ghost" onClick={goNext}><SkipForward size={14} /> Next: {episodeLabel(nextEp)}</button>}
            </div>
          )}

          <div className="row" style={{ marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
            <label style={{ fontSize: 13 }}><RotateCw size={13} style={{ verticalAlign: 'middle' }} /> Rotation</label>
            {(['auto', 'portrait', 'landscape'] as const).map(mode => (
              <button key={mode} type="button" className={'chip' + (orientationLock === mode ? ' active' : '')} onClick={() => { void setOrientationMode(mode) }}>
                {mode === 'auto' ? 'Auto Rotate' : mode === 'portrait' ? 'Portrait Lock' : 'Landscape Lock'}
              </button>
            ))}
            <span style={{ fontSize: 11, color: 'var(--fg-muted)', width: '100%' }}>Tap Rotate to lock the orientation that is active now. Tap Unlock to follow the phone again in both landscape directions. PLAYORA remembers the last orientation used for each video and restores it when you open that video again. Rotation never restarts the video.</span>
          </div>
          <div className="row" style={{ marginBottom: 10 }}>
            <label style={{ fontSize: 13 }}>Speed</label>
            <select className="select" style={{ width: 100 }} value={speed} onChange={e => setSpeed(+e.target.value)}>
              {SPEEDS.map(s => <option key={s} value={s}>{s}x</option>)}
            </select>
          </div>
          <div className="row" style={{ marginBottom: 10, gap: 8, flexWrap: 'wrap' }}>
            <label style={{ fontSize: 13 }}><Sun size={13} style={{ verticalAlign: 'middle' }} /> Brightness</label>
            <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
              {settings.videoBrightnessManual != null
                ? `Manual ${Math.round(settings.videoBrightnessManual * 100)}%`
                : `Following phone (${Math.round(brightness * 100)}%)`}
            </span>
            <button type="button" className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={followSystemBrightness} disabled={settings.videoBrightnessManual == null}>Follow phone brightness</button>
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
            <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => setSettings({ videoColour: { brightness: 1, contrast: 1, saturation: 1, hue: 0, sharpness: 0, warmth: 0 } })}>Reset colour</button>
            <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => openPanel('enhance')}><Palette size={13} /> Open Video Enhancer</button>
            <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={floatPlayer}>Floating player (across PLAYORA pages)</button>
            {!hasNative('setImmersive') && (
              <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => { toggleFullscreen(); bump() }}>{fullscreen ? <Minimize size={13} /> : <Maximize size={13} />} {fullscreen ? 'Exit fullscreen' : 'Fullscreen'}</button>
            )}
            <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => { void togglePip(); bump() }}><PictureInPicture2 size={13} /> Picture in picture</button>
            <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => { void startCast(); bump() }}><Cast size={13} /> Cast</button>
          </div>
          {captureMsg && <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>{captureMsg}</div>}

          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Subtitle preferences</div>
          <div className="row" style={{ marginBottom: 6, flexWrap: 'wrap' }}>
            <label style={{ fontSize: 13 }}>Text size</label>
            <input className="range" type="range" min={12} max={34} step={1} value={sp.fontSize} onChange={e => setSettings({ subtitlePrefs: { ...sp, fontSize: +e.target.value } })} style={{ width: 140 }} aria-label="Subtitle text size" />
            <span style={{ fontSize: 11 }}>{sp.fontSize}px</span>
          </div>
          <div className="row" style={{ gap: 6, marginBottom: 6, flexWrap: 'wrap' }}>
            {(['bottom', 'center', 'top'] as const).map(p => (
              <button key={p} className={'chip' + (sp.position === p && subY === null && sp.y == null ? ' active' : '')} onClick={() => { setSubYState(null); setSettings({ subtitlePrefs: { ...sp, position: p, y: null } }) }}>Subtitles: {p}</button>
            ))}
            {subY !== null && (
              <button className="chip" onClick={() => { setSubYState(null); try { localStorage.removeItem('playora-sub-y-' + video.id) } catch { /* ignore */ } setSettings({ subtitlePrefs: { ...sp, y: null } }) }}>Reset subtitle position</button>
            )}
            <button className={'chip' + (sp.background ? ' active' : '')} onClick={() => setSettings({ subtitlePrefs: { ...sp, background: !sp.background } })}>Text background</button>
            <label style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}>Colour <input type="color" value={sp.color || '#ffffff'} onChange={e => setSettings({ subtitlePrefs: { ...sp, color: e.target.value } })} aria-label="Subtitle colour" /></label>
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
            <select className="select" style={{ maxWidth: 240 }} value={activeSubKey} onChange={e => chooseSubtitleByKey(e.target.value)} aria-label="Subtitle track">
              <option value="off">Off</option>
              {allSubOptions.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
            </select>
            <label className="btn btn-ghost" style={{ cursor: 'pointer' }}>
              Load subtitle file
              <input type="file" accept=".srt,.vtt,.ass,.ssa,.txt" style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }} onChange={handleSubtitleFile} />
            </label>
          </div>
          <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginBottom: 10 }}>
            {allSubOptions.length === 0 && !embeddedLoading
              ? 'No embedded subtitle track or subtitle file was found for this video. Use the CC button to search online or load a subtitle file.'
              : `${embeddedOptions.length} embedded track(s), ${urlOptions.length} sidecar file(s), ${inlineOptions.length} downloaded file(s) available.`}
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

          {castNote && <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>{castNote}</div>}
          <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
            Single tap shows or hides the controls. While playing, the controls and the Android status and navigation bars hide together after 4 seconds. While paused, the controls and the system bars stay visible; tap the video or press Play to resume. Tap the timeline to jump there, or drag it for precise seeking (a full-width drag moves through the whole video). Drag left or right on the video to seek up to 30 seconds per gesture. Swipe up or down on the left side for brightness (it starts from the real current brightness) and on the right side for volume. Double-tap the centre to play or pause. Double-tap the left or right side to skip 10 seconds; repeated double taps add up. Tap the video outside an open menu to close the menu. Press and hold the subtitle text and drag it up or down to move it inside the picture. Press and hold for 2x speed; release to restore. Press Home while a video plays to continue in Picture-in-Picture.
            {nextEp ? ' When this episode ends, the next episode starts automatically after a short countdown.' : ''}
          </div>
        </div>
      )}
    </div>
  )
}
