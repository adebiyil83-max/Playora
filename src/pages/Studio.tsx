import { useRef, useState } from 'react'
import { useStore } from '../store'
import { decodeAudioFile, audioBufferToWav } from '../utils/audio'
import {
  SFX_NAMES, playSfx, renderSfx, mixBuffers, reduceNoise, startMicRecording, downloadBlob, type SfxName,
} from '../utils/studio'
import { formatBytes, formatTime, uid } from '../utils/format'
import { Mic, Square, Upload, Plus, Trash2, Download, Save, FolderOpen, Music2, X, Volume2, AudioWaveform } from 'lucide-react'

interface MixerTrack {
  key: string
  name: string
  buffer: AudioBuffer
  gain: number
  muted: boolean
  kind: 'file' | 'recording' | 'sfx'
  gated?: boolean
}

const PAD_LABELS: Record<SfxName, string> = {
  kick: 'Kick', snare: 'Snare', hat: 'Hi-Hat', clap: 'Clap', bass: 'Bass', chord: 'Chord', riser: 'Riser', laser: 'Laser',
}

export default function Studio() {
  const projects = useStore(s => s.recordingProjects)
  const saveProject = useStore(s => s.saveRecordingProject)
  const deleteProject = useStore(s => s.deleteRecordingProject)
  const addTracks = useStore(s => s.addTracks)

  const [mixer, setMixer] = useState<MixerTrack[]>([])
  const [msg, setMsg] = useState('')
  const [projectName, setProjectName] = useState('')
  const [projectNote, setProjectNote] = useState('')
  const [activeProject, setActiveProject] = useState<string | null>(null)
  const [recorder, setRecorder] = useState<{ stop: () => Promise<Blob>; startedAt: number } | null>(null)
  const [lastMix, setLastMix] = useState<{ url: string; blob: Blob; duration: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const addFile = async (f: File) => {
    setBusy(true)
    try {
      const buffer = await decodeAudioFile(f)
      setMixer(m => [...m, { key: uid(), name: f.name, buffer, gain: 1, muted: false, kind: 'file' }])
      setMsg(`Added "${f.name}" to the mixer (${formatTime(buffer.duration)}).`)
    } catch {
      setMsg('This file could not be decoded by the browser. Try MP3 or WAV audio.')
    }
    setBusy(false)
  }

  const addPadToMixer = async (name: SfxName) => {
    setBusy(true)
    try {
      const buffer = await renderSfx(name, 2)
      setMixer(m => [...m, { key: uid(), name: PAD_LABELS[name] + ' pad', buffer, gain: 0.9, muted: false, kind: 'sfx' }])
      setMsg(`Added the ${PAD_LABELS[name]} pad to the mixer.`)
    } catch { setMsg('The pad could not be rendered.') }
    setBusy(false)
  }

  const startRec = async () => {
    if (recorder) return
    try {
      const rec = await startMicRecording()
      setRecorder(rec)
      setMsg('Recording… press Stop when you are done.')
    } catch {
      setMsg('Microphone permission was not granted. Allow the microphone to record.')
    }
  }

  const stopRec = async () => {
    if (!recorder) return
    setBusy(true)
    try {
      const blob = await recorder.stop()
      setRecorder(null)
      const file = new File([blob], 'take.webm', { type: blob.type || 'audio/webm' })
      try {
        const buffer = await decodeAudioFile(file)
        setMixer(m => [...m, { key: uid(), name: `Take ${m.filter(x => x.kind === 'recording').length + 1}`, buffer, gain: 1, muted: false, kind: 'recording' }])
        setMsg(`Take recorded (${formatTime(buffer.duration)}). It is now a multitrack in the mixer.`)
      } catch {
        setMsg('The recording was made but this browser could not decode it for mixing. Chrome and Edge decode their own recordings.')
      }
    } catch {
      setRecorder(null)
      setMsg('The recording could not be stopped correctly.')
    }
    setBusy(false)
  }

  const gate = (key: string) => {
    setMixer(m => m.map(t => {
      if (t.key !== key) return t
      return { ...t, buffer: reduceNoise(t.buffer, 0.015, 0.85), gated: true }
    }))
    setMsg('Noise gate applied to that track. Quiet background parts are reduced.')
  }

  const updateTrack = (key: string, patch: Partial<MixerTrack>) => setMixer(m => m.map(t => t.key === key ? { ...t, ...patch } : t))

  const mixDown = (download: boolean) => {
    const active = mixer.filter(t => !t.muted)
    if (!active.length) { setMsg('Add a track and keep at least one track unmuted.'); return }
    try {
      const out = mixBuffers(active.map(t => ({ buffer: t.buffer, gain: t.gain, muted: t.muted })))
      const wav = audioBufferToWav(out)
      const url = URL.createObjectURL(wav)
      setLastMix({ url, blob: wav, duration: out.duration })
      if (download) downloadBlob(wav, (projectName.trim() || 'playora-mix') + '.wav')
      setMsg(`Mix ready: ${active.length} track(s), ${formatTime(out.duration)}, ${formatBytes(wav.size)}.${download ? ' WAV downloaded.' : ' Use "Add to library" to keep it in PLAYORA.'}`)
    } catch (e: any) {
      setMsg('Mix failed: ' + (e?.message || 'unknown error'))
    }
  }

  const addMixToLibrary = () => {
    if (!lastMix) { setMsg('Make a mix first.'); return }
    addTracks([{
      id: uid(),
      name: (projectName.trim() || 'Studio mix') + '.wav',
      artist: 'PLAYORA Studio', album: 'Studio recordings', genre: 'Unknown',
      duration: lastMix.duration, url: URL.createObjectURL(lastMix.blob), cover: null,
      addedAt: Date.now(), lastPlayedAt: null, playCount: 0, favorite: false, source: 'picked',
    }])
    setMsg('Mix added to your music library as a new track.')
  }

  const saveCurrentProject = () => {
    if (!mixer.length) { setMsg('The mixer is empty. Add tracks first.'); return }
    const name = projectName.trim() || `Project ${new Date().toLocaleString()}`
    const id = saveProject({
      id: activeProject || undefined, name, note: projectNote.trim(),
      tracks: mixer.map(t => ({ name: t.name, gain: t.gain, muted: t.muted })),
      soundboard: mixer.filter(t => t.kind === 'sfx').map(t => t.name),
    })
    setActiveProject(id)
    setProjectName(name)
    setMsg(`Project "${name}" saved with ${mixer.length} mixer track(s). Audio takes are kept for this session only; saved projects store the layout, names, gains and mute states.`)
  }

  const loadProject = (id: string) => {
    const p = projects.find(x => x.id === id)
    if (!p) return
    setProjectName(p.name)
    setProjectNote(p.note)
    setActiveProject(p.id)
    let matched = 0
    setMixer(m => m.map(t => {
      const saved = p.tracks.find(x => x.name === t.name)
      if (!saved) return t
      matched++
      return { ...t, gain: saved.gain, muted: saved.muted }
    }))
    setMsg(matched
      ? `Project "${p.name}" loaded: gains and mutes applied to ${matched} track(s).`
      : `Project "${p.name}" loaded. The saved audio files are not stored in the project, so add those files again to the mixer; their gains and mutes will be applied.`)
  }

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 6 }}><AudioWaveform size={18} style={{ verticalAlign: 'middle' }} /> PLAYORA Studio</h2>
      <p style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 12 }}>
        Multitrack recording, mixing, a soundboard and a noise gate, with WAV export. Everything runs on this device. Microphone access is asked only when you press Record.
      </p>
      {msg && <div className="card" style={{ marginBottom: 12, padding: 10, fontSize: 12, color: 'var(--accent)' }}>{msg}</div>}

      <div className="card" style={{ marginBottom: 12 }}>
        <h3 style={{ fontSize: 15, marginBottom: 8 }}><Volume2 size={15} style={{ verticalAlign: 'middle' }} /> Soundboard</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(84px,1fr))', gap: 8 }}>
          {SFX_NAMES.map(name => (
            <div key={name} style={{ display: 'grid', gap: 4 }}>
              <button className="btn btn-primary" style={{ justifyContent: 'center', padding: '14px 8px' }} onClick={() => { try { playSfx(name) } catch { setMsg('Audio could not start. Tap again after the page has focus.') } }} aria-label={'Play ' + PAD_LABELS[name] + ' sound'}>
                {PAD_LABELS[name]}
              </button>
              <button className="btn btn-ghost" style={{ justifyContent: 'center', padding: '4px 6px', fontSize: 11 }} onClick={() => void addPadToMixer(name)}><Plus size={11} /> Add to mix</button>
            </div>
          ))}
        </div>
        <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 8 }}>The pads are synthesised with Web Audio on your device. "Add to mix" puts the sound on a mixer track so you can layer it and export it.</div>
      </div>

      <div className="card" style={{ marginBottom: 12 }}>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
          <button className="btn btn-primary" disabled={busy} onClick={() => fileRef.current?.click()}><Upload size={15} /> Add audio file</button>
          <input ref={fileRef} type="file" accept="audio/*" style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }} onChange={e => { const f = e.target.files?.[0]; if (f) void addFile(f); e.target.value = '' }} />
          {!recorder ? (
            <button className="btn btn-ghost" disabled={busy} onClick={() => void startRec()}><Mic size={15} /> Record take</button>
          ) : (
            <button className="btn btn-primary" disabled={busy} onClick={() => void stopRec()}><Square size={15} /> Stop recording</button>
          )}
          <input className="input" style={{ maxWidth: 180 }} placeholder="Project name" value={projectName} onChange={e => setProjectName(e.target.value)} />
          <input className="input" style={{ maxWidth: 220 }} placeholder="Project note (optional)" value={projectNote} onChange={e => setProjectNote(e.target.value)} />
          <button className="btn btn-ghost" onClick={saveCurrentProject}><Save size={15} /> Save project</button>
        </div>

        <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>Multitrack mixer ({mixer.length})</div>
        {mixer.length === 0 && <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>Add audio files, record takes or add soundboard pads. Each one becomes a track with its own volume and mute.</div>}
        {mixer.map(t => (
          <div key={t.key} style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: 8, marginBottom: 6 }}>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 130 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{t.name}</div>
                <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{t.kind} · {formatTime(t.buffer.duration)} · {t.buffer.numberOfChannels}ch{t.gated ? ' · noise gate on' : ''}</div>
              </div>
              <input className="range" type="range" min={0} max={1.5} step={0.05} value={t.gain} style={{ width: 120 }} aria-label={'Volume for ' + t.name} onChange={e => updateTrack(t.key, { gain: +e.target.value })} />
              <span style={{ fontSize: 11, width: 34 }}>{Math.round(t.gain * 100)}%</span>
              <button className={'toggle' + (t.muted ? ' on' : '')} style={{ opacity: t.muted ? 1 : 0.55 }} title={t.muted ? 'Muted' : 'Unmuted'} aria-label={(t.muted ? 'Unmute ' : 'Mute ') + t.name} onClick={() => updateTrack(t.key, { muted: !t.muted })} />
              <button className="btn btn-ghost" style={{ padding: '5px 8px', fontSize: 11 }} disabled={t.gated} onClick={() => gate(t.key)}>Noise gate</button>
              <button className="btn-icon" aria-label={'Remove ' + t.name + ' from mixer'} onClick={() => setMixer(m => m.filter(x => x.key !== t.key))}><X size={14} /></button>
            </div>
          </div>
        ))}

        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
          <button className="btn btn-primary" disabled={!mixer.length} onClick={() => mixDown(true)}><Download size={15} /> Mix down & export WAV</button>
          <button className="btn btn-ghost" disabled={!mixer.length} onClick={() => mixDown(false)}>Make mix only</button>
          <button className="btn btn-ghost" disabled={!lastMix} onClick={addMixToLibrary}><Plus size={15} /> Add mix to library</button>
          {lastMix && <audio src={lastMix.url} controls style={{ maxWidth: 260, height: 34 }} />}
        </div>
        <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 8 }}>
          Noise gate: reduces sound below a small level. It helps with hiss and room noise, not with strong background talk. Audio buffers stay in memory for this session; export or add mixes to the library to keep them.
        </div>
      </div>

      <div className="card">
        <h3 style={{ fontSize: 15, marginBottom: 8 }}><FolderOpen size={15} style={{ verticalAlign: 'middle' }} /> Recording projects ({projects.length})</h3>
        {projects.length === 0 && <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>No saved projects. Build a mix and press "Save project".</div>}
        {projects.map(p => (
          <div key={p.id} className="row" style={{ gap: 8, padding: '6px 0', borderBottom: '1px solid var(--border)', flexWrap: 'wrap' }}>
            <Music2 size={15} color="var(--accent)" />
            <div style={{ flex: 1, minWidth: 150 }}>
              <div style={{ fontWeight: 600, fontSize: 13 }}>{p.name}{activeProject === p.id ? ' · open' : ''}</div>
              <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{p.tracks.length} track(s) · updated {new Date(p.updatedAt).toLocaleString()}{p.note ? ' · ' + p.note : ''}</div>
            </div>
            <button className="btn btn-ghost" style={{ padding: '5px 10px', fontSize: 12 }} onClick={() => loadProject(p.id)}>Load</button>
            <button className="btn-icon" aria-label={'Delete project ' + p.name} onClick={() => { if (window.confirm(`Delete the project "${p.name}"?`)) { deleteProject(p.id); if (activeProject === p.id) setActiveProject(null) } }}><Trash2 size={14} /></button>
          </div>
        ))}
      </div>
    </div>
  )
}
