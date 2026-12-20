import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Track } from '../types'
import {
  activeLyricIndex, clearManualLyrics, fetchLyrics, loadLyricsOffset, loadManualLyrics,
  saveLyricsOffset, saveManualLyrics, type LyricsResult,
} from '../utils/lyrics'
import { RefreshCw, Upload, Minus, Plus, LocateFixed, FileText } from 'lucide-react'

/**
 * Synced lyrics panel for the currently playing song.
 * Finds lyrics by title and artist (LRCLIB), highlights the active line, scrolls automatically,
 * lets the user scroll by hand, adjust sync, and load a local .lrc file.
 */
export default function LyricsView({ track, position, onSeek }: {
  track: Track | null
  position: number
  onSeek?: (time: number) => void
}) {
  const [result, setResult] = useState<LyricsResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [offset, setOffset] = useState<number>(() => loadLyricsOffset())
  const [autoScroll, setAutoScroll] = useState(true)
  const [manualName, setManualName] = useState('')
  const boxRef = useRef<HTMLDivElement>(null)
  const activeLineRef = useRef<HTMLDivElement>(null)
  const reqRef = useRef(0)
  const lastTrackId = useRef<string | null>(null)

  const trackId = track?.id ?? null

  const load = useCallback(async (force: boolean) => {
    if (!track) { setResult(null); setError(''); return }
    const myReq = ++reqRef.current
    const manual = loadManualLyrics(track.id)
    if (manual) {
      setResult(manual)
      setManualName(manual.name || '')
      setError('')
      setLoading(false)
      return
    }
    setManualName('')
    setLoading(true)
    setError('')
    if (!force) setResult(null)
    try {
      const res = await fetchLyrics(track, force)
      if (myReq !== reqRef.current) return
      if (res) { setResult(res); setError('') }
      else { setResult(null); setError('No lyrics found for this song on LRCLIB. Try another title spelling, or load an .lrc file.') }
    } catch {
      if (myReq === reqRef.current) { setResult(null); setError('Lyrics could not be loaded. Check your internet connection and try again.') }
    }
    if (myReq === reqRef.current) setLoading(false)
  }, [track?.id, track?.name, track?.artist])

  useEffect(() => {
    if (!trackId) return
    if (lastTrackId.current === trackId) return
    lastTrackId.current = trackId
    setAutoScroll(true)
    void load(false)
  }, [trackId, load])

  // If metadata arrives later (artist/title from tags), reload once when it changes.
  useEffect(() => {
    if (!track) return
    const t = window.setTimeout(() => { if (!result && !loading && !error) void load(false) }, 50)
    return () => window.clearTimeout(t)
  }, [track?.artist, track?.name])

  const lines = result?.lines || []
  const currentIdx = useMemo(
    () => (result?.synced ? activeLyricIndex(lines, position, offset) : -1),
    [lines, position, offset, result?.synced],
  )

  // Auto-scroll the active line into view (only while "Follow" is on).
  useEffect(() => {
    if (!autoScroll || !result?.synced || currentIdx < 0) return
    const el = activeLineRef.current
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
  }, [currentIdx, autoScroll, result?.synced])

  // Manual scrolling turns off auto-follow; the user can re-enable it with the Follow button.
  const onUserScroll = () => { if (autoScroll) setAutoScroll(false) }

  const changeOffset = (delta: number) => {
    setOffset(prev => {
      const next = Math.round((prev + delta) * 10) / 10
      saveLyricsOffset(next)
      return next
    })
    setAutoScroll(true)
  }

  const handleFile = (file: File) => {
    if (!track) return
    const reader = new FileReader()
    reader.onload = () => {
      const text = String(reader.result || '')
      const saved = saveManualLyrics(track.id, text, file.name)
      if (!saved) { setError('This file has no readable lyric lines.'); return }
      setResult(saved)
      setManualName(file.name)
      setError('')
      setAutoScroll(true)
    }
    reader.readAsText(file)
  }

  const removeManual = () => {
    if (!track) return
    clearManualLyrics(track.id)
    void load(true)
  }

  if (!track) {
    return (
      <div className="empty">
        <h3>No song is playing</h3>
        <p>Start a song, then open Lyrics to see the words here.</p>
      </div>
    )
  }

  return (
    <div className="lyrics-view">
      <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
        <span className="chip" title={result?.name || undefined} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <FileText size={12} /> {result ? (result.synced ? `Synced · ${result.source}` : `Plain text · ${result.source}`) : 'Lyrics'}
        </span>
        <button className="btn btn-ghost" style={{ padding: '5px 9px', fontSize: 12 }} onClick={() => void load(true)} disabled={loading} aria-label="Search lyrics again">
          <RefreshCw size={13} className={loading ? 'spin' : undefined} /> {loading ? 'Searching…' : 'Search again'}
        </button>
        <label className="btn btn-ghost" style={{ padding: '5px 9px', fontSize: 12, cursor: 'pointer' }}>
          <Upload size={13} /> Load .lrc
          <input type="file" accept=".lrc,.txt" style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }}
            onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = '' }} />
        </label>
        {manualName && (
          <button className="btn btn-ghost" style={{ padding: '5px 9px', fontSize: 12 }} onClick={removeManual} title={'Remove ' + manualName}>
            Use online lyrics
          </button>
        )}
        <div className="row" style={{ gap: 4, marginLeft: 'auto' }}>
          <span style={{ fontSize: 11, color: 'var(--fg-muted)' }}>Sync</span>
          <button className="btn-icon" style={{ padding: 5 }} onClick={() => changeOffset(-0.5)} aria-label="Lyrics 0.5 seconds earlier"><Minus size={13} /></button>
          <span style={{ fontSize: 12, minWidth: 44, textAlign: 'center' }}>{(offset >= 0 ? '+' : '') + offset.toFixed(1)}s</span>
          <button className="btn-icon" style={{ padding: 5 }} onClick={() => changeOffset(0.5)} aria-label="Lyrics 0.5 seconds later"><Plus size={13} /></button>
        </div>
      </div>

      {result?.synced && (
        <div className="row" style={{ gap: 8, marginBottom: 6 }}>
          <button className={'chip' + (autoScroll ? ' active' : '')} onClick={() => setAutoScroll(a => !a)} title="Scroll with the song">
            <LocateFixed size={12} style={{ verticalAlign: 'middle' }} /> {autoScroll ? 'Following the song' : 'Follow lyrics'}
          </button>
          {!autoScroll && <span style={{ fontSize: 11, color: 'var(--fg-muted)' }}>Manual scroll is on.</span>}
        </div>
      )}

      {error && !loading && (
        <div className="empty" style={{ padding: '22px 10px' }}>
          <h3>Lyrics not available</h3>
          <p style={{ fontSize: 13 }}>{error}</p>
        </div>
      )}

      {loading && !result && (
        <div className="empty" style={{ padding: '26px 10px' }}>
          <p style={{ fontSize: 13 }}>Searching for “{track.name}” by {track.artist}…</p>
        </div>
      )}

      {result && (
        <div
          ref={boxRef}
          className="lyrics-box"
          onWheel={onUserScroll}
          onTouchStart={onUserScroll}
          onScroll={(e) => {
            // Ignore the programmatic scroll from scrollIntoView.
            const el = e.currentTarget
            if (autoScroll && activeLineRef.current) {
              const elRect = el.getBoundingClientRect()
              const lineRect = activeLineRef.current.getBoundingClientRect()
              const mid = elRect.top + elRect.height / 2
              if (Math.abs(lineRect.top + lineRect.height / 2 - mid) > elRect.height * 0.6) setAutoScroll(false)
            }
          }}
        >
          {lines.length === 0 ? (
            <div className="empty"><p>No lyric lines in this result.</p></div>
          ) : lines.map((line, i) => {
            const active = result.synced && i === currentIdx
            return (
              <div
                key={i}
                ref={active ? activeLineRef : undefined}
                className={'lyrics-line' + (active ? ' active' : '')}
                onClick={() => { if (result.synced && line.time !== null && onSeek) { onSeek(line.time - offset); setAutoScroll(true) } }}
                title={result.synced && onSeek ? 'Tap to jump to this line' : undefined}
                style={{ cursor: result.synced && onSeek ? 'pointer' : 'default' }}
              >
                {line.text || '♪'}
              </div>
            )
          })}
        </div>
      )}

      {track && result && !result.synced && (
        <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 6 }}>
          Plain lyrics: this song has no timed lyrics, so highlight is not available.
        </div>
      )}
    </div>
  )
}
