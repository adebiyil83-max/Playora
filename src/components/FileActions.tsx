import { useState } from 'react'
import { useStore } from '../store'
import type { Track, VideoItem } from '../types'
import { formatTime, formatDuration, formatBytes } from '../utils/format'
import { nativeFileAction, nativeFilesAvailable, shareMediaFile, mimeOfName } from '../utils/fileActions'
import { seriesInfoOf, episodeLabel, videoCategoryOf } from '../utils/videoOrg'
import {
  MoreVertical, Music2, ListPlus, Share2, Pencil, Scissors, Info, X, Loader2, FolderLock,
  Trash2, Heart, Tags, ShieldCheck,
} from 'lucide-react'

type DialogState = { kind: string } | null

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fa-modal-backdrop" onClick={e => { e.stopPropagation(); onClose() }}>
      <div className="fa-modal" role="dialog" aria-label={title} onClick={e => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>{title}</h3>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Close dialog"><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

const CATEGORY_LABEL: Record<string, string> = { movie: 'Movie', series: 'Series', short: 'Short video' }

export function VideoActionsMenu({ video, onToast, startOpen, hideTrigger, onDismiss }: { video: VideoItem; onToast?: (m: string) => void; startOpen?: boolean; hideTrigger?: boolean; onDismiss?: () => void }) {
  const updateVideo = useStore(s => s.updateVideo)
  const removeVideo = useStore(s => s.removeVideo)
  const toggleFav = useStore(s => s.toggleFavoriteVideo)
  const playlists = useStore(s => s.playlists)
  const createPlaylist = useStore(s => s.createPlaylist)
  const addVideoToPlaylist = useStore(s => s.addVideoToPlaylist)
  const [open, setOpen] = useState(!!startOpen)
  const [dialog, setDialog] = useState<DialogState>(null)
  const [input, setInput] = useState('')
  const [trimStart, setTrimStart] = useState('0')
  const [trimEnd, setTrimEnd] = useState('0')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  const done = (m: string) => { setOpen(false); setDialog(null); setBusy(false); setMsg(''); onToast?.(m); if (startOpen) onDismiss?.() }
  const openDialog = (kind: string) => {
    setOpen(false); setMsg(''); setBusy(false); setDialog({ kind })
    if (kind === 'rename') setInput(video.fileName || video.name)
    if (kind === 'playlist') setInput('')
    if (kind === 'edit') { setTrimStart('0'); setTrimEnd(String(Math.floor(video.duration || 0))) }
  }
  const close = () => { if (busy) return; setDialog(null); setMsg(''); if (startOpen) onDismiss?.() }

  const share = async () => {
    setOpen(false)
    const m = await shareMediaFile({ uri: video.uri, url: video.url, name: video.fileName || video.name, mime: mimeOfName(video.fileName || video.name, 'video') })
    if (m) onToast?.(m)
    if (startOpen) onDismiss?.()
  }

  const lock = async () => {
    if (!video.uri) { setMsg('This file is not from the device media library, so it cannot be moved. Add the folder with storage access first.'); return }
    if (!nativeFilesAvailable()) { setMsg('Lock in Private Folder needs the Android app. It is not available in the browser.'); return }
    setBusy(true); setMsg('')
    const res = await nativeFileAction('private', { uri: video.uri, name: video.fileName || video.name })
    setBusy(false)
    if (!res.ok) { setMsg(res.error || 'The file could not be moved.'); return }
    updateVideo(video.id, {
      url: res.url || video.url, path: res.path || video.path, fileName: res.name || video.fileName,
      name: (res.name || video.fileName || video.name).replace(/\.[^.]+$/, ''), isPrivate: true, uri: undefined,
      thumbnail: null, addedAt: Date.now(),
    })
    done(`Moved to PLAYORA private storage: ${res.name || video.name}. The original file was removed from shared storage, so the gallery and other apps can no longer see it.`)
  }

  const del = async () => {
    setBusy(true); setMsg('')
    if (video.uri && nativeFilesAvailable()) {
      const res = await nativeFileAction('delete', { uri: video.uri })
      if (!res.ok) { setBusy(false); setMsg(res.error || 'Android did not delete the file. It may be protected by another app or on a read-only card.'); return }
    }
    removeVideo(video.id)
    done(`Deleted: ${video.name}`)
  }

  const rename = async () => {
    const next = input.trim()
    if (!next) { setMsg('Enter a file name.'); return }
    let fileName = next
    if (!/\./.test(fileName)) fileName += '.' + (video.format || 'mp4')
    if (fileName === (video.fileName || video.name)) { close(); return }
    setBusy(true); setMsg('')
    if (video.uri && nativeFilesAvailable()) {
      const res = await nativeFileAction('rename', { uri: video.uri, name: fileName })
      if (!res.ok) { setBusy(false); setMsg(res.error || 'Android did not rename the file.'); return }
      fileName = res.name || fileName
    } else if (video.uri) {
      setBusy(false); setMsg('Rename needs the Android app for device files.'); return
    }
    updateVideo(video.id, { name: fileName.replace(/\.[^.]+$/, ''), fileName })
    done(`Renamed to ${fileName}`)
  }

  const convert = async () => {
    if (!video.uri) { setMsg('Convert needs a file from the device media library.'); return }
    if (!nativeFilesAvailable()) { setMsg('Convert to MP3 needs the Android app. It is not available in the browser.'); return }
    setBusy(true); setMsg('Extracting the audio track…')
    const res = await nativeFileAction('convertAudio', { uri: video.uri, name: video.fileName || video.name })
    setBusy(false)
    if (!res.ok) { setMsg(res.error || 'The audio track could not be extracted.'); return }
    setMsg(res.message || `Audio saved: ${res.name || 'audio file'}. Saved in Music/PLAYORA.`)
  }

  const trim = async () => {
    if (!video.uri) { setMsg('Video editing needs a file from the device media library.'); return }
    if (!nativeFilesAvailable()) { setMsg('Video trimming is not available in the browser. Use the Android app build. On the web, the player has A-B Repeat, Zoom and screenshot tools.'); return }
    const start = Math.max(0, Number(trimStart) || 0)
    const end = Number(trimEnd) || 0
    if (end <= start || (video.duration > 0 && end > video.duration + 0.5)) { setMsg(`Enter a valid end time after the start time${video.duration > 0 ? ' (video length ' + formatDuration(video.duration, 'long') + ')' : ''}.`); return }
    setBusy(true); setMsg('Trimming and saving a copy…')
    const res = await nativeFileAction('trim', { uri: video.uri, startMs: Math.round(start * 1000), endMs: Math.round(end * 1000), name: video.fileName || video.name })
    setBusy(false)
    if (!res.ok) { setMsg(res.error || 'The video could not be trimmed.'); return }
    setMsg(res.message || `Trimmed copy saved: ${res.name || 'video file'}. Saved in Movies/PLAYORA.`)
  }

  const addVideoToPl = (playlistId: string) => {
    addVideoToPlaylist(playlistId, video.id)
    const p = playlists.find(x => x.id === playlistId)
    done(`Added "${video.name}" to playlist ${p?.name || input.trim()}`.trim())
  }

  const series = seriesInfoOf(video)
  const titles: Record<string, string> = { properties: 'Video properties', rename: 'Rename video', delete: 'Delete video', playlist: 'Add to Playlist', convert: 'Convert to MP3', edit: 'Edit video', lock: 'Lock in Private Folder' }

  return (
    <span className="row-menu-wrap" onClick={e => e.stopPropagation()}>
      {!hideTrigger && (
        <button type="button" className="btn-icon" onClick={e => { e.stopPropagation(); setOpen(v => !v) }} aria-label={'More actions for ' + video.name} aria-haspopup="menu" aria-expanded={open} title="More actions">
          <MoreVertical size={16} />
        </button>
      )}
      {open && startOpen && (
        <div className="fa-modal-backdrop" style={{ zIndex: 125 }} onClick={e => { e.stopPropagation(); setOpen(false); onDismiss?.() }} />
      )}
      {open && (
        <div className="action-menu" role="menu" onClick={e => e.stopPropagation()} style={startOpen ? { position: 'fixed', left: '50%', top: '50%', right: 'auto', bottom: 'auto', transform: 'translate(-50%, -50%)', zIndex: 130, minWidth: 240, maxHeight: '82vh', overflowY: 'auto' } : undefined}>
          <button type="button" role="menuitem" onClick={() => openDialog('lock')}><FolderLock size={15} /> Lock in Private Folder</button>
          <button type="button" role="menuitem" onClick={() => openDialog('convert')}><Music2 size={15} /> Convert to MP3</button>
          <button type="button" role="menuitem" onClick={() => openDialog('playlist')}><ListPlus size={15} /> Add to Playlist</button>
          <button type="button" role="menuitem" onClick={() => { setOpen(false); toggleFav(video.id); onToast?.(video.favorite ? 'Removed from favourites' : 'Added to favourites'); if (startOpen) onDismiss?.() }}><Heart size={15} fill={video.favorite ? 'currentColor' : 'none'} /> {video.favorite ? 'Remove from Favourites' : 'Add to Favourites'}</button>
          <button type="button" role="menuitem" onClick={() => void share()}><Share2 size={15} /> Share</button>
          <button type="button" role="menuitem" onClick={() => openDialog('rename')}><Pencil size={15} /> Rename</button>
          <button type="button" role="menuitem" onClick={() => openDialog('edit')}><Scissors size={15} /> Edit</button>
          <button type="button" role="menuitem" onClick={() => openDialog('properties')}><Info size={15} /> Properties</button>
          <button type="button" role="menuitem" className="danger" onClick={() => openDialog('delete')}><Trash2 size={15} /> Delete</button>
        </div>
      )}
      {dialog && (
        <Modal title={titles[dialog.kind] || 'Video'} onClose={close}>
          {dialog.kind === 'properties' && (
            <>
              <div className="fa-row"><span>File name</span><span>{video.fileName || video.name}</span></div>
              <div className="fa-row"><span>Title</span><span>{video.name}</span></div>
              <div className="fa-row"><span>Location</span><span>{video.isPrivate ? 'PLAYORA private storage (app only)' : (video.path || '—')}</span></div>
              <div className="fa-row"><span>Folder</span><span>{video.folder || '—'}</span></div>
              <div className="fa-row"><span>Format</span><span>{(video.format || 'Unknown').toUpperCase()}{video.fileName && video.fileName.includes('.') ? ' (.' + video.fileName.split('.').pop() + ')' : ''}</span></div>
              <div className="fa-row"><span>Size</span><span>{video.size ? formatBytes(video.size) : 'Unknown'}</span></div>
              <div className="fa-row"><span>Duration</span><span>{video.duration ? formatDuration(video.duration, 'long') : 'Unknown'}</span></div>
              <div className="fa-row"><span>Resolution</span><span>{video.width && video.height ? `${video.width}×${video.height}` : 'Unknown'}</span></div>
              <div className="fa-row"><span>Category</span><span>{CATEGORY_LABEL[videoCategoryOf(video)]}{series ? ' · ' + episodeLabel(video) : ''}</span></div>
              <div className="fa-row"><span>Added to PLAYORA</span><span>{video.addedAt ? new Date(video.addedAt).toLocaleString() : '—'}</span></div>
              <div className="fa-row"><span>Modified</span><span>{video.lastModified ? new Date(video.lastModified).toLocaleString() : '—'}</span></div>
              <div className="fa-row"><span>Last watched</span><span>{video.lastWatchedAt ? new Date(video.lastWatchedAt).toLocaleString() : '—'}</span></div>
              <div className="fa-row"><span>Private</span><span>{video.isPrivate ? 'Yes — app-private storage' : 'No'}</span></div>
            </>
          )}
          {dialog.kind === 'rename' && (
            <>
              <input className="input" style={{ width: '100%' }} value={input} onChange={e => setInput(e.target.value)} aria-label="New file name" placeholder="New file name" autoFocus />
              <div className="fa-note">Keep the file extension (for example .mp4). The file stays in the same place and stays playable.</div>
              <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                <button type="button" className="btn btn-ghost" onClick={close} disabled={busy}>Cancel</button>
                <button type="button" className="btn btn-primary" onClick={() => void rename()} disabled={busy}>{busy ? <Loader2 size={14} /> : <Pencil size={14} />} Rename</button>
              </div>
            </>
          )}
          {dialog.kind === 'delete' && (
            <>
              <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>Delete <strong>{video.fileName || video.name}</strong> from the phone and remove it from PLAYORA?</div>
              <div className="fa-warn">This deletes the file itself. You cannot undo it.</div>
              <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                <button type="button" className="btn btn-ghost" onClick={close} disabled={busy}>Cancel</button>
                <button type="button" className="btn btn-primary" style={{ background: '#dc2626', color: '#fff' }} onClick={() => void del()} disabled={busy}>{busy ? <Loader2 size={14} /> : <Trash2 size={14} />} Delete</button>
              </div>
            </>
          )}
          {dialog.kind === 'lock' && (
            <>
              <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>Move <strong>{video.fileName || video.name}</strong> into PLAYORA's app-private storage?</div>
              <div className="fa-note"><ShieldCheck size={12} style={{ verticalAlign: 'middle' }} /> PLAYORA copies the file into its own private folder (protected by Android app isolation) and deletes the original from shared storage. The gallery and other apps can no longer see it. The video stays in your PLAYORA library, and only PLAYORA can play it.</div>
              <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                <button type="button" className="btn btn-ghost" onClick={close} disabled={busy}>Cancel</button>
                <button type="button" className="btn btn-primary" onClick={() => void lock()} disabled={busy}>{busy ? <Loader2 size={14} /> : <FolderLock size={14} />} Lock in Private Folder</button>
              </div>
            </>
          )}
          {dialog.kind === 'playlist' && (
            <>
              {playlists.length === 0 ? <div className="fa-note">No playlists yet. Create one below.</div> : (
                <div style={{ display: 'grid', gap: 6, marginBottom: 10 }}>
                  {playlists.map(p => (
                    <button key={p.id} type="button" className="btn btn-ghost" style={{ justifyContent: 'flex-start' }} onClick={() => addVideoToPl(p.id)}>
                      <ListPlus size={14} /> {p.name} <span style={{ color: 'var(--fg-muted)', fontSize: 11 }}>· {(p.videoIds || []).length} videos</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="row" style={{ gap: 8 }}>
                <input className="input" style={{ flex: 1 }} placeholder="New playlist name" value={input} onChange={e => setInput(e.target.value)} aria-label="New playlist name" />
                <button type="button" className="btn btn-primary" disabled={!input.trim()} onClick={() => { const id = createPlaylist(input.trim()); addVideoToPl(id) }}>Create and add</button>
              </div>
            </>
          )}
          {dialog.kind === 'convert' && (
            <>
              <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>Extract the audio from <strong>{video.name}</strong> and save it as an audio file.</div>
              <div className="fa-note">PLAYORA copies the audio track without re-encoding, so the sound quality stays the same as in the video. The file is saved in Music/PLAYORA. If the video audio track is AAC (common in MP4), the saved file is M4A. If the track is MP3, it is saved as MP3. PLAYORA does not transcode AAC to MP3.</div>
              <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                <button type="button" className="btn btn-primary" onClick={() => void convert()} disabled={busy}>{busy ? <Loader2 size={14} /> : <Music2 size={14} />} Extract audio</button>
              </div>
            </>
          )}
          {dialog.kind === 'edit' && (
            <>
              <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>Trim a copy of <strong>{video.name}</strong>.</div>
              <div className="row" style={{ gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
                <label style={{ fontSize: 12 }}>Start (s) <input className="input" type="number" min={0} step={1} value={trimStart} onChange={e => setTrimStart(e.target.value)} style={{ width: 96, marginLeft: 4 }} /></label>
                <label style={{ fontSize: 12 }}>End (s) <input className="input" type="number" min={0} step={1} value={trimEnd} onChange={e => setTrimEnd(e.target.value)} style={{ width: 96, marginLeft: 4 }} /></label>
              </div>
              <div className="fa-note">PLAYORA saves a new file in Movies/PLAYORA and keeps the original. The trim starts at the nearest key frame, so the cut point can move by one or two seconds.</div>
              <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                <button type="button" className="btn btn-primary" onClick={() => void trim()} disabled={busy}>{busy ? <Loader2 size={14} /> : <Scissors size={14} />} Trim and save copy</button>
              </div>
            </>
          )}
          {msg && <div className="fa-note" style={{ color: 'var(--accent)' }} role="status">{msg}</div>}
        </Modal>
      )}
    </span>
  )
}

export function MusicActionsMenu({ track, onToast }: { track: Track; onToast?: (m: string) => void }) {
  const updateTrack = useStore(s => s.updateTrack)
  const removeTrack = useStore(s => s.removeTrack)
  const toggleFav = useStore(s => s.toggleFavoriteTrack)
  const playlists = useStore(s => s.playlists)
  const createPlaylist = useStore(s => s.createPlaylist)
  const addToPlaylist = useStore(s => s.addToPlaylist)
  const [open, setOpen] = useState(false)
  const [dialog, setDialog] = useState<DialogState>(null)
  const [input, setInput] = useState('')
  const [meta, setMeta] = useState({ title: '', artist: '', album: '' })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  const done = (m: string) => { setOpen(false); setDialog(null); setBusy(false); setMsg(''); onToast?.(m) }
  const openDialog = (kind: string) => {
    setOpen(false); setMsg(''); setBusy(false); setDialog({ kind })
    if (kind === 'rename') setInput(track.fileName || track.name)
    if (kind === 'playlist') setInput('')
    if (kind === 'metadata') setMeta({ title: track.name, artist: track.artist === 'Unknown Artist' ? '' : track.artist, album: track.album === 'Unknown Album' ? '' : track.album })
  }
  const close = () => { if (busy) return; setDialog(null); setMsg('') }

  const share = async () => {
    setOpen(false)
    const m = await shareMediaFile({ uri: track.uri, url: track.url, name: track.fileName || track.name, mime: mimeOfName(track.fileName || track.name, 'audio') })
    if (m) onToast?.(m)
  }

  const del = async () => {
    setBusy(true); setMsg('')
    if (track.uri && nativeFilesAvailable()) {
      const res = await nativeFileAction('delete', { uri: track.uri })
      if (!res.ok) { setBusy(false); setMsg(res.error || 'Android did not delete the file. It may be protected by another app or on a read-only card.'); return }
    }
    removeTrack(track.id)
    done(`Deleted: ${track.name}`)
  }

  const rename = async () => {
    const next = input.trim()
    if (!next) { setMsg('Enter a file name.'); return }
    let fileName = next
    if (!/\./.test(fileName)) fileName += '.' + (track.format || 'mp3')
    if (fileName === (track.fileName || track.name)) { close(); return }
    setBusy(true); setMsg('')
    if (track.uri && nativeFilesAvailable()) {
      const res = await nativeFileAction('rename', { uri: track.uri, name: fileName })
      if (!res.ok) { setBusy(false); setMsg(res.error || 'Android did not rename the file.'); return }
      fileName = res.name || fileName
    } else if (track.uri) {
      setBusy(false); setMsg('Rename needs the Android app for device files.'); return
    }
    updateTrack(track.id, { fileName, name: fileName.replace(/\.[^.]+$/, '') })
    done(`Renamed to ${fileName}`)
  }

  const saveMeta = async () => {
    const title = meta.title.trim() || track.name
    const artist = meta.artist.trim() || 'Unknown Artist'
    const album = meta.album.trim() || 'Unknown Album'
    setBusy(true); setMsg('')
    if (track.uri && nativeFilesAvailable()) {
      const res = await nativeFileAction('metadata', { uri: track.uri, title, artist, album })
      if (!res.ok) { setBusy(false); setMsg(res.error || 'Android did not update the tags in the file.'); return }
    }
    updateTrack(track.id, { name: title, artist, album })
    done('Song information updated.')
  }

  const addTrackToPl = (playlistId: string) => {
    addToPlaylist(playlistId, track.id)
    const p = playlists.find(x => x.id === playlistId)
    done(`Added "${track.name}" to playlist ${p?.name || input.trim()}`.trim())
  }

  const estBitrate = track.size && track.duration ? Math.round((track.size * 8) / track.duration / 1000) : 0
  const titles: Record<string, string> = { properties: 'Song properties', rename: 'Rename file', delete: 'Delete song', playlist: 'Add to Playlist', metadata: 'Edit song information' }

  return (
    <span className="row-menu-wrap" onClick={e => e.stopPropagation()}>
      <button type="button" className="btn-icon" onClick={e => { e.stopPropagation(); setOpen(v => !v) }} aria-label={'More actions for ' + track.name} aria-haspopup="menu" aria-expanded={open} title="More actions">
        <MoreVertical size={16} />
      </button>
      {open && (
        <div className="action-menu" role="menu" onClick={e => e.stopPropagation()}>
          <button type="button" role="menuitem" onClick={() => void share()}><Share2 size={15} /> Share</button>
          <button type="button" role="menuitem" onClick={() => openDialog('playlist')}><ListPlus size={15} /> Add to Playlist</button>
          <button type="button" role="menuitem" onClick={() => { setOpen(false); toggleFav(track.id); onToast?.(track.favorite ? 'Removed from favourites' : 'Added to favourites') }}><Heart size={15} /> {track.favorite ? 'Remove from Favourites' : 'Add to Favourites'}</button>
          <button type="button" role="menuitem" onClick={() => openDialog('metadata')}><Tags size={15} /> Edit song information</button>
          <button type="button" role="menuitem" onClick={() => openDialog('rename')}><Pencil size={15} /> Rename</button>
          <button type="button" role="menuitem" onClick={() => openDialog('properties')}><Info size={15} /> Properties</button>
          <button type="button" role="menuitem" className="danger" onClick={() => openDialog('delete')}><Trash2 size={15} /> Delete</button>
        </div>
      )}
      {dialog && (
        <Modal title={titles[dialog.kind] || 'Song'} onClose={close}>
          {dialog.kind === 'properties' && (
            <>
              <div className="fa-row"><span>Song title</span><span>{track.name}</span></div>
              <div className="fa-row"><span>Artist</span><span>{track.artist}</span></div>
              <div className="fa-row"><span>Album</span><span>{track.album}</span></div>
              <div className="fa-row"><span>Duration</span><span>{track.duration ? formatTime(track.duration) : 'Unknown'}</span></div>
              <div className="fa-row"><span>Format</span><span>{(track.format || 'Unknown').toUpperCase()}{track.fileName && track.fileName.includes('.') ? ' (.' + track.fileName.split('.').pop() + ')' : ''}</span></div>
              <div className="fa-row"><span>File size</span><span>{track.size ? formatBytes(track.size) : 'Unknown'}</span></div>
              <div className="fa-row"><span>File location</span><span>{track.path || '—'}</span></div>
              <div className="fa-row"><span>Bitrate (estimated)</span><span>{estBitrate ? `~${estBitrate} kbps (from file size and duration)` : 'Unknown'}</span></div>
              <div className="fa-row"><span>Added to PLAYORA</span><span>{track.addedAt ? new Date(track.addedAt).toLocaleString() : '—'}</span></div>
              <div className="fa-row"><span>Modified</span><span>{track.lastModified ? new Date(track.lastModified).toLocaleString() : '—'}</span></div>
              <div className="fa-row"><span>Favourite</span><span>{track.favorite ? 'Yes' : 'No'}</span></div>
            </>
          )}
          {dialog.kind === 'rename' && (
            <>
              <input className="input" style={{ width: '100%' }} value={input} onChange={e => setInput(e.target.value)} aria-label="New file name" placeholder="New file name" autoFocus />
              <div className="fa-note">Keep the file extension (for example .mp3). The file stays in the same place and stays playable.</div>
              <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                <button type="button" className="btn btn-ghost" onClick={close} disabled={busy}>Cancel</button>
                <button type="button" className="btn btn-primary" onClick={() => void rename()} disabled={busy}>{busy ? <Loader2 size={14} /> : <Pencil size={14} />} Rename</button>
              </div>
            </>
          )}
          {dialog.kind === 'delete' && (
            <>
              <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>Delete <strong>{track.fileName || track.name}</strong> from the phone and remove it from PLAYORA?</div>
              <div className="fa-warn">This deletes the file itself. You cannot undo it.</div>
              <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                <button type="button" className="btn btn-ghost" onClick={close} disabled={busy}>Cancel</button>
                <button type="button" className="btn btn-primary" style={{ background: '#dc2626', color: '#fff' }} onClick={() => void del()} disabled={busy}>{busy ? <Loader2 size={14} /> : <Trash2 size={14} />} Delete</button>
              </div>
            </>
          )}
          {dialog.kind === 'playlist' && (
            <>
              {playlists.length === 0 ? <div className="fa-note">No playlists yet. Create one below.</div> : (
                <div style={{ display: 'grid', gap: 6, marginBottom: 10 }}>
                  {playlists.map(p => (
                    <button key={p.id} type="button" className="btn btn-ghost" style={{ justifyContent: 'flex-start' }} onClick={() => addTrackToPl(p.id)}>
                      <ListPlus size={14} /> {p.name} <span style={{ color: 'var(--fg-muted)', fontSize: 11 }}>· {p.trackIds.length} songs</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="row" style={{ gap: 8 }}>
                <input className="input" style={{ flex: 1 }} placeholder="New playlist name" value={input} onChange={e => setInput(e.target.value)} aria-label="New playlist name" />
                <button type="button" className="btn btn-primary" disabled={!input.trim()} onClick={() => { const id = createPlaylist(input.trim()); addTrackToPl(id) }}>Create and add</button>
              </div>
            </>
          )}
          {dialog.kind === 'metadata' && (
            <>
              <div className="col" style={{ gap: 8 }}>
                <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Title<input className="input" style={{ width: '100%', marginTop: 4 }} value={meta.title} onChange={e => setMeta(m => ({ ...m, title: e.target.value }))} aria-label="Song title" /></label>
                <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Artist<input className="input" style={{ width: '100%', marginTop: 4 }} value={meta.artist} onChange={e => setMeta(m => ({ ...m, artist: e.target.value }))} aria-label="Artist" /></label>
                <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Album<input className="input" style={{ width: '100%', marginTop: 4 }} value={meta.album} onChange={e => setMeta(m => ({ ...m, album: e.target.value }))} aria-label="Album" /></label>
              </div>
              <div className="fa-note">PLAYORA updates the library and the Android media database. Some audio formats (for example WAV) cannot store tags in the file itself.</div>
              <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                <button type="button" className="btn btn-primary" onClick={() => void saveMeta()} disabled={busy}>{busy ? <Loader2 size={14} /> : <Tags size={14} />} Save changes</button>
              </div>
            </>
          )}
          {msg && <div className="fa-note" style={{ color: 'var(--accent)' }} role="status">{msg}</div>}
        </Modal>
      )}
    </span>
  )
}
