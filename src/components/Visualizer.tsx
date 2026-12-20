import { useEffect, useRef } from 'react'
import { audioBus } from '../utils/audioBus'

type Style = 'bars' | 'wave' | 'ring' | 'off'

/** Live audio visualiser driven by the shared AnalyserNode of the audio engine. */
export default function Visualizer({ style, height = 84, playing }: { style: Style; height?: number; playing?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rafRef = useRef<number>(0)

  useEffect(() => {
    if (style === 'off') return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let stopped = false
    const freq = new Uint8Array(128)
    const time = new Uint8Array(256)

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const w = canvas.clientWidth || 300
      const h = canvas.clientHeight || height
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    window.addEventListener('resize', resize)

    const accent = () => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#22c55e'
    const accent2 = () => getComputedStyle(document.documentElement).getPropertyValue('--accent-2').trim() || '#10b981'

    const draw = () => {
      if (stopped) return
      rafRef.current = requestAnimationFrame(draw)
      const w = canvas.clientWidth || 300
      const h = canvas.clientHeight || height
      ctx.clearRect(0, 0, w, h)
      const analyser = audioBus.analyser
      const c1 = accent()
      const c2 = accent2()

      if (!analyser) {
        ctx.fillStyle = c1
        ctx.globalAlpha = 0.5
        ctx.font = '12px sans-serif'
        ctx.textAlign = 'center'
        ctx.fillText(playing ? 'Visualiser is starting…' : 'Press play to start the visualiser', w / 2, h / 2 + 4)
        ctx.globalAlpha = 1
        return
      }
      analyser.getByteFrequencyData(freq)
      analyser.getByteTimeDomainData(time)

      if (style === 'bars') {
        const count = 32
        const gap = 3
        const bw = Math.max(2, (w - gap * (count - 1)) / count)
        const grad = ctx.createLinearGradient(0, h, 0, 0)
        grad.addColorStop(0, c1)
        grad.addColorStop(1, c2)
        ctx.fillStyle = grad
        for (let i = 0; i < count; i++) {
          const idx = Math.floor((i / count) * (freq.length * 0.75))
          const v = freq[idx] / 255
          const bh = Math.max(2, v * v * h)
          const x = i * (bw + gap)
          roundRect(ctx, x, h - bh, bw, bh, Math.min(3, bw / 2))
          ctx.fill()
        }
      } else if (style === 'wave') {
        ctx.lineWidth = 2
        const grad = ctx.createLinearGradient(0, 0, w, 0)
        grad.addColorStop(0, c1)
        grad.addColorStop(1, c2)
        ctx.strokeStyle = grad
        ctx.beginPath()
        for (let i = 0; i < time.length; i++) {
          const x = (i / (time.length - 1)) * w
          const y = (time[i] / 128) * (h / 2)
          if (i === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
      } else {
        // ring
        const cx = w / 2
        const cy = h / 2
        const base = Math.min(w, h) * 0.22
        const count = 48
        ctx.lineWidth = 3
        ctx.lineCap = 'round'
        for (let i = 0; i < count; i++) {
          const idx = Math.floor((i / count) * (freq.length * 0.7))
          const v = freq[idx] / 255
          const a = (i / count) * Math.PI * 2
          const r1 = base
          const r2 = base + Math.max(2, v * (Math.min(w, h) * 0.24))
          ctx.strokeStyle = i % 2 ? c1 : c2
          ctx.globalAlpha = 0.45 + v * 0.55
          ctx.beginPath()
          ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1)
          ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2)
          ctx.stroke()
        }
        ctx.globalAlpha = 1
      }
    }
    draw()
    return () => {
      stopped = true
      cancelAnimationFrame(rafRef.current)
      window.removeEventListener('resize', resize)
    }
  }, [style, height, playing])

  if (style === 'off') return null
  return (
    <canvas
      ref={canvasRef}
      aria-label="Audio visualiser"
      style={{ width: '100%', height, display: 'block', borderRadius: 'var(--radius-sm)', background: 'rgba(0,0,0,.25)' }}
    />
  )
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}
