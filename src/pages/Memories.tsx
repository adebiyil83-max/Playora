import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store'
import { formatTime } from '../utils/format'
import { Sparkles, Play, CalendarHeart, ListPlus, Clock, Music2, Video as VideoIcon } from 'lucide-react'

/** PLAYORA Memories: listening history, "on this day" throwbacks and memory mixes. */
export default function Memories() {
  const tracks = useStore(s => s.tracks)
  const videos = useStore(s => s.videos)
  const playHistory = useStore(s => s.playHistory)
  const playlists = useStore(s => s.playlists)
  const playTrack = useStore(s => s.playTrack)
  const createPlaylist = useStore(s => s.createPlaylist)
  const addToPlaylist = useStore(s => s.addToPlaylist)
  const navigate = useNavigate()
  const [msg, setMsg] = useState('')

  const trackById = useMemo(() => new Map(tracks.map(t => [t.id, t])), [tracks])
  const videoById = useMemo(() => new Map(videos.map(v => [v.id, v])), [videos])

  const audioPlays = useMemo(() => playHistory.filter(e => e.kind === 'audio' && trackById.has(e.id)), [playHistory, trackById])
  const videoPlays = useMemo(() => playHistory.filter(e => e.kind === 'video' && videoById.has(e.id)), [playHistory, videoById])

  const stats = useMemo(() => {
    const counts = new Map<string, number>()
    audioPlays.forEach(e => counts.set(e.id, (counts.get(e.id) || 0) + 1))
    const topTracks = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 10)
      .map(([id, n]) => ({ track: trackById.get(id)!, plays: n })).filter(x => x.track)
    const artistCounts = new Map<string, number>()
    const genreCounts = new Map<string, number>()
    topTracks.forEach(({ track, plays }) => {
      artistCounts.set(track.artist, (artistCounts.get(track.artist) || 0) + plays)
      if (track.genre && track.genre !== 'Unknown') genreCounts.set(track.genre, (genreCounts.get(track.genre) || 0) + plays)
    })
    audioPlays.forEach(e => {
      const t = trackById.get(e.id)
      if (!t) return
      if (!topTracks.some(x => x.track.id === t.id)) {
        artistCounts.set(t.artist, (artistCounts.get(t.artist) || 0) + 1)
        if (t.genre && t.genre !== 'Unknown') genreCounts.set(t.genre, (genreCounts.get(t.genre) || 0) + 1)
      }
    })
    const topArtist = Array.from(artistCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '—'
    const topGenre = Array.from(genreCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '—'
    const days = new Set(audioPlays.map(e => new Date(e.ts).toDateString()))
    const first = audioPlays[0]?.ts || null
    return { topTracks, topArtist, topGenre, listeningDays: days.size, firstPlay: first, totalAudio: audioPlays.length, totalVideo: videoPlays.length }
  }, [audioPlays, videoPlays, trackById, videoById])

  // on this day: plays from earlier years with the same month and day
  const onThisDay = useMemo(() => {
    const now = new Date()
    const m = now.getMonth(), d = now.getDate(), y = now.getFullYear()
    const ids = new Set<string>()
    playHistory.forEach(e => {
      const dt = new Date(e.ts)
      if (dt.getMonth() === m && dt.getDate() === d && dt.getFullYear() < y) ids.add(e.id)
    })
    const fromHistory = Array.from(ids).map(id => trackById.get(id) || null).filter(Boolean) as NonNullable<ReturnType<typeof trackById.get>>[]
    const fromAdded = tracks.filter(t => {
      const dt = new Date(t.addedAt)
      return dt.getMonth() === m && dt.getDate() === d && dt.getFullYear() < y
    })
    const map = new Map<string, typeof tracks[number]>()
    ;[...fromHistory, ...fromAdded].forEach(t => map.set(t.id, t))
    return { tracks: Array.from(map.values()), year: y }
  }, [playHistory, tracks, trackById])

  // throwback: favourite or played tracks that have rested for 14+ days
  const throwbacks = useMemo(() => {
    const cutoff = Date.now() - 14 * 24 * 3600 * 1000
    const list = tracks.filter(t => (t.favorite || t.playCount > 0) && (!t.lastPlayedAt || t.lastPlayedAt < cutoff))
    return [...list].sort((a, b) => (b.playCount || 0) - (a.playCount || 0)).slice(0, 30)
  }, [tracks])

  // last 14 days activity (bars)
  const days = useMemo(() => {
    const out: { label: string; count: number }[] = []
    for (let i = 13; i >= 0; i--) {
      const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i)
      const next = d.getTime() + 24 * 3600 * 1000
      const count = playHistory.filter(e => e.ts >= d.getTime() && e.ts < next).length
      out.push({ label: d.toLocaleDateString([], { day: 'numeric', month: 'short' }), count })
    }
    return out
  }, [playHistory])
  const maxDay = Math.max(1, ...days.map(d => d.count))

  const recentlyWatchedVideos = useMemo(() => {
    const map = new Map<string, number>()
    videoPlays.forEach(e => map.set(e.id, Math.max(map.get(e.id) || 0, e.ts)))
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id]) => videoById.get(id)!).filter(Boolean)
  }, [videoPlays, videoById])

  const makeMemoryMix = (name: string, source: typeof tracks) => {
    const valid = source.filter(t => tracks.some(x => x.id === t.id)).slice(0, 40)
    if (!valid.length) { setMsg('Not enough listening data for this mix yet.'); return }
    const base = name.replace(/\s*\(.*?\)\s*$/, '')
    const existing = playlists.find(p => p.name === base || p.name.startsWith(base + ' ·'))
    const finalName = existing ? `${base} · ${new Date().toLocaleDateString()}` : base
    const id = createPlaylist(finalName)
    valid.forEach(t => addToPlaylist(id, t.id))
    setMsg(`Created the playlist "${finalName}" with ${valid.length} tracks. Open Playlists to see it.`)
  }

  return (
    <div className="fade-in">
      <div className="section-header" style={{ flexWrap: 'wrap', gap: 8 }}>
        <h2 className="section-title" style={{ marginRight: 'auto' }}><Sparkles size={18} style={{ verticalAlign: 'middle' }} /> PLAYORA Memories</h2>
        <button className="btn btn-ghost" onClick={() => navigate('/playlists')}><ListPlus size={15} /> Playlists</button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 10, marginBottom: 16 }}>
        <Stat label="Music plays recorded" value={stats.totalAudio} />
        <Stat label="Video plays recorded" value={stats.totalVideo} />
        <Stat label="Days with music" value={stats.listeningDays} />
        <Stat label="Top artist" value={stats.topArtist} />
        <Stat label="Top genre" value={stats.topGenre} />
        <Stat label="First play" value={stats.firstPlay ? new Date(stats.firstPlay).toLocaleDateString() : '—'} />
      </div>

      {msg && <div className="card" style={{ marginBottom: 12, padding: 10, fontSize: 12, color: 'var(--accent)' }}>{msg}</div>}

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><CalendarHeart size={16} style={{ verticalAlign: 'middle' }} /> On this day</h3>
        {onThisDay.tracks.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>No songs from earlier years on this date yet. Listen more and PLAYORA will remember them here.</div>
        ) : (
          <>
            <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>{onThisDay.tracks.length} songs you played or added on this date in earlier years.</div>
            {onThisDay.tracks.slice(0, 12).map(t => (
              <div key={t.id} className="list-row" onClick={() => playTrack(t.id, onThisDay.tracks.map(x => x.id))}>
                <div className="thumb">{t.cover ? <img src={t.cover} alt="" /> : <Music2 size={16} color="var(--fg-muted)" />}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{t.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{t.artist} · {formatTime(t.duration)}</div>
                </div>
                <Play size={14} />
              </div>
            ))}
            <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-primary" onClick={() => playTrack(onThisDay.tracks[0].id, onThisDay.tracks.map(x => x.id))}><Play size={14} /> Play this memory</button>
              <button className="btn btn-ghost" onClick={() => makeMemoryMix('On This Day', onThisDay.tracks)}><ListPlus size={14} /> Save as playlist</button>
            </div>
          </>
        )}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Clock size={16} style={{ verticalAlign: 'middle' }} /> Last 14 days</h3>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 90 }}>
          {days.map((d, i) => (
            <div key={i} title={`${d.label}: ${d.count} plays`} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, height: '100%', justifyContent: 'flex-end' }}>
              <div style={{ width: '100%', background: 'linear-gradient(180deg, var(--accent-2), var(--accent))', borderRadius: 4, height: Math.max(2, (d.count / maxDay) * 68) + 'px', opacity: d.count ? 1 : 0.25 }} />
              <span style={{ fontSize: 9, color: 'var(--fg-muted)' }}>{d.label.split(' ')[0]}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', marginBottom: 16 }}>
        <div className="card">
          <h3 style={{ marginBottom: 8 }}>Top tracks</h3>
          {stats.topTracks.length === 0 ? <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>No plays yet.</div> : stats.topTracks.map(({ track, plays }, i) => (
            <div key={track.id} className="list-row" onClick={() => playTrack(track.id, stats.topTracks.map(x => x.track.id))}>
              <span style={{ width: 18, fontSize: 12, color: 'var(--fg-muted)' }}>{i + 1}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{track.name}</div>
                <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{track.artist}</div>
              </div>
              <span style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{plays}×</span>
            </div>
          ))}
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 8 }}>Throwback mix</h3>
          <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>{throwbacks.length} songs that have not played for 14 days or more.</div>
          {throwbacks.length === 0 ? <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Play and favourite some songs first.</div> : (
            <>
              <button className="btn btn-primary" style={{ marginBottom: 8 }} onClick={() => playTrack(throwbacks[0].id, throwbacks.map(t => t.id))}><Play size={14} /> Play throwbacks</button>
              <div>
                {throwbacks.slice(0, 8).map(t => (
                  <div key={t.id} style={{ fontSize: 12, color: 'var(--fg-muted)', padding: '3px 0' }}>{t.name} — {t.artist}</div>
                ))}
              </div>
            </>
          )}
          <button className="btn btn-ghost" style={{ marginTop: 8 }} onClick={() => makeMemoryMix('Throwbacks', throwbacks)}><ListPlus size={14} /> Save throwback playlist</button>
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 8 }}><VideoIcon size={15} style={{ verticalAlign: 'middle' }} /> Recently rewatched</h3>
          {recentlyWatchedVideos.length === 0 ? <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>No video history yet.</div> : recentlyWatchedVideos.map(v => (
            <div key={v.id} className="list-row" onClick={() => navigate('/video/' + v.id)}>
              <div className="thumb" style={{ width: 52, height: 32 }}>{v.thumbnail ? <img src={v.thumbnail} alt="" /> : <VideoIcon size={14} />}</div>
              <div style={{ flex: 1, minWidth: 0, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v.name}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="card" style={{ padding: 12 }}>
      <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{label}</div>
      <div style={{ fontSize: 17, fontWeight: 700, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{value}</div>
    </div>
  )
}
