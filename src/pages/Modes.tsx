import { useStore } from '../store'
import { useNavigate } from 'react-router-dom'
import type { ListeningMode } from '../types'
import { Moon, Film, Sliders, Sparkles, Target, Activity, Heart, Headphones, Car, Book, Check, RotateCcw, Save, Play } from 'lucide-react'

const ICONS: Record<string, React.ReactNode> = {
  moon: <Moon size={22} />, film: <Film size={22} />, sliders: <Sliders size={22} />, sparkles: <Sparkles size={22} />,
  target: <Target size={22} />, activity: <Activity size={22} />, heart: <Heart size={22} />, headphones: <Headphones size={22} />,
  car: <Car size={22} />, book: <Book size={22} />,
}

function summary(m: ListeningMode): string {
  const s = m.settings
  const parts: string[] = []
  if (s.equalizerPreset) parts.push('EQ ' + s.equalizerPreset)
  if (typeof s.bassBoost === 'number') parts.push('bass ' + s.bassBoost)
  if (typeof s.volume === 'number') parts.push('volume ' + Math.round(s.volume * 100) + '%')
  if (s.playbackSpeed && s.playbackSpeed !== 1) parts.push(s.playbackSpeed + 'x')
  if (s.visualizerStyle) parts.push('visualiser ' + s.visualizerStyle)
  if (s.playerBackground) parts.push('background ' + s.playerBackground)
  if (s.monoAudio) parts.push('mono')
  if (s.sleepTimerMinutes) parts.push('timer ' + s.sleepTimerMinutes + ' min')
  return parts.join(' · ')
}

export default function Modes() {
  const modes = useStore(s => s.listeningModes)
  const settings = useStore(s => s.settings)
  const applyMode = useStore(s => s.applyListeningMode)
  const saveCurrent = useStore(s => s.saveCurrentToMode)
  const resetMode = useStore(s => s.resetListeningMode)
  const navigate = useNavigate()

  const apply = (m: ListeningMode) => {
    applyMode(m.id)
    if (m.id === 'mode-driving') navigate('/driving')
  }

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 6 }}>PLAYORA Modes</h2>
      <p style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 14 }}>
        Ten listening environments. Each mode keeps its own saved settings: equalizer, bass boost, volume, speed, visualiser, player background, mono audio, headphone profile and sleep timer. Tap Apply to use a mode. Tap Save current to store your own values in that mode.
      </p>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))' }}>
        {modes.map(m => {
          const active = settings.activeMode === m.id
          return (
            <div key={m.id} className="card" style={{ borderColor: active ? 'var(--accent)' : undefined }}>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                <div className="row" style={{ gap: 8 }}>
                  <span style={{ color: 'var(--accent)' }}>{ICONS[m.icon] || <Sparkles size={22} />}</span>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>{m.name}</div>
                    {active && <div style={{ fontSize: 11, color: 'var(--accent)' }}>Active mode</div>}
                  </div>
                </div>
              </div>
              <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 6, minHeight: 34 }}>{m.note}</div>
              <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginBottom: 10, lineHeight: 1.5 }}>{summary(m)}</div>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <button className="btn btn-primary" style={{ padding: '7px 12px', fontSize: 12 }} onClick={() => apply(m)}>
                  {m.id === 'mode-driving' ? <><Car size={13} /> Open driving mode</> : active ? <><Check size={13} /> Applied</> : <><Play size={13} /> Apply</>}
                </button>
                <button className="btn btn-ghost" style={{ padding: '7px 10px', fontSize: 12 }} title="Store the current playback settings in this mode" onClick={() => { saveCurrent(m.id); }}><Save size={13} /> Save current</button>
                <button className="btn-icon" title="Reset this mode to its default settings" aria-label={'Reset ' + m.name} onClick={() => resetMode(m.id)}><RotateCcw size={14} /></button>
              </div>
            </div>
          )
        })}
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>Current playback settings</div>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
          EQ {settings.equalizerPreset} · bass {settings.bassBoost} · volume {Math.round(settings.volume * 100)}% · speed {settings.playbackSpeed}x · visualiser {settings.visualizerStyle} · background {settings.playerBackground}
          {settings.sleepTimerMinutes ? ` · sleep timer ${settings.sleepTimerMinutes} min` : ''}
        </div>
        <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 8 }}>
          Modes change playback settings only. They do not change your library, playlists or files. Useful with schedules too: a schedule can use morning or evening settings (see Playback Scheduling).
        </div>
      </div>
    </div>
  )
}
