import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store'
import { Pause, Play, PictureInPicture2, Maximize2, X } from 'lucide-react'

interface Rect { x: number; y: number; w: number; h: number }
const STORE_KEY = 'playora-floating-video-rect'

function loadRect(): Rect {
  try {
    const r = JSON.parse(localStorage.getItem(STORE_KEY) || 'null')
    if (r && typeof r.x === 'number' && typeof r.w === 'number') return r
  } catch {}
  const w = Math.min(360, Math.max(220, window.innerWidth - 32))
  return { x: Math.max(8, window.innerWidth - w - 12), y: Math.max(64, window.innerHeight - w * 9 / 16 - 150), w, h: Math.round(w * 9 / 16) }
}

/** Resizable floating video player. It stays on screen while you use other PLAYORA pages. */
export default function FloatingVideo() {
  const id = useStore(s => s.floatingVideoId)
  const video = useStore(s => (id ? s.videos.find(v => v.id === id) : null))
  const [rect, setRect] = useState<Rect>(() => (typeof window !== 'undefined' ? loadRect() : { x: 0, y: 0, w: 320, h: 180 }))
  const [playing, setPlaying] = useState(false)
  const vref = useRef<HTMLVideoElement>(null)
  const drag = useRef<{ mode: 'move' | 'size'; sx: number; sy: number; start: Rect } | null>(null)
  const navigate = useNavigate()

  // pointer drag and resize
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current
      if (!d) return
      const dx = e.clientX - d.sx, dy = e.clientY - d.sy
      if (d.mode === 'move') {
        const x = Math.max(0, Math.min(window.innerWidth - 80, d.start.x + dx))
        const y = Math.max(0, Math.min(window.innerHeight - 60, d.start.y + dy))
        setRect({ ...d.start, x, y })
      } else {
        const w = Math.max(220, Math.min(window.innerWidth - 16, d.start.w + dx))
        const h = Math.max(140, Math.min(window.innerHeight - 16, Math.round(w * 9 / 16)))
        setRect({ x: d.start.x, y: d.start.y, w, h })
      }
    }
    const up = () => {
      if (!drag.current) return
      drag.current = null
      setRect(r => { try { localStorage.setItem(STORE_KEY, JSON.stringify(r)) } catch {}; return r })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
  }, [])

  // load position when the video appears
  useEffect(() => {
    const v = vref.current
    if (!v || !id || !video) return
    v.src = video.url
    const cur = useStore.getState().videos.find(x => x.id === id)
    const startAt = cur?.position || 0
    const onMeta = () => {
      if (startAt > 3 && (!v.duration || startAt < v.duration - 2)) { try { v.currentTime = startAt } catch {} }
      v.play().then(() => setPlaying(true)).catch(() => setPlaying(false))
    }
    v.addEventListener('loadedmetadata', onMeta)
    v.load()
    return () => {
      v.removeEventListener('loadedmetadata', onMeta)
      try {
        const t = v.currentTime
        if (id && t > 0) useStore.getState().updateVideo(id, { position: t, lastWatchedAt: Date.now() })
        v.pause(); v.removeAttribute('src'); v.load()
      } catch {}
    }
  }, [id])

  // Save the position now and then, only while this video is really playing.
  // Saving a paused video every few seconds copied the library and reloaded the lists for nothing.
  useEffect(() => {
    if (!id || !playing) return
    const t = window.setInterval(() => {
      const v = vref.current
      if (v && !v.paused && v.currentTime > 0) useStore.getState().updateVideo(id, { position: v.currentTime, lastWatchedAt: Date.now() })
    }, 5000)
    return () => window.clearInterval(t)
  }, [id, playing])

  if (!id || !video) return null

  const toggle = () => {
    const v = vref.current
    if (!v) return
    if (v.paused) v.play().then(() => setPlaying(true)).catch(() => {}); else { v.pause(); setPlaying(false) }
  }
  const pip = async () => {
    const v = vref.current as any
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture()
      else await v.requestPictureInPicture()
    } catch {}
  }
  const openPage = () => {
    const v = vref.current
    if (v && v.currentTime > 0) useStore.getState().updateVideo(id, { position: v.currentTime, lastWatchedAt: Date.now() })
    useStore.getState().setFloatingVideo(null)
    navigate('/video/' + id)
  }
  const close = () => {
    const v = vref.current
    if (v && v.currentTime > 0) useStore.getState().updateVideo(id, { position: v.currentTime, lastWatchedAt: Date.now() })
    setPlaying(false)
    useStore.getState().setFloatingVideo(null)
  }

  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation()

  return (
    <div
      style={{ position: 'fixed', left: rect.x, top: rect.y, width: rect.w, height: rect.h, zIndex: 75, background: '#000', borderRadius: 12, overflow: 'hidden', boxShadow: '0 10px 34px rgba(0,0,0,.55)', border: '1px solid var(--border)' }}
      aria-label="Floating video player"
    >
      <video ref={vref} playsInline style={{ width: '100%', height: '100%', objectFit: 'contain', background: '#000' }} onClick={toggle} />
      <div
        onPointerDown={(e) => { drag.current = { mode: 'move', sx: e.clientX, sy: e.clientY, start: rect } }}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 34, background: 'linear-gradient(rgba(0,0,0,.75), transparent)', color: '#fff', display: 'flex', alignItems: 'center', gap: 4, padding: '0 6px', cursor: 'grab', touchAction: 'none', fontSize: 11 }}
      >
        <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 600 }}>{video.name}</span>
        <button onClick={(e) => { stop(e); pip() }} style={{ color: '#fff', padding: 4 }} aria-label="Picture in picture" title="Picture in picture"><PictureInPicture2 size={15} /></button>
        <button onClick={(e) => { stop(e); openPage() }} style={{ color: '#fff', padding: 4 }} aria-label="Open full player" title="Open full player"><Maximize2 size={15} /></button>
        <button onClick={(e) => { stop(e); close() }} style={{ color: '#fff', padding: 4 }} aria-label="Close floating player" title="Close"><X size={15} /></button>
      </div>
      <button onClick={toggle} aria-label={playing ? 'Pause' : 'Play'} style={{ position: 'absolute', bottom: 8, left: 8, width: 34, height: 34, borderRadius: '50%', background: 'rgba(0,0,0,.6)', color: '#fff', display: 'grid', placeItems: 'center' }}>
        {playing ? <Pause size={16} /> : <Play size={16} />}
      </button>
      <div
        onPointerDown={(e) => { stop(e); drag.current = { mode: 'size', sx: e.clientX, sy: e.clientY, start: rect } }}
        style={{ position: 'absolute', right: 0, bottom: 0, width: 20, height: 20, cursor: 'nwse-resize', touchAction: 'none', background: 'linear-gradient(135deg, transparent 50%, rgba(255,255,255,.55) 50%)' }}
        aria-label="Resize floating player"
        title="Drag to resize"
      />
    </div>
  )
}
