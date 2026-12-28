import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import type { PhotoItem } from '../types'
import {
  addPickedPhotos, ensurePhotoThumb, getPhotoThumb, importNativePhotos, photoMime, photosSupported,
  subscribePhotoThumbs,
} from '../utils/photos'
import { folderCategoryOf } from '../utils/folders'
import { nativeFileAction, nativeFilesAvailable, shareMediaFile } from '../utils/fileActions'
import { nativeOpenSettings } from '../utils/native'
import {
  Image as ImageIcon, Upload, RefreshCw, Heart, Share2, Trash2, ChevronLeft, ChevronRight,
  ZoomIn, ZoomOut, RotateCcw, Loader2, ArrowLeft,
} from 'lucide-react'

type Filter = 'all' | 'recent' | 'downloads' | 'fav'

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All Photos' },
  { id: 'recent', label: 'Recent' },
  { id: 'downloads', label: 'Recent Downloads' },
  { id: 'fav', label: 'Favourites' },
]

function PhotoThumb({ photo }: { photo: PhotoItem }) {
  const [thumb, setThumb] = useState<string | null>(() => getPhotoThumb(photo))
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const unsub = subscribePhotoThumbs(() => setThumb(getPhotoThumb(photo)))
    setThumb(getPhotoThumb(photo))
    return unsub
  }, [photo.url])

  useEffect(() => {
    const el = ref.current
    if (!el || visible) return
    if (typeof IntersectionObserver === 'undefined') { setVisible(true); return }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { setVisible(true); io.disconnect(); break }
    }, { rootMargin: '300px' })
    io.observe(el)
    return () => { try { io.disconnect() } catch { /* ignore */ } }
  }, [visible])

  useEffect(() => {
    if (!visible || thumb) return
    if (photo.source === 'device' && photo.uri) {
      void ensurePhotoThumb(photo).then((data) => { if (data) setThumb(data) })
    }
  }, [visible, thumb, photo.url, photo.uri, photo.source])

  // For picked browser pictures, or when a native thumbnail cannot be built, show the picture itself.
  const src = thumb || (photo.source === 'picked' ? photo.url : null)
  return (
    <div className="photo-thumb" ref={ref}>
      {src ? (
        <img src={src} alt={photo.name} loading="lazy" decoding="async" draggable={false} />
      ) : (
        <div className="photo-thumb-fallback">
          {photo.source === 'device' && visible
            ? <img src={photo.url} alt={photo.name} loading="lazy" decoding="async" draggable={false} />
            : <ImageIcon size={28} color="var(--accent)" />}
        </div>
      )}
    </div>
  )
}

function isDownload(p: PhotoItem): boolean {
  return folderCategoryOf(p.path, p.folder) === 'downloads'
}

