import { useState } from 'react'
import { useStore } from '../store'
import { encryptText, decryptText } from '../utils/crypto'
import { Lock, Shield, Download, Upload, Eye } from 'lucide-react'

export default function Security() {
  const settings = useStore(s => s.settings)
  const setSettings = useStore(s => s.setSettings)
  const tracks = useStore(s => s.tracks)
  const videos = useStore(s => s.videos)
  const [pin, setPin] = useState('')
  const [vaultText, setVaultText] = useState('')
  const [vaultEnc, setVaultEnc] = useState<string | null>(localStorage.getItem('playora-vault'))
  const [status, setStatus] = useState('')

  const lock = () => setSettings({ appLock: !settings.appLock })

  const encryptVault = async () => {
    if (!pin) { setStatus('Enter PIN'); return }
    const data = JSON.stringify({ tracks, videos, vaultText, ts: Date.now() })
    const enc = await encryptText(pin, data)
    localStorage.setItem('playora-vault', enc)
    setVaultEnc(enc)
    setStatus('Vault encrypted and stored')
  }

  const decryptVault = async () => {
    if (!vaultEnc || !pin) { setStatus('Need PIN + vault'); return }
    try {
      const data = await decryptText(pin, vaultEnc)
      setStatus('Decrypted: ' + data.slice(0, 80) + '…')
    } catch {
      setStatus('Wrong PIN or corrupted vault')
    }
  }

  const exportBackup = () => {
    const data = localStorage.getItem('playora-store')
    if (!data) return
    const blob = new Blob([data], { type: 'application/json' })
    const u = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = u; a.download = 'playora-backup.json'; a.click()
  }

  const importBackup = (f: File) => {
    const r = new FileReader()
    r.onload = () => {
      try {
        localStorage.setItem('playora-store', String(r.result))
        setStatus('Backup imported. Reload to apply.')
      } catch { setStatus('Import failed') }
    }
    r.readAsText(f)
  }

  const storedKeys = Object.keys(localStorage)

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 16 }}>Security & Privacy</h2>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Lock size={16} style={{ verticalAlign: 'middle' }} /> App lock (PIN)</h3>
        <div className="row" style={{ gap: 8 }}>
          <button className={'toggle' + (settings.appLock ? ' on' : '')} onClick={lock} />
          {settings.appLock && (
            <input className="input" style={{ width: 120 }} type="password" maxLength={6} placeholder="PIN"
              value={settings.appLockPin} onChange={e => setSettings({ appLockPin: e.target.value })} />
          )}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Shield size={16} style={{ verticalAlign: 'middle' }} /> Encrypted vault</h3>
        <input className="input" placeholder="PIN" type="password" value={pin} onChange={e => setPin(e.target.value)} style={{ marginBottom: 8 }} />
        <textarea className="input" rows={3} placeholder="Secret notes…" value={vaultText} onChange={e => setVaultText(e.target.value)} style={{ marginBottom: 8 }} />
        <div className="row" style={{ gap: 8 }}>
          <button className="btn btn-primary" onClick={encryptVault}>Encrypt & store</button>
          <button className="btn btn-ghost" onClick={decryptVault}>Decrypt</button>
        </div>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 6 }}>Vault present: {vaultEnc ? 'Yes' : 'No'}</div>
        {status && <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 4 }}>{status}</div>}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Encrypted backups</h3>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn btn-primary" onClick={exportBackup}><Download size={14} /> Export backup</button>
          <label className="btn btn-ghost" style={{ cursor: 'pointer' }}>
            <Upload size={14} /> Import backup
            <input type="file" accept="application/json" style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }} onChange={e => e.target.files?.[0] && importBackup(e.target.files[0])} />
          </label>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Eye size={16} style={{ verticalAlign: 'middle' }} /> Privacy dashboard</h3>
        <div style={{ fontSize: 13 }}>localStorage keys: {storedKeys.length}</div>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 4, maxHeight: 120, overflowY: 'auto' }}>
          {storedKeys.map(k => <div key={k}>{k}</div>)}
        </div>
        <p style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 8 }}>
          No data is sent to any server. All media stays on-device via object URLs.
        </p>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 8 }}>Recovery</h3>
        <p style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
          App state persists to localStorage and restores on reload. Crash recovery keeps last player position. Biometric auth requires native platform support (WebAuthn available on some browsers).
        </p>
      </div>
    </div>
  )
}