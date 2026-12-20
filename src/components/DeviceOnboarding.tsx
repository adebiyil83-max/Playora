import { useRef, useState } from 'react'
import { useStore } from '../store'
import { addFolderRootInteractive, addSessionRoot, supportsDirPicker } from '../utils/device'
import { nativeMediaSupported } from '../utils/nativeMedia'
import { FolderOpen, FileAudio, ShieldCheck, X } from 'lucide-react'

// First-run explanation of media access. Shown once, before any folder request.
export default function DeviceOnboarding() {
  const onboarded = useStore(s => s.settings.deviceOnboarded)
  const setSettings = useStore(s => s.setSettings)
  const folderRef = useRef<HTMLInputElement>(null)
  const filesRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  // In the Android app the media library is scanned directly, so no browser folder dialog is needed.
  if (onboarded || nativeMediaSupported()) return null

  const close = () => setSettings({ deviceOnboarded: true })

  const chooseFolder = async () => {
    setMsg('')
    if (!supportsDirPicker()) {
      setMsg('This browser cannot keep folder access. Pick the folder with the button below instead.')
      folderRef.current?.click()
      return
    }
    setBusy(true)
    try {
      await addFolderRootInteractive('folder')
      close()
    } catch (e: any) {
      if (e?.name !== 'AbortError') setMsg(e?.message || 'Could not open the folder.')
    }
    setBusy(false)
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal" style={{ maxWidth: 460 }}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <div className="row" style={{ gap: 8 }}>
            <FolderOpen size={20} color="var(--accent)" />
            <strong style={{ fontSize: 16 }}>Let PLAYORA find your music and videos</strong>
          </div>
          <button className="btn-icon" onClick={close} aria-label="Close"><X size={18} /></button>
        </div>
        <p style={{ fontSize: 13, color: 'var(--fg-muted)', marginBottom: 10 }}>
          PLAYORA can scan the music and video folders you allow. New files then appear in your library automatically, and you can browse, select and play them inside PLAYORA. No file is copied into a separate PLAYORA folder.
        </p>
        <div className="card" style={{ padding: 12, marginBottom: 12, fontSize: 12, color: 'var(--fg-muted)' }}>
          <div className="row" style={{ gap: 8, marginBottom: 6, alignItems: 'flex-start' }}>
            <ShieldCheck size={16} color="var(--success)" style={{ flexShrink: 0, marginTop: 2 }} />
            <span>In this web version your browser asks you to pick a folder (for example Music, Movies or an SD card folder). PLAYORA reads only the folders you pick and can keep that access on this device. Nothing is uploaded.</span>
          </div>
          <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
            <FileAudio size={16} color="var(--fg-muted)" style={{ flexShrink: 0, marginTop: 2 }} />
            <span>On Android and iOS, the native app asks for the media permission and uses the system media library instead. That needs the native build; see Implementation Status.</span>
          </div>
        </div>
        {msg && <div style={{ fontSize: 12, color: '#f59e0b', marginBottom: 10 }}>{msg}</div>}
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-primary" disabled={busy} onClick={chooseFolder}>
            <FolderOpen size={16} /> {busy ? 'Opening…' : 'Allow folder access'}
          </button>
          <button className="btn btn-ghost" onClick={() => { setMsg(''); filesRef.current?.click() }}>
            <FileAudio size={16} /> Select files instead
          </button>
          <button className="btn btn-ghost" onClick={close}>Not now</button>
        </div>
        <input
          ref={folderRef}
          type="file"
          multiple
          hidden
          // @ts-expect-error non-standard folder attributes
          webkitdirectory=""
          directory=""
          onChange={e => { if (addSessionRoot(e.target.files || [])) close(); e.target.value = '' }}
        />
        <input
          ref={filesRef}
          type="file"
          multiple
          hidden
          accept="audio/*,video/*,.srt,.vtt,.ass,.ssa"
          onChange={e => { if (addSessionRoot(e.target.files || [])) close(); e.target.value = '' }}
        />
      </div>
    </div>
  )
}
