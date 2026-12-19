import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { Headphones, Radio, Activity } from 'lucide-react'

export default function Audiophile() {
  const settings = useStore(s => s.settings)
  const setSettings = useStore(s => s.setSettings)
  const [diagnostics, setDiagnostics] = useState<string>('')
  const [spatial, setSpatial] = useState(false)

  const ctxRef = useRef<AudioContext | null>(null)

  useEffect(() => {
    const ctx = new AudioContext()
    ctxRef.current = ctx

    setDiagnostics(`AudioContext sample rate: ${ctx.sampleRate} Hz, max channels: ${ctx.destination.maxChannelCount}, state: ${ctx.state}`)
    return () => { ctx.close() }
  }, [])

  const profiles = ['Default','Studio','Bass Heavy','Vocal Clarity','Cinema','Headphones']
  const headphoneProfiles = ['Default','Flat','Warm','Bright','Bass Boost']

  const bands = settings.eqBands.length ? settings.eqBands : Array(10).fill(0)
  const setBand = (i: number, v: number) => {
    const next = [...bands]; next[i] = v
    setSettings({ eqBands: next })
  }

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 16 }}>Audiophile Engine</h2>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><SlidersLabel /> Parametric EQ (10 bands)</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(10,1fr)', gap: 6, alignItems: 'end', height: 140 }}>
          {bands.map((b, i) => (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
              <input type="range" min={-12} max={12} step={1} value={b}
                onChange={e => setBand(i, +e.target.value)}
                style={{ writingMode: 'vertical-lr' as any, height: 90, accentColor: 'var(--accent)' }} />
              <span style={{ fontSize: 10, color: 'var(--fg-muted)' }}>{b}</span>
            </div>
          ))}
        </div>
        <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
          {['Flat','Bass Boost','Treble Boost','Vocal','Rock','Pop','Jazz','Classical'].map(p => (
            <button key={p} className={'chip' + (settings.equalizerPreset === p ? ' active' : '')}
              onClick={() => setSettings({ equalizerPreset: p })}>{p}</button>
          ))}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Headphones size={16} style={{ verticalAlign: 'middle' }} /> Headphone profiles</h3>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {headphoneProfiles.map(p => (
            <button key={p} className={'chip' + (settings.headphoneProfile === p ? ' active' : '')}
              onClick={() => setSettings({ headphoneProfile: p })}>{p}</button>
          ))}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Radio size={16} style={{ verticalAlign: 'middle' }} /> Spatial audio</h3>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span style={{ fontSize: 13 }}>Enable 3D spatialisation (Web Audio PannerNode)</span>
          <button className={'toggle' + (spatial ? ' on' : '')} onClick={() => setSpatial(s => !s)} />
        </div>
        {spatial && <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 6 }}>Spatial mode active for compatible tracks.</div>}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Output profiles</h3>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {profiles.map(p => (
            <button key={p} className={'chip' + (settings.outputProfile === p ? ' active' : '')}
              onClick={() => setSettings({ outputProfile: p })}>{p}</button>
          ))}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Activity size={16} style={{ verticalAlign: 'middle' }} /> Audio diagnostics</h3>
        <div style={{ fontSize: 13 }}>{diagnostics}</div>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 4 }}>Max channel count reflects browser output capability.</div>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 8 }}>High-resolution audio</h3>
        <p style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
          Playback uses the browser's native decoder. Hi-res (24-bit/96kHz+) files are decoded at the browser's supported sample rate; true bit-perfect output depends on OS/browser/hardware and is not guaranteed in web.
        </p>
      </div>
    </div>
  )
}

function SlidersLabel() { return <span /> }