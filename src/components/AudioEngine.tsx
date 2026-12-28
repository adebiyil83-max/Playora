import { useEffect, useRef } from 'react'
import { useStore } from '../store'
import { audioBus } from '../utils/audioBus'
import {
  hasNative, nativeRequestNotificationPermission, nativeStopMediaSession,
  nativeUpdateMediaSessionFull, nativeUpdateWidget,
} from '../utils/native'
import { resolveCover } from '../utils/artwork'
import { ensureMediaActionHandler, setMusicActionHandler } from './backgroundAudio'
import { refreshNativeStreamUrls } from '../utils/nativeMedia'

const PRESET_GAINS: Record<string, number[]> = {
  'Flat': [0,0,0,0,0,0,0,0,0,0],
  'Bass Boost': [6,5,4,2,0,0,0,0,0,0],
  'Treble Boost': [0,0,0,0,0,2,3,4,5,6],
  'Vocal': [-2,-1,0,2,4,4,2,0,-1,-2],
  'Rock': [5,4,2,-1,-2,-1,2,3,4,5],
  'Pop': [-1,0,2,4,3,0,-1,-1,-1,-1],
  'Jazz': [3,2,1,1,-1,-1,0,1,2,3],
  'Classical': [4,3,2,1,-1,-2,-2,-1,1,3],
}

const HEADPHONE_GAINS: Record<string, number> = {
  'Default': 0, 'Flat': 0, 'Warm': 2, 'Bright': -1, 'Bass Boost': 4,
}

const FREQS = [32,64,125,250,500,1000,2000,4000,8000,16000]

