import { useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import {
  createOfferSession, acceptOfferCode, completeAnswerCode, TransferSession, itemFromPlaylistPayload, buildSharedPlaylistPayload,
  isPlaylistItemName, type ShareItem, type ReceivedItem, type TransferProgress, type SessionState, type SharedPlaylistPayload,
} from '../utils/transfer'
import { qrDataUrl } from '../utils/qr'
import { addSessionRoot } from '../utils/device'
import { downloadBlob } from '../utils/studio'
import { formatBytes } from '../utils/format'
import type { Playlist } from '../types'
import {
  Share2, Send, Download, QrCode, Pause, Play, XCircle, CheckCircle2, AlertTriangle, Users, Trash2, FolderOpen, ListMusic, Copy, Smartphone,
} from 'lucide-react'

export default function Share() {
  const tracks = useStore(s => s.tracks)
  const playlists = useStore(s => s.playlists)
  const transferHistory = useStore(s => s.transferHistory)
  const addTransferRecord = useStore(s => s.addTransferRecord)
  const clearTransferHistory = useStore(s => s.clearTransferHistory)
  const setPlaylistSharing = useStore(s => s.setPlaylistSharing)
  const addPlaylistSuggestion = useStore(s => s.addPlaylistSuggestion)
  const removePlaylistSuggestion = useStore(s => s.removePlaylistSuggestion)
  const acceptPlaylistSuggestion = useStore(s => s.acceptPlaylistSuggestion)
  const createPlaylist = useStore(s => s.createPlaylist)
  const addToPlaylist = useStore(s => s.addToPlaylist)

  // ---------- send side ----------
  const [outItems, setOutItems] = useState<ShareItem[]>([])
  const [sendSession, setSendSession] = useState<TransferSession | null>(null)
  const [offerCode, setOfferCode] = useState('')
  const [offerQr, setOfferQr] = useState<string | null>(null)
  const [answerInput, setAnswerInput] = useState('')
  const [sendState, setSendState] = useState<SessionState | 'idle'>('idle')
  const [sendProg, setSendProg] = useState<TransferProgress | null>(null)
  const [sendMsg, setSendMsg] = useState('')
  const [sendBusy, setSendBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const folderRef = useRef<HTMLInputElement>(null)

  // ---------- receive side ----------
  const [offerInput, setOfferInput] = useState('')
  const [recvSession, setRecvSession] = useState<TransferSession | null>(null)
  const [recvAnswer, setRecvAnswer] = useState('')
  const [recvQr, setRecvQr] = useState<string | null>(null)
  const [recvState, setRecvState] = useState<SessionState | 'idle'>('idle')
  const [recvProg, setRecvProg] = useState<TransferProgress | null>(null)
  const [received, setReceived] = useState<ReceivedItem[]>([])
  const [recvMsg, setRecvMsg] = useState('')
  const [recvBusy, setRecvBusy] = useState(false)

  // ---------- social ----------
  const [sugPlaylist, setSugPlaylist] = useState('')
  const [sugFrom, setSugFrom] = useState('')
  const [sugTrack, setSugTrack] = useState('')
  const [socialMsg, setSocialMsg] = useState('')

  const totalOut = useMemo(() => outItems.reduce((a, it) => a + it.blob.size, 0), [outItems])

  const addFiles = (files: FileList | null, withPath: boolean) => {
    if (!files) return
    const list: ShareItem[] = []
    Array.from(files).forEach(f => {
      const rel = withPath ? ((f as any).webkitRelativePath as string || f.name) : f.name
      list.push({ name: rel, mime: f.type || 'application/octet-stream', blob: f })
    })
    if (!list.length) return
    setOutItems(prev => [...prev, ...list])
    setSendMsg(`${list.length} item(s) added. Create a pairing code when you are ready.`)
  }

  const addPlaylistToOut = (playlistId: string) => {
    const p = playlists.find(x => x.id === playlistId)
    if (!p) { setSendMsg('Choose a playlist first.'); return }
    const list = p.trackIds.map(id => tracks.find(t => t.id === id)).filter(Boolean) as typeof tracks
    const payload = buildSharedPlaylistPayload(p, list)
    void itemFromPlaylistPayload(payload).then(item => {
      setOutItems(prev => [...prev, item])
      setSendMsg(`Playlist "${p.name}" (${list.length} track(s), permission ${payload.permission}) added to the send list.`)
    })
  }

  const createPairing = async () => {
    if (!outItems.length) { setSendMsg('Add files, a folder or a playlist first.'); return }
    setSendBusy(true); setSendMsg('')
    try {
      if (sendSession) { try { sendSession.close() } catch {} }
      setSendProg(null)
      const { session, code } = await createOfferSession({
        onState: s => setSendState(s),
        onProgress: p => setSendProg(p),
      })
      session.opened.then(() => setSendState('ready')).catch((e: any) => setSendMsg(e?.message || 'The connection did not open.'))
      setSendSession(session)
      setOfferCode(code)
      setOfferQr(qrDataUrl(code, 3))
      setSendState('connecting')
      setSendMsg('Pairing code ready. Show the QR code or send the text code to the other device, then paste its answer code below.')
    } catch (e: any) { setSendMsg('Could not create the pairing code: ' + (e?.message || 'unknown error')) }
    setSendBusy(false)
  }

  const connectAnswer = async () => {
    if (!sendSession) { setSendMsg('Create a pairing code first.'); return }
    if (!answerInput.trim()) { setSendMsg('Paste the answer code from the other device.'); return }
    setSendBusy(true); setSendMsg('')
    try {
      await completeAnswerCode(sendSession, answerInput)
      setSendMsg('Answer accepted. Wait for "Ready", then press Send.')
    } catch (e: any) { setSendMsg(e?.message || 'The answer code is not valid.') }
    setSendBusy(false)
  }

  const sendNow = async () => {
    if (!sendSession) return
    setSendBusy(true); setSendMsg('')
    const kind = outItems.length === 1 && isPlaylistItemName(outItems[0].name) ? 'playlist' : outItems.some(it => it.name.includes('/')) ? 'folder' : 'file'
    try {
      await sendSession.send(outItems)
      const size = outItems.reduce((a, it) => a + it.blob.size, 0)
      addTransferRecord({ name: outItems.length === 1 ? outItems[0].name : `${outItems.length} items`, kind, direction: 'sent', size, files: outItems.length, sha256: 'checked per file', verified: true, status: 'done' })
      setSendMsg(`Sent ${outItems.length} item(s). The other device checked every file with SHA-256.`)
    } catch (e: any) {
      const cancelled = sendSession.state === 'cancelled'
      addTransferRecord({ name: `${outItems.length} item(s)`, kind, direction: 'sent', size: totalOut, files: outItems.length, sha256: '', verified: false, status: cancelled ? 'cancelled' : 'failed' })
      setSendMsg(cancelled ? 'Transfer cancelled.' : 'Transfer failed: ' + (e?.message || 'unknown error'))
    }
    setSendBusy(false)
  }

  const resetSend = () => {
    try { sendSession?.close() } catch {}
    setSendSession(null); setOfferCode(''); setOfferQr(null); setAnswerInput(''); setSendState('idle'); setSendProg(null)
  }

  // ---------- receive ----------
  const acceptOffer = async () => {
    if (!offerInput.trim()) { setRecvMsg('Paste the pairing code from the sending device.'); return }
    setRecvBusy(true); setRecvMsg('')
    try {
      if (recvSession) { try { recvSession.close() } catch {} }
      setRecvProg(null)
      const { session, answer } = await acceptOfferCode(offerInput, {
        onState: s => setRecvState(s),
        onProgress: p => setRecvProg(p),
        onItem: item => {
          setReceived(prev => [...prev, item])
          addTransferRecord({
            name: item.name, kind: item.kind === 'playlist' ? 'playlist' : 'file', direction: 'received',
            size: item.blob.size, files: 1, sha256: item.sha256, verified: item.verified, status: item.verified ? 'done' : 'failed',
          })
          setRecvMsg(item.verified ? `Received "${item.name}" and the SHA-256 check passed.` : `Received "${item.name}" but the integrity check failed. Do not use this file.`)
        },
      })
      session.opened.then(() => setRecvState('ready')).catch((e: any) => setRecvMsg(e?.message || 'The connection closed.'))
      setRecvSession(session)
      setRecvAnswer(answer)
      setRecvQr(qrDataUrl(answer, 3))
      setRecvState('connecting')
      setRecvMsg('Answer code ready. Show it to the sending device, then wait. Received files will appear below.')
    } catch (e: any) { setRecvMsg('Could not accept this code: ' + (e?.message || 'invalid pairing code')) }
    setRecvBusy(false)
  }

  const addReceivedToLibrary = () => {
    const files = received.filter(r => r.kind === 'file' && !isPlaylistItemName(r.name)).map(r => new File([r.blob], r.name.split('/').pop() || r.name, { type: r.mime }))
    if (!files.length) { setRecvMsg('No received media files to add. Playlists use "Import playlist".'); return }
    const root = addSessionRoot(mediaOnlyFiles(files), { name: 'Received files' })
    setRecvMsg(root ? `Added ${root.name} to the library for this session. Audio and video files are ready in Music and Videos.` : 'No audio or video files were found in the received items.')
  }

  const importReceivedPlaylist = (item: ReceivedItem) => {
    void item.blob.text().then(text => {
      try {
        const data = JSON.parse(text) as SharedPlaylistPayload
        if (!data || data.app !== 'PLAYORA' || !Array.isArray(data.tracks)) throw new Error('bad file')
        const existing = playlists.find(p => p.name === data.name)
        const name = existing ? `${data.name} (shared)` : (data.name || 'Shared playlist')
        const id = createPlaylist(name)
        let matched = 0
        for (const ref of data.tracks) {
          const hit = tracks.find(t => t.name.toLowerCase() === String(ref.name || '').toLowerCase() && (!ref.artist || t.artist.toLowerCase() === String(ref.artist).toLowerCase()))
          if (hit) { addToPlaylist(id, hit.id); matched++ }
        }
        if (data.permission && data.permission !== 'view') setPlaylistSharing(id, { visibility: 'shared', sharePermission: data.permission })
        setRecvMsg(`Playlist "${name}" imported: ${matched} of ${data.tracks.length} track(s) matched your library. Tracks that are not on this device stay unmatched until you add them.`)
      } catch { setRecvMsg('This playlist file is damaged or is not a PLAYORA shared playlist.') }
    })
  }

  const copyText = async (text: string, what: string) => {
    try { await navigator.clipboard.writeText(text); setSendMsg(what + ' copied.') }
    catch { setSendMsg('Copy is blocked by the browser. Select the code text and copy it by hand.') }
  }

  // ---------- social helpers ----------
  const sharePlaylistFile = (p: Playlist) => {
    const list = p.trackIds.map(id => tracks.find(t => t.id === id)).filter(Boolean) as typeof tracks
    const payload = buildSharedPlaylistPayload(p, list)
    downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), (p.name || 'playlist').replace(/[\\/:*?"<>|]/g, '_') + '.playora-playlist.json')
    setSocialMsg(`Playlist "${p.name}" exported as a share file. Send it with PLAYORA Share or any file app.`)
  }
  const addSuggestion = () => {
    if (!sugPlaylist) { setSocialMsg('Choose a playlist.'); return }
    if (!sugTrack) { setSocialMsg('Choose a track to suggest.'); return }
    addPlaylistSuggestion(sugPlaylist, sugFrom.trim() || 'Guest', [sugTrack], 'Suggested from Share')
    setSocialMsg('Suggestion added. The playlist owner can accept or reject it below.')
  }

  const stateColor = (s: string) => s === 'error' || s === 'failed' ? '#ef4444' : s === 'done' || s === 'ready' ? 'var(--success)' : 'var(--fg-muted)'

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 6 }}><Share2 size={18} style={{ verticalAlign: 'middle' }} /> PLAYORA Share</h2>
      <p style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 12 }}>
        Transfer files, folders and playlists directly between two devices with a WebRTC data channel. No account and no upload server. Both devices must be on the same Wi-Fi or network for the local connection. Pair with a QR code or a text code. Every file is checked with SHA-256 on arrival.
      </p>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(300px,1fr))', marginBottom: 14 }}>
        {/* SEND */}
        <div className="card">
          <h3 style={{ fontSize: 15, marginBottom: 8 }}><Send size={15} style={{ verticalAlign: 'middle' }} /> Send from this device</h3>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <button className="btn btn-primary" onClick={() => fileRef.current?.click()}><Download size={14} /> Add files</button>
            <input ref={fileRef} type="file" multiple style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }} onChange={e => { addFiles(e.target.files, false); e.target.value = '' }} />
            <button className="btn btn-ghost" onClick={() => folderRef.current?.click()}><FolderOpen size={14} /> Add folder</button>
            <input ref={folderRef} type="file" multiple style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }} {...({ webkitdirectory: '', directory: '' } as any)} onChange={e => { addFiles(e.target.files, true); e.target.value = '' }} />
          </div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <select className="select" style={{ maxWidth: 200 }} value="" onChange={e => { if (e.target.value) { addPlaylistToOut(e.target.value); e.target.value = '' } }} aria-label="Add a playlist to the send list">
              <option value="">Add a playlist…</option>
              {playlists.map(p => <option key={p.id} value={p.id}>{p.name} ({p.trackIds.length})</option>)}
            </select>
          </div>
          {outItems.length > 0 && (
            <div style={{ marginBottom: 8 }}>
              <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 4 }}>{outItems.length} item(s), {formatBytes(totalOut)}</div>
              {outItems.map((it, i) => (
                <div key={i} className="row" style={{ gap: 6, fontSize: 12, padding: '2px 0' }}>
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{isPlaylistItemName(it.name) ? <ListMusic size={12} style={{ verticalAlign: 'middle' }} /> : null} {it.name}</span>
                  <span style={{ color: 'var(--fg-muted)' }}>{formatBytes(it.blob.size)}</span>
                  <button className="btn-icon" style={{ padding: 2 }} aria-label={'Remove ' + it.name} onClick={() => setOutItems(prev => prev.filter((_, k) => k !== i))}><Trash2 size={12} /></button>
                </div>
              ))}
            </div>
          )}
          <button className="btn btn-primary" disabled={sendBusy || !outItems.length} onClick={() => void createPairing()}><QrCode size={15} /> {sendSession ? 'Make new pairing code' : 'Create pairing code'}</button>
          {offerCode && (
            <div style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>Step 1 · Show this to the other device</div>
              {offerQr && <img src={offerQr} alt="Pairing QR code" style={{ width: 190, height: 190, borderRadius: 8, background: '#fff', display: 'block', marginBottom: 6 }} />}
              {!offerQr && <div style={{ fontSize: 11, color: '#f59e0b', marginBottom: 6 }}>The code is too long for a QR image here. Copy the text code and send it to the other device instead.</div>}
              <textarea className="input" readOnly value={offerCode} rows={3} style={{ fontSize: 10, marginBottom: 6 }} aria-label="Pairing code" />
              <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                <button className="btn btn-ghost" style={{ padding: '5px 10px', fontSize: 11 }} onClick={() => void copyText(offerCode, 'Pairing code')}><Copy size={12} /> Copy code</button>
                <span style={{ fontSize: 11, color: stateColor(sendState) }}>State: {sendState}</span>
              </div>
              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Step 2 · Paste the answer code from the other device</div>
              <textarea className="input" value={answerInput} onChange={e => setAnswerInput(e.target.value)} rows={2} placeholder="Paste answer code here" style={{ fontSize: 10, marginBottom: 6 }} aria-label="Answer code" />
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <button className="btn btn-ghost" disabled={sendBusy || !answerInput.trim()} onClick={() => void connectAnswer()}>Connect</button>
                <button className="btn btn-primary" disabled={sendBusy || sendState !== 'ready'} onClick={() => void sendNow()}><Send size={13} /> Send {outItems.length} item(s)</button>
                {sendState === 'sending' && <button className="btn btn-ghost" onClick={() => sendSession?.pause()}><Pause size={13} /> Pause</button>}
                {sendState === 'paused' && <button className="btn btn-ghost" onClick={() => sendSession?.resume()}><Play size={13} /> Resume</button>}
                {(sendState === 'sending' || sendState === 'paused' || sendState === 'connecting' || sendState === 'ready') && <button className="btn btn-ghost" onClick={() => sendSession?.cancel()}><XCircle size={13} /> Cancel</button>}
                <button className="btn btn-ghost" onClick={resetSend}>Close</button>
              </div>
              {sendProg && (sendState === 'sending' || sendState === 'paused' || sendState === 'done') && (
                <div style={{ marginTop: 8 }}>
                  <div style={{ height: 6, background: 'var(--bg-hover)', borderRadius: 999, overflow: 'hidden' }}><div style={{ height: '100%', width: Math.round((sendProg.sent / Math.max(1, sendProg.total)) * 100) + '%', background: 'linear-gradient(90deg,var(--accent),var(--accent-2))' }} /></div>
                  <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 3 }}>{Math.round((sendProg.sent / Math.max(1, sendProg.total)) * 100)}% · {sendProg.name} · {formatBytes(sendProg.sent)} of {formatBytes(sendProg.total)}</div>
                </div>
              )}
            </div>
          )}
          {sendMsg && <div style={{ marginTop: 8, fontSize: 12, color: 'var(--accent)' }}>{sendMsg}</div>}
        </div>

        {/* RECEIVE */}
        <div className="card">
          <h3 style={{ fontSize: 15, marginBottom: 8 }}><Smartphone size={15} style={{ verticalAlign: 'middle' }} /> Receive on this device</h3>
          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Step 1 · Paste the pairing code from the sending device (or scan its QR with the camera app)</div>
          <textarea className="input" value={offerInput} onChange={e => setOfferInput(e.target.value)} rows={3} placeholder="Paste pairing code here" style={{ fontSize: 10, marginBottom: 6 }} aria-label="Pairing code from the other device" />
          <button className="btn btn-primary" disabled={recvBusy || !offerInput.trim()} onClick={() => void acceptOffer()}><QrCode size={15} /> Accept & make answer code</button>
          {recvAnswer && (
            <div style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>Step 2 · Show this answer to the sending device</div>
              {recvQr && <img src={recvQr} alt="Answer QR code" style={{ width: 190, height: 190, borderRadius: 8, background: '#fff', display: 'block', marginBottom: 6 }} />}
              {!recvQr && <div style={{ fontSize: 11, color: '#f59e0b', marginBottom: 6 }}>The answer is too long for a QR image. Copy the text code and send it back.</div>}
              <textarea className="input" readOnly value={recvAnswer} rows={3} style={{ fontSize: 10, marginBottom: 6 }} aria-label="Answer code" />
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <button className="btn btn-ghost" style={{ padding: '5px 10px', fontSize: 11 }} onClick={() => { void copyText(recvAnswer, 'Answer code') }}><Copy size={12} /> Copy answer</button>
                <span style={{ fontSize: 11, color: stateColor(recvState) }}>State: {recvState}</span>
              </div>
              {recvProg && recvState === 'receiving' && (
                <div style={{ marginTop: 8 }}>
                  <div style={{ height: 6, background: 'var(--bg-hover)', borderRadius: 999, overflow: 'hidden' }}><div style={{ height: '100%', width: Math.round((recvProg.sent / Math.max(1, recvProg.total)) * 100) + '%', background: 'linear-gradient(90deg,var(--accent),var(--accent-2))' }} /></div>
                  <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 3 }}>Receiving {recvProg.name} · {formatBytes(recvProg.sent)} of {formatBytes(recvProg.total)}</div>
                </div>
              )}
            </div>
          )}
          {recvMsg && <div style={{ marginTop: 8, fontSize: 12, color: 'var(--accent)' }}>{recvMsg}</div>}
          {received.length > 0 && (
            <div style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
              <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                <strong style={{ fontSize: 13 }}>Received ({received.length})</strong>
                <button className="btn btn-ghost" style={{ padding: '5px 10px', fontSize: 11 }} onClick={addReceivedToLibrary}>Add files to library</button>
              </div>
              {received.map((it, i) => (
                <div key={i} className="row" style={{ gap: 6, padding: '4px 0', flexWrap: 'wrap' }}>
                  <span style={{ flex: 1, minWidth: 120, fontSize: 12, wordBreak: 'break-all' }}>{it.name}</span>
                  <span style={{ fontSize: 11, color: it.verified ? 'var(--success)' : '#ef4444' }}>{it.verified ? <CheckCircle2 size={13} style={{ verticalAlign: 'middle' }} /> : <AlertTriangle size={13} style={{ verticalAlign: 'middle' }} />} {formatBytes(it.blob.size)}</span>
                  {it.kind === 'playlist' ? (
                    <button className="btn btn-primary" style={{ padding: '5px 9px', fontSize: 11 }} onClick={() => importReceivedPlaylist(it)}>Import playlist</button>
                  ) : (
                    <button className="btn btn-ghost" style={{ padding: '5px 9px', fontSize: 11 }} onClick={() => downloadBlob(it.blob, it.name.split('/').pop() || it.name)}><Download size={12} /> Save</button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3 style={{ fontSize: 15, marginBottom: 8 }}><Users size={15} style={{ verticalAlign: 'middle' }} /> Shared playlists and collaboration</h3>
        {socialMsg && <div style={{ fontSize: 12, color: 'var(--accent)', marginBottom: 8 }}>{socialMsg}</div>}
        {playlists.length === 0 && <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>No playlists yet. Create one on the Playlists page.</div>}
        {playlists.map(p => (
          <div key={p.id} style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: 10, marginBottom: 8 }}>
            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ flex: 1, minWidth: 140 }}>
                <div style={{ fontWeight: 700, fontSize: 13 }}>{p.name} <span style={{ fontWeight: 400, color: 'var(--fg-muted)', fontSize: 11 }}>· {p.trackIds.length} track(s)</span></div>
                <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>Visibility: {p.visibility === 'shared' ? 'shared' : 'private'} · suggestions {p.suggestions?.length || 0}</div>
              </div>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <button className={'chip' + (p.visibility !== 'shared' ? ' active' : '')} onClick={() => setPlaylistSharing(p.id, { visibility: 'private' })}>Private</button>
                <button className={'chip' + (p.visibility === 'shared' ? ' active' : '')} onClick={() => setPlaylistSharing(p.id, { visibility: 'shared' })}>Shared</button>
                <select className="select" style={{ width: 'auto', fontSize: 12, padding: '5px 8px' }} value={p.sharePermission || 'view'} onChange={e => setPlaylistSharing(p.id, { sharePermission: e.target.value as Playlist['sharePermission'] })} aria-label={'Sharing permission for ' + p.name}>
                  <option value="view">Others: view only</option>
                  <option value="suggest">Others: can suggest</option>
                  <option value="edit">Others: can edit (collaborative)</option>
                </select>
                <button className="btn btn-ghost" style={{ padding: '5px 10px', fontSize: 11 }} onClick={() => sharePlaylistFile(p)}><Download size={12} /> Export share file</button>
              </div>
            </div>
            {(p.suggestions || []).length > 0 && (
              <div style={{ marginTop: 8 }}>
                {(p.suggestions || []).map(s => (
                  <div key={s.id} className="row" style={{ gap: 6, fontSize: 12, padding: '3px 0', flexWrap: 'wrap' }}>
                    <span style={{ flex: 1, minWidth: 140 }}>From <b>{s.from}</b>: {s.trackIds.map(id => tracks.find(t => t.id === id)?.name || 'removed track').join(', ')}</span>
                    <button className="btn btn-ghost" style={{ padding: '3px 8px', fontSize: 11 }} onClick={() => acceptPlaylistSuggestion(p.id, s.id)}><CheckCircle2 size={12} /> Accept</button>
                    <button className="btn btn-ghost" style={{ padding: '3px 8px', fontSize: 11 }} onClick={() => removePlaylistSuggestion(p.id, s.id)}>Reject</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
        {playlists.length > 0 && (
          <div style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
            <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>Add a suggestion to a playlist</div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <select className="select" style={{ maxWidth: 170 }} value={sugPlaylist} onChange={e => setSugPlaylist(e.target.value)} aria-label="Playlist for the suggestion">
                <option value="">Playlist…</option>
                {playlists.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <input className="input" style={{ maxWidth: 140 }} placeholder="Your name" value={sugFrom} onChange={e => setSugFrom(e.target.value)} />
              <select className="select" style={{ maxWidth: 200 }} value={sugTrack} onChange={e => setSugTrack(e.target.value)} aria-label="Track to suggest">
                <option value="">Track…</option>
                {tracks.slice(0, 500).map(t => <option key={t.id} value={t.id}>{t.name} — {t.artist}</option>)}
              </select>
              <button className="btn btn-primary" onClick={addSuggestion}>Suggest track</button>
            </div>
            <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 6 }}>
              Shared playlists travel as share files or with PLAYORA Share. A collaborative playlist can be sent with permission "can edit" so the other person can add tracks and send the updated playlist back. Live multi-device collaboration needs a backend server and is not included.
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <h3 style={{ fontSize: 15 }}>Transfer history ({transferHistory.length})</h3>
          {transferHistory.length > 0 && <button className="btn btn-ghost" style={{ padding: '5px 10px', fontSize: 11 }} onClick={clearTransferHistory}><Trash2 size={12} /> Clear history</button>}
        </div>
        {transferHistory.length === 0 && <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>No transfers yet.</div>}
        {transferHistory.slice(0, 30).map(t => (
          <div key={t.id} className="row" style={{ gap: 8, padding: '5px 0', borderBottom: '1px solid var(--border)', fontSize: 12, flexWrap: 'wrap' }}>
            <span style={{ color: stateColor(t.status) }}>{t.verified ? <CheckCircle2 size={13} style={{ verticalAlign: 'middle' }} /> : <AlertTriangle size={13} style={{ verticalAlign: 'middle' }} />}</span>
            <span style={{ flex: 1, minWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.direction === 'sent' ? 'Sent' : 'Received'} · {t.name}</span>
            <span style={{ color: 'var(--fg-muted)' }}>{t.kind} · {formatBytes(t.size)} · {t.verified ? 'SHA-256 checked' : t.status}</span>
            <span style={{ color: 'var(--fg-muted)' }}>{new Date(t.ts).toLocaleString()}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Keep only audio and video files so addSessionRoot accepts the selection. */
function mediaOnlyFiles(files: File[]): File[] {
  const exts = ['mp3', 'wav', 'flac', 'aac', 'ogg', 'oga', 'm4a', 'wma', 'opus', 'aiff', 'aif', 'alac', 'mid', 'midi', 'mp4', 'mkv', 'avi', 'mov', 'webm', 'm4v', '3gp', 'ts', 'm2ts', 'flv', 'wmv', 'ogv', 'srt', 'vtt']
  return files.filter(f => exts.includes((f.name.split('.').pop() || '').toLowerCase()))
}
