import { useState } from 'react'
import { parseSubtitle } from '../utils/subtitles'
import { Upload, Download, Languages } from 'lucide-react'

export default function Subtitles() {
  const [cues, setCues] = useState<{start:number;end:number;text:string}[]>([])
  const [second, setSecond] = useState<{start:number;end:number;text:string}[]>([])
  const [offset, setOffset] = useState(0)
  const [editing, setEditing] = useState<number | null>(null)
  const [editText, setEditText] = useState('')
  const [dual, setDual] = useState(false)

  const load = (file: File, target: 'main'|'second') => {
    const r = new FileReader()
    r.onload = () => {
      const parsed = parseSubtitle(String(r.result), file.name)
      if (target === 'main') setCues(parsed)
      else setSecond(parsed)
    }
    r.readAsText(file)
  }

  const updateCue = (i: number) => {
    const next = [...cues]
    next[i] = { ...next[i], text: editText }
    setCues(next)
    setEditing(null)
  }

  const exportSrt = () => {
    const toSrt = (list: typeof cues) => list.map((c, i) => {
      const fmt = (t: number) => {
        const h = Math.floor(t/3600), m = Math.floor((t%3600)/60), s = Math.floor(t%60), ms = Math.floor((t%1)*1000)
        return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')},${String(ms).padStart(3,'0')}`
      }
      return `${i+1}\n${fmt(c.start)} --> ${fmt(c.end)}\n${c.text}\n`
    }).join('\n')
    const blob = new Blob([toSrt(cues)], { type: 'text/srt' })
    const u = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = u; a.download = 'edited.srt'; a.click()
  }

  const shifted = (list: typeof cues) => list.map(c => ({ ...c, start: c.start + offset, end: c.end + offset }))

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 16 }}>Subtitle Centre</h2>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          <label className="btn btn-primary" style={{ cursor: 'pointer' }}>
            <Upload size={16} /> Load primary .srt
            <input type="file" accept=".srt,.vtt,.ass,.ssa" style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }} onChange={e => e.target.files?.[0] && load(e.target.files[0], 'main')} />
          </label>
          <label className="btn btn-ghost" style={{ cursor: 'pointer' }}>
            <Upload size={16} /> Load secondary .srt
            <input type="file" accept=".srt,.vtt" style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }} onChange={e => e.target.files?.[0] && load(e.target.files[0], 'second')} />
          </label>
          <button className="btn btn-ghost" onClick={() => setDual(d => !d)}>
            <Languages size={16} /> Dual: {dual ? 'On' : 'Off'}
          </button>
          <button className="btn btn-ghost" onClick={exportSrt} disabled={!cues.length}>
            <Download size={16} /> Export SRT
          </button>
        </div>

        <div className="row" style={{ gap: 8, marginBottom: 10 }}>
          <label style={{ fontSize: 13 }}>Sync offset (s)</label>
          <input className="range" type="range" min={-5} max={5} step={0.1} value={offset} onChange={e => setOffset(+e.target.value)} style={{ flex: 1 }} />
          <span style={{ width: 50, fontSize: 12 }}>{offset.toFixed(1)}</span>
        </div>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Cues: {cues.length}{dual ? ` + ${second.length} secondary` : ''}</div>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 8 }}>Cues</h3>
        <div style={{ maxHeight: 420, overflowY: 'auto' }}>
          {shifted(cues).map((c, i) => (
            <div key={i} style={{ padding: 8, borderBottom: '1px solid var(--border)', fontSize: 13 }}>
              <div style={{ color: 'var(--fg-muted)', fontSize: 11 }}>{c.start.toFixed(2)} → {c.end.toFixed(2)}</div>
              {editing === i ? (
                <div className="row" style={{ gap: 6, marginTop: 4 }}>
                  <input className="input" value={editText} onChange={e => setEditText(e.target.value)} />
                  <button className="btn btn-primary" onClick={() => updateCue(i)}>Save</button>
                  <button className="btn btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
                </div>
              ) : (
                <div style={{ marginTop: 2, cursor: 'pointer' }} onClick={() => { setEditing(i); setEditText(cues[i].text) }}>
                  {c.text}
                  {dual && second[i] && <div style={{ color: 'var(--accent-2)', marginTop: 2 }}>{second[i].text}</div>}
                </div>
              )}
            </div>
          ))}
          {cues.length === 0 && <div className="empty"><h3>No subtitles loaded</h3></div>}
        </div>
      </div>
    </div>
  )
}