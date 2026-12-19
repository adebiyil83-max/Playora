import { useEffect, useState } from 'react'
import { useStore } from '../store'
import { formatBytes } from '../utils/format'
import { HardDrive, Cpu, Trash2, RefreshCw } from 'lucide-react'

export default function Performance() {
  const settings = useStore(s => s.settings)
  const setSettings = useStore(s => s.setSettings)
  const [storage, setStorage] = useState<any>(null)
  const [caches, setCaches] = useState<string[]>([])

  const refresh = async () => {
    if (navigator.storage?.estimate) setStorage(await navigator.storage.estimate())
    if ('caches' in window) setCaches(Array.from(await (window as any).caches.keys()))
  }
  useEffect(() => { refresh() }, [])

  const clearCaches = async () => {
    if ('caches' in window) {
      for (const k of await (window as any).caches.keys()) await (window as any).caches.delete(k)
      await refresh()
    }
  }

  const clearAppCache = () => {
    try { localStorage.removeItem('playora-store') } catch {}
    alert('Cleared persisted state. Reload to reset.')
  }

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 16 }}>Performance Centre</h2>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><HardDrive size={16} style={{ verticalAlign: 'middle' }} /> Storage</h3>
        {storage ? (
          <>
            <div style={{ fontSize: 13 }}>Used: {formatBytes(storage.usage || 0)}</div>
            <div style={{ fontSize: 13 }}>Quota: {formatBytes(storage.quota || 0)}</div>
          </>
        ) : <div style={{ fontSize: 13 }}>Storage API unavailable</div>}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Cpu size={16} style={{ verticalAlign: 'middle' }} /> Modes</h3>
        <Row label="Low-memory mode" value={settings.lowMemoryMode} onChange={(v: boolean) => setSettings({ lowMemoryMode: v })} />
        <Row label="Cache enabled" value={settings.cacheEnabled} onChange={(v: boolean) => setSettings({ cacheEnabled: v })} />
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 8 }}>
          Low-memory mode reduces animations and keeps fewer decoded buffers. Crash recovery restores last player state from persisted storage on reload.
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Cache management</h3>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>Caches: {caches.join(', ') || 'none'}</div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn btn-ghost" onClick={refresh}><RefreshCw size={14} /> Refresh</button>
          <button className="btn btn-ghost" onClick={clearCaches}><Trash2 size={14} /> Clear caches</button>
          <button className="btn btn-ghost" onClick={clearAppCache}><Trash2 size={14} /> Reset app state</button>
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 8 }}>External storage</h3>
        <p style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
          Web apps cannot mount arbitrary external storage. Use the file picker to add media from any location the browser can read. Native builds would use SAF/DocumentPicker.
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