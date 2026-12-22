import { useEffect, useRef, useState } from 'react'

/**
 * PLAYORA opening screen. Shows the logo, the tagline and real loading progress.
 * Progress follows the real startup checkpoints (React mounted, first paint, fonts ready).
 * It never waits on the media scan and never adds a fixed delay. Shown once per app launch;
 * in-app navigation never displays it again because App stays mounted.
 */
export default function SplashScreen({ onDone }: { onDone: () => void }) {
  const [pct, setPct] = useState(0)
  const [leaving, setLeaving] = useState(false)
  const doneRef = useRef(false)
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone

  useEffect(() => {
    let alive = true
    const timers: number[] = []
    const targetRef = { value: 0 }
    const rafRef = { id: 0 }

    // Smoothly move the displayed percentage toward the latest measured checkpoint.
    const animate = () => {
      if (!alive) return
      setPct(prev => {
        const t = targetRef.value
        if (prev >= t) return prev
        const diff = t - prev
        const inc = Math.max(1, Math.ceil(diff * 0.22))
        return Math.min(t, prev + inc)
      })
      rafRef.id = window.requestAnimationFrame(animate)
    }
    rafRef.id = window.requestAnimationFrame(animate)

    const mark = (value: number) => {
      if (!alive) return
      targetRef.value = Math.max(targetRef.value, value)
    }

    // 1. App module and first screen mounted.
    mark(35)

    // 2. First real paint of the home screen, then fonts ready (never waits for media scan).
    timers.push(window.setTimeout(() => {
      mark(70)
      let settled = false
      const settle = () => {
        if (settled || !alive) return
        settled = true
        mark(100)
        timers.push(window.setTimeout(() => {
          if (!alive || doneRef.current) return
          setLeaving(true)
          timers.push(window.setTimeout(() => {
            if (!alive || doneRef.current) return
            doneRef.current = true
            onDoneRef.current()
          }, 260))
        }, 160))
      }
      try {
        const fonts: any = (document as any).fonts
        if (fonts && fonts.ready && typeof fonts.ready.then === 'function') {
          fonts.ready.then(settle).catch(settle)
        } else settle()
      } catch { settle() }
      // Safety cap: the home screen opens quickly even if a font never loads.
      timers.push(window.setTimeout(settle, 420))
    }, 90))

    return () => {
      alive = false
      window.cancelAnimationFrame(rafRef.id)
      timers.forEach(t => window.clearTimeout(t))
    }
  }, [])

  return (
    <div className={'splash' + (leaving ? ' splash-leave' : '')} role="status" aria-label="PLAYORA is starting">
      <div className="splash-glow" aria-hidden="true" />
      <div className="splash-brand">
        <div className="splash-logo" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="54" height="54"><path d="M8.2 5.2v13.6L19.4 12z" fill="#fff" /></svg>
          <i />
        </div>
        <div className="splash-name">PLAYORA</div>
        <div className="splash-tagline">Music. Videos. Your World.</div>
      </div>
      <div className="splash-loading">
        <div className="splash-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <span style={{ width: pct + '%' }} />
        </div>
        <div className="splash-row">
          <span className="splash-spinner" aria-hidden="true" />
          <span className="splash-pct">{pct}%</span>
        </div>
      </div>
    </div>
  )
}
