import { useRef, useState, useEffect } from 'react'
import { Upload } from 'lucide-react'

function parseLrc(text: string): { time: number; text: string }[] {
  const lines = text.split('\n')
  const out: { time: number; text: string }[] = []
  const re = /\[(\d+):(\d+(?:\.\d+)?)\](.*)/
  for (const l of lines) {
    const m = l.match(re)
    if (!m) continue
    const time = +m[1]*60 + +m[2]
    out.push({ time, text: m[3].trim() })
  }
  return out.sort((a,b) => a.time - b.time)
}

export default function Lyrics() {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [lrc, setLrc] = useState<{time:number;text:string}[]>([])
  const [audioUrl, setAudioUrl] = useState<string | null>(null)
  const [current, setCurrent] = useState(0)
  const [fontSize, setFontSize] = useState(18)
  const [color, setColor] = useState('#ffffff')
  const [highlight, setHighlight] = useState('#7c3aed')

  useEffect(() => {
    const a = audioRef.current
    if (!a) return
    const onTime = () => {
      const t = a.currentTime
      let idx = 0
      for (let i=0;i<lrc.length;i++) if (lrc[i].time <= t) idx = i
      setCurrent(idx)
    }
    a.addEventListener('timeupdate', onTime)
    return () => a.removeEventListener('timeupdate', onTime)
  }, [lrc])

  const loadLrc = (f: File) => {
    const r = new FileReader()
    r.onload = () => setLrc(parseLrc(String(r.result)))
    r.readAsText(f)
  }

  const loadAudio = (f: File) => setAudioUrl(URL.createObjectURL(f))

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 16 }}>Lyrics Studio</h2>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <label className="btn btn-primary" style={{ cursor: 'pointer' }}>
            <Upload size={16} /> Load audio
            <input type="file" accept="audio/*" style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }} onChange={e => e.target.files?.[0] && loadAudio(e.target.files[0])} />
          </label>
          <label className="btn btn-ghost" style={{ cursor: 'pointer' }}>
            <Upload size={16} /> Load .lrc
            <input type="file" accept=".lrc,.txt" style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }} onChange={e => e.target.files?.[0] && loadLrc(e.target.files[0])} />
          </label>
        </div>
        {audioUrl && <audio ref={audioRef} src={audioUrl} controls style={{ width: '100%', marginTop: 12 }} />}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Customisation</h3>
        <div className="row" style={{ gap: 8, marginBottom: 8 }}>
          <label style={{ fontSize: 13 }}>Font size</label>
          <input className="range" type="range" min={12} max={32} step={1} value={fontSize} onChange={e => setFontSize(+e.target.value)} style={{ flex: 1 }} />
        </div>
        <div className="row" style={{ gap: 8, marginBottom: 8 }}>
          <label style={{ fontSize: 13 }}>Text color</label>
          <input type="color" value={color} onChange={e => setColor(e.target.value)} />
          <label style={{ fontSize: 13, marginLeft: 12 }}>Highlight</label>
          <input type="color" value={highlight} onChange={e => setHighlight(e.target.value)} />
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 8 }}>Karaoke</h3>
        <div style={{ maxHeight: 400, overflowY: 'auto', fontSize, lineHeight: 1.6 }}>
          {lrc.length === 0 ? <div className="empty"><h3>No lyrics loaded</h3></div> : lrc.map((l, i) => (
            <div key={i} style={{
              padding: '6px 0',
              color: i === current ? highlight : color,
              fontWeight: i === current ? 700 : 400,
              transform: i === current ? 'scale(1.05)' : 'none',
              transition: 'all .2s',
            }}>{l.text || '♪'}</div>
          ))}
        </div>
      </div>
    </div>
  )
}