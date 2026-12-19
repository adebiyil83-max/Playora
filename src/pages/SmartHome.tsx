import { useEffect, useState } from 'react'
import { QrCode, Wifi, Tv, Smartphone } from 'lucide-react'

export default function SmartHome() {
  const [room, setRoom] = useState('playora-room')
  const [messages, setMessages] = useState<string[]>([])
  const [bc, setBc] = useState<BroadcastChannel | null>(null)

  useEffect(() => {
    const c = new BroadcastChannel(room)
    c.onmessage = (e) => setMessages(m => [...m, String(e.data)].slice(-20))
    setBc(c)
    return () => c.close()
  }, [room])

  const send = (cmd: string) => bc?.postMessage(cmd)

  const qrData = `playora://pair?room=${encodeURIComponent(room)}`
  // simple QR via external service (informational)
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(qrData)}`

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 16 }}>PLAYORA Smart Home</h2>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><QrCode size={16} style={{ verticalAlign: 'middle' }} /> Device pairing (QR)</h3>
        <div className="row" style={{ gap: 12, alignItems: 'center' }}>
          <img src={qrUrl} alt="QR" style={{ width: 180, height: 180, borderRadius: 8 }} />
          <div>
            <div style={{ fontSize: 13 }}>Room: <b>{room}</b></div>
            <input className="input" value={room} onChange={e => setRoom(e.target.value)} style={{ marginTop: 8, width: 200 }} />
            <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 6 }}>Scan to pair another tab/device on same origin.</div>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Wifi size={16} style={{ verticalAlign: 'middle' }} /> Remote control (same-origin tabs)</h3>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {['play','pause','next','prev','vol+','vol-'].map(c => (
            <button key={c} className="btn btn-ghost" onClick={() => send(c)}>{c}</button>
          ))}
        </div>
        <div style={{ marginTop: 8, maxHeight: 120, overflowY: 'auto', fontSize: 12, color: 'var(--fg-muted)' }}>
          {messages.map((m,i) => <div key={i}>{m}</div>)}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Tv size={16} style={{ verticalAlign: 'middle' }} /> Casting / DLNA / media servers</h3>
        <p style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
          Smart TV casting, DLNA/UPnP discovery and media server browsing require native platform APIs or a companion app. Web has the Remote Playback API on some browsers (experimental). This module provides cross-tab remote control and QR pairing; full device casting is platform-gated.
        </p>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 8 }}><Smartphone size={16} style={{ verticalAlign: 'middle' }} /> Cross-device playback</h3>
        <p style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
          Use Export/Import backup in Security to move your library between devices. Cloud sync requires a backend (not bundled).
        </p>
      </div>
    </div>
  )
}