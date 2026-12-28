import { useEffect, useRef, useState } from 'react'
import type { Playlist } from '../types'
import { Check, Plus, Loader2, Trash2, MoreVertical } from 'lucide-react'

/** Round selection indicator shown on a selected song or video. */
export function SelectionCheck({ selected }: { selected: boolean }) {
  return (
    <span className={'sel-check' + (selected ? ' on' : '')} aria-hidden="true">
      {selected && <Check size={14} />}
    </span>
  )
}

/**
 * Fixed action bar for the current multi-selection.
 * It stays at the top of the screen while the list scrolls. Main actions (Delete, Share,
 * Favourite) stay visible; extra actions go into the three-dot menu.
 */
export function BulkActionBar({ show, count, total, onSelectAll, onCancel, children, more }: {
  show: boolean
  count: number
  total: number
  onSelectAll: () => void
  onCancel: () => void
  children: React.ReactNode
  more?: React.ReactNode
}) {
  const [moreOpen, setMoreOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => { if (!show) setMoreOpen(false) }, [show])
  useEffect(() => {
    if (!moreOpen) return
    const onDoc = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setMoreOpen(false)
    }
    document.addEventListener('pointerdown', onDoc)
    return () => document.removeEventListener('pointerdown', onDoc)
  }, [moreOpen])
  if (!show) return null
  const disabled = count === 0
  return (
    <div className="bulk-bar" role="toolbar" aria-label="Selected items actions" ref={rootRef}>
      <div className="bulk-bar-head">
        <strong role="status">{count} selected</strong>
        <div className="row" style={{ gap: 6, marginLeft: 'auto' }}>
          <button type="button" className="btn btn-ghost bulk-btn" onClick={onSelectAll} disabled={total === 0 || count === total}>Select All</button>
          <button type="button" className="btn btn-ghost bulk-btn" onClick={onCancel}>Cancel</button>
        </div>
      </div>
      <div className="row bulk-bar-actions" aria-disabled={disabled}>
        {disabled ? <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Tap items to select them.</span> : (
          <>
            {children}
            {more && (
              <span className="bulk-more-wrap">
                <button type="button" className="btn btn-ghost bulk-btn" onClick={() => setMoreOpen(o => !o)} aria-haspopup="menu" aria-expanded={moreOpen} aria-label="More actions" title="More actions">
                  <MoreVertical size={15} /> More
                </button>
                {moreOpen && (
                  <div className="bulk-more-menu" role="menu" onClick={() => setMoreOpen(false)}>
                    {more}
                  </div>
                )}
              </span>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/** Choose an existing playlist or create a new one for the selected items. */
export function AddToPlaylistDialog({ open, playlists, count, kind, onClose, onPick, onCreate }: {
  open: boolean
  playlists: Playlist[]
  count: number
  kind: 'songs' | 'videos'
  onClose: () => void
  onPick: (playlistId: string) => void
  onCreate: (name: string) => void
}) {
  const [name, setName] = useState('')
  if (!open) return null
  const create = () => {
    const n = name.trim()
    if (!n) return
    setName('')
    onCreate(n)
  }
  return (
    <div className="fa-modal-backdrop" onClick={e => { e.stopPropagation(); onClose() }}>
      <div className="fa-modal" role="dialog" aria-label="Add to playlist" onClick={e => e.stopPropagation()}>
        <h3><Plus size={15} style={{ verticalAlign: 'middle' }} /> Add {count} {count === 1 ? kind.replace(/s$/, '') : kind} to a playlist</h3>
        {playlists.length === 0 ? (
          <div className="fa-note">No playlists yet. Create one below.</div>
        ) : (
          <div className="pick-dialog-list">
            {playlists.map(p => (
              <button key={p.id} type="button" className="pick-dialog-item" onClick={() => onPick(p.id)}>
                <span style={{ flex: 1, fontWeight: 600 }}>{p.name}</span>
                <span style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{p.trackIds.length} songs · {(p.videoIds || []).length} videos</span>
              </button>
            ))}
          </div>
        )}
        <div className="row" style={{ gap: 8, marginTop: 10 }}>
          <input className="input" placeholder="New playlist name" value={name} onChange={e => setName(e.target.value)} aria-label="New playlist name" />
          <button type="button" className="btn btn-primary" disabled={!name.trim()} onClick={create}><Plus size={14} /> Create</button>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  )
}

/** Confirm a bulk delete with the exact number of files. */
export function ConfirmDeleteDialog({ open, count, kind, busy, onCancel, onConfirm }: {
  open: boolean
  count: number
  kind: 'songs' | 'videos'
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  if (!open) return null
  const one = kind === 'songs' ? 'song' : 'video'
  const many = kind === 'songs' ? 'songs' : 'videos'
  return (
    <div className="fa-modal-backdrop" onClick={e => { e.stopPropagation(); if (!busy) onCancel() }}>
      <div className="fa-modal" role="dialog" aria-label="Confirm delete" onClick={e => e.stopPropagation()}>
        <h3><Trash2 size={15} style={{ verticalAlign: 'middle' }} /> Delete {count} {count === 1 ? one : many}?</h3>
        <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>
          This deletes {count} {count === 1 ? one : many} from the phone and removes {count === 1 ? 'it' : 'them'} from PLAYORA.
        </div>
        <div className="fa-warn">You cannot undo this. Check the number before you continue.</div>
        <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="button" className="btn btn-primary" style={{ background: 'var(--danger)', boxShadow: 'none' }} onClick={onConfirm} disabled={busy}>
            {busy ? <Loader2 size={14} /> : <Trash2 size={14} />} Delete {count} {count === 1 ? one : many}
          </button>
        </div>
      </div>
    </div>
  )
}
