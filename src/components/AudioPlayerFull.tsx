import { useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { formatTime } from '../utils/format'
import Visualizer from './Visualizer'
import Cover from './Cover'
import LyricsView from './LyricsView'
import {
  X, Play, Pause, SkipForward, SkipBack, Shuffle, Repeat, Repeat1, Heart, Volume2, ListMusic,
  Save, Trash2, ArrowUp, ArrowDown, ArrowUpDown, Clock, XCircle,
} from 'lucide-react'
import type { PlayerState } from '../types'

const BACKGROUNDS: Record<string, string> = {
  aurora: 'linear-gradient(135deg,#0b2a1c,#0d2b2a 55%,#071a12)',
  midnight: 'linear-gradient(135deg,#07140f,#123326 60%,#05090c)',
  ember: 'linear-gradient(135deg,#3b1010,#7c2d12 60%,#1a0a0a)',
  forest: 'linear-gradient(135deg,#0b2e1f,#14532d 60%,#052e16)',
  plain: 'var(--bg-card)',
}

export type PlayerTab = 'player' | 'queue' | 'equalizer' | 'lyrics' | 'playlists'

export default function AudioPlayerFull({ onClose, initialTab = 'player' }: { onClose: () => void; initialTab?: PlayerTab }) {
  const player = useStore(s => s.player)
  const currentTrackId = player.currentTrackId
  const isPlaying = player.isPlaying
  const position = player.position
  const duration = player.duration
  const shuffle = player.shuffle
  const repeat = player.repeat
  const queue = player.queue
  const queueIndex = player.queueIndex
  const tracks = useStore(s => s.tracks)
  // A lookup map keeps the player and the queue fast with a large music library.
  const trackById = useMemo(() => new Map(tracks.map(t => [t.id, t])), [tracks])
  const track = currentTrackId ? trackById.get(currentTrackId) || null : null
  const settings = useStore(s => s.settings)
  const playlists = useStore(s => s.playlists)
  const createPlaylist = useStore(s => s.createPlaylist)
  const addToPlaylist = useStore(s => s.addToPlaylist)
  const savedQueues = useStore(s => s.savedQueues)
  const togglePlay = useStore(s => s.togglePlay)
  const next = useStore(s => s.next)
  const prev = useStore(s => s.prev)
  const toggleShuffle = useStore(s => s.toggleShuffle)
  const cycleRepeat = useStore(s => s.cycleRepeat)
  const setPosition = useStore(s => s.setPosition)
  const setSettings = useStore(s => s.setSettings)
  const toggleFav = useStore(s => s.toggleFavoriteTrack)
  const jumpQueue = useStore(s => s.jumpQueue)
  const reorderQueue = useStore(s => s.reorderQueue)
  const removeFromQueue = useStore(s => s.removeFromQueue)
  const sortQueue = useStore(s => s.sortQueue)
  const reverseQueue = useStore(s => s.reverseQueue)
  const shuffleQueue = useStore(s => s.shuffleQueue)
  const saveQueue = useStore(s => s.saveQueue)
  const loadQueue = useStore(s => s.loadQueue)
  const deleteQueue = useStore(s => s.deleteQueue)
  const setQueue = useStore(s => s.setQueue)
  const pressTimer = useRef<number | null>(null)
  const [tab, setTab] = useState<PlayerTab>(initialTab)
  const [newPlaylistName, setNewPlaylistName] = useState('')
  const [selectedPlaylist, setSelectedPlaylist] = useState('')
  const [queueName, setQueueName] = useState('')
  const [sortMode, setSortMode] = useState<'title' | 'artist' | 'album' | 'duration' | 'added'>('title')
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [toast, setToast] = useState('')

  const flash = (m: string) => { setToast(m); window.setTimeout(() => setToast(''), 2200) }
  const bg = BACKGROUNDS[settings.playerBackground] || BACKGROUNDS.aurora

  if (!track && tab === 'player') return null

  const queueTracks = useMemo(
    () => queue.map(id => trackById.get(id)).filter(Boolean) as NonNullable<typeof track>[],
    [queue, trackById],
  )

  const doSaveQueue = () => {
    if (!queue.length) { flash('The queue is empty. Start some music first.'); return }
    const id = saveQueue(queueName.trim() || `Queue ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`)
    if (id) { setQueueName(''); flash('Queue saved. Find it in the Queue tab and on the Playlists page.') }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 460, backgroundImage: settings.playerBackground === 'plain' ? undefined : bg, backgroundSize: 'cover' }} onClick={e => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <button className={'chip' + (tab === 'player' ? ' active' : '')} onClick={() => setTab('player')}>Player</button>
            <button className={'chip' + (tab === 'queue' ? ' active' : '')} onClick={() => setTab('queue')}>
              <ListMusic size={13} style={{ verticalAlign: 'middle' }} /> Queue ({queue.length})
            </button>
            <button className={'chip' + (tab === 'equalizer' ? ' active' : '')} onClick={() => setTab('equalizer')}>Equalizer</button>
            <button className={'chip' + (tab === 'lyrics' ? ' active' : '')} onClick={() => setTab('lyrics')}>Lyrics</button>
            <button className={'chip' + (tab === 'playlists' ? ' active' : '')} onClick={() => setTab('playlists')}>Playlists</button>
          </div>
          <button className="btn-icon" onClick={onClose} aria-label="Close player"><X /></button>
        </div>

        {tab === 'player' && track && (
          <>
            <div
              onDoubleClick={() => { if (settings.gestures.doubleTapPlay) togglePlay() }}
              onPointerDown={() => {
                if (!settings.gestures.longPressFav) return
                pressTimer.current = window.setTimeout(() => { toggleFav(track.id); flash('Favourite toggled'); pressTimer.current = null }, 600)
              }}
              onPointerUp={() => { if (pressTimer.current) { clearTimeout(pressTimer.current); pressTimer.current = null } }}
              onPointerLeave={() => { if (pressTimer.current) { clearTimeout(pressTimer.current); pressTimer.current = null } }}
              style={{ aspectRatio: '1', borderRadius: 'var(--radius)', overflow: 'hidden', background: 'linear-gradient(135deg,#10231a,#0c1a16)', display: 'grid', placeItems: 'center', marginBottom: 12, position: 'relative', touchAction: 'manipulation' }}>
              <Cover src={track.cover} alt={track.name + ' album artwork'} />
            </div>
            <div style={{ marginBottom: 10 }}>
              <Visualizer style={settings.visualizerStyle} playing={isPlaying} height={72} />
            </div>
            <div style={{ textAlign: 'center', marginBottom: 12 }}>
              <div style={{ fontSize: 20, fontWeight: 700 }}>{track.name}</div>
              <div style={{ color: 'var(--fg-muted)' }}>{track.artist} • {track.album}{track.genre && track.genre !== 'Unknown' ? ' • ' + track.genre : ''}</div>
              <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 2 }}>Track {queueIndex + 1} of {Math.max(1, queue.length)}</div>
            </div>
            <input className="range" type="range" min={0} max={duration || 0} step={0.5} value={position} aria-label="Seek" onChange={e => setPosition(+e.target.value)} />
            <div className="row" style={{ justifyContent: 'space-between', fontSize: 12, color: 'var(--fg-muted)', marginBottom: 12 }}>
              <span>{formatTime(position)}</span><span>{formatTime(duration)}</span>
            </div>
            <div className="row" style={{ justifyContent: 'center', gap: 20, marginBottom: 16 }}>
              <button className="btn-icon" onClick={toggleShuffle} style={{ color: shuffle ? 'var(--accent)' : 'inherit', position: 'relative' }} aria-label="Shuffle" title={shuffle ? 'Shuffle on' : 'Shuffle off'}>
                <Shuffle size={20} />
              </button>
              <button className="btn-icon" onClick={prev} aria-label="Previous track" title="Previous"><SkipBack size={24} /></button>
              <button onClick={togglePlay} style={{ width: 60, height: 60, borderRadius: '50%', background: 'linear-gradient(135deg,var(--accent),var(--accent-2))', color: 'white', display: 'grid', placeItems: 'center', boxShadow: '0 0 24px var(--accent-glow)' }} aria-label={isPlaying ? 'Pause' : 'Play'}>
                {isPlaying ? <Pause size={26} /> : <Play size={26} />}
              </button>
              <button className="btn-icon" onClick={next} aria-label="Next track" title="Next"><SkipForward size={24} /></button>
              <button className="btn-icon" onClick={cycleRepeat} style={{ color: repeat !== 'off' ? 'var(--accent)' : 'inherit', position: 'relative' }} aria-label={'Repeat: ' + repeat} title={repeat === 'one' ? 'Repeat one' : repeat === 'all' ? 'Repeat queue' : 'Repeat off'}>
                {repeat === 'one' ? <Repeat1 size={20} /> : <Repeat size={20} />}
              </button>
            </div>
            <div className="row" style={{ gap: 10, marginBottom: 12 }}>
              <button className="btn-icon" onClick={() => toggleFav(track.id)} style={{ color: track.favorite ? 'var(--danger)' : 'inherit' }} aria-label="Favourite"><Heart size={20} fill={track.favorite ? 'currentColor' : 'none'} /></button>
              <Volume2 size={18} />
              <input className="range" type="range" min={0} max={1} step={0.01} value={settings.volume} aria-label="Volume" onChange={e => setSettings({ volume: +e.target.value })} />
              {(settings.volumeBoost || 0) > 0 && <span className="boost-badge" title="Volume boost is active">BOOST {Math.round(100 + (settings.volumeBoost || 0) * 100)}%</span>}
            </div>
            <div className="col" style={{ gap: 4, marginBottom: 12 }}>
              <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Volume boost: {Math.round(100 + (settings.volumeBoost || 0) * 100)}%</label>
              <input className="range" type="range" min={0} max={1} step={0.05} value={settings.volumeBoost || 0} aria-label="Volume boost" onChange={e => setSettings({ volumeBoost: +e.target.value })} />
              <div style={{ fontSize: 10.5, color: (settings.volumeBoost || 0) > 0 ? '#f59e0b' : 'var(--fg-muted)', lineHeight: 1.4 }}>
                {(settings.volumeBoost || 0) > 0
                  ? 'Boost is active. Extra gain is applied by the audio engine, with a limiter to reduce clipping. Loud sound can damage your hearing. Use with care.'
                  : 'Move the slider above 100% for extra gain (up to 200%). Phone volume buttons still work as normal.'}
              </div>
            </div>
            <div className="col" style={{ gap: 8 }}>
              <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Speed: {settings.playbackSpeed}x</label>
              <input className="range" type="range" min={0.5} max={2} step={0.25} value={settings.playbackSpeed} aria-label="Speed" onChange={e => setSettings({ playbackSpeed: +e.target.value })} />
            </div>
            <div className="col" style={{ gap: 8, marginTop: 12 }}>
              <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
                <Clock size={12} style={{ verticalAlign: 'middle' }} /> Sleep timer (min){settings.sleepTimerMinutes ? ` — stops in ${settings.sleepTimerMinutes} min with a ${settings.sleepFadeSeconds}s fade` : ''}
              </label>
              <select className="select" value={settings.sleepTimerMinutes ?? ''} onChange={e => setSettings({ sleepTimerMinutes: e.target.value ? +e.target.value : null })}>
                <option value="">Off</option>
                {[5,10,15,30,45,60,90].map(m => <option key={m} value={m}>{m} minutes</option>)}
              </select>
            </div>
          </>
        )}

        {tab === 'equalizer' && (
          <div>
            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>Equalizer &amp; audio effects</div>
            <div className="row" style={{ gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
              {Object.keys({ Flat: 0, 'Bass Boost': 0, 'Treble Boost': 0, Vocal: 0, Rock: 0, Pop: 0, Jazz: 0, Classical: 0 }).map(p => (
                <button key={p} className={'chip' + (settings.equalizerPreset === p ? ' active' : '')} onClick={() => setSettings({ equalizerPreset: p })}>{p}</button>
              ))}
            </div>
            <div className="col" style={{ gap: 8, marginBottom: 10 }}>
              <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Bass boost: {settings.bassBoost}</label>
              <input className="range" type="range" min={0} max={12} step={1} value={settings.bassBoost} onChange={e => setSettings({ bassBoost: +e.target.value })} />
            </div>
            <div className="col" style={{ gap: 8 }}>
              {settings.eqBands.map((g, i) => (
                <div key={i} className="row" style={{ gap: 8 }}>
                  <span style={{ fontSize: 11, width: 40 }}>{[32,64,125,250,500,1000,2000,4000,8000,16000][i]}Hz</span>
                  <input className="range" type="range" min={-12} max={12} step={1} value={g} onChange={e => {
                    const next = [...settings.eqBands]; next[i] = +e.target.value; setSettings({ eqBands: next, equalizerPreset: 'Flat' })
                  }} />
                  <span style={{ fontSize: 11, width: 28 }}>{g}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'lyrics' && (
          <LyricsView track={track} position={position} onSeek={(t) => setPosition(t)} />
        )}

        {tab === 'playlists' && (
          <div>
            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>Playlist management</div>
            <div className="row" style={{ gap: 8, marginBottom: 10 }}>
              <input className="input" placeholder="New playlist name" value={newPlaylistName} onChange={e => setNewPlaylistName(e.target.value)} />
              <button className="btn btn-primary" onClick={() => { if (newPlaylistName.trim()) { createPlaylist(newPlaylistName.trim()); setNewPlaylistName('') } }}>Create</button>
            </div>
            <div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
              <select className="select" value={selectedPlaylist} onChange={e => setSelectedPlaylist(e.target.value)}>
                <option value="">Choose playlist…</option>
                {playlists.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <button className="btn btn-ghost" disabled={!selectedPlaylist || !track} onClick={() => { if (selectedPlaylist && track) { addToPlaylist(selectedPlaylist, track.id); flash('Added to playlist') } }}>Add current song</button>
            </div>
            <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Playlists: {playlists.length}</div>
          </div>
        )}

        {tab === 'queue' && (
          <div>
            <div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
              <select className="select" style={{ width: 'auto', flex: 1, minWidth: 130 }} value={sortMode} onChange={e => setSortMode(e.target.value as any)} aria-label="Queue sort order">
                <option value="title">Sort: Title</option>
                <option value="artist">Sort: Artist</option>
                <option value="album">Sort: Album</option>
                <option value="duration">Sort: Duration</option>
                <option value="added">Sort: Recently added</option>
              </select>
              <button className="btn btn-ghost" onClick={() => { sortQueue(sortMode); flash('Queue re-ordered.') }}><ArrowUpDown size={14} /> Apply</button>
              <button className="btn btn-ghost" onClick={() => { reverseQueue(); flash('Queue reversed.') }}>Reverse</button>
              <button className="btn btn-ghost" onClick={() => { shuffleQueue(); flash('Queue shuffled.') }}>Shuffle order</button>
            </div>
            <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginBottom: 8 }}>Drag a row, or use the arrows, to change the playback order. Tap a row to play it now.</div>

            {queueTracks.length === 0 ? (
              <div className="empty"><h3>Queue is empty</h3><p>Play a song, album, folder or playlist to fill the queue.</p></div>
            ) : (
              <div style={{ maxHeight: 320, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)' }}>
                {queue.map((tid, i) => {
                  const t = trackById.get(tid)
                  if (!t) return null
                  const isCur = i === queueIndex
                  return (
                    <div
                      key={tid + i}
                      className="list-row"
                      draggable
                      onDragStart={() => setDragFrom(i)}
                      onDragOver={e => e.preventDefault()}
                      onDrop={e => { e.preventDefault(); if (dragFrom !== null && dragFrom !== i) reorderQueue(dragFrom, i); setDragFrom(null) }}
                      onDragEnd={() => setDragFrom(null)}
                      onClick={() => jumpQueue(i)}
                      style={{ background: isCur ? 'var(--accent-glow)' : undefined, borderRadius: 0, padding: '7px 8px', gap: 8 }}
                    >
                      <span style={{ width: 20, fontSize: 11, color: 'var(--fg-muted)', textAlign: 'right' }}>{isCur && isPlaying ? '▶' : i + 1}</span>
                      <div className="thumb" style={{ width: 34, height: 34 }}>
                        <Cover src={t.cover} alt="" />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: isCur ? 700 : 500, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.name}</div>
                        <div style={{ fontSize: 11, color: 'var(--fg-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.artist}</div>
                      </div>
                      <span style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{formatTime(t.duration)}</span>
                      <button className="btn-icon" style={{ padding: 4 }} disabled={i === 0} onClick={e => { e.stopPropagation(); reorderQueue(i, i - 1) }} aria-label="Move up"><ArrowUp size={13} /></button>
                      <button className="btn-icon" style={{ padding: 4 }} disabled={i === queue.length - 1} onClick={e => { e.stopPropagation(); reorderQueue(i, i + 1) }} aria-label="Move down"><ArrowDown size={13} /></button>
                      <button className="btn-icon" style={{ padding: 4 }} onClick={e => { e.stopPropagation(); removeFromQueue(tid) }} aria-label="Remove from queue"><XCircle size={15} /></button>
                    </div>
                  )
                })}
              </div>
            )}

            {queueTracks.length > 0 && (
              <div className="row" style={{ gap: 8, marginTop: 8 }}>
                <button className="btn btn-ghost" onClick={() => { setQueue([], 0); flash('Queue cleared.') }}><Trash2 size={14} /> Clear queue</button>
              </div>
            )}

            <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
              <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}><Save size={14} style={{ verticalAlign: 'middle' }} /> Save this queue</div>
              <div className="row" style={{ gap: 8 }}>
                <input className="input" placeholder="Queue name (optional)" value={queueName} onChange={e => setQueueName(e.target.value)} />
                <button className="btn btn-primary" onClick={doSaveQueue}>Save</button>
              </div>
              {savedQueues.length > 0 && (
                <div style={{ marginTop: 10 }}>
                  <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 6 }}>Saved queues ({savedQueues.length})</div>
                  <div style={{ display: 'grid', gap: 6, maxHeight: 180, overflowY: 'auto' }}>
                    {savedQueues.map(q => (
                      <div key={q.id} className="row" style={{ gap: 8, padding: '6px 8px', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)' }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{q.name}</div>
                          <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{q.trackIds.length} tracks · {new Date(q.createdAt).toLocaleDateString()}</div>
                        </div>
                        <button className="btn btn-ghost" style={{ padding: '6px 10px' }} onClick={() => { loadQueue(q.id); setTab('player'); flash('Queue loaded.') }}><Play size={13} /> Load</button>
                        <button className="btn-icon" onClick={() => deleteQueue(q.id)} aria-label={'Delete queue ' + q.name}><Trash2 size={14} /></button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            {toast && <div style={{ marginTop: 10, fontSize: 12, color: 'var(--accent)' }}>{toast}</div>}
          </div>
        )}
        {tab === 'player' && toast && <div style={{ marginTop: 10, fontSize: 12, color: 'var(--accent)' }}>{toast}</div>}
      </div>
    </div>
  )
}

export type { PlayerState }
