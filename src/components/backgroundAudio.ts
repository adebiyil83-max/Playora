// Background Play helper.
// When Background Play is on and the user leaves the video player, the video element
// unmounts. This module keeps the sound playing in a detached Audio element and routes
// notification, lock-screen, headset and Bluetooth actions to it (through the native
// Android media session when present).
import {
  hasNative, nativeStartMediaSession, nativeUpdateMediaSession, nativeStopMediaSession,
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

function syncSession() {
  if (!bg) return
  if (hasNative('updateMediaSession')) {
    try { nativeUpdateMediaSession(bg.title, !bg.audio.paused, !!bg.prevId, !!bg.nextId) } catch { /* ignore */ }
  }
  try { bg.onState(!bg.audio.paused) } catch { /* ignore */ }
}

function handleAction(action: string) {
  const cur = bg
  if (!cur) return
  try {
    if (action === 'play') cur.audio.play().catch(() => {})
    else if (action === 'toggle') { if (cur.audio.paused) cur.audio.play().catch(() => {}); else cur.audio.pause() }
    else if (action === 'pause') cur.audio.pause()
    else if (action === 'next' && cur.nextId) {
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
    // A detached background video audio owns the session while it exists.
    if (bg) {
      handleAction(action)
      return
    }
    const musicHandler = w.__playoraMusicAction
    if (typeof musicHandler === 'function') {
      try { musicHandler(action) } catch { /* ignore */ }
      return
    }
    handleAction(action)
  }
}

/** The music engine registers its action handler here (used when no video player is active). */
export function setMusicActionHandler(fn: ((action: string) => void) | null) {
  const w = window as any
  if (fn) w.__playoraMusicAction = fn
  else if (w.__playoraMusicAction) delete w.__playoraMusicAction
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
    audio.addEventListener('play', syncSession)
    audio.addEventListener('pause', syncSession)
    audio.addEventListener('ended', () => { stopBackgroundAudio(true) })
    if (opts.playing) audio.play().catch(() => { /* ignore */ })
    if (hasNative('startMediaSession')) {
      try { nativeStartMediaSession(opts.title, opts.playing, !!opts.prevId, !!opts.nextId) } catch { /* ignore */ }
    }
    syncSession()
  } catch { /* ignore */ }
}
