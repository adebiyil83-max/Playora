import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useStore } from '../store'
import { audioBufferToWav, trimBuffer, mergeBuffers, detectSilence, computeRMS, recordAudio, decodeAudioFile } from '../utils/audio'
import { Upload, Mic, Scissors, Combine, Download, Activity, Sliders } from 'lucide-react'

export default function AudioStudio() {
  const tracks = useStore(s => s.tracks)
  const [status, setStatus] = useState('')
  const [recording, setRecording] = useState(false)
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null)
  const [trimStart, setTrimStart] = useState(0)
  const [trimEnd, setTrimEnd] = useState(10)
  const [silence, setSilence] = useState<{start:number;end:number}[]>([])
  const [rms, setRms] = useState(0)
  const fileRef = useRef<HTMLInputElement>(null)
  const audioRef = useRef<HTMLAudioElement>(null)
  const [selectedUrl, setSelectedUrl] = useState<string | null>(null)

  const handleFile = (f: File) => {
    const url = URL.createObjectURL(f)
    setSelectedUrl(url)
    decodeAudioFile(f).then(buf => {
      setTrimEnd(buf.duration)
      setSilence(detectSilence(buf))
      setRms(computeRMS(buf))
      setStatus(`Loaded ${buf.duration.toFixed(2)}s, ${buf.numberOfChannels}ch, ${buf.sampleRate}Hz`)
    }).catch(e => setStatus('Decode failed: ' + e.message))
  }

  const record = async (seconds: number) => {
    setRecording(true); setStatus('Recording...')
    try {
      const blob = await recordAudio(seconds)
      const url = URL.createObjectURL(blob)
      setRecordedUrl(url); setSelectedUrl(url)
      setStatus('Recorded ' + seconds + 's')
    } catch (e: any) { setStatus('Mic permission denied: ' + e.message) }
    setRecording(false)
  }

  const doTrim = async () => {
    if (!selectedUrl) return
    const res = await fetch(selectedUrl)
    const blob = await res.blob()
    const file = new File([blob], 'x.wav')
    const buf = await decodeAudioFile(file)
    const out = trimBuffer(buf, trimStart, trimEnd)
    const wav = audioBufferToWav(out)
    const url = URL.createObjectURL(wav)
    const a = document.createElement('a'); a.href = url; a.download = 'trimmed.wav'; a.click()
    setStatus('Trimmed ' + trimStart + 's → ' + trimEnd + 's exported')
  }

  const doMerge = async () => {
    if (tracks.length < 2) { setStatus('Need at least 2 tracks to merge'); return }
    const bufs: AudioBuffer[] = []
    for (const t of tracks.slice(0,5)) {
      const r = await fetch(t.url); const b = await r.blob()
      const f = new File([b], 'x')
      bufs.push(await decodeAudioFile(f))
    }
    const merged = mergeBuffers(bufs)
    const wav = audioBufferToWav(merged)
    const url = URL.createObjectURL(wav)
    const a = document.createElement('a'); a.href = url; a.download = 'merged.wav'; a.click()
    setStatus('Merged ' + bufs.length + ' tracks')
  }

  const downloadRecorded = () => {
    if (!recordedUrl) return
    const a = document.createElement('a'); a.href = recordedUrl; a.download = 'recording.webm'; a.click()
  }

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 16 }}>Audio Studio</h2>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Need multitrack recording, a mixer, a soundboard or a noise gate?</span>
        <Link className="btn btn-primary" to="/studio" style={{ padding: '6px 12px', fontSize: 12 }}>Open PLAYORA Studio</Link>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Input</h3>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-primary" onClick={() => fileRef.current?.click()}><Upload size={16} /> Load audio file</button>
          <input ref={fileRef} type="file" accept="audio/*" style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }} onChange={e => e.target.files?.[0] && handleFile(e.target.files[0])} />
          <button className="btn btn-ghost" disabled={recording} onClick={() => record(5)}><Mic size={16} /> Record 5s</button>
          <button className="btn btn-ghost" disabled={recording} onClick={() => record(10)}><Mic size={16} /> Record 10s</button>
          {recordedUrl && <button className="btn btn-ghost" onClick={downloadRecorded}><Download size={16} /> Download recording</button>}
        </div>
        {selectedUrl && <audio ref={audioRef} src={selectedUrl} controls style={{ width: '100%', marginTop: 12 }} />}
        {status && <div style={{ marginTop: 8, fontSize: 13, color: 'var(--fg-muted)' }}>{status}</div>}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Scissors size={16} style={{ verticalAlign: 'middle' }} /> Trim & export WAV</h3>
        <div className="row" style={{ gap: 8, marginBottom: 8 }}>
          <label style={{ fontSize: 13 }}>Start</label>
          <input className="input" type="number" step="0.1" value={trimStart} onChange={e => setTrimStart(+e.target.value)} style={{ width: 100 }} />
          <label style={{ fontSize: 13 }}>End</label>
          <input className="input" type="number" step="0.1" value={trimEnd} onChange={e => setTrimEnd(+e.target.value)} style={{ width: 100 }} />
          <button className="btn btn-primary" onClick={doTrim}><Download size={16} /> Trim & download</button>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Combine size={16} style={{ verticalAlign: 'middle' }} /> Merge library tracks</h3>
        <button className="btn btn-primary" onClick={doMerge}><Combine size={16} /> Merge first 5 tracks → WAV</button>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Activity size={16} style={{ verticalAlign: 'middle' }} /> Analysis</h3>
        <div style={{ fontSize: 13 }}>RMS level: {rms.toFixed(4)}</div>
        <div style={{ fontSize: 13 }}>Silence regions: {silence.length}</div>
        {silence.map((r,i) => <div key={i} style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{r.start.toFixed(2)}s – {r.end.toFixed(2)}s</div>)}
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 8 }}><Sliders size={16} style={{ verticalAlign: 'middle' }} /> Channel balance & compression</h3>
        <p style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
          Channel balance and dynamics compression are applied through the professional audiophile engine (see Audiophile Engine). This module focuses on editing; playback DSP lives there.
        </p>
      </div>
    </div>
  )
}