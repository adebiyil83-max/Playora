import { useRef, useState } from 'react'
import { useStore } from '../store'
import {
  BACKUP_NOTE, applyBackup, exportEncrypted, exportPlain, readBackupFile,
  uploadBackupWebDav, type BackupKind, type RestoreResult,
} from '../utils/backup'
import { Download, Upload, Cloud, Lock, ShieldCheck, AlertTriangle } from 'lucide-react'

const KINDS: { id: BackupKind; label: string; note: string }[] = [
  { id: 'playlists', label: 'Playlists', note: 'Names, track lists and artwork' },
  { id: 'history', label: 'Playback history', note: 'What you played and when' },
  { id: 'settings', label: 'Settings', note: 'Theme, EQ, playback, accessibility, scan options' },
  { id: 'library', label: 'Library metadata', note: 'Track and video details: title, artist, favourite, watched' },
  { id: 'all', label: 'Full backup', note: 'All of the above, plus queues, profiles, bookmarks, collections and watchlist' },
]

export default function Backup() {
  const lastBackupAt = useStore(s => s.settings.lastBackupAt)
  const [kind, setKind] = useState<BackupKind>('all')
  const [pin, setPin] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [restorePin, setRestorePin] = useState('')
  const [mode, setMode] = useState<'merge' | 'replace'>('merge')
  const [restoreResult, setRestoreResult] = useState<RestoreResult | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const [davUrl, setDavUrl] = useState('')
  const [davUser, setDavUser] = useState('')
  const [davPass, setDavPass] = useState('')
  const [davMsg, setDavMsg] = useState('')
  const [davErr, setDavErr] = useState('')

  const run = async (fn: () => Promise<void>) => {
    if (busy) return
    setBusy(true); setErr(''); setMsg('')
    try { await fn() } catch (e: any) { setErr(e?.message || 'The action failed.') }
    setBusy(false)
  }

  const doPlain = () => run(async () => {
    await exportPlain(kind)
    setMsg(`Backup downloaded: ${kind}. Keep it somewhere safe.`)
  })

  const doEncrypted = () => run(async () => {
    await exportEncrypted(kind, pin)
    setPin('')
    setMsg('Encrypted backup downloaded. Keep the PIN safe — PLAYORA cannot recover it.')
  })

  const doRestore = () => run(async () => {
    const file = fileRef.current?.files?.[0]
    if (!file) throw new Error('Choose a backup file first.')
    const payload = await readBackupFile(file, restorePin || undefined)
    if (mode === 'replace' && !window.confirm('Replace the matching sections with the backup contents?\n\nCurrent playlists/history/settings in those sections will be overwritten.')) return
    const res = applyBackup(payload, mode)
    setRestoreResult(res)
    if (fileRef.current) fileRef.current.value = ''
    setRestorePin('')
  })

  const doCloud = () => {
    if (busy) return
    setBusy(true); setDavErr(''); setDavMsg('')
    uploadBackupWebDav({ url: davUrl, username: davUser, password: davPass, kind, pin })
      .then(name => { setDavMsg(`Uploaded ${name} to the WebDAV server. It is encrypted with your PIN.`); setDavPass(''); setPin('') })
      .catch((e: any) => setDavErr(e?.message || 'The upload failed.'))
      .finally(() => setBusy(false))
  }

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 12 }}>Backup & Recovery</h2>
      <div className="card" style={{ marginBottom: 16, fontSize: 12, color: 'var(--fg-muted)' }}>
        <AlertTriangle size={14} style={{ verticalAlign: 'middle', color: '#f59e0b' }} /> {BACKUP_NOTE}
        <div style={{ marginTop: 6 }}>Last backup: {lastBackupAt ? new Date(lastBackupAt).toLocaleString() : 'Never'}</div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 10 }}><Download size={16} style={{ verticalAlign: 'middle' }} /> Export</h3>
        <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>What to back up</label>
        <select className="select" style={{ margin: '6px 0 10px' }} value={kind} onChange={e => setKind(e.target.value as BackupKind)}>
          {KINDS.map(k => <option key={k.id} value={k.id}>{k.label} — {k.note}</option>)}
        </select>
        <button className="btn btn-primary" disabled={busy} onClick={doPlain}><Download size={15} /> Download backup file</button>

        <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
          <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}><Lock size={14} style={{ verticalAlign: 'middle' }} /> Encrypted backup (optional)</div>
          <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>AES-GCM encryption with a PIN (PBKDF2 key derivation, Web Crypto). If you forget the PIN, the backup cannot be opened.</div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <input className="input" style={{ maxWidth: 200 }} type="password" inputMode="numeric" placeholder="Backup PIN (4+ characters)" value={pin} onChange={e => setPin(e.target.value)} />
            <button className="btn btn-ghost" disabled={busy} onClick={doEncrypted}><ShieldCheck size={15} /> Download encrypted</button>
          </div>
        </div>

        {msg && <div style={{ marginTop: 10, fontSize: 12, color: 'var(--success)' }}>{msg}</div>}
        {err && <div style={{ marginTop: 10, fontSize: 12, color: 'var(--danger)' }}>{err}</div>}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 10 }}><Upload size={16} style={{ verticalAlign: 'middle' }} /> Restore</h3>
        <input ref={fileRef} className="input" type="file" accept=".json,application/json" aria-label="Backup file" />
        <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          <input className="input" style={{ maxWidth: 200 }} type="password" inputMode="numeric" placeholder="PIN, if the backup is encrypted" value={restorePin} onChange={e => setRestorePin(e.target.value)} />
          <select className="select" style={{ width: 'auto' }} value={mode} onChange={e => setMode(e.target.value as 'merge' | 'replace')} aria-label="Restore mode">
            <option value="merge">Merge with current data</option>
            <option value="replace">Replace sections</option>
          </select>
          <button className="btn btn-primary" disabled={busy} onClick={doRestore}><Upload size={15} /> Restore from file</button>
        </div>
        <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 6 }}>Merge keeps your current data and adds items that are not there yet. Replace overwrites playlists, history, queues and similar data in the backup.</div>
        {restoreResult && (
          <div className="card" style={{ marginTop: 10, padding: 10, fontSize: 12 }}>
            <div style={{ color: 'var(--success)', fontWeight: 600 }}>{restoreResult.message}</div>
            {restoreResult.warnings.map((w, i) => <div key={i} style={{ color: '#f59e0b', marginTop: 4 }}>{w}</div>)}
          </div>
        )}
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 10 }}><Cloud size={16} style={{ verticalAlign: 'middle' }} /> Encrypted cloud backup (WebDAV)</h3>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 10 }}>
          Sends an encrypted copy (the same format as the encrypted export, using the PIN below) to a WebDAV address you control, such as your own Nextcloud, ownCloud or a NAS share. No PLAYORA account is needed. The server must allow cross-origin requests (CORS). Browsers block FTP, SMB and raw network sockets; see the Network page for those.
        </div>
        <div style={{ display: 'grid', gap: 8 }}>
          {KINDS.map(k => <div key={k.id} style={{ fontSize: 12, color: 'var(--fg-muted)' }}>• {k.label}: {k.note}</div>)}
        </div>
        <div style={{ display: 'grid', gap: 8, marginTop: 10, gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))' }}>
          <input className="input" placeholder="https://cloud.example.com/remote.php/dav/files/me/PLAYORA" value={davUrl} onChange={e => setDavUrl(e.target.value)} aria-label="WebDAV folder address" />
          <input className="input" placeholder="Username (optional)" value={davUser} onChange={e => setDavUser(e.target.value)} aria-label="WebDAV username" />
          <input className="input" type="password" placeholder="Password / app password" value={davPass} onChange={e => setDavPass(e.target.value)} aria-label="WebDAV password" />
        </div>
        <button className="btn btn-primary" style={{ marginTop: 10 }} disabled={busy} onClick={doCloud}><Cloud size={15} /> Upload encrypted backup</button>
        {davMsg && <div style={{ marginTop: 8, fontSize: 12, color: 'var(--success)' }}>{davMsg}</div>}
        {davErr && <div style={{ marginTop: 8, fontSize: 12, color: 'var(--danger)' }}>{davErr}</div>}
      </div>
    </div>
  )
}
