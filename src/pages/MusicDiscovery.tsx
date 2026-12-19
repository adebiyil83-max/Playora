import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { decadeOf } from '../utils/intelligence'
import { formatTime } from '../utils/format'
import { Compass, Play, ListPlus, Globe, Music2, Disc3, CalendarDays, Users, Square } from 'lucide-react'

interface OnlineTrack { trackId: number; trackName: string; artistName: string; collectionName: string; previewUrl?: string; artworkUrl100?: string; releaseDate?: string; trackTimeMillis?: number }

export default function MusicDiscovery() {
  const tracks = useStore(s => s.tracks)
  const playlists = useStore(s => s.playlists)
  const playTrack = useStore(s => s.playTrack)
  const createPlaylist = useStore(s => s.createPlaylist)
  const addToPlaylist = useStore(s => s.addToPlaylist)
  const [msg, setMsg] = useState('')
  const [artist, setArtist] = useState('')
  const [albumArtist, setAlbumArtist] = useState('')
  const [onlineQ, setOnlineQ] = useState('')
  const [online, setOnline] = useState<OnlineTrack[]>([])
  const [onlineMsg, setOnlineMsg] = useState('')
  const [onlineBusy, setOnlineBusy] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [previewId, setPreviewId] = useState<number | null>(null)

  useEffect(() => () => { try { audioRef.current?.pause() } catch {} }, [])

  const savePlaylist = (name: string, list: typeof tracks) => {
    if (!list.length) { setMsg('No tracks to save.'); return }
    const exists = playlists.some(p => p.name === name)
    const final = exists ? `${name} · ${new Date().toLocaleDateString()}` : name
    const id = createPlaylist(final)
    list.forEach(t => addToPlaylist(id, t.id))
    setMsg(`Playlist "${final}" created with ${list.length} track(s).`)
  }

  const decades = useMemo(() => {
    const map = new Map<string, typeof tracks>()
    tracks.forEach(t => {
      const d = decadeOf(t)
      if (!map.has(d)) map.set(d, [])
      map.get(d)!.push(t)
    })
    return Array.from(map.entries()).sort((a, b) => a[0] === 'Unknown' ? 1 : b[0] === 'Unknown' ? -1 : a[0].localeCompare(b[0]))
  }, [tracks])

  const genreMap = useMemo(() => {
    const map = new Map<string, typeof tracks>()
    tracks.forEach(t => {
      const g = t.genre && t.genre !== 'Unknown' ? t.genre : 'Not set'
      if (!map.has(g)) map.set(g, [])
      map.get(g)!.push(t)
    })
    return Array.from(map.entries()).sort((a, b) => b[1].length - a[1].length)
  }, [tracks])

  const languageMap = useMemo(() => {
    const map = new Map<string, typeof tracks>()
    tracks.forEach(t => {
      const l = t.language || 'Not set'
      if (!map.has(l)) map.set(l, [])
      map.get(l)!.push(t)
    })
    return Array.from(map.entries()).sort((a, b) => b[1].length - a[1].length)
  }, [tracks])

  const yearMap = useMemo(() => {
    const map = new Map<number, typeof tracks>()
    tracks.forEach(t => {
      if (!t.year) return
      if (!map.has(t.year)) map.set(t.year, [])
      map.get(t.year)!.push(t)
    })
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0])
  }, [tracks])

  const artists = useMemo(() => {
    const map = new Map<string, { tracks: typeof tracks; genres: Set<string>; decades: Set<string> }>()
    tracks.forEach(t => {
      if (!t.artist || t.artist === 'Unknown Artist') return
      if (!map.has(t.artist)) map.set(t.artist, { tracks: [], genres: new Set(), decades: new Set() })
      const e = map.get(t.artist)!
      e.tracks.push(t)
      if (t.genre && t.genre !== 'Unknown') e.genres.add(t.genre)
      if (t.year) e.decades.add(decadeOf(t))
    })
    return Array.from(map.entries()).sort((a, b) => b[1].tracks.length - a[1].tracks.length)
  }, [tracks])

  const similarArtists = useMemo(() => {
    const me = artists.find(([name]) => name === artist)
    if (!me) return []
    const mine = me[1]
    return artists
      .filter(([name]) => name !== artist)
      .map(([name, info]) => {
        let score = 0
        info.genres.forEach(g => { if (mine.genres.has(g)) score += 2 })
        info.decades.forEach(d => { if (mine.decades.has(d)) score += 1 })
        // listeners also play both artists
        const overlap = info.tracks.filter(t => mine.tracks.some(x => x.favorite === true && t.favorite === true)).length
        if (overlap) score += 1
        return { name, info, score }
      })
      .filter(x => x.score > 0)
      .sort((a, b) => b.score - a.score || b.info.tracks.length - a.info.tracks.length)
      .slice(0, 12)
  }, [artist, artists])

  const relatedAlbums = useMemo(() => {
    const map = new Map<string, { artist: string; genre: string; tracks: typeof tracks }>()
    tracks.forEach(t => {
      if (!t.album || t.album === 'Unknown Album') return
      const key = t.artist + ' — ' + t.album
      if (!map.has(key)) map.set(key, { artist: t.artist, genre: t.genre, tracks: [] })
      map.get(key)!.tracks.push(t)
    })
    const sel = map.get(albumArtist)
    if (!sel) return []
    const selGenres = new Set(sel.tracks.map(t => t.genre).filter(g => g && g !== 'Unknown'))
    return Array.from(map.entries())
      .filter(([key]) => key !== albumArtist)
      .map(([name, info]) => {
        let score = 0
        if (info.artist === sel.artist) score += 3
        if (selGenres.has(info.genre)) score += 2
        return { name, info, score }
      })
      .filter(x => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 12)
  }, [albumArtist, tracks])

  const searchOnline = async () => {
    const q = onlineQ.trim()
    if (!q) { setOnlineMsg('Type a song, artist or album name.'); return }
    setOnlineBusy(true); setOnlineMsg('')
    try {
      const res = await fetch(`https://itunes.apple.com/search?media=music&entity=song&limit=12&term=${encodeURIComponent(q)}`)
      if (!res.ok) throw new Error('HTTP ' + res.status)
      const data = await res.json()
      const list: OnlineTrack[] = Array.isArray(data?.results) ? data.results : []
      setOnline(list)
      setOnlineMsg(list.length ? `Found ${list.length} song(s) in the public catalogue. Previews are 30 seconds long.` : 'No songs found.')
    } catch {
      setOnline([])
      setOnlineMsg('The online catalogue could not be reached. Check your internet connection. Some networks block this request.')
    }
    setOnlineBusy(false)
  }

  const togglePreview = (t: OnlineTrack) => {
    if (!t.previewUrl) return
    if (previewId === t.trackId) {
      audioRef.current?.pause(); setPreviewId(null); return
    }
    try { audioRef.current?.pause() } catch {}
    const a = new Audio(t.previewUrl)
    a.onended = () => setPreviewId(null)
    a.play().then(() => setPreviewId(t.trackId)).catch(() => { setOnlineMsg('The preview could not play in this browser.'); setPreviewId(null) })
    audioRef.current = a
  }

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 6 }}><Compass size={18} style={{ verticalAlign: 'middle' }} /> Music Discovery</h2>
      <p style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 12 }}>
        Browse your library by decade, genre, language, artist and release year. Online discovery uses the public Apple iTunes Search catalogue and needs internet.
      </p>
      {msg && <div className="card" style={{ marginBottom: 12, padding: 10, fontSize: 12, color: 'var(--accent)' }}>{msg}</div>}

      <div className="card" style={{ marginBottom: 14 }}>
        <h3 style={{ fontSize: 15, marginBottom: 8 }}><CalendarDays size={15} style={{ verticalAlign: 'middle' }} /> Decades</h3>
        {decades.length === 0 && <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Add music first. Years come from file tags and the metadata editor in PLAYORA Organiser.</div>}
        {decades.map(([d, list]) => (
          <div key={d} style={{ marginBottom: 10 }}>
            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
              <div style={{ fontWeight: 700, fontSize: 13 }}>{d} <span style={{ fontWeight: 400, color: 'var(--fg-muted)', fontSize: 11 }}>· {list.length} track(s)</span></div>
              <div className="row" style={{ gap: 6 }}>
                <button className="btn btn-ghost" style={{ padding: '5px 9px', fontSize: 11 }} onClick={() => playTrack(list[0].id, list.map(t => t.id))}><Play size={12} /> Play</button>
                <button className="btn btn-ghost" style={{ padding: '5px 9px', fontSize: 11 }} onClick={() => savePlaylist(d === 'Unknown' ? 'Unknown year' : d + ' playlist', list)}><ListPlus size={12} /> Save playlist</button>
              </div>
            </div>
            <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 3 }}>{list.slice(0, 6).map(t => t.name).join(', ')}{list.length > 6 ? ' …' : ''}</div>
          </div>
        ))}
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', marginBottom: 14 }}>
        <div className="card">
          <h3 style={{ fontSize: 15, marginBottom: 8 }}><Music2 size={15} style={{ verticalAlign: 'middle' }} /> Genres</h3>
          {genreMap.length === 0 && <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>No music yet.</div>}
          {genreMap.map(([g, list]) => (
            <div key={g} className="row" style={{ justifyContent: 'space-between', gap: 6, padding: '4px 0' }}>
              <span style={{ fontSize: 13 }}>{g} <span style={{ color: 'var(--fg-muted)', fontSize: 11 }}>({list.length})</span></span>
              <span className="row" style={{ gap: 4 }}>
                <button className="btn-icon" title={'Play ' + g} aria-label={'Play ' + g} onClick={() => playTrack(list[0].id, list.map(t => t.id))}><Play size={13} /></button>
                <button className="btn-icon" title={'Save ' + g + ' as playlist'} aria-label={'Save ' + g + ' as playlist'} onClick={() => savePlaylist(g + ' mix', list)}><ListPlus size={13} /></button>
              </span>
            </div>
          ))}
        </div>

        <div className="card">
          <h3 style={{ fontSize: 15, marginBottom: 8 }}><Globe size={15} style={{ verticalAlign: 'middle' }} /> Languages</h3>
          {languageMap.length === 0 && <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>No music yet.</div>}
          {languageMap.map(([l, list]) => (
            <div key={l} className="row" style={{ justifyContent: 'space-between', gap: 6, padding: '4px 0' }}>
              <span style={{ fontSize: 13, textTransform: l === 'Not set' ? 'none' : 'uppercase' }}>{l} <span style={{ color: 'var(--fg-muted)', fontSize: 11 }}>({list.length})</span></span>
              <span className="row" style={{ gap: 4 }}>
                <button className="btn-icon" title={'Play ' + l} aria-label={'Play ' + l} onClick={() => playTrack(list[0].id, list.map(t => t.id))}><Play size={13} /></button>
                <button className="btn-icon" title={'Save ' + l + ' as playlist'} aria-label={'Save ' + l + ' as playlist'} onClick={() => savePlaylist((l === 'Not set' ? 'Unknown language' : l.toUpperCase()) + ' mix', list)}><ListPlus size={13} /></button>
              </span>
            </div>
          ))}
          <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 8 }}>Set the language of your tracks in PLAYORA Organiser → Metadata &amp; tags.</div>
        </div>

        <div className="card">
          <h3 style={{ fontSize: 15, marginBottom: 8 }}><CalendarDays size={15} style={{ verticalAlign: 'middle' }} /> Release-year playlists</h3>
          {yearMap.length === 0 && <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>No release years yet. Add years in PLAYORA Organiser → Metadata &amp; tags to build year playlists.</div>}
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {yearMap.map(([year, list]) => (
              <button key={year} className="chip" title={`${list.length} track(s)`} onClick={() => savePlaylist(String(year), list)}><ListPlus size={12} style={{ verticalAlign: 'middle' }} /> {year} ({list.length})</button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', marginBottom: 14 }}>
        <div className="card">
          <h3 style={{ fontSize: 15, marginBottom: 8 }}><Users size={15} style={{ verticalAlign: 'middle' }} /> Similar artists</h3>
          <select className="select" value={artist} onChange={e => setArtist(e.target.value)} aria-label="Choose an artist">
            <option value="">Choose an artist…</option>
            {artists.map(([name, info]) => <option key={name} value={name}>{name} ({info.tracks.length})</option>)}
          </select>
          <div style={{ fontSize: 11, color: 'var(--fg-muted)', margin: '6px 0' }}>Matches artists that share genres, decades or favourites in your library.</div>
          {artist && similarArtists.length === 0 && <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>No similar artists found. More tagged tracks give better matches.</div>}
          {similarArtists.map(s => (
            <div key={s.name} className="row" style={{ justifyContent: 'space-between', gap: 6, padding: '4px 0' }}>
              <span style={{ fontSize: 13 }}>{s.name} <span style={{ color: 'var(--fg-muted)', fontSize: 11 }}>· {s.info.tracks.length} track(s) · {Array.from(s.info.genres).slice(0, 2).join(', ') || 'no genre'}</span></span>
              <span className="row" style={{ gap: 4 }}>
                <button className="btn-icon" aria-label={'Play ' + s.name} title={'Play ' + s.name} onClick={() => playTrack(s.info.tracks[0].id, s.info.tracks.map(t => t.id))}><Play size={13} /></button>
                <button className="btn-icon" aria-label={'Save ' + s.name + ' as playlist'} title="Save as playlist" onClick={() => savePlaylist(s.name + ' radio', s.info.tracks)}><ListPlus size={13} /></button>
              </span>
            </div>
          ))}
        </div>

        <div className="card">
          <h3 style={{ fontSize: 15, marginBottom: 8 }}><Disc3 size={15} style={{ verticalAlign: 'middle' }} /> Related albums</h3>
          <select className="select" value={albumArtist} onChange={e => setAlbumArtist(e.target.value)} aria-label="Choose an album">
            <option value="">Choose an album…</option>
            {Array.from(new Set(tracks.filter(t => t.album && t.album !== 'Unknown Album').map(t => `${t.artist} — ${t.album}`))).sort().map(k => <option key={k} value={k}>{k}</option>)}
          </select>
          <div style={{ fontSize: 11, color: 'var(--fg-muted)', margin: '6px 0' }}>Other albums by the same artist, or albums in the same genre.</div>
          {albumArtist && relatedAlbums.length === 0 && <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>No related albums found in your library.</div>}
          {relatedAlbums.map(a => (
            <div key={a.name} className="row" style={{ justifyContent: 'space-between', gap: 6, padding: '4px 0' }}>
              <span style={{ fontSize: 13 }}>{a.name} <span style={{ color: 'var(--fg-muted)', fontSize: 11 }}>· {a.info.tracks.length} track(s)</span></span>
              <span className="row" style={{ gap: 4 }}>
                <button className="btn-icon" aria-label={'Play ' + a.name} title={'Play ' + a.name} onClick={() => playTrack(a.info.tracks[0].id, a.info.tracks.map(t => t.id))}><Play size={13} /></button>
                <button className="btn-icon" aria-label={'Save ' + a.name + ' as playlist'} title="Save as playlist" onClick={() => savePlaylist(a.name, a.info.tracks)}><ListPlus size={13} /></button>
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h3 style={{ fontSize: 15, marginBottom: 8 }}><Globe size={15} style={{ verticalAlign: 'middle' }} /> Authorised online discovery</h3>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>
          Search the public Apple iTunes catalogue for songs. PLAYORA plays the free 30-second preview that the catalogue provides. Nothing is downloaded and your library is not changed. Internet is needed for this part only.
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
          <input className="input" style={{ maxWidth: 280 }} placeholder="Song, artist or album" value={onlineQ} onChange={e => setOnlineQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void searchOnline() }} />
          <button className="btn btn-primary" disabled={onlineBusy} onClick={() => void searchOnline()}>{onlineBusy ? 'Searching…' : 'Search online catalogue'}</button>
        </div>
        {onlineMsg && <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>{onlineMsg}</div>}
        {online.map(t => (
          <div key={t.trackId} className="list-row">
            {t.artworkUrl100 && <img src={t.artworkUrl100} alt="" style={{ width: 40, height: 40, borderRadius: 6, objectFit: 'cover' }} />}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.trackName}</div>
              <div style={{ fontSize: 11, color: 'var(--fg-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.artistName} · {t.collectionName}{t.releaseDate ? ' · ' + String(t.releaseDate).slice(0, 4) : ''}{t.trackTimeMillis ? ' · ' + formatTime(t.trackTimeMillis / 1000) : ''}</div>
            </div>
            {t.previewUrl && (
              <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => togglePreview(t)}>
                {previewId === t.trackId ? <><Square size={13} /> Stop</> : <><Play size={13} /> Preview</>}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
