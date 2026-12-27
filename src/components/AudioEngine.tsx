import { useEffect, useRef } from 'react'
import { useStore } from '../store'
import { audioBus } from '../utils/audioBus'
import { hasNative, nativeUpdateMediaSessionInfo, nativeUpdateWidget } from '../utils/native'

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
  const monoRef = useRef<{ splitter: ChannelSplitterNode; gL: GainNode; gR: GainNode; sum: GainNode; merger: ChannelMergerNode } | null>(null)
  const outputsRef = useRef<number>(-1)
  const sleepRef = useRef<{ fadeStart: number | null; iv: number | null; stop: number | null }>({ fadeStart: null, iv: null, stop: null })
  const currentTrackId = useStore(s => s.player.currentTrackId)
  const isPlaying = useStore(s => s.player.isPlaying)
  const position = useStore(s => s.player.position)
  const settings = useStore(s => s.settings)
  const track = useStore(s => s.tracks.find(t => t.id === currentTrackId) || null)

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
      analyser.connect(ctx.destination)
      ctxRef.current = ctx
      sourceRef.current = source
      filtersRef.current = filters
      bassRef.current = bass
      analyserRef.current = analyser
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
    }
    a.addEventListener('loadedmetadata', onMeta)
    if (a.readyState >= 1) onMeta()
    return () => {
      a.removeEventListener('loadedmetadata', onMeta)
      const cur = a.currentTime
      const st = useStore.getState()
      if (st.player.currentTrackId === t.id && cur > 0 && isFinite(cur)) {
        useStore.getState().updateTrack(t.id, { lastPosition: cur })
      }
    }
  }, [currentTrackId, track?.url])

  // play/pause
  useEffect(() => {
    const a = audioRef.current
    if (!a || !track) return
    if (isPlaying) {
      ctxRef.current?.resume()
      const p = a.play()
      if (p && typeof p.catch === 'function') {
        p.catch((err: any) => {
          // AbortError happens when a new source replaces the old one. Never stop playback for it.
          if (err && err.name === 'AbortError') return
          const tid = track.id
          const retry = () => {
            if (useStore.getState().player.currentTrackId !== tid) return
            a.play().catch(() => {
              if (useStore.getState().player.currentTrackId === tid) useStore.getState().setIsPlaying(false)
            })
          }
          if (a.readyState >= 2) window.setTimeout(retry, 120)
          else a.addEventListener('canplay', retry, { once: true })
        })
      }
    } else {
      a.pause()
    }
  }, [isPlaying, currentTrackId])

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

  // lock-screen / notification / Bluetooth headset controls (Media Session)
  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    try {
      if (track) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.name,
          artist: track.artist,
          album: track.album,
          artwork: track.cover ? [{ src: track.cover, sizes: '512x512' }] : [],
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
  }, [currentTrackId, isPlaying, track?.name, track?.artist, track?.album, track?.cover])

  // Home-screen widget + device media session (notification, lock screen, Bluetooth) for music.
  useEffect(() => {
    if (!track) return
    const st = useStore.getState()
    const p = st.player
    const list = p.queue.map(id => st.tracks.find(t => t.id === id)).filter(Boolean) as any[]
    const idx = list.findIndex(t => t.id === track.id)
    const hasPrev = idx > 0 || p.repeat === 'all'
    const hasNext = (idx >= 0 && idx < list.length - 1) || p.repeat !== 'off'
    const artwork = track.cover && track.cover.length < 200000 ? track.cover : null
    void nativeUpdateWidget({
      kind: 'music', title: track.name, artist: track.artist, album: track.album, playing: isPlaying,
      hasPrev, hasNext, cover: artwork,
      position: p.position || 0, duration: p.duration || track.duration || 0,
      queueLength: p.queue.length,
    })
    if (hasNative('updateMediaSessionInfo')) {
      try {
        nativeUpdateMediaSessionInfo({
          title: track.name, artist: track.artist, album: track.album, playing: isPlaying,
          hasPrev, hasNext, artwork, positionMs: Math.round((p.position || 0) * 1000),
          durationMs: Math.round((p.duration || track.duration || 0) * 1000), kind: 'music',
        }, true)
      } catch { /* ignore */ }
    }
  }, [track?.id, track?.name, track?.artist, isPlaying])

  // Routes notification, lock-screen and headset buttons to the music player.
  useEffect(() => {
    const w = window as any
    const handler = (action: string) => {
      const st = useStore.getState()
      if (action === 'play') st.setIsPlaying(true)
      else if (action === 'pause') st.setIsPlaying(false)
      else if (action === 'next') st.next()
      else if (action === 'prev') st.prev()
      else if (action.startsWith('seek:')) {
        const sec = +action.slice(5)
        if (isFinite(sec) && sec >= 0) {
          const a = audioRef.current
          if (a) { try { a.currentTime = sec } catch { /* ignore */ } }
          st.setPosition(sec)
        }
      }
    }
    w.__playoraMusicAction = handler
    return () => { if (w.__playoraMusicAction === handler) delete w.__playoraMusicAction }
  }, [])

  // Keeps notification, lock-screen and widget progress in step with the music.
  useEffect(() => {
    if (!track) return
    let lastWidget = 0
    const timer = window.setInterval(() => {
      const st = useStore.getState()
      const t = st.tracks.find(x => x.id === st.player.currentTrackId)
      if (!t) return
      const p = st.player
      if (hasNative('updateMediaSessionInfo')) {
        try {
          nativeUpdateMediaSessionInfo({
            title: t.name, artist: t.artist, album: t.album, playing: p.isPlaying,
            positionMs: Math.round((p.position || 0) * 1000),
            durationMs: Math.round((p.duration || t.duration || 0) * 1000), kind: 'music',
          })
        } catch { /* ignore */ }
      }
      const now = Date.now()
      if (p.isPlaying && now - lastWidget > 3000) {
        lastWidget = now
        void nativeUpdateWidget({ kind: 'music', title: t.name, artist: t.artist, album: t.album, playing: true, position: p.position || 0, duration: p.duration || t.duration || 0 })
      }
    }, 1500)
    return () => window.clearInterval(timer)
  }, [track?.id])

  // Stop the device media session when there is no current song.
  useEffect(() => {
    if (track) return
    const w = window as any
    if (w.PlayoraNative && typeof w.PlayoraNative.stopMediaSession === 'function') {
      try { w.PlayoraNative.stopMediaSession() } catch { /* ignore */ }
    }
  }, [track?.id])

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
    if (a.readyState >= 1 && Math.abs(a.currentTime - position) > 1.5) {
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
      useStore.getState().setPosition(a.currentTime)
    }
    a.addEventListener('timeupdate', onTime)
    return () => a.removeEventListener('timeupdate', onTime)
  }, [settings.abLoopA, settings.abLoopB])

  // interruption recovery: when the tab is hidden while playing, keep the session; on return just resume state
  return (
    <audio
      ref={audioRef}
      data-playora-engine="1"
      onLoadedMetadata={() => {
        const a = audioRef.current
        if (a) useStore.getState().setDuration(a.duration || 0)
      }}
      onEnded={() => {
        const a = audioRef.current
        const st = useStore.getState()
        const beforeId = st.player.currentTrackId
        if (a) { try { a.currentTime = 0 } catch { /* ignore */ } }
        st.setPosition(0)
        st.next()
        const after = useStore.getState().player
        // Repeat-one and single track queues: restart the same song.
        if (a && after.currentTrackId === beforeId && after.isPlaying) {
          a.play().catch(() => { /* ignore */ })
        }
      }}
      onError={() => {
        useStore.getState().setIsPlaying(false)
      }}
    />
  )
}
