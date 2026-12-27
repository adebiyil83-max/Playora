// Background Play helper.
// When Background Play is on and the user leaves the video player, the video element
// unmounts. This module keeps the sound playing in a detached Audio element and routes
// notification, lock-screen, headset and Bluetooth actions to it (through the native
// Android media session when present).
import {
  hasNative, nativeUpdateMediaSessionInfo, nativeStopMediaSession,
} from '../utils/native'

type BgAudio = {
  audio: HTMLAudioElement
  videoId: string
  title: string
  nextId: string | null
  prevId: string | null
  onNav: (id: string) => void
  onState: (playing: boolean) => void
}

let bg: BgAudio | null = null
let lastProgressSync = 0

function syncSession() {
  if (!bg) return
  const a = bg.audio
  if (hasNative('updateMediaSessionInfo')) {
    try {
      nativeUpdateMediaSessionInfo({
        title: bg.title, artist: 'PLAYORA Video', playing: !a.paused,
        hasPrev: !!bg.prevId, hasNext: !!bg.nextId, kind: 'video',
        positionMs: Math.round((isFinite(a.currentTime) ? a.currentTime : 0) * 1000),
        durationMs: Math.round((isFinite(a.duration) ? a.duration : 0) * 1000),
      })
    } catch { /* ignore */ }
    try {
      const w = window as any
      if (w.PlayoraNative && typeof w.PlayoraNative.updateWidget === 'function') {
        w.PlayoraNative.updateWidget(JSON.stringify({
          kind: 'video', title: bg.title, artist: 'PLAYORA Video', playing: !a.paused,
          hasPrev: !!bg.prevId, hasNext: !!bg.nextId,
          position: isFinite(a.currentTime) ? a.currentTime : 0,
          duration: isFinite(a.duration) ? a.duration : 0,
        }))
      }
    } catch { /* ignore */ }
  }
  try { bg.onState(!a.paused) } catch { /* ignore */ }
}

function handleAction(action: string) {
  const cur = bg
  if (!cur) return
  try {
    if (action === 'play') cur.audio.play().catch(() => {})
    else if (action === 'pause') cur.audio.pause()
    else if (action.startsWith('seek:')) {
      const sec = +action.slice(5)
      if (isFinite(sec) && sec >= 0) { try { cur.audio.currentTime = sec } catch { /* ignore */ } }
    } else if (action === 'next' && cur.nextId) {
      const id = cur.nextId
      const nav = cur.onNav
      stopBackgroundAudio(true)
      nav(id)
    } else if (action === 'prev' && cur.prevId) {
      const id = cur.prevId
      const nav = cur.onNav
      stopBackgroundAudio(true)
      nav(id)
    }
  } catch { /* ignore */ }
}

/** Installs one global action handler used by the native media session. */
export function ensureMediaActionHandler() {
  if (typeof window === 'undefined') return
  const w = window as any
  if (typeof w.__playoraMediaAction === 'function') return
  w.__playoraMediaAction = (action: string) => {
    const playerHandler = w.__playoraPlayerAction
    if (typeof playerHandler === 'function') {
      try { playerHandler(action) } catch { /* ignore */ }
      return
    }
    if (bg) { handleAction(action); return }
    const musicHandler = w.__playoraMusicAction
    if (typeof musicHandler === 'function') {
      try { musicHandler(action) } catch { /* ignore */ }
    }
  }
}

/** The mounted player page registers its own action handler here. */
export function setPlayerActionHandler(fn: ((action: string) => void) | null) {
  const w = window as any
  if (fn) w.__playoraPlayerAction = fn
  else if (w.__playoraPlayerAction) delete w.__playoraPlayerAction
}

export function backgroundAudioExists(): boolean {
  return !!bg
}

export function backgroundAudioActive(videoId: string): boolean {
  return !!bg && bg.videoId === videoId
}

/** Stops the detached audio and hands the position back to the player page. */
export function takeBackgroundAudio(videoId: string): { position: number; playing: boolean } | null {
  if (!bg || bg.videoId !== videoId) return null
  const position = isFinite(bg.audio.currentTime) ? bg.audio.currentTime : 0
  const playing = !bg.audio.paused
  stopBackgroundAudio(false)
  return { position, playing }
}

export function stopBackgroundAudio(clearSession = true) {
  const cur = bg
  bg = null
  if (cur) {
    try { cur.audio.pause(); cur.audio.removeAttribute('src'); cur.audio.load() } catch { /* ignore */ }
  }
  if (clearSession && hasNative('stopMediaSession')) {
    try { nativeStopMediaSession() } catch { /* ignore */ }
  }
}

export function startBackgroundAudio(opts: {
  videoId: string
  title: string
  url: string
  position: number
  playing: boolean
  speed: number
  nextId: string | null
  prevId: string | null
  onNav: (id: string) => void
  onState?: (playing: boolean) => void
}) {
  stopBackgroundAudio(false)
  try {
    ensureMediaActionHandler()
    const audio = new Audio()
    audio.preload = 'auto'
    audio.src = opts.url
    audio.playbackRate = opts.speed || 1
    if (opts.position > 0) {
      const seek = () => { try { audio.currentTime = opts.position } catch { /* ignore */ } }
      if (audio.readyState >= 1) seek()
      else audio.addEventListener('loadedmetadata', seek, { once: true })
    }
    bg = {
      audio,
      videoId: opts.videoId,
      title: opts.title,
      nextId: opts.nextId,
      prevId: opts.prevId,
      onNav: opts.onNav,
      onState: opts.onState || (() => { /* ignore */ }),
    }
    lastProgressSync = 0
    audio.addEventListener('play', syncSession)
    audio.addEventListener('pause', syncSession)
    audio.addEventListener('timeupdate', () => {
      const now = Date.now()
      if (now - lastProgressSync > 1500) { lastProgressSync = now; syncSession() }
    })
    audio.addEventListener('ended', () => { stopBackgroundAudio(true) })
    if (opts.playing) audio.play().catch(() => { /* ignore */ })
    if (hasNative('startMediaSessionInfo')) {
      try {
        nativeUpdateMediaSessionInfo({
          title: opts.title, artist: 'PLAYORA Video', playing: opts.playing,
          hasPrev: !!opts.prevId, hasNext: !!opts.nextId, kind: 'video',
          positionMs: Math.round((opts.position || 0) * 1000),
        }, true)
      } catch { /* ignore */ }
    }
    syncSession()
  } catch { /* ignore */ }
}
