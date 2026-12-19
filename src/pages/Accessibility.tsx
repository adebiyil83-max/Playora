import { useStore } from '../store'
import { Eye, Type, Mic, Layout } from 'lucide-react'

export default function Accessibility() {
  const settings = useStore(s => s.settings)
  const setSettings = useStore(s => s.setSettings)

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 16 }}>Accessibility</h2>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Eye size={16} style={{ verticalAlign: 'middle' }} /> High contrast</h3>
        <Row label="High contrast theme" value={settings.theme === 'high-contrast'} onChange={(v: boolean) => setSettings({ theme: v ? 'high-contrast' : 'dark' })} />
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Type size={16} style={{ verticalAlign: 'middle' }} /> Text & controls</h3>
        <div className="row" style={{ justifyContent: 'space-between', padding: '8px 0' }}>
          <div style={{ fontSize: 13 }}>Font scale</div>
          <input className="range" type="range" min={0.8} max={1.6} step={0.1} value={settings.fontScale}
            onChange={e => setSettings({ fontScale: +e.target.value })} style={{ width: 160 }} />
        </div>
        <Row label="Large controls" value={settings.largeControls} onChange={(v: boolean) => setSettings({ largeControls: v })} />
        <Row label="Simplified interface" value={settings.simplifiedMode} onChange={(v: boolean) => setSettings({ simplifiedMode: v })} />
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Mic size={16} style={{ verticalAlign: 'middle' }} /> Voice navigation</h3>
        <Row label="Enable voice commands" value={settings.voiceNav} onChange={(v: boolean) => setSettings({ voiceNav: v })} />
        <p style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 6 }}>
          Uses Web Speech Recognition where supported. Commands: play, pause, next, previous, volume up/down.
        </p>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 8 }}><Layout size={16} style={{ verticalAlign: 'middle' }} /> Screen reader</h3>
        <p style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
          All controls use semantic buttons with aria labels. Tab navigation and focus rings are enabled.
        </p>
      </div>
    </div>
  )
}

function Row({ label, value, onChange }: any) {
  return (
    <div className="row" style={{ justifyContent: 'space-between', padding: '8px 0' }}>
      <div style={{ fontSize: 13 }}>{label}</div>
      <button className={'toggle' + (value ? ' on' : '')} onClick={() => onChange(!value)} />
    </div>
  )
}