export default function Photos() {
  const photos = useStore(s => s.photos)
  const removePhoto = useStore(s => s.removePhoto)
  const toggleFavoritePhoto = useStore(s => s.toggleFavoritePhoto)
  const fileRef = useRef<HTMLInputElement>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [visibleLimit, setVisibleLimit] = useState(120)
  const [toast, setToast] = useState('')
  const [scanning, setScanning] = useState(false)
  const [viewerId, setViewerId] = useState<string | null>(null)
  const [confirmPhoto, setConfirmPhoto] = useState<PhotoItem | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const dragRef = useRef<{ x: number; y: number; startX: number; startY: number } | null>(null)
  const pinchRef = useRef<{ dist: number; zoom: number } | null>(null)
  const lastTapRef = useRef(0)
  const flash = (m: string) => { setToast(m); window.setTimeout(() => setToast(t => t === m ? '' : t), 4000) }

  const filtered = useMemo(() => {
    let list = photos
    if (filter === 'fav') list = list.filter(p => p.favorite)
    else if (filter === 'recent') list = [...list].sort((a, b) => Math.max(b.lastModified || 0, b.addedAt) - Math.max(a.lastModified || 0, a.addedAt)).slice(0, 80)
    else if (filter === 'downloads') list = list.filter(isDownload)
    return [...list].sort((a, b) => Math.max(b.lastModified || 0, b.addedAt) - Math.max(a.lastModified || 0, a.addedAt))
  }, [photos, filter])

  useEffect(() => { setVisibleLimit(120) }, [filter])

  const viewerPhoto = viewerId ? photos.find(p => p.id === viewerId) || null : null
  const viewerIndex = viewerId ? filtered.findIndex(p => p.id === viewerId) : -1

  const scan = useCallback(async (userInitiated: boolean) => {
    if (!photosSupported()) { flash('Photo scanning needs the PLAYORA Android app. Use "Add photos" in the browser.'); return }
    if (userInitiated && photos.some(p => p.source === 'device') === false && scanning) return
    setScanning(true)
    try {
      const res = await importNativePhotos({ silent: false })
      if (res.message) flash(res.message)
    } catch (e: any) {
      flash(e?.message || 'The photo library could not be scanned.')
    } finally {
      setScanning(false)
    }
  }, [photos, scanning])

  // Ask once when the Photos page opens and no photos are saved yet.
  const askedRef = useRef(false)
  useEffect(() => {
    if (askedRef.current) return
    askedRef.current = true
    if (photosSupported() && photos.length === 0) void scan(false)
  }, [scan, photos.length])

  // Android photo permission is requested when needed; the result arrives asynchronously.
  useEffect(() => {
    const w = window as any
    const prev = w.__playoraPermissionResult
    w.__playoraPermissionResult = (k: string, allowed: boolean) => {
      try { if (typeof prev === 'function') prev(k, allowed) } catch { /* ignore */ }
      if ((k === 'photo' || k === 'all') && allowed) void scan(false)
    }
    return () => { if (w.__playoraPermissionResult) w.__playoraPermissionResult = prev }
  }, [scan])

  const openViewer = (p: PhotoItem) => {
    setViewerId(p.id)
    setZoom(1); setOffset({ x: 0, y: 0 })
  }
  const closeViewer = () => { setViewerId(null); setZoom(1); setOffset({ x: 0, y: 0 }) }
  const step = (dir: -1 | 1) => {
    if (viewerIndex < 0) return
    const next = filtered[viewerIndex + dir]
    if (next) { setViewerId(next.id); setZoom(1); setOffset({ x: 0, y: 0 }) }
  }
  const setZoomLevel = (z: number) => {
    const next = Math.max(1, Math.min(5, Math.round(z * 100) / 100))
    setZoom(next)
    if (next === 1) setOffset({ x: 0, y: 0 })
  }

  // Keyboard navigation in the photo viewer.
  useEffect(() => {
    if (!viewerPhoto) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeViewer()
      else if (e.key === 'ArrowLeft') step(-1)
      else if (e.key === 'ArrowRight') step(1)
      else if (e.key === '+' || e.key === '=') setZoomLevel(zoom + 0.5)
      else if (e.key === '-') setZoomLevel(zoom - 0.5)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const share = async (p: PhotoItem) => {
    const m = await shareMediaFile({ uri: p.uri, url: p.url, name: p.fileName || p.name, mime: photoMime(p.fileName || p.name, p.mime) })
    if (m) flash(m)
  }

  const deletePhoto = async () => {
    const p = confirmPhoto
    if (!p || deleting) return
    setDeleting(true)
    if (p.uri && nativeFilesAvailable()) {
      const res = await nativeFileAction('delete', { uri: p.uri, name: p.fileName || p.name })
      if (!res.ok) {
        setDeleting(false)
        flash(res.error || 'Android did not delete the picture. It may be protected by another app or on a read-only card.')
        return
      }
    }
    removePhoto(p.id)
    setDeleting(false)
    setConfirmPhoto(null)
    if (viewerId === p.id) {
      const idx = filtered.findIndex(x => x.id === p.id)
      const next = filtered[idx + 1] || filtered[idx - 1] || null
      if (next) { setViewerId(next.id); setZoom(1); setOffset({ x: 0, y: 0 }) } else closeViewer()
    }
    flash(`Deleted ${p.fileName || p.name}.`)
  }

  const pickFiles = (files: FileList | null) => {
    const n = addPickedPhotos(files)
    if (n) flash(`Added ${n} ${n === 1 ? 'picture' : 'pictures'} for this session.`)
    else flash('Choose picture files (JPG, PNG, WebP, GIF or HEIC).')
  }

  return (
    <div className="fade-in photos-page">
      <div className="section-header" style={{ flexWrap: 'wrap', gap: 8 }}>
        <h2 className="section-title" style={{ marginRight: 'auto' }}><ImageIcon size={20} style={{ verticalAlign: 'middle', color: 'var(--accent)' }} /> Photos</h2>
        {photosSupported() && (
          <button type="button" className="btn btn-ghost" onClick={() => void scan(true)} disabled={scanning}>
            {scanning ? <Loader2 size={15} /> : <RefreshCw size={15} />} Refresh photos
          </button>
        )}
        <button type="button" className="btn btn-primary" onClick={() => fileRef.current?.click()}>
          <Upload size={15} /> Add photos
        </button>
        <input ref={fileRef} type="file" accept="image/*" multiple style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }} onChange={e => { pickFiles(e.target.files); e.target.value = '' }} />
      </div>

      <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
        {FILTERS.map(f => {
          const count = f.id === 'all' ? photos.length : f.id === 'fav' ? photos.filter(p => p.favorite).length : f.id === 'downloads' ? photos.filter(isDownload).length : photos.length
          return (
            <button key={f.id} type="button" className={'chip' + (filter === f.id ? ' active' : '')} onClick={() => setFilter(f.id)}>
              {f.label} <span style={{ opacity: .7, fontSize: 11 }}>{count}</span>
            </button>
          )
        })}
      </div>

      {toast && <div className="card" style={{ padding: 10, marginBottom: 12, fontSize: 13, color: 'var(--accent)' }} role="status">{toast}</div>}

      {photos.length === 0 ? (
        <div className="empty">
          <ImageIcon size={34} style={{ color: 'var(--accent)', marginBottom: 8 }} />
          <h3>No photos yet</h3>
          <p>
            {photosSupported()
              ? 'PLAYORA reads your phone photo library and shows the pictures here. Allow Photos and videos permission when Android asks. Photos are kept separate from Movies and Music.'
              : 'In the browser, use "Add photos" to view pictures. On the Android app, PLAYORA finds photos in the phone photo library automatically.'}
          </p>
          <div className="row" style={{ gap: 8, justifyContent: 'center', marginTop: 12, flexWrap: 'wrap' }}>
            {photosSupported() && <button type="button" className="btn btn-primary" onClick={() => void scan(true)} disabled={scanning}>{scanning ? <Loader2 size={14} /> : <RefreshCw size={14} />} Scan photo library</button>}
            <button type="button" className="btn btn-ghost" onClick={() => fileRef.current?.click()}><Upload size={14} /> Add photos</button>
            {photosSupported() && <button type="button" className="btn btn-ghost" onClick={() => { void nativeOpenSettings() }}>Open Android settings</button>}
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty"><h3>No photos in this view</h3><p>Choose another photo filter.</p></div>
      ) : (
        <>
          <div className="photo-grid">
            {filtered.slice(0, visibleLimit).map(p => (
              <button key={p.id} type="button" className="photo-card" onClick={() => openViewer(p)} aria-label={'Open ' + p.name}>
                <PhotoThumb photo={p} />
                {p.favorite && <span className="photo-fav" aria-hidden="true"><Heart size={12} fill="currentColor" /></span>}
              </button>
            ))}
          </div>
          {filtered.length > visibleLimit && (
            <div className="show-more-row">
              <button type="button" className="btn btn-ghost" onClick={() => setVisibleLimit(n => n + 240)}>Show more photos ({filtered.length - visibleLimit} left)</button>
            </div>
          )}
        </>
      )}

      {viewerPhoto && (
        <div className="photo-viewer" role="dialog" aria-label={'Photo ' + viewerPhoto.name} data-player-ui>
          <div className="photo-viewer-top">
            <button type="button" className="btn btn-ghost" onClick={closeViewer} aria-label="Close photo"><ArrowLeft size={16} /> Back</button>
            <div className="photo-viewer-title">
              <strong>{viewerPhoto.name}</strong>
              <span>{viewerIndex + 1} of {filtered.length}{viewerPhoto.width && viewerPhoto.height ? ` · ${viewerPhoto.width}×${viewerPhoto.height}` : ''}</span>
            </div>
            <div className="photo-viewer-actions">
              <button type="button" className="btn-icon" onClick={() => toggleFavoritePhoto(viewerPhoto.id)} style={{ color: viewerPhoto.favorite ? 'var(--danger)' : '#fff' }} aria-label={viewerPhoto.favorite ? 'Remove from favourites' : 'Add to favourites'} title="Favourite"><Heart size={18} fill={viewerPhoto.favorite ? 'currentColor' : 'none'} /></button>
              <button type="button" className="btn-icon" onClick={() => void share(viewerPhoto)} aria-label="Share photo" title="Share" style={{ color: '#fff' }}><Share2 size={18} /></button>
              <button type="button" className="btn-icon" onClick={() => setConfirmPhoto(viewerPhoto)} aria-label="Delete photo" title="Delete" style={{ color: '#f87171' }}><Trash2 size={18} /></button>
            </div>
          </div>

          <div
            className="photo-viewer-stage"
            onPointerDown={e => {
              if (e.pointerType === 'mouse' && e.button !== 0) return
              if (zoom > 1) {
                dragRef.current = { x: e.clientX, y: e.clientY, startX: offset.x, startY: offset.y }
                try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch { /* ignore */ }
              }
              const now = Date.now()
              if (now - lastTapRef.current < 300) {
                setZoomLevel(zoom > 1 ? 1 : 2)
                lastTapRef.current = 0
              } else lastTapRef.current = now
            }}
            onPointerMove={e => {
              const d = dragRef.current
              if (!d || zoom <= 1) return
              setOffset({ x: d.startX + (e.clientX - d.x), y: d.startY + (e.clientY - d.y) })
            }}
            onPointerUp={() => { dragRef.current = null }}
            onPointerCancel={() => { dragRef.current = null }}
            onTouchStart={e => {
              if (e.touches.length >= 2) {
                const a = e.touches[0], b = e.touches[1]
                pinchRef.current = { dist: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)), zoom }
              }
            }}
            onTouchMove={e => {
              if (e.touches.length >= 2 && pinchRef.current) {
                const a = e.touches[0], b = e.touches[1]
                const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
                setZoomLevel(pinchRef.current.zoom * (dist / pinchRef.current.dist))
              }
            }}
            onTouchEnd={() => { pinchRef.current = null }}
            onWheel={e => { e.preventDefault(); setZoomLevel(zoom + (e.deltaY < 0 ? 0.25 : -0.25)) }}
          >
            <img
              src={viewerPhoto.url}
              alt={viewerPhoto.name}
              draggable={false}
              style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`, cursor: zoom > 1 ? 'grab' : 'zoom-in' }}
            />
            {viewerIndex > 0 && (
              <button type="button" className="photo-nav prev" onClick={(e) => { e.stopPropagation(); step(-1) }} aria-label="Previous photo"><ChevronLeft size={26} /></button>
            )}
            {viewerIndex >= 0 && viewerIndex < filtered.length - 1 && (
              <button type="button" className="photo-nav next" onClick={(e) => { e.stopPropagation(); step(1) }} aria-label="Next photo"><ChevronRight size={26} /></button>
            )}
          </div>

          <div className="photo-viewer-bottom">
            <div className="photo-zoom-controls">
              <button type="button" className="btn btn-ghost" onClick={() => setZoomLevel(zoom - 0.5)} disabled={zoom <= 1} aria-label="Zoom out"><ZoomOut size={16} /></button>
              <span className="photo-zoom-value">{Math.round(zoom * 100)}%</span>
              <button type="button" className="btn btn-ghost" onClick={() => setZoomLevel(zoom + 0.5)} disabled={zoom >= 5} aria-label="Zoom in"><ZoomIn size={16} /></button>
              <button type="button" className="btn btn-ghost" onClick={() => setZoomLevel(1)} aria-label="Reset zoom"><RotateCcw size={16} /> Reset</button>
            </div>
            <span className="photo-viewer-hint">Pinch or double-tap to zoom. Swipe or use the arrows to browse.</span>
          </div>
        </div>
      )}

      {confirmPhoto && (
        <div className="fa-modal-backdrop" onClick={e => { e.stopPropagation(); if (!deleting) setConfirmPhoto(null) }}>
          <div className="fa-modal" role="dialog" aria-label="Delete photo" onClick={e => e.stopPropagation()}>
            <h3><Trash2 size={15} style={{ verticalAlign: 'middle' }} /> Delete this photo?</h3>
            <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>Delete <strong>{confirmPhoto.fileName || confirmPhoto.name}</strong> from the phone and remove it from PLAYORA?</div>
            <div className="fa-warn">This deletes the picture itself. You cannot undo it. On Android, a picture protected by another app or on a read-only card may not be deleted.</div>
            <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmPhoto(null)} disabled={deleting}>Cancel</button>
              <button type="button" className="btn btn-primary" style={{ background: 'var(--danger)', boxShadow: 'none' }} onClick={() => void deletePhoto()} disabled={deleting}>
                {deleting ? <Loader2 size={14} /> : <Trash2 size={14} />} Delete photo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
