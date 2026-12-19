import { useEffect, useRef, useState } from 'react'
import { Volume2, Play, Square, Headphones, Activity, CheckCircle2, Circle } from 'lucide-react'

const FREQS = [100, 250, 500, 1000, 2000, 4000, 8000, 12000]

/** PLAYORA SoundCheck: real test tones, stereo check, sweep, hearing check and a tap test. */
export default function SoundCheck() {
  const ctxRef = useRef<AudioContext | null>(null)
  const stopRef = useRef<(() => void) | null>(null)
  const [active, setActive] = useState('')
  const [info, setInfo] = useState({ rate: 0, channels: 0, state: '' })
  const [heard, setHeard] = useState<Set<number>>(new Set())
  const [tapRunning, setTapRunning] = useState(false)
  const [taps, setTaps] = useState<number[]>([])
  const tapState = useRef<{ timer: number | null; ctx: AudioContext | null; next: number; interval: number }>({ timer: null, ctx: null, next: 0, interval: 750 })

  const ensureCtx = (): AudioContext => {
    if (!ctxRef.current) ctxRef.current = new AudioContext()
    const ctx = ctxRef.current
    void ctx.resume()
    setInfo({ rate: ctx.sampleRate, channels: Math.min(2, ctx.destination.maxChannelCount || 2), state: ctx.state })
    return ctx
  }

  const stopAll = () => {
    try { stopRef.current?.() } catch {}
    stopRef.current = null
    setActive('')
  }

  useEffect(() => () => {
    stopAll()
    if (tapState.current.timer) window.clearInterval(tapState.current.timer)
    try { ctxRef.current?.close() } catch {}
  }, [])

  const playTone = (label: string, opts: { freq: number; pan?: number; duration?: number; sweepTo?: number }) => {
    if (active === label) { stopAll(); return }
    stopAll()
    try {
      const ctx = ensureCtx()
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = opts.freq
      const t0 = ctx.currentTime
      const dur = opts.duration ?? 2
      gain.gain.setValueAtTime(0.0001, t0)
      gain.gain.exponentialRampToValueAtTime(0.22, t0 + 0.04)
      gain.gain.setValueAtTime(0.22, t0 + Math.max(0.05, dur - 0.08))
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
      if (opts.sweepTo) {
        osc.frequency.setValueAtTime(opts.freq, t0)
        osc.frequency.exponentialRampToValueAtTime(opts.sweepTo, t0 + dur)
      }
      const panner = ctx.createStereoPanner()
      panner.pan.value = opts.pan ?? 0
      osc.connect(gain); gain.connect(panner); panner.connect(ctx.destination)
      osc.start(t0); osc.stop(t0 + dur + 0.05)
      const done = window.setTimeout(() => { if (stopRef.current === stop) { stopRef.current = null; setActive('') } }, (dur + 0.1) * 1000)
      const stop = () => { window.clearTimeout(done); try { osc.stop() } catch {} ; try { gain.disconnect() } catch {} }
      stopRef.current = stop
      setActive(label)
    } catch { setActive('') }
  }

  const playNoise = (label: string) => {
    if (active === label) { stopAll(); return }
    stopAll()
    try {
      const ctx = ensureCtx()
      const len = ctx.sampleRate * 2
      const buf = ctx.createBuffer(2, len, ctx.sampleRate)
      for (let c = 0; c < 2; c++) {
        const d = buf.getChannelData(c)
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.18
      }
      const src = ctx.createBufferSource(); src.buffer = buf
      const gain = ctx.createGain()
      gain.gain.setValueAtTime(0.5, ctx.currentTime)
      const t0 = ctx.currentTime
      gain.gain.setValueAtTime(0.5, t0 + 1.7)
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 2)
      src.connect(gain); gain.connect(ctx.destination)
      src.start(t0); src.stop(t0 + 2.05)
      const done = window.setTimeout(() => { if (stopRef.current === stop) { stopRef.current = null; setActive('') } }, 2100)
      const stop = () => { window.clearTimeout(done); try { src.stop() } catch {} }
      stopRef.current = stop
      setActive(label)
    } catch { setActive('') }
  }

  const toggleHeard = (f: number) => setHeard(prev => {
    const next = new Set(prev)
    if (next.has(f)) next.delete(f); else next.add(f)
    return next
  })

  const startTapTest = () => {
    if (tapRunning) { stopTapTest(); return }
    try {
      const ctx = ensureCtx()
      const interval = 750
      let nextBeat = performance.now() + interval
      tapState.current = { timer: null, ctx, next: nextBeat, interval }
      setTaps([])
      setTapRunning(true)
      const tick = () => {
        const osc = ctx.createOscillator(); const g = ctx.createGain()
        osc.frequency.value = 1000
        g.gain.setValueAtTime(0.2, ctx.currentTime)
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.05)
        osc.connect(g); g.connect(ctx.destination)
        osc.start(); osc.stop(ctx.currentTime + 0.06)
      }
      tick()
      const iv = window.setInterval(() => { tick(); tapState.current.next += interval }, interval)
      tapState.current.timer = iv
      ;(tapState.current as any).start = performance.now()
    } catch { setTapRunning(false) }
  }

  const stopTapTest = () => {
    const t = tapState.current
    if (t.timer) { window.clearInterval(t.timer); t.timer = null }
    setTapRunning(false)
  }

  const onTap = () => {
    const t = tapState.current
    if (!tapRunning || !t.interval) return
    const now = performance.now()
    // offset to the nearest beat (modulo the beat interval)
    const diff = now - t.next
    const beat = t.interval
    let off = diff % beat
    if (off > beat / 2) off -= beat
    if (off < -beat / 2) off += beat
    setTaps(prev => [...prev.slice(-19), Math.round(off)])
  }

  const avgOff = taps.length ? Math.round(taps.reduce((a, b) => a + b, 0) / taps.length) : 0
  const avgAbs = taps.length ? Math.round(taps.reduce((a, b) => a + Math.abs(b), 0) / taps.length) : 0
  const heardList = FREQS.filter(f => heard.has(f))

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 12 }}><Headphones size={18} style={{ verticalAlign: 'middle' }} /> PLAYORA SoundCheck</h2>

      <div className="card" style={{ marginBottom: 16, fontSize: 12, color: 'var(--fg-muted)' }}>
        Output: sample rate <b>{info.rate ? info.rate + ' Hz' : 'not started yet'}</b> · channels <b>{info.channels || '—'}</b> · audio state <b>{info.state || 'idle'}</b>. Start a test tone first. Use a comfortable volume. These tests help you check your setup; they are not a medical hearing test.
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Volume2 size={16} style={{ verticalAlign: 'middle' }} /> Speaker and channel tests</h3>
        <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))' }}>
          <TestBtn label="Left channel (440 Hz)" active={active === 'Left channel (440 Hz)'} onClick={() => playTone('Left channel (440 Hz)', { freq: 440, pan: -1, duration: 2 })} />
          <TestBtn label="Right channel (440 Hz)" active={active === 'Right channel (440 Hz)'} onClick={() => playTone('Right channel (440 Hz)', { freq: 440, pan: 1, duration: 2 })} />
          <TestBtn label="Both channels (stereo check)" active={active === 'Both channels (stereo check)'} onClick={() => playTone('Both channels (stereo check)', { freq: 440, pan: 0, duration: 2 })} />
          <TestBtn label="Low bass (40 Hz)" active={active === 'Low bass (40 Hz)'} onClick={() => playTone('Low bass (40 Hz)', { freq: 40, duration: 2 })} />
          <TestBtn label="Treble (12 kHz)" active={active === 'Treble (12 kHz)'} onClick={() => playTone('Treble (12 kHz)', { freq: 12000, duration: 2 })} />
          <TestBtn label="Frequency sweep 80 Hz → 16 kHz" active={active === 'Frequency sweep 80 Hz → 16 kHz'} onClick={() => playTone('Frequency sweep 80 Hz → 16 kHz', { freq: 80, sweepTo: 16000, duration: 8 })} />
          <TestBtn label="White noise (2 s)" active={active === 'White noise (2 s)'} onClick={() => playNoise('White noise (2 s)')} />
        </div>
        {active && <div style={{ marginTop: 8, fontSize: 12, color: 'var(--accent)' }}>Playing: {active}. Tap it again to stop.</div>}
        <div style={{ marginTop: 8, fontSize: 11, color: 'var(--fg-muted)' }}>A sweep goes from low to high. If you hear a gap or a rattle, check the speaker or the balance/EQ settings.</div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Activity size={16} style={{ verticalAlign: 'middle' }} /> Quick hearing check</h3>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 10 }}>For each tone, press Play, then tick the box if you can hear it. Use headphones in a quiet room.</div>
        <div style={{ display: 'grid', gap: 6 }}>
          {FREQS.map(f => {
            const label = `Tone ${f} Hz`
            const isHeard = heard.has(f)
            return (
              <div key={f} className="row" style={{ gap: 8, padding: '4px 0' }}>
                <button className={'btn ' + (active === label ? 'btn-primary' : 'btn-ghost')} style={{ minWidth: 130 }} onClick={() => playTone(label, { freq: f, duration: 2 })}>
                  {active === label ? <Square size={13} /> : <Play size={13} />} {f} Hz
                </button>
                <button className="btn btn-ghost" onClick={() => toggleHeard(f)} aria-pressed={isHeard} style={{ color: isHeard ? 'var(--success)' : 'var(--fg-muted)' }}>
                  {isHeard ? <CheckCircle2 size={15} /> : <Circle size={15} />} {isHeard ? 'I hear it' : 'Not heard'}
                </button>
              </div>
            )
          })}
        </div>
        {heardList.length > 0 && (
          <div className="card" style={{ marginTop: 10, padding: 10, fontSize: 12 }}>
            You heard {heardList.length} of {FREQS.length} tones: {heardList.join(' Hz, ')} Hz.
            {heardList.length === FREQS.length ? ' All tones were heard.' : ` Highest tone heard: ${Math.max(...heardList)} Hz.`}
            <div style={{ color: 'var(--fg-muted)', marginTop: 4 }}>A missing high tone can also come from the speaker, headphones, volume, or the EQ preset. This is not a hearing diagnosis.</div>
          </div>
        )}
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 8 }}>Tap test (beat timing)</h3>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 10 }}>Press Start. You will hear a click every 0.75 s (80 beats per minute). Tap the big button on each click. PLAYORA measures how early or late your taps are against the click. This checks touch and audio timing; it does not measure audio hardware latency exactly.</div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          <button className={'btn ' + (tapRunning ? 'btn-ghost' : 'btn-primary')} onClick={startTapTest}>{tapRunning ? <Square size={15} /> : <Play size={15} />} {tapRunning ? 'Stop test' : 'Start test'}</button>
          {taps.length > 0 && <span style={{ fontSize: 13 }}>Last tap: {taps[taps.length - 1] > 0 ? '+' : ''}{taps[taps.length - 1]} ms</span>}
        </div>
        {tapRunning && (
          <button onClick={onTap} className="btn btn-primary" style={{ width: '100%', height: 90, justifyContent: 'center', fontSize: 18 }}>
            Tap here on the beat ({taps.length} taps)
          </button>
        )}
        {taps.length > 0 && (
          <div style={{ marginTop: 10, fontSize: 13 }}>
            Average offset: <b>{avgOff > 0 ? '+' : ''}{avgOff} ms</b> · Average distance from the beat: <b>{avgAbs} ms</b> · Taps: {taps.length}
            <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 4 }}>Negative values mean your tap came before the click; positive values mean it came after.</div>
          </div>
        )}
      </div>
    </div>
  )
}

function TestBtn({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button className={'btn ' + (active ? 'btn-primary' : 'btn-ghost')} style={{ justifyContent: 'flex-start' }} onClick={onClick}>
      {active ? <Square size={14} /> : <Play size={14} />} {label}
    </button>
  )
}
