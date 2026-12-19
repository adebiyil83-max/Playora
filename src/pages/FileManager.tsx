import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store'
import { formatBytes, formatTime } from '../utils/format'
import {
  addFolderRootInteractive, addSessionRoot, copyEntryToDir, createFolder, deleteEntry, entryToFile, fileIdOf,
  findMediaByFile, getRootHandle, grantRoot, listDirectory, pickTargetDirectory, renameEntry, rescanAll, scanRoot,
  shareFiles, supportsDirPicker, type FsEntry,
} from '../utils/device'
import type { DeviceRoot } from '../types'
import {
  FolderOpen, Folder, FolderPlus, Music2, Video as VideoIcon, FileText, File as FileIcon, Search, RefreshCw, Plus,
  Heart, Trash2, Play, Share2, Copy, FolderInput, Pencil, Info, X, ChevronLeft, HardDrive, ListPlus, EyeOff, Ban,
} from 'lucide-react'

type Dialog =
  | { type: 'newfolder' }
  | { type: 'rename'; entry: FsEntry }
  | { type: 'delete' }
  | { type: 'playlist' }
  | { type: 'props'; entry: FsEntry }
  | null

export default function FileManager() {
  const allRoots = useStore(s => s.deviceRoots)
  // native MediaStore items have no folder tree to browse here
  const roots = allRoots.filter(r => r.kind !== 'native')
  const playlists = useStore(s => s.playlists)
  const navigate = useNavigate()
  const [rootId, setRootId] = useState<string>('')
  const [dirPath, setDirPath] = useState('')
  const [entries, setEntries] = useState<FsEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<'name' | 'size' | 'date' | 'type'>('name')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [tick, setTick] = useState(0)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState('')
  const dirRef = useRef<HTMLInputElement>(null)
  const filesRef = useRef<HTMLInputElement>(null)

  const root: DeviceRoot | undefined = roots.find(r => r.id === rootId) || roots[0]
  const writable = !!root && !!root.persistent && !!getRootHandle(root.id)

  useEffect(() => {
    if (roots.length && !roots.some(r => r.id === rootId)) setRootId(roots[0].id)
    if (!roots.length && rootId) setRootId('')
  }, [roots, rootId])

  useEffect(() => {
    if (toast) { const t = setTimeout(() => setToast(''), 3500); return () => clearTimeout(t) }
  }, [toast])

  const refresh = useCallback(() => setTick(t => t + 1), [])

  useEffect(() => {
    let alive = true
    if (!root) { setEntries([]); return }
    if (root.needsPermission && root.persistent) { setEntries([]); return }
    setLoading(true); setError('')
    listDirectory(root, dirPath)
      .then(list => { if (alive) { setEntries(list); setLoading(false) } })
      .catch((err: any) => { if (alive) { setEntries([]); setError(err?.message || 'Cannot read this folder.'); setLoading(false) } })
    return () => { alive = false }
  }, [root?.id, root?.persistent, root?.needsPermission, dirPath, tick])

  const openRoot = (r: DeviceRoot) => { setRootId(r.id); setDirPath(''); setSelected(new Set()); setQ('') }
  const openDir = (p: string) => { setDirPath(p); setSelected(new Set()); setQ('') }
  const goUp = () => { const i = dirPath.lastIndexOf('/'); setDirPath(i >= 0 ? dirPath.slice(0, i) : ''); setSelected(new Set()) }

  const toggleSel = (path: string) => setSelected(prev => {
    const next = new Set(prev); if (next.has(path)) next.delete(path); else next.add(path); return next
  })

  const sorted = useMemo(() => {
    const low = q.trim().toLowerCase()
    const list = entries.filter(e => !low || e.name.toLowerCase().includes(low))
    const arr = [...list]
    arr.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1
      if (sort === 'size') return (b.size || 0) - (a.size || 0)
      if (sort === 'date') return (b.lastModified || 0) - (a.lastModified || 0)
      if (sort === 'type') return a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, undefined, { numeric: true })
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    })
    return arr
  }, [entries, q, sort])

  const selectedEntries = useMemo(() => entries.filter(e => selected.has(e.path)), [entries, selected])
  const mediaSelected = selectedEntries.filter(e => !e.isDir && (e.kind === 'audio' || e.kind === 'video'))
  const dirsSelected = selectedEntries.filter(e => e.isDir)

  const run = async (fn: () => Promise<void>, okMsg?: string) => {
    if (busy) return
    setBusy(true)
    try {
      await fn()
      if (okMsg) setToast(okMsg)
    } catch (e: any) {
      if (e?.name !== 'AbortError') setToast(e?.message || 'The action failed.')
    }
    setBusy(false)
  }

  const playEntries = (list: FsEntry[]) => {
    if (!root) return
    const audioIds = list
      .filter(e => !e.isDir && e.kind === 'audio')
      .map(e => findMediaByFile(root.id, e.path, 'audio')?.id)
      .filter(Boolean) as string[]
    if (audioIds.length) {
      useStore.getState().playTrack(audioIds[0], audioIds)
      setToast(audioIds.length > 1 ? `Playing ${audioIds.length} tracks in PLAYORA` : 'Playing in PLAYORA')
      return
    }
    const vid = list.find(e => !e.isDir && e.kind === 'video')
    if (vid) {
      const m = findMediaByFile(root.id, vid.path, 'video')
      if (m) { useStore.getState().playVideo(m.id); navigate('/video/' + m.id) }
      return
    }
    setToast('Select a music or video file to play.')
  }

  const openEntry = (e: FsEntry) => {
    if (e.isDir) { openDir(e.path); return }
    if (e.kind === 'audio' || e.kind === 'video') { playEntries([e]); return }
    setDialog({ type: 'props', entry: e })
  }

  const scanAndRefresh = async () => {
    if (!root) return
    await scanRoot(root.id, false)
    refresh()
  }

  // ----- actions -----
  const addFolder = (kind: 'folder' | 'sd') => run(async () => {
    const r = await addFolderRootInteractive(kind)
    setRootId(r.id); setDirPath(''); setSelected(new Set())
  }, 'Folder added. Scanning started.')

  const fallbackAdd = (files: FileList | null) => {
    if (!files || !files.length) return
    const r = addSessionRoot(files, { name: 'Selected files' })
    if (r) { setRootId(r.id); setDirPath(''); setSelected(new Set()); setToast('Files added for this session. Folder access keeps access after reload.') }
    else setToast('No music or video files found in the selection.')
  }

  const rescan = () => run(async () => {
    if (root?.persistent && root.needsPermission) await grantRoot(root.id)
    await rescanAll(false)
    refresh()
  }, 'Library refreshed.')

  const grant = () => run(async () => {
    if (!root) return
    const ok = await grantRoot(root.id)
    if (!ok) throw new Error('Access was not granted.')
    refresh()
  }, 'Folder access granted.')

  const doPlay = () => playEntries(selectedEntries)

  const doFavourite = () => {
    if (!root) return
    const s = useStore.getState()
    for (const e of mediaSelected) {
      const m = findMediaByFile(root.id, e.path, e.kind as 'audio' | 'video')
      if (!m) continue
      if (m.kind === 'audio' && !m.favorite) s.toggleFavoriteTrack(m.id)
      if (m.kind === 'video' && !m.favorite) s.toggleFavoriteVideo(m.id)
    }
    setToast('Added to favourites.')
  }

  const doShare = () => run(async () => {
    if (!root) return
    const files: File[] = []
    for (const e of selectedEntries) {
      if (e.isDir) continue
      const f = await entryToFile(root.id, e.path, false)
      if (f) files.push(f)
    }
    if (!files.length) throw new Error('Select files to share (folders cannot be shared).')
    const mode = await shareFiles(files, files.length === 1 ? files[0].name : `PLAYORA files (${files.length})`)
    setToast(mode === 'shared' ? 'Shared.' : 'Sharing is not available in this browser. The file was downloaded instead.')
  })

  const doRename = (entry: FsEntry, newName: string) => run(async () => {
    if (!root) return
    await renameEntry(root.id, entry.path, newName, entry.isDir)
    setDirPath(dirPath); setSelected(new Set()); setDialog(null)
    await scanAndRefresh()
  }, 'Renamed.')

  const doNewFolder = (name: string) => run(async () => {
    if (!root) return
    await createFolder(root.id, dirPath, name)
    setDialog(null)
    refresh()
  }, 'Folder created.')

  const doDelete = () => run(async () => {
    if (!root) return
    const list = selectedEntries
    for (const e of list) await deleteEntry(root.id, e.path, e.isDir)
    setSelected(new Set()); setDialog(null)
    await scanAndRefresh()
  }, 'Deleted from device storage.')

  const doTransfer = (move: boolean) => run(async () => {
    if (!root) return
    const target = await pickTargetDirectory()
    for (const e of selectedEntries) {
      await copyEntryToDir(root.id, e.path, e.isDir, target)
      if (move) await deleteEntry(root.id, e.path, e.isDir)
    }
    setSelected(new Set())
    if (move) await scanAndRefresh(); else refresh()
  }, move ? 'Moved to the selected folder.' : 'Copied to the selected folder.')

  const doHide = (exclude: boolean) => run(async () => {
    const s = useStore.getState()
    const list = dirsSelected.map(e => e.path)
    if (!list.length) throw new Error('Select one or more folders first.')
    if (exclude) s.setSettings({ excludedFolders: Array.from(new Set([...s.settings.excludedFolders, ...list])) })
    else s.setSettings({ hiddenFolders: Array.from(new Set([...s.settings.hiddenFolders, ...list])) })
    setSelected(new Set())
    await rescanAll(false)
    refresh()
  }, exclude ? 'Folders are excluded from scanning. Remove this in Settings.' : 'Folders are hidden from the library. Remove this in Settings.')

  const doPlaylist = (target: string, newName: string) => run(async () => {
    if (!root) return
    const s = useStore.getState()
    const ids = selectedEntries
      .filter(e => !e.isDir && e.kind === 'audio')
      .map(e => findMediaByFile(root.id, e.path, 'audio')?.id)
      .filter(Boolean) as string[]
    if (!ids.length) throw new Error('Select music files to build a playlist.')
    let pid = target
    if (target === '__new__') {
      const name = newName.trim()
      if (!name) throw new Error('Enter a playlist name.')
      pid = s.createPlaylist(name)
    }
    ids.forEach(id => useStore.getState().addToPlaylist(pid, id))
    setDialog(null); setSelected(new Set())
    setToast('Added to playlist.')
  }, undefined)

  const crumbs = dirPath ? dirPath.split('/') : []
  const mediaCount = mediaSelected.length
  const allSelected = sorted.length > 0 && sorted.every(e => selected.has(e.path))
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(sorted.map(e => e.path)))

  return (
    <div className="fade-in">
      <div className="section-header" style={{ flexWrap: 'wrap', gap: 8 }}>
        <h2 className="section-title" style={{ marginRight: 'auto' }}>
          <span className="row" style={{ gap: 8 }}><FolderOpen size={20} color="var(--accent)" /> File Manager</span>
        </h2>
        <button className="btn btn-ghost" disabled={busy} onClick={rescan} title="Scan connected folders again"><RefreshCw size={15} /> Rescan</button>
        {supportsDirPicker() ? (
          <>
            <button className="btn btn-primary" disabled={busy} onClick={() => addFolder('folder')}><Plus size={15} /> Add folder</button>
            <button className="btn btn-ghost" disabled={busy} onClick={() => addFolder('sd')}><HardDrive size={15} /> Add SD card folder</button>
          </>
        ) : (
          <>
            <button className="btn btn-primary" disabled={busy} onClick={() => dirRef.current?.click()}><Plus size={15} /> Add folder</button>
            <button className="btn btn-ghost" onClick={() => filesRef.current?.click()}>Select files</button>
          </>
        )}
        <input ref={dirRef} type="file" multiple style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }} {...({ webkitdirectory: '', directory: '' } as any)} onChange={e => { fallbackAdd(e.target.files); e.target.value = '' }} />
        <input ref={filesRef} type="file" multiple style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }} accept="audio/*,video/*,.srt,.vtt" onChange={e => { fallbackAdd(e.target.files); e.target.value = '' }} />
      </div>

      {toast && (
        <div className="card" role="status" style={{ padding: '8px 12px', marginBottom: 12, fontSize: 13, borderColor: 'var(--accent)' }}>{toast}</div>
      )}

      {/* roots */}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        {roots.length === 0 && (
          <span style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
            No folders connected. Add a folder (for example Music, Movies or an SD card folder) to auto-scan it.
          </span>
        )}
        {roots.map(r => (
          <button key={r.id} className={'chip' + (root?.id === r.id ? ' active' : '')} onClick={() => openRoot(r)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {r.kind === 'sd' ? <HardDrive size={13} /> : <FolderOpen size={13} />}
            {r.name}{r.kind === 'sd' ? ' • SD' : ''}{r.needsPermission ? ' • needs access' : ''}
          </button>
        ))}
      </div>

      {root && root.persistent && root.needsPermission && (
        <div className="card" style={{ marginBottom: 12, borderColor: '#f59e0b' }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Access to "{root.name}" needs to be confirmed</div>
          <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>
            The browser keeps the folder link, but asks you again after a restart. Choose "Grant access" to reconnect it. Nothing is scanned until you allow it.
          </div>
          <button className="btn btn-primary" disabled={busy} onClick={grant}>Grant access</button>
        </div>
      )}

      {/* path + toolbar */}
      <div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
        <button className="btn btn-ghost" disabled={!dirPath} onClick={goUp} title="Up one folder"><ChevronLeft size={15} /> Up</button>
        <div style={{ fontSize: 13, flex: 1, minWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {root ? (
            <>
              <button className="btn-ghost" style={{ fontWeight: 700, background: 'none', border: 'none', color: 'var(--fg)', cursor: 'pointer', padding: 0 }} onClick={() => openDir('')}>{root.name}</button>
              {crumbs.map((c, i) => (
                <span key={i}> / <button style={{ background: 'none', border: 'none', color: i === crumbs.length - 1 ? 'var(--fg)' : 'var(--fg-muted)', cursor: 'pointer', padding: 0 }} onClick={() => openDir(crumbs.slice(0, i + 1).join('/'))}>{c}</button></span>
              ))}
            </>
          ) : 'Device storage'}
        </div>
        <div className="searchbar" style={{ flex: '0 1 200px', margin: 0, maxWidth: 'none' }}>
          <Search size={15} />
          <input placeholder="Search this folder…" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        <select className="select" style={{ width: 150 }} value={sort} onChange={e => setSort(e.target.value as any)} aria-label="Sort">
          <option value="name">Sort: Name</option>
          <option value="size">Sort: Size</option>
          <option value="date">Sort: Date</option>
          <option value="type">Sort: Type</option>
        </select>
        {writable && (
          <button className="btn btn-ghost" onClick={() => { setInput(''); setDialog({ type: 'newfolder' }) }}><FolderPlus size={15} /> New folder</button>
        )}
      </div>

      {/* selection bar */}
      {selectedEntries.length > 0 && (
        <div className="card" style={{ padding: 10, marginBottom: 10 }}>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 13, marginRight: 4 }}>{selectedEntries.length} selected</strong>
            {mediaCount > 0 && (
              <button className="btn btn-primary" onClick={doPlay}><Play size={14} /> Play ({mediaCount})</button>
            )}
            {selectedEntries.some(e => !e.isDir && e.kind === 'audio') && (
              <button className="btn btn-ghost" onClick={() => { setInput(''); setDialog({ type: 'playlist' }) }}><ListPlus size={14} /> Playlist</button>
            )}
            {mediaCount > 0 && (
              <button className="btn btn-ghost" onClick={doFavourite}><Heart size={14} /> Favourite</button>
            )}
            {selectedEntries.length === 1 && (
              <button className="btn btn-ghost" onClick={() => { setInput(selectedEntries[0].name); setDialog({ type: 'rename', entry: selectedEntries[0] }) }} disabled={!writable} title={writable ? '' : 'Needs folder access'}>
                <Pencil size={14} /> Rename
              </button>
            )}
            <button className="btn btn-ghost" onClick={() => doTransfer(false)} disabled={!writable} title={writable ? '' : 'Needs folder access'}><Copy size={14} /> Copy</button>
            <button className="btn btn-ghost" onClick={() => doTransfer(true)} disabled={!writable} title={writable ? '' : 'Needs folder access'}><FolderInput size={14} /> Move</button>
            {selectedEntries.some(e => !e.isDir) && (
              <button className="btn btn-ghost" onClick={doShare}><Share2 size={14} /> Share</button>
            )}
            {dirsSelected.length > 0 && (
              <>
                <button className="btn btn-ghost" onClick={() => doHide(false)}><EyeOff size={14} /> Hide from library</button>
                <button className="btn btn-ghost" onClick={() => doHide(true)}><Ban size={14} /> Exclude from scan</button>
              </>
            )}
            <button className="btn btn-ghost" style={{ color: 'var(--danger)' }} disabled={!writable || busy} title={writable ? '' : 'Needs folder access'} onClick={() => setDialog({ type: 'delete' })}>
              <Trash2 size={14} /> Delete
            </button>
            <button className="btn btn-ghost" onClick={() => setSelected(new Set())}>Clear</button>
          </div>
        </div>
      )}

      {root && !root.persistent && (
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>
          This folder was picked with the browser file picker for this session. You can browse, play, favourite and share. To rename, delete, move, copy or create folders, use "Add folder" in Chrome or Edge (folder access).
        </div>
      )}

      {/* listing */}
      {error && <div className="card" style={{ padding: 12, color: 'var(--danger)' }}>{error}</div>}
      {root && loading && <div className="card" style={{ padding: 12, color: 'var(--fg-muted)', fontSize: 13 }}>Loading folder…</div>}
      {!root && !loading && (
        <div className="empty">
          <h3>No storage connected yet</h3>
          <p>Add a folder to browse your device media here. PLAYORA never scans private app folders.</p>
        </div>
      )}
      {root && !loading && !error && !root.needsPermission && sorted.length === 0 && (
        <div className="empty">
          <h3>{q ? 'No matching files' : 'This folder is empty'}</h3>
          <p>{q ? 'Try another search.' : 'Add music or videos here, then press Rescan.'}</p>
        </div>
      )}
      {root && !loading && !error && sorted.length > 0 && (
        <div className="card" style={{ padding: 6 }}>
          <div className="row" style={{ padding: '6px 10px', gap: 10, fontSize: 12, color: 'var(--fg-muted)' }}>
            <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Select all" />
            <span>{sorted.length} items</span>
          </div>
          {sorted.map(e => {
            const m = !e.isDir && (e.kind === 'audio' || e.kind === 'video') ? findMediaByFile(root.id, e.path, e.kind as 'audio' | 'video') : null
            return (
              <div key={e.path} className="list-row" onClick={() => openEntry(e)} style={{ cursor: 'pointer', gap: 10 }}>
                <input
                  type="checkbox"
                  checked={selected.has(e.path)}
                  onChange={() => toggleSel(e.path)}
                  onClick={ev => ev.stopPropagation()}
                  aria-label={'Select ' + e.name}
                />
                <div className="thumb" style={{ width: 36, height: 36 }}>
                  {e.isDir ? <Folder size={18} color="var(--accent)" />
                    : e.kind === 'audio' ? <Music2 size={18} color="#8b5cf6" />
                      : e.kind === 'video' ? <VideoIcon size={18} color="#3b82f6" />
                        : e.kind === 'subtitle' ? <FileText size={18} color="var(--fg-muted)" />
                          : <FileIcon size={18} color="var(--fg-muted)" />}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{e.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
                    {e.isDir ? 'Folder' : `${(e.kind === 'dir' ? 'file' : e.kind).toUpperCase()} • ${formatBytes(e.size || 0)} • ${e.lastModified ? new Date(e.lastModified).toLocaleDateString() : ''}`}
                  </div>
                </div>
                {m && (
                  <button
                    className="btn-icon"
                    title="Favourite"
                    style={{ color: m.favorite ? 'var(--danger)' : 'inherit' }}
                    onClick={ev => {
                      ev.stopPropagation()
                      if (m.kind === 'audio') useStore.getState().toggleFavoriteTrack(m.id)
                      else useStore.getState().toggleFavoriteVideo(m.id)
                    }}
                  >
                    <Heart size={15} fill={m.favorite ? 'currentColor' : 'none'} />
                  </button>
                )}
                {!e.isDir && (e.kind === 'audio' || e.kind === 'video') && (
                  <button className="btn-icon" title="Play in PLAYORA" onClick={ev => { ev.stopPropagation(); playEntries([e]) }}><Play size={15} /></button>
                )}
                <button className="btn-icon" title="Properties" onClick={ev => { ev.stopPropagation(); setDialog({ type: 'props', entry: e }) }}><Info size={15} /></button>
              </div>
            )
          })}
        </div>
      )}

      {/* ----- dialogs ----- */}
      {dialog && (
        <div className="modal-backdrop" onClick={() => !busy && setDialog(null)}>
          <div className="modal" style={{ maxWidth: 420 }} onClick={e => e.stopPropagation()}>
            {dialog.type === 'newfolder' && (
              <>
                <h3 style={{ marginBottom: 10 }}>New folder</h3>
                <input className="input" autoFocus placeholder="Folder name" value={input} onChange={e => setInput(e.target.value)} style={{ width: '100%', marginBottom: 12 }} />
                <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
                  <button className="btn btn-ghost" onClick={() => setDialog(null)} disabled={busy}>Cancel</button>
                  <button className="btn btn-primary" disabled={busy || !input.trim()} onClick={() => doNewFolder(input)}>Create</button>
                </div>
              </>
            )}
            {dialog.type === 'rename' && (
              <>
                <h3 style={{ marginBottom: 10 }}>Rename</h3>
                <input className="input" autoFocus value={input} onChange={e => setInput(e.target.value)} style={{ width: '100%', marginBottom: 12 }} />
                <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
                  <button className="btn btn-ghost" onClick={() => setDialog(null)} disabled={busy}>Cancel</button>
                  <button className="btn btn-primary" disabled={busy || !input.trim() || input === dialog.entry.name} onClick={() => doRename(dialog.entry, input)}>Rename</button>
                </div>
              </>
            )}
            {dialog.type === 'delete' && (
              <>
                <h3 style={{ marginBottom: 8, color: 'var(--danger)' }}>Delete from device storage?</h3>
                <p style={{ fontSize: 13, color: 'var(--fg-muted)', marginBottom: 8 }}>
                  This permanently deletes {selectedEntries.length === 1 ? <strong>{selectedEntries[0].name}</strong> : <strong>{selectedEntries.length} items</strong>}{dirsSelected.length > 0 ? ' (folders include all files inside)' : ''} from your device. It also removes the item from the PLAYORA library. This cannot be undone.
                </p>
                <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
                  <button className="btn btn-ghost" onClick={() => setDialog(null)} disabled={busy}>Cancel</button>
                  <button className="btn btn-primary" style={{ background: 'var(--danger)' }} disabled={busy} onClick={doDelete}>Delete permanently</button>
                </div>
              </>
            )}
            {dialog.type === 'playlist' && (
              <>
                <h3 style={{ marginBottom: 10 }}>Add to playlist</h3>
                <div style={{ maxHeight: 200, overflowY: 'auto', marginBottom: 10 }}>
                  {playlists.length === 0 && <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>No playlists yet. Create one below.</div>}
                  {playlists.map(p => (
                    <div key={p.id} className="list-row" onClick={() => !busy && doPlaylist(p.id, '')} style={{ cursor: 'pointer' }}>
                      <Music2 size={15} />
                      <div style={{ flex: 1, fontSize: 13 }}>{p.name}</div>
                      <span style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{p.trackIds.length} tracks</span>
                    </div>
                  ))}
                </div>
                <div className="row" style={{ gap: 8 }}>
                  <input className="input" placeholder="New playlist name" value={input} onChange={e => setInput(e.target.value)} style={{ flex: 1 }} />
                  <button className="btn btn-primary" disabled={busy || !input.trim()} onClick={() => doPlaylist('__new__', input)}>Create</button>
                </div>
                <div className="row" style={{ justifyContent: 'flex-end', marginTop: 10 }}>
                  <button className="btn btn-ghost" onClick={() => setDialog(null)}>Close</button>
                </div>
              </>
            )}
            {dialog.type === 'props' && (
              <PropsDialog entry={dialog.entry} root={root!} onClose={() => setDialog(null)} />
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function PropsDialog({ entry, root, onClose }: { entry: FsEntry; root: DeviceRoot; onClose: () => void }) {
  const tracks = useStore(s => s.tracks)
  const videos = useStore(s => s.videos)
  const fid = fileIdOf(root.id, entry.path)
  const track = entry.kind === 'audio' ? tracks.find(t => t.fileId === fid) : undefined
  const video = entry.kind === 'video' ? videos.find(v => v.fileId === fid) : undefined
  const rows: [string, string][] = [
    ['Name', entry.name],
    ['Type', entry.isDir ? 'Folder' : entry.kind.toUpperCase()],
    ['Location', root.name + (entry.path.includes('/') ? ' / ' + entry.path.split('/').slice(0, -1).join(' / ') : '')],
    ['Path', root.name + ' / ' + entry.path],
  ]
  if (!entry.isDir) {
    rows.push(['Size', formatBytes(entry.size || 0)])
    rows.push(['Format', (entry.kind === 'dir' ? '' : entry.kind).toUpperCase() + (entry.name.includes('.') ? ' (.' + entry.name.split('.').pop() + ')' : '')])
    if (entry.lastModified) rows.push(['Modified', new Date(entry.lastModified).toLocaleString()])
  }
  if (track) {
    if (track.duration) rows.push(['Duration', formatTime(track.duration)])
    rows.push(['Title', track.name])
    rows.push(['Artist', track.artist])
    rows.push(['Album', track.album])
    rows.push(['Plays', String(track.playCount)])
  }
  if (video) {
    if (video.duration) rows.push(['Duration', formatTime(video.duration)])
    if (video.width && video.height) rows.push(['Resolution', `${video.width} × ${video.height}`])
    if (video.lastWatchedAt) rows.push(['Last watched', new Date(video.lastWatchedAt).toLocaleString()])
    rows.push(['Watched to', formatTime(video.position)])
    if (video.availableSubtitles?.length) rows.push(['Subtitles', video.availableSubtitles.map(s => s.name).join(', ')])
  }
  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
        <h3>Properties</h3>
        <button className="btn-icon" onClick={onClose} aria-label="Close"><X size={18} /></button>
      </div>
      <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
        {rows.map(([k, v]) => (
          <div key={k} className="row" style={{ justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
            <span style={{ color: 'var(--fg-muted)', flexShrink: 0 }}>{k}</span>
            <span style={{ textAlign: 'right', wordBreak: 'break-word' }}>{v}</span>
          </div>
        ))}
      </div>
    </>
  )
}
