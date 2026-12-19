import { useMemo, useState } from 'react'
import { useStore } from '../store'
import {
  recommendations, frequentlySkipped, forgottenFavourites, similarTracks, personalReport, formatLongTime,
  SMART_PLAYLIST_IDEAS, skipCounts,
} from '../utils/intelligence'
import { storageReport } from '../utils/organiser'
import { formatBytes } from '../utils/format'
import { Sparkles, Play, ListPlus, SkipForward, Heart, Users, BarChart3, HardDrive, AlertTriangle } from 'lucide-react'

export default function Intelligence() {
  const tracks = useStore(s => s.tracks)
  const videos = useStore(s => s.videos)
  const playHistory = useStore(s => s.playHistory)
  const skipHistory = useStore(s => s.skipHistory)
  const playlists = useStore(s => s.playlists)
  const playTrack = useStore(s => s.playTrack)
  const createPlaylist = useStore(s => s.createPlaylist)
  const addToPlaylist = useStore(s => s.addToPlaylist)
  const [msg, setMsg] = useState('')
  const [seedId, setSeedId] = useState('')

  const recs = useMemo(() => recommendations(tracks, playHistory, 18), [tracks, playHistory])
  const skipped = useMemo(() => frequentlySkipped(tracks, skipHistory), [tracks, skipHistory])
  const forgotten = useMemo(() => forgottenFavourites(tracks, 30), [tracks])
  const report = useMemo(() => personalReport(tracks, videos, playHistory, skipHistory), [tracks, videos, playHistory, skipHistory])
  const storage = useMemo(() => storageReport(tracks, videos), [tracks, videos])
  const seed = tracks.find(t => t.id === seedId) || null
  const similar = useMemo(() => (seed ? similarTracks(tracks, seed, 12) : []), [seed, tracks])
  const skipMap = useMemo(() => skipCounts(skipHistory), [skipHistory])

  const savePlaylist = (baseName: string, list: typeof tracks) => {
    if (!list.length) { setMsg('Nothing to save yet.'); return }
    const exists = playlists.some(p => p.name === baseName)
    const name = exists ? `${baseName} · ${new Date().toLocaleDateString()}` : baseName
    const id = createPlaylist(name)
    list.forEach(t => addToPlaylist(id, t.id))
    setMsg(`Playlist "${name}" created with ${list.length} track(s). Open Playlists to find it.`)
  }

  const maxDay = Math.max(1, ...report.last7Days.map(d => d.count))

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 6 }}><Sparkles size={18} style={{ verticalAlign: 'middle' }} /> PLAYORA Intelligence</h2>
      <p style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 12 }}>
        Smart suggestions built only from your own library and listening history. Nothing is sent to a server.
      </p>
      {msg && <div className="card" style={{ marginBottom: 12, padding: 10, fontSize: 12, color: 'var(--accent)' }}>{msg}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 10, marginBottom: 14 }}>
        <Stat label="Estimated listening time" value={formatLongTime(report.listeningSeconds)} />
        <Stat label="Music plays" value={report.musicPlays} />
        <Stat label="Video watch time" value={formatLongTime(report.videoSeconds)} />
        <Stat label="Tracks skipped" value={report.skips} />
        <Stat label="Video completion" value={report.completionRate + '%'} />
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
          <h3 style={{ fontSize: 15 }}><Sparkles size={15} style={{ verticalAlign: 'middle' }} /> Smart recommendations</h3>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <button className="btn btn-primary" style={{ padding: '6px 12px', fontSize: 12 }} disabled={!recs.length} onClick={() => playTrack(recs[0].track.id, recs.map(r => r.track.id))}><Play size={13} /> Play all</button>
            <button className="btn btn-ghost" style={{ padding: '6px 12px', fontSize: 12 }} disabled={!recs.length} onClick={() => savePlaylist('For You', recs.map(r => r.track))}><ListPlus size={13} /> Save as playlist</button>
          </div>
        </div>
        {recs.length === 0 && <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Add music and play a few tracks. PLAYORA will learn your taste and suggest tracks here.</div>}
        {recs.slice(0, 10).map(r => (
          <div key={r.track.id} className="list-row" onClick={() => playTrack(r.track.id, recs.map(x => x.track.id))}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.track.name}</div>
              <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{r.track.artist} · {r.reason}</div>
            </div>
            <Play size={14} />
          </div>
        ))}
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3 style={{ fontSize: 15, marginBottom: 8 }}><ListPlus size={15} style={{ verticalAlign: 'middle' }} /> Smart playlist ideas</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 8 }}>
          {SMART_PLAYLIST_IDEAS.map(idea => {
            const list = idea.pick(tracks)
            return (
              <div key={idea.id} style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: 10 }}>
                <div style={{ fontWeight: 700, fontSize: 13 }}>{idea.name}</div>
                <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginBottom: 6 }}>{idea.note} · {list.length} track(s)</div>
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  <button className="btn btn-ghost" style={{ padding: '5px 9px', fontSize: 11 }} disabled={!list.length} onClick={() => playTrack(list[0].id, list.map(t => t.id))}><Play size={12} /> Play</button>
                  <button className="btn btn-ghost" style={{ padding: '5px 9px', fontSize: 11 }} disabled={!list.length} onClick={() => savePlaylist(idea.name, list)}><ListPlus size={12} /> Save playlist</button>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', marginBottom: 14 }}>
        <div className="card">
          <h3 style={{ fontSize: 15, marginBottom: 8 }}><SkipForward size={15} style={{ verticalAlign: 'middle' }} /> Frequently skipped</h3>
          {skipped.length === 0 ? (
            <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>No pattern yet. Press the skip button in the full player when you want to skip a track. Tracks you skip often will show here.</div>
          ) : skipped.slice(0, 8).map(s => (
            <div key={s.track.id} className="list-row" style={{ cursor: 'default' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{s.track.name}</div>
                <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>Skipped {s.skips}× · played {s.plays}×</div>
              </div>
            </div>
          ))}
          {skipped.length > 0 && <button className="btn btn-ghost" style={{ marginTop: 6, fontSize: 12 }} onClick={() => savePlaylist('Skip list', skipped.map(s => s.track))}><ListPlus size={13} /> Save skip list as playlist</button>}
        </div>

        <div className="card">
          <h3 style={{ fontSize: 15, marginBottom: 8 }}><Heart size={15} style={{ verticalAlign: 'middle' }} /> Forgotten favourites</h3>
          {forgotten.length === 0 ? (
            <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>No forgotten favourites. Favourite tracks that have not played for 30 days or more appear here.</div>
          ) : (
            <>
              <button className="btn btn-primary" style={{ marginBottom: 8, fontSize: 12 }} onClick={() => playTrack(forgotten[0].id, forgotten.map(t => t.id))}><Play size={13} /> Play {forgotten.length} favourites</button>
              {forgotten.slice(0, 7).map(t => (
                <div key={t.id} className="list-row" onClick={() => playTrack(t.id, forgotten.map(x => x.id))} style={{ padding: '6px 4px' }}>
                  <div style={{ flex: 1, fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.name} — {t.artist}</div>
                  <span style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{t.lastPlayedAt ? new Date(t.lastPlayedAt).toLocaleDateString() : 'never'}</span>
                </div>
              ))}
              <button className="btn btn-ghost" style={{ marginTop: 6, fontSize: 12 }} onClick={() => savePlaylist('Forgotten Favourites', forgotten)}><ListPlus size={13} /> Save as playlist</button>
            </>
          )}
        </div>

        <div className="card">
          <h3 style={{ fontSize: 15, marginBottom: 8 }}><Users size={15} style={{ verticalAlign: 'middle' }} /> Similar local music</h3>
          <select className="select" value={seedId} onChange={e => setSeedId(e.target.value)} aria-label="Choose a track">
            <option value="">Choose a track…</option>
            {tracks.map(t => <option key={t.id} value={t.id}>{t.name} — {t.artist}</option>)}
          </select>
          <div style={{ fontSize: 11, color: 'var(--fg-muted)', margin: '6px 0' }}>Matches by genre, artist, album, year and language.</div>
          {seed && similar.length === 0 && <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>No similar tracks found yet. Add genre or year tags in PLAYORA Organiser to improve matches.</div>}
          {seed && similar.length > 0 && (
            <>
              <button className="btn btn-primary" style={{ marginBottom: 6, fontSize: 12 }} onClick={() => playTrack(similar[0].id, similar.map(t => t.id))}><Play size={13} /> Play similar tracks</button>
              {similar.slice(0, 8).map(t => (
                <div key={t.id} className="list-row" onClick={() => playTrack(t.id, similar.map(x => x.id))} style={{ padding: '6px 4px' }}>
                  <div style={{ flex: 1, fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.name} — {t.artist}</div>
                </div>
              ))}
              <button className="btn btn-ghost" style={{ marginTop: 6, fontSize: 12 }} onClick={() => savePlaylist(`Like ${seed.name}`, similar)}><ListPlus size={13} /> Save as playlist</button>
            </>
          )}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3 style={{ fontSize: 15, marginBottom: 8 }}><BarChart3 size={15} style={{ verticalAlign: 'middle' }} /> Personal entertainment report</h3>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>
          {report.musicPlays} music play(s) and {report.videoPlays} video play(s) recorded. You watched {report.videosWatched} video(s) to the end and stopped part-way in {report.videosPartial}. Completion rate {report.completionRate}%.
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 70, marginBottom: 10 }}>
          {report.last7Days.map((d, i) => (
            <div key={i} title={`${d.label}: ${d.count}`} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, height: '100%', justifyContent: 'flex-end' }}>
              <div style={{ width: '100%', borderRadius: 4, background: 'linear-gradient(180deg,var(--accent-2),var(--accent))', height: Math.max(3, (d.count / maxDay) * 48) + 'px', opacity: d.count ? 1 : 0.25 }} />
              <span style={{ fontSize: 10, color: 'var(--fg-muted)' }}>{d.label}</span>
            </div>
          ))}
        </div>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))' }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 4 }}>Top artists</div>
            {report.topArtists.length === 0 ? <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>No data yet.</div> : report.topArtists.map(a => (
              <div key={a.name} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '2px 0' }}><span>{a.name}</span><b>{a.plays}×</b></div>
            ))}
          </div>
          <div>
            <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 4 }}>Top genres</div>
            {report.topGenres.length === 0 ? <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>No data yet. Run auto categorisation in PLAYORA Organiser to fill genres.</div> : report.topGenres.map(g => (
              <div key={g.name} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '2px 0' }}><span>{g.name}</span><b>{g.plays}×</b></div>
            ))}
          </div>
        </div>
      </div>

      <div className="card">
        <h3 style={{ fontSize: 15, marginBottom: 8 }}><HardDrive size={15} style={{ verticalAlign: 'middle' }} /> Duplicate and storage recommendations</h3>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>
          Library size {formatBytes(storage.totalBytes)} · music {formatBytes(storage.audioBytes)} · videos {formatBytes(storage.videoBytes)}.
        </div>
        {storage.duplicateGroups.length > 0 ? (
          <div style={{ fontSize: 12, marginBottom: 8 }}>
            <AlertTriangle size={14} color="#f59e0b" style={{ verticalAlign: 'middle' }} /> {storage.duplicateGroups.length} duplicate group(s) found. Removing {storage.duplicateFiles} extra cop{storage.duplicateFiles === 1 ? 'y' : 'ies'} could save about {formatBytes(storage.duplicateWaste)}. Open PLAYORA Organiser to review them.
          </div>
        ) : <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>No duplicate tracks found by tags. Run "Fingerprint device files" in PLAYORA Organiser for a file-level check.</div>}
        {storage.largest.slice(0, 5).map((x, i) => (
          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '2px 0' }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginRight: 8 }}>{x.name} <span style={{ color: 'var(--fg-muted)' }}>({x.kind})</span></span>
            <b>{formatBytes(x.bytes)}</b>
          </div>
        ))}
        {storage.largest.length === 0 && <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>File sizes appear after you connect device folders.</div>}
        <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 8 }}>Skips recorded: {skipHistory.length} · tracks with at least one skip: {skipMap.size}. Tracks with no cover: {tracks.filter(t => !t.cover).length}.</div>
      </div>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="card" style={{ padding: 12 }}>
      <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{label}</div>
      <div style={{ fontSize: 17, fontWeight: 700, marginTop: 2 }}>{value}</div>
    </div>
  )
}
