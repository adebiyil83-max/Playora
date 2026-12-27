import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { formatTime } from '../utils/format'
import {
  activeLyricIndex, getSavedLyrics, hasTimedLines, loadLyricsForTrack, parseLrc,
  saveLyrics, type SavedLyrics,
} from '../utils/lyrics'
import { RefreshCw, Upload, Minus, Plus, RotateCcw, Music2, AlignLeft } from 'lucide-react'

/**
 * Lyrics panel for the current music track. Finds lyrics on LRCLIB by title and artist,
 * highlights and auto-scrolls synced lines, allows manual scrolling, sync adjustment and
 * loading a local .lrc / .txt file. The chosen lyrics are remembered per song.
 */
export default function LyricsPanel({ maxHeight = 340 }: { maxHeight?: number }) {
  const currentTrackId = useStore(s => s.player.currentTrackId)
  const position = useStore(s => s.player.position)
  const tracks = useStore(s => s.tracks)
  const track = tracks.find(t => t.id === currentTrackId) || null

  const [data, setData] = useState<SavedLyrics | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [offsetMs, setOffsetMs] = useState(0)
  const [autoScroll, setAutoScroll] = useState(true)
  const [seekNote, setSeekNote] = useState('')

  const boxRef = useRef<HTMLDivElement>(null)
  const activeRef = useRef<HTMLDivElement>(null)
  const lastAutoRef = useRef(0)
  const resumeTimer = useRef<number | null>(null)

  const load = useCallback(async (force: boolean) => {
    if (!track) { setData(null); return }
    setLoading(true)
    setError('')
    try {
      const saved = getSavedLyrics(track)
      if (saved && !force) setData(saved)
      const got = await loadLyricsForTrack(track, { force })
      setData(got)
      setOffsetMs(got?.offsetMs || 0)
      if (!got) setError('No lyrics found for this song.')
    } catch (e: any) {
      setError(e?.message || 'Lyrics could not be loaded. Check your connection.')
    } finally {
      setLoading(false)
    }
  }, [track?.id, track?.name, track?.artist, track?.album, track?.duration])

  useEffect(() => {
    setData(null)
    setError('')
    setOffsetMs(0)
    setAutoScroll(true)
    void load(false)
  }, [track?.id, track?.name, track?.artist])

  useEffect(() => {
    return () => { if (resumeTimer.current !== null) window.clearTimeout(resumeTimer.current) }
  }, [])

  const lines = useMemo(() => {
    if (!data) return []
    if (data.syncedText) return parseLrc(data.syncedText)
    return []
  }, [data?.syncedText])

  const plainLines = useMemo(() => {
    if (!data) return []
    if (lines.length) return []
    return (data.plainText || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  }, [data?.plainText, lines.length])

  const activeIdx = lines.length ? activeLyricIndex(lines, position, offsetMs) : -1

  // Auto-scroll the active line to the centre while the user is not scrolling.
  useEffect(() => {
    if (!autoScroll || activeIdx < 0 || !activeRef.current || !boxRef.current) return
    lastAutoRef.current = Date.now()
    try {
      activeRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' })
    } catch {
      const el = activeRef.current
      const box = boxRef.current
      if (el && box) box.scrollTop = el.offsetTop - box.clientHeight / 2
    }
  }, [activeIdx, autoScroll, lines.length])

  const onUserScroll = () => {
    if (Date.now() - lastAutoRef.current < 800) return
    setAutoScroll(false)
    if (resumeTimer.current !== null) window.clearTimeout(resumeTimer.current)
    resumeTimer.current = window.setTimeout(() => setAutoScroll(true), 6000)
  }

  const changeOffset = (deltaMs: number) => {
    if (!track) return
    const next = Math.round(((offsetMs || 0) + deltaMs) / 100) * 100
    setOffsetMs(next)
    const saved = saveLyrics(track, { offsetMs: next })
    setData(cur => (cur ? { ...cur, offsetMs: next } : saved))
  }

  const onLoadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f || !track) return
    const reader = new FileReader()
    reader.onload = () => {
      const text = String(reader.result || '')
      if (!text.trim()) { setError('The selected file is empty.'); return }
      const synced = hasTimedLines(text)
      const saved = saveLyrics(track, {
        syncedText: synced ? text : '',
        plainText: synced ? '' : text,
        source: 'Manual file',
        manual: true,
        fileName: f.name,
        offsetMs,
      })
      setData(saved)
      setError('')
      setAutoScroll(true)
      setSeekNote('Loaded ' + f.name + (synced ? ' (synced)' : ' (plain text)'))
      window.setTimeout(() => setSeekNote(''), 2500)
    }
    reader.readAsText(f)
  }

  if (!track) {
    return (
      <div className="lyrics-panel">
        <div className="empty">
          <Music2 size={26} color="var(--fg-muted)" />
          <h3>No song is playing</h3>
          <p>Start a song and its lyrics will be found and shown here.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="lyrics-panel">
      <div className="lyrics-toolbar">
        <div className="lyrics-song">
          <strong>{track.name}</strong>
          <span>{track.artist}{data?.source ? ' · ' + data.source : ''}</span>
        </div>
        <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
          <label className="btn btn-ghost" style={{ cursor: 'pointer', padding: '5px 9px', fontSize: 12 }}>
            <Upload size={13} /> Load .lrc / .txt
            <input type="file" accept=".lrc,.txt,.srt,.vtt" style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }} onChange={onLoadFile} />
          </label>
          <button type="button" className="btn btn-ghost" style={{ padding: '5px 9px', fontSize: 12 }} disabled={loading} onClick={() => { void load(true) }}>
            <RefreshCw size={13} className={loading ? 'spin' : undefined} /> Reload
          </button>
        </div>
      </div>

      {lines.length > 0 && (
        <div className="lyrics-sync-row">
          <button type="button" className="chip" onClick={() => changeOffset(-500)} aria-label="Lyrics earlier by half a second"><Minus size={12} /> 0.5s</button>
          <span className="lyrics-offset">Sync {offsetMs >= 0 ? '+' : ''}{(offsetMs / 1000).toFixed(1)}s</span>
          <button type="button" className="chip" onClick={() => changeOffset(500)} aria-label="Lyrics later by half a second"><Plus size={12} /> 0.5s</button>
          <button type="button" className="chip" onClick={() => changeOffset(-offsetMs)} aria-label="Reset lyrics sync"><RotateCcw size={12} /> Reset</button>
          <button type="button" className={'chip' + (autoScroll ? ' active' : '')} onClick={() => setAutoScroll(a => !a)} aria-pressed={autoScroll}>
            <AlignLeft size={12} /> Auto-scroll {autoScroll ? 'on' : 'off'}
          </button>
        </div>
      )}

      {seekNote && <div className="lyrics-note">{seekNote}</div>}

      {loading && !data && <div className="lyrics-state">Looking for lyrics…</div>}

      {!loading && error && !data && (
        <div className="empty lyrics-empty">
          <h3>No lyrics found</h3>
          <p>{error} You can load a .lrc or .txt lyrics file with the button above.</p>
          <button type="button" className="btn btn-ghost" style={{ marginTop: 8 }} onClick={() => { void load(true) }}><RefreshCw size={14} /> Try again</button>
        </div>
      )}

      {!loading && data && lines.length > 0 && (
        <div
          ref={boxRef}
          className="lyrics-scroll"
          style={{ maxHeight }}
          onWheel={onUserScroll}
          onTouchMove={onUserScroll}
          onScroll={onUserScroll}
        >
          {lines.map((l, i) => {
            const active = i === activeIdx
            return (
              <div
                key={i}
                ref={active ? activeRef : undefined}
                className={'lyrics-line' + (active ? ' active' : '') + (i < activeIdx ? ' past' : '')}
                onClick={() => {
                  // Seek the music player to the tapped lyric line (uses the store position sync).
                  if (lines.length) {
                    const target = Math.max(0, l.time - offsetMs / 1000)
                    useStore.getState().setPosition(target)
                    const a = document.querySelector('audio[data-playora-engine]') as HTMLAudioElement | null
                    if (a) { try { a.currentTime = target } catch { /* ignore */ } }
                  }
                }}
              >
                {l.text || '♪'}
              </div>
            )
          })}
        </div>
      )}

      {!loading && data && lines.length === 0 && plainLines.length > 0 && (
        <div ref={boxRef} className="lyrics-scroll lyrics-plain" style={{ maxHeight }} onScroll={onUserScroll}>
          {plainLines.map((l, i) => <div key={i} className="lyrics-line">{l}</div>)}
          <div className="lyrics-foot">Plain lyrics (no timing) · {data.source}</div>
        </div>
      )}

      {data && data.manual && <div className="lyrics-foot">Manual lyrics{data.fileName ? ' · ' + data.fileName : ''} · saved for this song</div>}
      {lines.length > 0 && (
        <div className="lyrics-time">Current line at {formatTime(Math.max(0, (lines[Math.max(0, activeIdx)]?.time || 0) - offsetMs / 1000))}</div>
      )}
    </div>
  )
}
