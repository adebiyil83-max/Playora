import { useRef, useState } from 'react'
import { useStore } from '../store'
import { Camera, Scissors, Palette, Film } from 'lucide-react'

export default function VideoStudio() {
  const fileRef = useRef<HTMLInputElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [meta, setMeta] = useState<any>(null)
  const [brightness, setBrightness] = useState(1)
  const [contrast, setContrast] = useState(1)
  const [saturation, setSaturation] = useState(1)
  const [hue, setHue] = useState(0)
  const [cinema, setCinema] = useState(false)
  const settings = useStore(s => s.settings)
  const setSettings = useStore(s => s.setSettings)
  const subPos = settings.subtitlePrefs.position
  const [screenshots, setScreenshots] = useState<string[]>([])
  const [trimStart, setTrimStart] = useState(0)
  const [trimEnd, setTrimEnd] = useState(0)
  const [status, setStatus] = useState('')

  const handleFile = (f: File) => {
    const u = URL.createObjectURL(f)
    setUrl(u)
    const v = document.createElement('video')
    v.src = u
    v.addEventListener('loadedmetadata', () => {
      setMeta({ name: f.name, duration: v.duration, width: v.videoWidth, height: v.videoHeight, size: f.size })
      setTrimEnd(v.duration)
    })
  }

  const screenshot = () => {
    const v = videoRef.current
    if (!v) return
    const c = document.createElement('canvas')
    c.width = v.videoWidth; c.height = v.videoHeight
    const ctx = c.getContext('2d')!
    ctx.filter = `brightness(${brightness}) contrast(${contrast}) saturate(${saturation}) hue-rotate(${hue}deg)`
    ctx.drawImage(v, 0, 0)
    const data = c.toDataURL('image/jpeg', 0.9)
    setScreenshots(s => [data, ...s].slice(0, 12))
  }

  const downloadShot = (data: string, i: number) => {
    const a = document.createElement('a'); a.href = data; a.download = `screenshot-${i}.jpg`; a.click()
  }

  const trimExport = async () => {
    const v = videoRef.current
    if (!v || !url) return
    setStatus('Trimming via MediaRecorder…')
    const stream = (v as any).captureStream ? (v as any).captureStream() : null
    if (!stream) { setStatus('captureStream not supported'); return }
    const mr = new MediaRecorder(stream, { mimeType: 'video/webm' })
    const chunks: Blob[] = []
    mr.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
    v.currentTime = trimStart
    await v.play()
    mr.start()
    const stopAt = trimEnd
    const check = setInterval(() => {
      if (v.currentTime >= stopAt) {
        mr.stop(); v.pause(); clearInterval(check)
        mr.onstop = () => {
          const blob = new Blob(chunks, { type: 'video/webm' })
          const u = URL.createObjectURL(blob)
          const a = document.createElement('a'); a.href = u; a.download = 'trimmed.webm'; a.click()
          setStatus('Trimmed export done')
        }
      }
    }, 100)
  }

  const filterStyle = `brightness(${brightness}) contrast(${contrast}) saturate(${saturation}) hue-rotate(${hue}deg)`

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 16 }}>Video Studio</h2>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-primary" onClick={() => fileRef.current?.click()}><UploadIcon /> Load video</button>
          <input ref={fileRef} type="file" accept="video/*" style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }} onChange={e => e.target.files?.[0] && handleFile(e.target.files[0])} />
        </div>
        {url && (
          <div className={cinema ? '' : 'video-player-wrap'} style={cinema ? { background: '#000', padding: 20 } : {}}>
            <video ref={videoRef} src={url} controls style={{ width: '100%', filter: filterStyle, maxHeight: cinema ? '80vh' : '50vh' }} />
          </div>
        )}
      </div>

      {meta && (
        <div className="card" style={{ marginBottom: 16 }}>
          <h3 style={{ marginBottom: 8 }}>Video info</h3>
          <div style={{ fontSize: 13 }}>Name: {meta.name}</div>
          <div style={{ fontSize: 13 }}>Duration: {meta.duration.toFixed(2)}s</div>
          <div style={{ fontSize: 13 }}>Resolution: {meta.width}×{meta.height}</div>
          <div style={{ fontSize: 13 }}>Size: {(meta.size/1024/1024).toFixed(2)} MB</div>
          <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 4 }}>Estimated bitrate: {meta.duration ? ((meta.size*8/meta.duration)/1000).toFixed(0) : 0} kbps. Codec info depends on browser decoder.</div>
        </div>
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Palette size={16} style={{ verticalAlign: 'middle' }} /> Colour controls</h3>
        {[
          ['Brightness', brightness, setBrightness, 0.3, 2],
          ['Contrast', contrast, setContrast, 0.5, 2],
          ['Saturation', saturation, setSaturation, 0, 2],
          ['Hue', hue, setHue, -180, 180],
        ].map(([label, val, set, min, max]: any) => (
          <div key={label} className="row" style={{ marginBottom: 8 }}>
            <label style={{ width: 90, fontSize: 13 }}>{label}</label>
            <input className="range" type="range" min={min} max={max} step={label==='Hue'?1:0.05} value={val} onChange={e => set(+e.target.value)} style={{ flex: 1 }} />
            <span style={{ width: 50, fontSize: 12 }}>{Number(val).toFixed(2)}</span>
          </div>
        ))}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Cinema mode & subtitle position</h3>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
          <button className={'chip' + (cinema ? ' active' : '')} onClick={() => setCinema(c => !c)}><Film size={14} /> Cinema mode</button>
          {(['bottom','top','center'] as const).map(p => (
            <button key={p} className={'chip' + (subPos === p ? ' active' : '')} onClick={() => setSettings({ subtitlePrefs: { ...settings.subtitlePrefs, position: p, y: null } })}>Subtitle: {p}</button>
          ))}
        </div>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>This subtitle position is saved in Settings and used by the video player. Inside the player you can also drag the subtitle to any height.</div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Camera size={16} style={{ verticalAlign: 'middle' }} /> Screenshot extraction</h3>
        <button className="btn btn-primary" onClick={screenshot} disabled={!url}>Capture frame</button>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(120px,1fr))', gap: 8, marginTop: 10 }}>
          {screenshots.map((s, i) => (
            <div key={i} style={{ cursor: 'pointer' }} onClick={() => downloadShot(s, i)}>
              <img src={s} alt="" style={{ width: '100%', borderRadius: 8 }} />
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 8 }}><Scissors size={16} style={{ verticalAlign: 'middle' }} /> Trim (MediaRecorder)</h3>
        <div className="row" style={{ gap: 8, marginBottom: 8 }}>
          <label style={{ fontSize: 13 }}>Start</label>
          <input className="input" type="number" step="0.1" value={trimStart} onChange={e => setTrimStart(+e.target.value)} style={{ width: 100 }} />
          <label style={{ fontSize: 13 }}>End</label>
          <input className="input" type="number" step="0.1" value={trimEnd} onChange={e => setTrimEnd(+e.target.value)} style={{ width: 100 }} />
          <button className="btn btn-primary" onClick={trimExport} disabled={!url}>Trim & download</button>
        </div>
        {status && <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{status}</div>}
      </div>
    </div>
  )
}

function UploadIcon() { return <span style={{ marginRight: 4 }}>⬆</span> }