export default function AudioEngine() {
  const audioRef = useRef<HTMLAudioElement>(null)
  const ctxRef = useRef<AudioContext | null>(null)
  const sourceRef = useRef<MediaElementAudioSourceNode | null>(null)
  const filtersRef = useRef<BiquadFilterNode[]>([])
  const bassRef = useRef<BiquadFilterNode | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const boostRef = useRef<GainNode | null>(null)
  const limiterRef = useRef<DynamicsCompressorNode | null>(null)
  const monoRef = useRef<{ splitter: ChannelSplitterNode; gL: GainNode; gR: GainNode; sum: GainNode; merger: ChannelMergerNode } | null>(null)
  const outputsRef = useRef<number>(-1)
  const sleepRef = useRef<{ fadeStart: number | null; iv: number | null; stop: number | null }>({ fadeStart: null, iv: null, stop: null })
  const currentTrackId = useStore(s => s.player.currentTrackId)
  const isPlaying = useStore(s => s.player.isPlaying)
  const position = useStore(s => s.player.position)
  const lastPosPushRef = useRef(0)
  const settings = useStore(s => s.settings)
  const track = useStore(s => s.tracks.find(t => t.id === currentTrackId) || null)
  const queue = useStore(s => s.player.queue)
  const queueIndex = useStore(s => s.player.queueIndex)
  const duration = useStore(s => s.player.duration)

  // init web audio graph once: source -> 10 EQ bands -> bass -> analyser -> destination
  useEffect(() => {
    const a = audioRef.current
    if (!a || ctxRef.current) return
    try {
      const ctx = new AudioContext()
      const source = ctx.createMediaElementSource(a)
      const filters = FREQS.map((f) => {
        const bf = ctx.createBiquadFilter()
        bf.type = 'peaking'
        bf.frequency.value = f
        bf.Q.value = 1
        bf.gain.value = 0
        return bf
      })
      const bass = ctx.createBiquadFilter()
      bass.type = 'lowshelf'
      bass.frequency.value = 200
      bass.gain.value = 0
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 512
      analyser.smoothingTimeConstant = 0.8
      // Volume boost above 100%: real gain, then a limiter to stop loud peaks from clipping.
      const boost = ctx.createGain()
      boost.gain.value = 1 + (useStore.getState().settings.volumeBoost || 0)
      const limiter = ctx.createDynamicsCompressor()
      limiter.threshold.value = -1.5
      limiter.knee.value = 0
      limiter.ratio.value = 20
      limiter.attack.value = 0.003
      limiter.release.value = 0.25
      // mono fold-down nodes (used only when Mono audio is on)
      const splitter = ctx.createChannelSplitter(2)
      const gL = ctx.createGain(); gL.gain.value = 0.5
      const gR = ctx.createGain(); gR.gain.value = 0.5
      const sum = ctx.createGain()
      const merger = ctx.createChannelMerger(2)
      splitter.connect(gL, 0); splitter.connect(gR, 1)
      gL.connect(sum); gR.connect(sum)
      sum.connect(merger, 0, 0)
      sum.connect(merger, 0, 1)
      merger.connect(analyser)
      // chain
      source.connect(filters[0])
      for (let i = 0; i < filters.length - 1; i++) filters[i].connect(filters[i+1])
      filters[filters.length-1].connect(bass)
      bass.connect(analyser)
      analyser.connect(boost)
      boost.connect(limiter)
      limiter.connect(ctx.destination)
      ctxRef.current = ctx
      sourceRef.current = source
      filtersRef.current = filters
      bassRef.current = bass
      analyserRef.current = analyser
      boostRef.current = boost
      limiterRef.current = limiter
      monoRef.current = { splitter, gL, gR, sum, merger }
      audioBus.ctx = ctx
      audioBus.analyser = analyser
    } catch {}
    return () => {
      audioBus.analyser = null
      audioBus.ctx = null
      ctxRef.current?.close()
      ctxRef.current = null
    }
  }, [])

  // volume boost (0 = 100%, 1 = 200%): real Web Audio gain, limited to prevent clipping
  useEffect(() => {
    if (boostRef.current) {
      try { boostRef.current.gain.setTargetAtTime(1 + Math.max(0, Math.min(1, settings.volumeBoost || 0)), ctxRef.current?.currentTime || 0, 0.02) } catch { /* ignore */ }
    }
  }, [settings.volumeBoost])

  // mono audio routing
  useEffect(() => {
    const bass = bassRef.current
    const analyser = analyserRef.current
    const mono = monoRef.current
    if (!bass || !analyser || !mono) return
    try {
      bass.disconnect()
      if (settings.monoAudio) bass.connect(mono.splitter)
      else bass.connect(analyser)
    } catch {}
  }, [settings.monoAudio])

  // load track (restores the resume point when Resume playback is on)
  useEffect(() => {
    const a = audioRef.current
    if (!a || !track) return
    if (a.src !== track.url) {
      a.src = track.url
      a.load()
    }
    a.playbackRate = settings.playbackSpeed
    a.volume = settings.volume
    const t = track
    const onMeta = () => {
      const resume = useStore.getState().settings.resumePlayback
      const saved = useStore.getState().player.position
      const lp = resume ? Math.max(t.lastPosition || 0, saved > 3 && saved < (a.duration || Infinity) - 2 ? saved : 0) : 0
      const d = a.duration || 0
      if (lp > 3 && (!d || lp < d - 2)) {
        try { a.currentTime = lp } catch {}
      }
      useStore.getState().setDuration(d)
      // If the current track comes from a remote URL, retry artwork for missing metadata.
      if (t.artist && t.artist !== 'Unknown Artist' && t.cover && t.cover.startsWith('content://')) {
        useStore.getState().updateTrack(t.id, { cover: null })
      }
    }
    a.addEventListener('loadedmetadata', onMeta)
    if (a.readyState >= 1) onMeta()
    useStore.getState().setDuration(0)
    return () => {
      a.removeEventListener('loadedmetadata', onMeta)
      const cur = a.currentTime
      const st = useStore.getState()
      if (st.player.currentTrackId === t.id && cur > 0 && isFinite(cur)) {
        useStore.getState().updateTrack(t.id, { lastPosition: cur })
      }
    }
  }, [currentTrackId, track?.url])

  // Recover from a stale local stream URL (for example after Android recreated the app
  // process and the loopback media server moved to a new port). Returns true when the URL
  // changed, so the track effect reloads the song and playback continues.
  const recoverTriedRef = useRef('')
  const recoverStreamUrl = async (): Promise<boolean> => {
    const st = useStore.getState()
    const cur = st.tracks.find(x => x.id === st.player.currentTrackId)
    if (!cur || cur.source !== 'device' || !cur.url.startsWith('http://127.0.0.1:')) return false
    const key = cur.id + '|' + cur.url
    if (recoverTriedRef.current === key) return false
    recoverTriedRef.current = key
    try {
      const changed = await refreshNativeStreamUrls()
      const next = useStore.getState().tracks.find(x => x.id === cur.id)
      return changed > 0 && !!next && next.url !== cur.url
    } catch { return false }
  }

  // play/pause
  useEffect(() => {
    const a = audioRef.current
    if (!a || !track) return
    if (isPlaying) {
      ctxRef.current?.resume()
      a.play().catch(async (err: any) => {
        // AbortError happens when the user changes track quickly; it is not a real failure.
        if (err?.name === 'AbortError') return
        const recovered = await recoverStreamUrl()
        if (!recovered) useStore.getState().setIsPlaying(false)
      })
    } else {
      a.pause()
    }
  }, [isPlaying, currentTrackId, track?.url])

  // speed/volume
  useEffect(() => {
    const a = audioRef.current
    if (!a) return
    a.playbackRate = settings.playbackSpeed
    a.volume = settings.volume
  }, [settings.playbackSpeed, settings.volume])

  // save resume point while playing and on page hide
  useEffect(() => {
    const a = audioRef.current
    if (!a || !track) return
    const save = () => {
      const cur = a.currentTime
      const st = useStore.getState()
      if (st.player.currentTrackId === track.id && cur > 0 && isFinite(cur)) {
        st.updateTrack(track.id, { lastPosition: cur })
      }
    }
    const onVis = () => { if (document.visibilityState === 'hidden') save() }
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('pagehide', save)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('pagehide', save)
    }
  }, [track?.id, track?.url])

  // headphone unplug: pause when an audio output device disappears
  useEffect(() => {
    const md = navigator.mediaDevices as MediaDevices | undefined
    if (!md || typeof md.enumerateDevices !== 'function') return
    let stopped = false
    const countOutputs = async () => {
      try {
        const devs = await md.enumerateDevices()
        return devs.filter(d => d.kind === 'audiooutput').length
      } catch { return -1 }
    }
    const init = async () => {
      const n = await countOutputs()
      if (!stopped && n >= 0) outputsRef.current = n
    }
    void init()
    const onChange = async () => {
      const n = await countOutputs()
      if (stopped || n < 0) return
      const prev = outputsRef.current
      outputsRef.current = n
      if (prev > 0 && n < prev && useStore.getState().settings.pauseOnHeadphoneUnplug) {
        const st = useStore.getState()
        if (st.player.isPlaying) st.setIsPlaying(false)
      }
    }
    try { md.addEventListener('devicechange', onChange) } catch {}
    return () => {
      stopped = true
      try { md.removeEventListener('devicechange', onChange) } catch {}
    }
  }, [])

  // sleep timer with fade-out (works from any page; pauses when finished)
  useEffect(() => {
    const t = sleepRef.current
    const a = audioRef.current
    const clearAll = () => {
      if (t.fadeStart !== null) { clearTimeout(t.fadeStart); t.fadeStart = null }
      if (t.iv !== null) { clearInterval(t.iv); t.iv = null }
      if (t.stop !== null) { clearTimeout(t.stop); t.stop = null }
    }
    clearAll()
    const baseVol = useStore.getState().settings.volume
    if (a) a.volume = baseVol
    const minutes = settings.sleepTimerMinutes
    if (!minutes || !a) return
    const totalMs = minutes * 60 * 1000
    const fadeSec = Math.max(0, Math.min(settings.sleepFadeSeconds || 0, minutes * 60 * 0.8))
    if (fadeSec > 0) {
      t.fadeStart = window.setTimeout(() => {
        const steps = Math.max(1, Math.round(fadeSec * 4))
        let i = 0
        t.iv = window.setInterval(() => {
          i++
          const el = audioRef.current
          if (el) el.volume = Math.max(0, baseVol * (1 - i / steps))
          if (i >= steps && t.iv !== null) { clearInterval(t.iv); t.iv = null }
        }, 250)
      }, Math.max(0, totalMs - fadeSec * 1000))
    }
    t.stop = window.setTimeout(() => {
      clearAll()
      const s = useStore.getState()
      s.setIsPlaying(false)
      const el = audioRef.current
      if (el) el.volume = baseVol
      useStore.setState(s2 => ({ settings: { ...s2.settings, sleepTimerMinutes: null } }))
    }, totalMs)
    return () => {
      clearAll()
      const el = audioRef.current
      if (el) el.volume = baseVol
    }
  }, [settings.sleepTimerMinutes, settings.sleepFadeSeconds])

  // ------------------------------------------------------------------
  // Notification / lock-screen / headset / Bluetooth controls (Media Session)
  // ------------------------------------------------------------------
  const coverSrc = track ? resolveCover(track) : null

  // Route media buttons (notification, lock screen, Bluetooth, headset) to the player.
  useEffect(() => {
    ensureMediaActionHandler()
    setMusicActionHandler((action: string) => {
      const st = useStore.getState()
      if (action === 'play') st.setIsPlaying(true)
      else if (action === 'toggle') st.setIsPlaying(!st.player.isPlaying)
      else if (action === 'pause') st.setIsPlaying(false)
      else if (action === 'stop') st.setIsPlaying(false)
      else if (action === 'next') st.next()
      else if (action === 'prev') st.prev()
      else if (action.startsWith('seek:')) {
        const ms = Number(action.slice(5))
        if (isFinite(ms) && ms >= 0) {
          const a = audioRef.current
          if (a) a.currentTime = ms / 1000
          st.setPosition(ms / 1000)
        }
      }
    })
    return () => setMusicActionHandler(null)
  }, [])

  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    try {
      if (track) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.name,
          artist: track.artist === 'Unknown Artist' ? 'PLAYORA' : track.artist,
          album: track.album || 'PLAYORA',
          artwork: coverSrc ? [{ src: coverSrc, sizes: '512x512', type: coverSrc.startsWith('data:image/svg') ? 'image/svg+xml' : 'image/jpeg' }] : [],
        })
      }
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused'
      navigator.mediaSession.setActionHandler('play', () => useStore.getState().setIsPlaying(true))
      navigator.mediaSession.setActionHandler('pause', () => useStore.getState().setIsPlaying(false))
      navigator.mediaSession.setActionHandler('stop', () => useStore.getState().setIsPlaying(false))
      navigator.mediaSession.setActionHandler('previoustrack', () => useStore.getState().prev())
      navigator.mediaSession.setActionHandler('nexttrack', () => useStore.getState().next())
      navigator.mediaSession.setActionHandler('seekto', (d: any) => {
        const a = audioRef.current
        if (a && typeof d?.seekTime === 'number') { a.currentTime = d.seekTime; useStore.getState().setPosition(d.seekTime) }
      })
      navigator.mediaSession.setActionHandler('seekbackward', () => {
        const a = audioRef.current
        if (a) a.currentTime = Math.max(0, a.currentTime - 10)
      })
      navigator.mediaSession.setActionHandler('seekforward', () => {
        const a = audioRef.current
        if (a && isFinite(a.duration)) a.currentTime = Math.min(a.duration, a.currentTime + 10)
      })
    } catch {}
  }, [currentTrackId, isPlaying, track?.name, track?.artist, track?.album, coverSrc])

  // Android: real media notification + lock-screen controls while music plays or is paused.
  useEffect(() => {
    if (!track) {
      if (hasNative('stopMediaSession')) { try { nativeStopMediaSession() } catch { /* ignore */ } }
      return
    }
    const st = useStore.getState()
    const hasPrev = st.player.queueIndex > 0
    const hasNext = st.player.queueIndex < st.player.queue.length - 1 || st.player.repeat !== 'off'
    if (isPlaying && hasNative('requestNotificationPermission')) {
      try { nativeRequestNotificationPermission() } catch { /* ignore */ }
    }
    const push = () => {
      const a = audioRef.current
      const pos = a && isFinite(a.currentTime) ? a.currentTime : useStore.getState().player.position
      const dur = a && isFinite(a.duration) && a.duration > 0 ? a.duration : useStore.getState().player.duration
      if (hasNative('updateMediaSessionFull')) {
        try {
          nativeUpdateMediaSessionFull({
            title: track.name,
            artist: track.artist === 'Unknown Artist' ? '' : track.artist,
            album: track.album || '',
            artwork: coverSrc,
            playing: useStore.getState().player.isPlaying,
            hasPrev, hasNext,
            positionMs: Math.max(0, Math.round(pos * 1000)),
            durationMs: Math.max(0, Math.round(dur * 1000)),
            isVideo: false,
          })
        } catch { /* ignore */ }
      }
    }
    push()
    // Progress is only pushed while sound is playing. A paused player sends one update and stops.
    if (!isPlaying) return
    const iv = window.setInterval(push, 1000)
    return () => window.clearInterval(iv)
  }, [currentTrackId, isPlaying, track?.name, track?.artist, track?.album, coverSrc, hasNative('updateMediaSessionFull')])

  // Home-screen music widget: updates on track / state change and while playing (progress).
  useEffect(() => {
    if (!track) return
    const pushWidget = () => {
      const a = audioRef.current
      const pos = a && isFinite(a.currentTime) ? a.currentTime : useStore.getState().player.position
      const dur = a && isFinite(a.duration) && a.duration > 0 ? a.duration : useStore.getState().player.duration
      const st = useStore.getState()
      void nativeUpdateWidget({
        kind: 'music',
        title: track.name,
        artist: track.artist === 'Unknown Artist' ? 'PLAYORA' : track.artist,
        album: track.album || '',
        playing: st.player.isPlaying,
        cover: coverSrc,
        hasPrev: st.player.queueIndex > 0,
        hasNext: st.player.queueIndex < st.player.queue.length - 1 || st.player.repeat !== 'off',
        positionMs: Math.max(0, Math.round(pos * 1000)),
        durationMs: Math.max(0, Math.round(dur * 1000)),
      })
    }
    pushWidget()
    if (!isPlaying) return
    const iv = window.setInterval(pushWidget, 2000)
    return () => window.clearInterval(iv)
  }, [track?.id, track?.name, track?.artist, track?.album, isPlaying, coverSrc, queue.length, queueIndex, duration])

  // Keep the OS media notification in sync with progress (browser Media Session position state).
  useEffect(() => {
    if (!('mediaSession' in navigator) || !track) return
    try {
      const ms: any = navigator.mediaSession
      if (typeof ms.setPositionState === 'function' && duration > 0 && isFinite(position)) {
        ms.setPositionState({ duration, position: Math.min(Math.max(0, position), duration), playbackRate: settings.playbackSpeed || 1 })
      }
    } catch { /* ignore */ }
  }, [position, duration, currentTrackId])

  // apply EQ gains (+ headphone profile trim)
  useEffect(() => {
    const filters = filtersRef.current
    const bass = bassRef.current
    if (!filters.length) return
    let gains = settings.eqBands && settings.eqBands.length === 10 ? settings.eqBands : PRESET_GAINS['Flat']
    const preset = PRESET_GAINS[settings.equalizerPreset]
    if (preset && settings.equalizerPreset !== 'Flat') gains = preset
    const hp = HEADPHONE_GAINS[settings.headphoneProfile] ?? 0
    gains.forEach((g, i) => { if (filters[i]) filters[i].gain.value = g + (settings.bassBoost || 0) * (i < 2 ? 1.5 : 0) + (i < 3 ? hp : 0) })
    if (bass) bass.gain.value = (settings.bassBoost || 0) * 2
  }, [settings.eqBands, settings.equalizerPreset, settings.bassBoost, settings.headphoneProfile])

  // seek when position changed externally (slider, remote)
  useEffect(() => {
    const a = audioRef.current
    if (!a) return
    // Small tolerance: a deliberate seek (for example tapping a lyric line) must always apply.
    if (a.readyState >= 1 && Math.abs(a.currentTime - position) > 0.35) {
      a.currentTime = position
    }
  }, [position])

  // A-B loop enforcement + position sync
  useEffect(() => {
    const a = audioRef.current
    if (!a) return
    const onTime = () => {
      const A = settings.abLoopA
      const B = settings.abLoopB
      if (A !== null && B !== null && a.currentTime >= B) {
        a.currentTime = A
      }
      // The song clock updates about four times a second. Only copy it to the shared store
      // twice a second, so the rest of the app is not re-rendered and saved too often.
      const now = Date.now()
      if (now - lastPosPushRef.current < 450) return
      lastPosPushRef.current = now
      useStore.getState().setPosition(a.currentTime)
    }
    a.addEventListener('timeupdate', onTime)
    return () => a.removeEventListener('timeupdate', onTime)
  }, [settings.abLoopA, settings.abLoopB])

  // interruption recovery: when the tab is hidden while playing, keep the session; on return just resume state
  return (
    <audio
      ref={audioRef}
      onLoadedMetadata={() => {
        const a = audioRef.current
        if (a) useStore.getState().setDuration(a.duration || 0)
      }}
      onEnded={() => {
        const st = useStore.getState()
        if (st.player.repeat === 'one') {
          // Repeat one: restart the same track reliably (the browser does not auto-play at the end).
          const a = audioRef.current
          if (a) { try { a.currentTime = 0 } catch { /* ignore */ } }
          st.setPosition(0)
          st.setIsPlaying(true)
          a?.play().catch(() => st.setIsPlaying(false))
          return
        }
        st.next()
      }}
      onError={() => {
        void (async () => {
          const recovered = await recoverStreamUrl()
          if (!recovered) useStore.getState().setIsPlaying(false)
        })()
      }}
    />
  )
}
