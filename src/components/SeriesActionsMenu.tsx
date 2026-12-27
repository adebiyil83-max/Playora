import { useMemo, useState } from 'react'
import { useStore } from '../store'
import type { SeriesGroup } from '../utils/videoOrg'
import { episodeLabel, seriesInfoOf } from '../utils/videoOrg'
import { formatBytes, formatDuration } from '../utils/format'
import { nativeFileAction, nativeFilesAvailable, shareMediaFile, mimeOfName } from '../utils/fileActions'
import {
  Share2, ListPlus, Heart, Pencil, Info, Trash2, X, Loader2, ChevronLeft, Check, Film,
} from 'lucide-react'

type View = 'menu' | 'share' | 'playlist' | 'rename' | 'properties' | 'delete'

/**
 * Hold-to-open action menu for a whole series (Videos -> Series).
 * Shares selected episodes, adds all episodes to a playlist or favourites, renames the series,
 * shows series properties and deletes the series from the phone (with Android permissions).
 */
export default function SeriesActionsMenu({ series, onDismiss, onToast }: {
  series: SeriesGroup
  onDismiss: () => void
  onToast: (m: string) => void
}) {
  const playlists = useStore(s => s.playlists)
  const createPlaylist = useStore(s => s.createPlaylist)
  const addVideoToPlaylist = useStore(s => s.addVideoToPlaylist)
  const toggleFav = useStore(s => s.toggleFavoriteVideo)
  const updateVideo = useStore(s => s.updateVideo)
  const removeVideo = useStore(s => s.removeVideo)
  const [view, setView] = useState<View>('menu')
  const [selected, setSelected] = useState<Set<string>>(() => new Set(series.videos.map(v => v.id)))
  const [playlistName, setPlaylistName] = useState('')
  const [renameTo, setRenameTo] = useState(series.name)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [progress, setProgress] = useState('')

  const totalSize = useMemo(() => series.videos.reduce((n, v) => n + (v.size || 0), 0), [series.videos])
  const unknownSizes = useMemo(() => series.videos.filter(v => !v.size).length, [series.videos])
  const totalDuration = useMemo(() => series.videos.reduce((n, v) => n + (v.duration || 0), 0), [series.videos])
  const folders = useMemo(() => Array.from(new Set(series.videos.map(v => v.folder).filter(Boolean))), [series.videos])
  const formats = useMemo(() => Array.from(new Set(series.videos.map(v => (v.format || '').toUpperCase()).filter(Boolean))), [series.videos])
  const allFav = series.videos.length > 0 && series.videos.every(v => v.favorite)

  const finish = (m: string) => { setBusy(false); setProgress(''); setMsg(''); onToast(m); onDismiss() }
  const close = () => { if (busy) return; onDismiss() }

  const toggle = (id: string) => {
    if (busy) return
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  const shareSelected = async () => {
    if (busy) return
    const picked = series.videos.filter(v => selected.has(v.id))
    if (!picked.length) { setMsg('Select at least one episode to share.'); return }
    setBusy(true); setMsg('')
    let shared = 0
    const errors: string[] = []
    for (let i = 0; i < picked.length; i++) {
      const v = picked[i]
      setProgress(`Sharing episode ${i + 1} of ${picked.length}…`)
      const m = await shareMediaFile({ uri: v.uri, url: v.url, name: v.fileName || v.name, mime: mimeOfName(v.fileName || v.name, 'video'), text: `${series.name} — ${episodeLabel(v)}` })
      if (m && !/needs the Android app|could not|not available/i.test(m)) shared++
      else if (m) errors.push(m)
    }
    if (shared === 0 && errors.length) { setBusy(false); setProgress(''); setMsg(errors[0]); return }
    finish(shared > 1
      ? `Shared ${shared} episode files.`
      : `Share sheet opened for ${shared || picked.length} episode${(shared || picked.length) === 1 ? '' : 's'}.`)
  }

  const addToFavourites = () => {
    const add = !allFav
    for (const v of series.videos) {
      if (v.favorite !== add) toggleFav(v.id)
    }
    finish(add ? `Added ${series.videos.length} episode${series.videos.length === 1 ? '' : 's'} to favourites.` : `Removed ${series.videos.length} episode${series.videos.length === 1 ? '' : 's'} from favourites.`)
  }

  const addToPlaylist = (playlistId: string) => {
    for (const v of series.videos) addVideoToPlaylist(playlistId, v.id)
    const p = playlists.find(x => x.id === playlistId)
    finish(`Added ${series.videos.length} episode${series.videos.length === 1 ? '' : 's'} to ${p?.name || playlistName.trim()}.`)
  }

  const renameSeries = async () => {
    const next = renameTo.trim()
    if (!next) { setMsg('Enter a series name.'); return }
    if (next === series.name) { close(); return }
    if (busy) return
    setBusy(true); setMsg('')
    let changed = 0
    const errors: string[] = []
    for (let i = 0; i < series.videos.length; i++) {
      const v = series.videos[i]
      setProgress(`Renaming episode ${i + 1} of ${series.videos.length}…`)
      const info = seriesInfoOf(v)
      const ext = (v.fileName || v.name).includes('.') ? '.' + (v.fileName || v.name).split('.').pop() : '.' + (v.format || 'mp4')
      const ep = info ? `S${String(info.season).padStart(2, '0')}E${String(info.episode).padStart(2, '0')}${info.episodeTitle ? ' - ' + info.episodeTitle : ''}` : v.name
      const base = `${next} ${ep}`.replace(/[\\/:*?"<>|]/g, '_').trim()
      let fileName = base + ext
      if (v.uri) {
        if (!nativeFilesAvailable()) {
          // Browser: the library name changes, the real device file stays unchanged.
          updateVideo(v.id, { name: base, fileName })
          changed++
          continue
        }
        const res = await nativeFileAction('rename', { uri: v.uri, name: fileName })
        if (!res.ok) { errors.push(res.error || 'Android did not rename ' + v.name); continue }
        fileName = res.name || fileName
      }
      updateVideo(v.id, { name: base, fileName })
      changed++
    }
    if (changed === 0) { setBusy(false); setProgress(''); setMsg(errors[0] || 'No episode was renamed.'); return }
    finish(`Renamed ${changed} episode${changed === 1 ? '' : 's'} to ${next}.${errors.length ? ` ${errors.length} could not be renamed.` : ''}`)
  }

  const deleteSeries = async () => {
    if (busy) return
    setBusy(true); setMsg('')
    let removed = 0
    const errors: string[] = []
    for (let i = 0; i < series.videos.length; i++) {
      const v = series.videos[i]
      setProgress(`Deleting episode ${i + 1} of ${series.videos.length}…`)
      if (v.uri) {
        if (!nativeFilesAvailable()) { errors.push('Deleting device files needs the Android app.'); continue }
        const res = await nativeFileAction('delete', { uri: v.uri, name: v.fileName || v.name })
        if (!res.ok) { errors.push(res.error || 'Android did not delete ' + v.name); continue }
      }
      removeVideo(v.id)
      removed++
    }
    if (removed === 0) { setBusy(false); setProgress(''); setMsg(errors[0] || 'No episode was deleted.'); return }
    finish(`Deleted ${removed} episode${removed === 1 ? '' : 's'}.${errors.length ? ` ${errors.length} could not be deleted.` : ''}`)
  }

  const title = view === 'menu' ? series.name
    : view === 'share' ? 'Share series'
      : view === 'playlist' ? 'Add series to Playlist'
        : view === 'rename' ? 'Rename series'
          : view === 'delete' ? 'Delete series' : 'Series properties'

  return (
    <div className="fa-modal-backdrop" onClick={e => { e.stopPropagation(); close() }}>
      <div className="fa-modal" role="dialog" aria-label={title} onClick={e => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <div className="row" style={{ gap: 6, minWidth: 0 }}>
            {view !== 'menu' && (
              <button type="button" className="btn-icon" onClick={() => { if (!busy) { setView('menu'); setMsg('') } }} aria-label="Back to series actions"><ChevronLeft size={16} /></button>
            )}
            <h3 style={{ margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</h3>
          </div>
          <button type="button" className="btn-icon" onClick={close} disabled={busy} aria-label="Close dialog"><X size={16} /></button>
        </div>

        {view === 'menu' && (
          <div className="col" style={{ gap: 6 }}>
            <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 4 }}>
              {series.seasons.length} season{series.seasons.length === 1 ? '' : 's'} · {series.videos.length} episode{series.videos.length === 1 ? '' : 's'} · {series.watchedCount} watched
            </div>
            <button type="button" className="btn btn-ghost" style={{ justifyContent: 'flex-start' }} onClick={() => setView('share')}><Share2 size={15} /> Share…</button>
            <button type="button" className="btn btn-ghost" style={{ justifyContent: 'flex-start' }} onClick={() => setView('playlist')}><ListPlus size={15} /> Add to Playlist</button>
            <button type="button" className="btn btn-ghost" style={{ justifyContent: 'flex-start' }} onClick={addToFavourites}><Heart size={15} fill={allFav ? 'currentColor' : 'none'} /> {allFav ? 'Remove from Favourites' : 'Add to Favourites'}</button>
            <button type="button" className="btn btn-ghost" style={{ justifyContent: 'flex-start' }} onClick={() => setView('rename')}><Pencil size={15} /> Rename</button>
            <button type="button" className="btn btn-ghost" style={{ justifyContent: 'flex-start' }} onClick={() => setView('properties')}><Info size={15} /> Properties</button>
            <button type="button" className="btn btn-ghost" style={{ justifyContent: 'flex-start', color: '#f87171' }} onClick={() => setView('delete')}><Trash2 size={15} /> Delete</button>
          </div>
        )}

        {view === 'share' && (
          <>
            <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>Choose the episodes to share from <strong>{series.name}</strong>.</div>
            <div className="fa-note">Android shares the selected episode files through the share sheet. A whole folder cannot be attached to a share sheet, so select all episodes to share each file.</div>
            <div className="row" style={{ gap: 8, margin: '8px 0' }}>
              <button type="button" className="btn btn-ghost" style={{ padding: '5px 10px', fontSize: 12 }} onClick={() => setSelected(new Set(series.videos.map(v => v.id)))}>Select all</button>
              <button type="button" className="btn btn-ghost" style={{ padding: '5px 10px', fontSize: 12 }} onClick={() => setSelected(new Set())}>Clear</button>
              <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{selected.size} of {series.videos.length} selected</span>
            </div>
            <div style={{ display: 'grid', gap: 4, maxHeight: 240, overflowY: 'auto', marginBottom: 10 }}>
              {series.videos.map(v => {
                const on = selected.has(v.id)
                return (
                  <button key={v.id} type="button" className="row" onClick={() => toggle(v.id)} aria-pressed={on}
                    style={{ gap: 8, padding: '7px 8px', borderRadius: 8, border: '1px solid var(--border)', background: on ? 'var(--accent-glow)' : 'transparent', textAlign: 'left' }}>
                    <span style={{ width: 18, height: 18, borderRadius: 5, display: 'grid', placeItems: 'center', border: '1px solid var(--border)', background: on ? 'var(--accent)' : 'transparent', color: 'var(--accent-ink)', flexShrink: 0 }}>{on && <Check size={12} />}</span>
                    <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{episodeLabel(v)} · {v.fileName || v.name}</span>
                  </button>
                )
              })}
            </div>
            <button type="button" className="btn btn-primary" disabled={busy || selected.size === 0} onClick={() => void shareSelected()}>
              {busy ? <Loader2 size={14} className="spin" /> : <Share2 size={14} />} {busy ? (progress || 'Sharing…') : `Share selected (${selected.size})`}
            </button>
          </>
        )}

        {view === 'playlist' && (
          <>
            <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>Add all {series.videos.length} episode{series.videos.length === 1 ? '' : 's'} of <strong>{series.name}</strong> to a playlist.</div>
            {playlists.length === 0 ? <div className="fa-note">No playlists yet. Create one below.</div> : (
              <div style={{ display: 'grid', gap: 6, margin: '10px 0' }}>
                {playlists.map(p => (
                  <button key={p.id} type="button" className="btn btn-ghost" style={{ justifyContent: 'flex-start' }} onClick={() => addToPlaylist(p.id)}>
                    <ListPlus size={14} /> {p.name} <span style={{ color: 'var(--fg-muted)', fontSize: 11 }}>· {(p.videoIds || []).length} videos</span>
                  </button>
                ))}
              </div>
            )}
            <div className="row" style={{ gap: 8 }}>
              <input className="input" style={{ flex: 1 }} placeholder="New playlist name" value={playlistName} onChange={e => setPlaylistName(e.target.value)} aria-label="New playlist name" />
              <button type="button" className="btn btn-primary" disabled={!playlistName.trim()} onClick={() => { const id = createPlaylist(playlistName.trim()); addToPlaylist(id) }}>Create and add</button>
            </div>
          </>
        )}

        {view === 'rename' && (
          <>
            <input className="input" style={{ width: '100%' }} value={renameTo} onChange={e => setRenameTo(e.target.value)} aria-label="New series name" placeholder="Series name" autoFocus disabled={busy} />
            <div className="fa-note">
              Each episode keeps its season and episode number, for example “{renameTo.trim() || 'New Series'} S01E01”. On Android, files from the device library are renamed in place when storage permission allows it. In the browser, only the PLAYORA library name changes.
            </div>
            <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
              <button type="button" className="btn btn-ghost" onClick={close} disabled={busy}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={() => void renameSeries()} disabled={busy || !renameTo.trim()}>
                {busy ? <Loader2 size={14} className="spin" /> : <Pencil size={14} />} {busy ? (progress || 'Renaming…') : 'Rename series'}
              </button>
            </div>
          </>
        )}

        {view === 'properties' && (
          <>
            <div className="fa-row"><span>Series title</span><span>{series.name}</span></div>
            <div className="fa-row"><span>Seasons</span><span>{series.seasons.length} ({series.seasons.map(s => 'Season ' + s.season).join(', ')})</span></div>
            <div className="fa-row"><span>Episodes</span><span>{series.videos.length}</span></div>
            <div className="fa-row"><span>Watched</span><span>{series.watchedCount} of {series.videos.length}</span></div>
            <div className="fa-row"><span>Total duration</span><span>{totalDuration > 0 ? formatDuration(totalDuration, 'long') : 'Unknown'}</span></div>
            <div className="fa-row"><span>Storage size</span><span>{totalSize > 0 ? formatBytes(totalSize) + (unknownSizes ? ` + ${unknownSizes} unknown` : '') : 'Unknown'}</span></div>
            <div className="fa-row"><span>Folders</span><span>{folders.length ? folders.join(', ') : '—'}</span></div>
            <div className="fa-row"><span>Formats</span><span>{formats.length ? formats.join(', ') : 'Unknown'}</span></div>
            <div className="fa-row"><span>Next episode</span><span>{series.next ? episodeLabel(series.next) : 'All watched'}</span></div>
          </>
        )}

        {view === 'delete' && (
          <>
            <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>Delete all {series.videos.length} episode{series.videos.length === 1 ? '' : 's'} of <strong>{series.name}</strong> from the phone and remove the series from PLAYORA?</div>
            <div className="fa-warn">This deletes the episode files themselves. You cannot undo it. On Android, files on a read-only SD card or files protected by another app may not be deleted.</div>
            <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
              <button type="button" className="btn btn-ghost" onClick={close} disabled={busy}>Cancel</button>
              <button type="button" className="btn btn-primary" style={{ background: '#dc2626', color: '#fff' }} onClick={() => void deleteSeries()} disabled={busy}>
                {busy ? <Loader2 size={14} className="spin" /> : <Trash2 size={14} />} {busy ? (progress || 'Deleting…') : 'Delete series'}
              </button>
            </div>
          </>
        )}

        {view === 'menu' && series.next && (
          <div className="fa-note"><Film size={12} style={{ verticalAlign: 'middle' }} /> Next episode: {episodeLabel(series.next)}</div>
        )}
        {msg && <div className="fa-note" style={{ color: 'var(--danger)' }} role="alert">{msg}</div>}
      </div>
    </div>
  )
}
