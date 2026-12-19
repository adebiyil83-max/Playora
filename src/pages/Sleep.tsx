import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { Moon, Play, Square, Timer, Volume2 } from 'lucide-react'

type Noise = 'white' | 'pink' | 'brown' | 'ocean'

const LABEL: Record<Noise, string> = { white: 'White noise', pink: 'Pink noise', brown: 'Brown noise', ocean: 'Ocean waves' }

function buildNoiseBuffer(ctx: AudioContext, type: Noise): AudioBuffer {
  const len = ctx.sampleRate * 4
  const buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch)
    let b0 = 0, b1 = 0, b2 = 0, last = 0
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1
      if (type === 'white') data[i] = white * 0.35
      else if (type === 'pink') {
        b0 = 0.99765 * b0 + white * 0.099046
        b1 = 0.963 * b1 + white * 0.2965164
        b2 = 0.57 * b2 + white * 1.0526913
        data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.12
      } else {
        last = (last + 0.02 * white) / 1.02
        data[i] = last * 0.9
      }
    }
  }
  return buf
}

/** PLAYORA Sleep: sleep timer with fade-out, plus generated ambient sounds (no internet needed). */
export default function Sleep() {
  const settings = useStore(s => s.settings)
  const setSettings = useStore(s => s.setSettings)
  const [deadline, setDeadline] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now())
  const [minutes, setMinutes] = useState(30)
  const [playing, setPlaying] = useState<Noise | null>(null)
  const [vol, setVol] = useState(0.5)
  const ctxRef = useRef<AudioContext | null>(null)
  const nodesRef = useRef<{ src: AudioBufferSourceNode; gain: GainNode; lfo?: OscillatorNode; lfoGain?: GainNode } | null>(null)
  const wasTimer = useRef<boolean>(!!settings.sleepTimerMinutes)

  useEffect(() => {
    const iv = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(iv)
  }, [])

  // if the sleep timer ends (and was set), stop ambient sound too
  useEffect(() => {
    if (settings.sleepTimerMinutes) { wasTimer.current = true; if (!deadline) setDeadline(Date.now() + settings.sleepTimerMinutes * 60 * 1000) }
    else {
      setDeadline(null)
      if (wasTimer.current && playing) { stopNoise(); wasTimer.current = false }
    }
  }, [settings.sleepTimerMinutes])

  // ambient volume follow
  useEffect(() => {
    const n = nodesRef.current
    if (!n || !ctxRef.current) return
    n.gain.gain.setTargetAtTime(playing === 'ocean' ? vol * 0.9 : vol * 0.7, ctxRef.current.currentTime, 0.1)
  }, [vol, playing])

  useEffect(() => () => { stopNoise(); try { ctxRef.current?.close() } catch {} }, [])

  function stopNoise() {
    const n = nodesRef.current
    if (n) {
      try { n.src.stop() } catch {}
      try { n.lfo?.stop() } catch {}
      try { n.src.disconnect(); n.gain.disconnect(); n.lfoGain?.disconnect() } catch {}
    }
    nodesRef.current = null
    setPlaying(null)
  }

  const startNoise = (type: Noise) => {
    if (playing === type) { stopNoise(); return }
    stopNoise()
    try {
      const ctx = ctxRef.current || new AudioContext()
      ctxRef.current = ctx
      void ctx.resume()
      const src = ctx.createBufferSource()
      src.buffer = buildNoiseBuffer(ctx, type)
      src.loop = true
      const gain = ctx.createGain()
      gain.gain.value = type === 'ocean' ? vol * 0.9 : vol * 0.7
      src.connect(gain)
      gain.connect(ctx.destination)
      const node: { src: AudioBufferSourceNode; gain: GainNode; lfo?: OscillatorNode; lfoGain?: GainNode } = { src, gain }
      if (type === 'ocean') {
        const lfo = ctx.createOscillator()
        lfo.frequency.value = 0.12
        const lfoGain = ctx.createGain()
        lfoGain.gain.value = vol * 0.45
        lfo.connect(lfoGain)
        lfoGain.connect(gain.gain)
        lfo.start()
        node.lfo = lfo; node.lfoGain = lfoGain
      }
      src.start()
      nodesRef.current = node
      setPlaying(type)
    } catch {
      setPlaying(null)
    }
  }

  const startTimer = (mins: number) => {
    const m = Math.max(1, Math.round(mins))
    setSettings({ sleepTimerMinutes: m })
    setDeadline(Date.now() + m * 60 * 1000)
    wasTimer.current = true
  }

  const cancelTimer = () => {
    setSettings({ sleepTimerMinutes: null })
    setDeadline(null)
    wasTimer.current = false
  }

  const remainMs = deadline ? Math.max(0, deadline - now) : 0
  const remainMin = Math.floor(remainMs / 60000)
  const remainSec = Math.floor((remainMs % 60000) / 1000)

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 12 }}><Moon size={18} style={{ verticalAlign: 'middle' }} /> PLAYORA Sleep</h2>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Timer size={16} style={{ verticalAlign: 'middle' }} /> Sleep timer</h3>
        <div style={{ fontSize: 13, color: 'var(--fg-muted)', marginBottom: 10 }}>
          Stops the music at the end of the timer and fades the volume down first. The timer works on every page and keeps the current queue.
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          {[15, 30, 45, 60, 90, 120].map(m => (
            <button key={m} className={'chip' + (settings.sleepTimerMinutes === m ? ' active' : '')} onClick={() => startTimer(m)}>{m} min</button>
          ))}
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
          <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Custom minutes</label>
          <input className="input" style={{ width: 90 }} type="number" min={1} max={600} value={minutes} onChange={e => setMinutes(Math.max(1, +e.target.value || 1))} aria-label="Custom sleep minutes" />
          <button className="btn btn-primary" onClick={() => startTimer(minutes)}>Start timer</button>
          {settings.sleepTimerMinutes !== null && <button className="btn btn-ghost" onClick={cancelTimer}>Cancel timer</button>}
        </div>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Fade-out: {settings.sleepFadeSeconds}s</label>
          <input className="range" style={{ maxWidth: 220 }} type="range" min={0} max={30} step={1} value={settings.sleepFadeSeconds} onChange={e => setSettings({ sleepFadeSeconds: +e.target.value })} aria-label="Fade-out seconds" />
        </div>
        {settings.sleepTimerMinutes !== null ? (
          <div className="card" style={{ marginTop: 12, padding: 10, fontSize: 13, color: 'var(--accent)' }}>
            Timer is on: {remainMs > 0 ? `${remainMin} min ${String(remainSec).padStart(2, '0')} s left` : 'finishing…'}{settings.sleepFadeSeconds > 0 ? ` · fades out over the last ${settings.sleepFadeSeconds} s` : ''}.
          </div>
        ) : (
          <div style={{ marginTop: 10, fontSize: 12, color: 'var(--fg-muted)' }}>No sleep timer is set.</div>
        )}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Ambient sounds</h3>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 10 }}>
          Generated on this device with the Web Audio API. No files, no internet, and no data use. Bluetooth speakers work as usual. These sounds play beside your music; the sleep timer stops them too.
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          {(Object.keys(LABEL) as Noise[]).map(n => (
            <button key={n} className={'chip' + (playing === n ? ' active' : '')} onClick={() => startNoise(n)}>
              {playing === n ? <Square size={12} style={{ verticalAlign: 'middle' }} /> : <Play size={12} style={{ verticalAlign: 'middle' }} />} {LABEL[n]}
            </button>
          ))}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <Volume2 size={16} />
          <input className="range" style={{ maxWidth: 240 }} type="range" min={0} max={1} step={0.01} value={vol} onChange={e => setVol(+e.target.value)} aria-label="Ambient volume" />
          <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{Math.round(vol * 100)}%</span>
        </div>
        {playing && <div style={{ marginTop: 8, fontSize: 12, color: 'var(--accent)' }}>Playing {LABEL[playing]}. Tap again or press Stop to end it.</div>}
        {playing && <button className="btn btn-ghost" style={{ marginTop: 8 }} onClick={stopNoise}><Square size={14} /> Stop ambient sound</button>}
      </div>

      <div className="card" style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
        Tip: start a playlist first, then set the timer here or in the full player. In the browser, the music keeps playing while the tab is open. Background playback with the screen off needs the native build.
      </div>
    </div>
  )
}
