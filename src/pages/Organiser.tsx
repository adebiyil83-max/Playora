import { useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { entryToFile } from '../utils/device'
import {
  fingerprintFile, findDuplicateGroups, categoriseTrack, autoTagsForVideo, evaluateRule, describeRule,
  missingArtwork, storageReport, type DuplicateGroup,
} from '../utils/organiser'
import { formatBytes, formatTime } from '../utils/format'
import { formatLongTime } from '../utils/intelligence'
import type { SmartRule, Track } from '../types'
import {
  Copy, Layers, Tags, ImageOff, Activity, Fingerprint, Check, Trash2, Play, Plus, HardDrive,
} from 'lucide-react'

type Tab = 'duplicates' | 'smart' | 'metadata' | 'artwork' | 'activity'

const emptyRule = { kind: 'any' as SmartRule['kind'], genre: '', artist: '', folder: '', tag: '', format: '', minYear: '', maxYear: '', minDuration: '', maxDuration: '', unplayed: false, favourite: false, missingArtwork: false }

function ruleFromForm(f: typeof emptyRule): SmartRule {
  const r: SmartRule = { kind: f.kind }
  if (f.genre.trim()) r.genre = f.genre.trim()
  if (f.artist.trim()) r.artist = f.artist.trim()
  if (f.folder.trim()) r.folder = f.folder.trim()
  if (f.tag.trim()) r.tag = f.tag.trim()
  if (f.format.trim()) r.format = f.format.trim()
  if (f.minYear) r.minYear = +f.minYear
  if (f.maxYear) r.maxYear = +f.maxYear
  if (f.minDuration) r.minDuration = +f.minDuration
  if (f.maxDuration) r.maxDuration = +f.maxDuration
  if (f.unplayed) r.unplayed = true
  if (f.favourite) r.favourite = true
  if (f.missingArtwork) r.missingArtwork = true
  return r
}

async function resizeImage(file: File, w = 256, h = 256): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('This image cannot be read.')); img.src = url })
    const scale = Math.min(1, Math.max(w, h) / Math.max(img.width, img.height))
    const cw = Math.max(1, Math.round(w * scale / Math.max(1, Math.max(img.width, img.height) / Math.max(w, h))))
    const c = document.createElement('canvas')
    c.width = w; c.height = h
    const ctx = c.getContext('2d')!
    const s = Math.min(img.width / w, img.height / h)
    const sw = w * s, sh = h * s
    void cw
    ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, w, h)
    return c.toDataURL('image/jpeg', 0.82)
  } finally { URL.revokeObjectURL(url) }
}

export default function Organiser() {
  const tracks = useStore(s => s.tracks)
  const videos = useStore(s => s.videos)
  const playHistory = useStore(s => s.playHistory)
  const skipHistory = useStore(s => s.skipHistory)
  const smartCollections = useStore(s => s.smartCollections)
  const updateTrack = useStore(s => s.updateTrack)
  const updateVideo = useStore(s => s.updateVideo)
  const removeTrack = useStore(s => s.removeTrack)
  const addSmartCollection = useStore(s => s.addSmartCollection)
  const deleteSmartCollection = useStore(s => s.deleteSmartCollection)
  const createPlaylist = useStore(s => s.createPlaylist)
  const addToPlaylist = useStore(s => s.addToPlaylist)
  const playTrack = useStore(s => s.playTrack)

  const [tab, setTab] = useState<Tab>('duplicates')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  // duplicates
  const duplicateGroups = useMemo(() => findDuplicateGroups(tracks), [tracks])
  const storage = useMemo(() => storageReport(tracks, videos), [tracks, videos])
  const [selectedGroup, setSelectedGroup] = useState<DuplicateGroup | null>(null)

  const fingerprintAll = async () => {
    if (busy) return
    setBusy(true); setMsg('Reading files to make fingerprints…')
    let done = 0, failed = 0
    try {
      for (const t of tracks) {
        if (t.fingerprint) continue
        if (!t.rootId || !t.path) { failed++; continue }
        const f = await entryToFile(t.rootId, t.path, false)
        if (!f) { failed++; continue }
        const h = await fingerprintFile(f)
        updateTrack(t.id, { fingerprint: h })
        done++
      }
      setMsg(`Fingerprints saved for ${done} track(s).${failed ? ` ${failed} file(s) are not open in this session, so they need the folder reconnected first.` : ''}`)
    } catch (e: any) { setMsg('Fingerprint scan stopped: ' + (e?.message || 'unknown error')) }
    setBusy(false)
  }

  const keepOnly = (group: DuplicateGroup) => {
    const sorted = [...group.tracks].sort((a, b) => (b.size || 0) - (a.size || 0) || (b.playCount || 0) - (a.playCount || 0) || (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0))
    const keep = sorted[0]
    const rest = sorted.slice(1)
    if (!window.confirm(`Keep "${keep.name}" and remove ${rest.length} other cop${rest.length === 1 ? 'y' : 'ies'} from the PLAYORA library?\n\nFiles on your device are NOT deleted.`)) return
    rest.forEach(t => removeTrack(t.id))
    setMsg(`Kept "${keep.name}". Removed ${rest.length} duplicate(s) from the library only.`)
  }
  const removeOne = (t: Track) => {
    if (!window.confirm(`Remove "${t.name}" from the PLAYORA library?\n\nThe file on your device is NOT deleted.`)) return
    removeTrack(t.id)
  }

  // smart collections
  const [form, setForm] = useState({ ...emptyRule })
  const [smartName, setSmartName] = useState('')
  const [smartMsg, setSmartMsg] = useState('')
  const draftRule = useMemo(() => ruleFromForm(form), [form])
  const draftResult = useMemo(() => evaluateRule(draftRule, tracks, videos), [draftRule, tracks, videos])
  const createSmart = () => {
    if (!smartName.trim()) { setSmartMsg('Enter a name for the smart collection.'); return }
    addSmartCollection(smartName.trim(), draftRule)
    setSmartName('')
    setSmartMsg('Smart collection saved. It updates itself as your library changes.')
  }

  // metadata / tags
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const filteredTracks = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (q ? tracks.filter(t => `${t.name} ${t.artist} ${t.album} ${t.genre} ${(t.tags || []).join(' ')}`.toLowerCase().includes(q)) : tracks).slice(0, 300)
  }, [tracks, search])
  const [edit, setEdit] = useState({ artist: '', album: '', genre: '', year: '', language: '', addTag: '', removeTag: '' })
  const toggleSel = (id: string) => setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  const selectAllShown = () => setSelected(prev => { const n = new Set(prev); filteredTracks.forEach(t => n.add(t.id)); return n })
  const clearSel = () => setSelected(new Set())

  const applyBatch = () => {
    if (!selected.size) { setMsg('Select one or more tracks first.'); return }
    const patch: Partial<Track> = {}
    if (edit.artist.trim()) patch.artist = edit.artist.trim()
    if (edit.album.trim()) patch.album = edit.album.trim()
    if (edit.genre.trim()) patch.genre = edit.genre.trim()
    if (edit.year.trim() && isFinite(+edit.year)) patch.year = Math.round(+edit.year)
    if (edit.language.trim()) patch.language = edit.language.trim().toLowerCase()
    const addTags = edit.addTag.split(',').map(x => x.trim().toLowerCase()).filter(Boolean)
    const removeTag = edit.removeTag.trim().toLowerCase()
    if (!Object.keys(patch).length && !addTags.length && !removeTag) { setMsg('Nothing to change. Fill in one or more fields.'); return }
    let n = 0
    for (const t of tracks) {
      if (!selected.has(t.id)) continue
      const tags = new Set(t.tags || [])
      addTags.forEach(x => tags.add(x))
      if (removeTag) tags.delete(removeTag)
      updateTrack(t.id, { ...patch, tags: Array.from(tags) })
      n++
    }
    setMsg(`Updated metadata for ${n} track(s).`)
  }

  const autoCategorise = () => {
    let g = 0, tg = 0, vg = 0
    for (const t of tracks) {
      const c = categoriseTrack(t)
      const patch: Partial<Track> = {}
      if (c.genre !== t.genre) { patch.genre = c.genre; g++ }
      if (c.tags.length !== (t.tags || []).length) { patch.tags = c.tags; tg++ }
      if (Object.keys(patch).length) updateTrack(t.id, patch)
    }
    for (const v of videos) {
      const tags = autoTagsForVideo(v)
      if (tags.length !== (v.tags || []).length) { updateVideo(v.id, { tags }); vg++ }
    }
    setMsg(`Auto categorisation finished: ${g} genre(s) filled, ${tg} track tag list(s) and ${vg} video tag list(s) updated.`)
  }

  // artwork
  const missing = useMemo(() => missingArtwork(tracks, videos), [tracks, videos])
  const artRef = useRef<HTMLInputElement>(null)
  const [artwork, setArtwork] = useState<string | null>(null)
  const pickArtwork = async (f: File) => {
    try { setArtwork(await resizeImage(f, 256, 256)); setMsg('Artwork ready. Choose where to apply it.') }
    catch (e: any) { setMsg(e?.message || 'Could not read this image.') }
  }
  const applyArtToSelected = () => {
    if (!artwork) { setMsg('Pick an image first.'); return }
    if (!selected.size) { setMsg('Select tracks in the Metadata tab first.'); return }
    let n = 0
    for (const t of tracks) if (selected.has(t.id)) { updateTrack(t.id, { cover: artwork }); n++ }
    setMsg(`Artwork applied to ${n} track(s).`)
  }
  const applyArtToMissingTracks = () => {
    if (!artwork) { setMsg('Pick an image first.'); return }
    missing.tracks.forEach(t => updateTrack(t.id, { cover: artwork }))
    setMsg(`Artwork applied to ${missing.tracks.length} track(s) that had no cover.`)
  }
  const applyArtToMissingVideos = () => {
    if (!artwork) { setMsg('Pick an image first.'); return }
    missing.videos.forEach(v => updateVideo(v.id, { thumbnail: artwork }))
    setMsg(`Artwork applied to ${missing.videos.length} video(s) that had no thumbnail.`)
  }
  const clearArtSelected = () => {
    if (!selected.size) { setMsg('Select tracks in the Metadata tab first.'); return }
    let n = 0
    for (const t of tracks) if (selected.has(t.id)) { updateTrack(t.id, { cover: null }); n++ }
    setMsg(`Artwork removed from ${n} track(s).`)
  }

  // activity
  const activity = useMemo(() => {
    const plays = new Map<string, number>()
    playHistory.forEach(e => plays.set(e.id, (plays.get(e.id) || 0) + 1))
    const skips = new Map<string, number>()
    skipHistory.forEach(e => skips.set(e.id, (skips.get(e.id) || 0) + 1))
    const top = [...plays.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, n]) => ({ name: tracks.find(t => t.id === id)?.name || videos.find(v => v.id === id)?.name || 'Removed item', n }))
    const skipped = [...skips.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, n]) => ({ name: tracks.find(t => t.id === id)?.name || 'Removed item', n }))
    const dayCounts: { label: string; count: number }[] = []
    for (let i = 6; i >= 0; i--) {
      const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i)
      const next = d.getTime() + 24 * 3600 * 1000
      dayCounts.push({ label: d.toLocaleDateString([], { weekday: 'short' }), count: playHistory.filter(e => e.ts >= d.getTime() && e.ts < next).length })
    }
    return { top, skipped, dayCounts, totalPlays: playHistory.length, totalSkips: skipHistory.length }
  }, [playHistory, skipHistory, tracks, videos])

  const TabBtn = ({ id, label, icon }: { id: Tab; label: string; icon: React.ReactNode }) => (
    <button className={'chip' + (tab === id ? ' active' : '')} onClick={() => setTab(id)} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>{icon}{label}</button>
  )

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 6 }}><Layers size={18} style={{ verticalAlign: 'middle' }} /> PLAYORA Organiser</h2>
      <p style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 12 }}>Duplicates, smart collections, metadata, artwork and media activity. Files on your device are never changed here. Removing an item only removes it from the PLAYORA library.</p>

      <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        <TabBtn id="duplicates" label="Duplicates" icon={<Copy size={13} />} />
        <TabBtn id="smart" label="Smart collections" icon={<Layers size={13} />} />
        <TabBtn id="metadata" label="Metadata & tags" icon={<Tags size={13} />} />
        <TabBtn id="artwork" label="Artwork" icon={<ImageOff size={13} />} />
        <TabBtn id="activity" label="Activity" icon={<Activity size={13} />} />
      </div>
      {msg && tab !== 'smart' && <div className="card" style={{ marginBottom: 12, padding: 10, fontSize: 12, color: 'var(--accent)' }}>{msg}</div>}

      {tab === 'duplicates' && (
        <>
          <div className="card" style={{ marginBottom: 12 }}>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', justifyContent: 'space-between' }}>
              <div style={{ fontSize: 13 }}>
                <b>{duplicateGroups.length}</b> duplicate group(s). {storage.duplicateFiles} extra file(s), about {formatBytes(storage.duplicateWaste)} in total.
              </div>
              <button className="btn btn-primary" disabled={busy} onClick={fingerprintAll}><Fingerprint size={15} /> {busy ? 'Reading files…' : 'Fingerprint device files'}</button>
            </div>
            <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 8 }}>
              Fingerprints use file size and a SHA-256 hash of the first and last 128 KB of the file. Groups marked "same tags" have the same artist, title and length but no fingerprint yet.
            </div>
          </div>
          {duplicateGroups.length === 0 && <div className="empty"><h3>No duplicates found</h3><p>Fingerprint your device files to find copies with different names or tags.</p></div>}
          {duplicateGroups.map((g, gi) => (
            <div key={g.key + gi} className="card" style={{ marginBottom: 10 }}>
              <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
                <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{g.reason === 'fingerprint' ? 'Same file fingerprint' : 'Same tags (possible duplicate)'} · {g.tracks.length} copies</div>
                <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => keepOnly(g)}><Check size={13} /> Keep best, remove others</button>
              </div>
              {g.tracks.map(t => (
                <div key={t.id} className="list-row" style={{ cursor: 'default' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{t.artist} · {t.album} · {formatTime(t.duration)} · {t.size ? formatBytes(t.size) : 'size unknown'} · {t.path || t.source || 'picked'}</div>
                  </div>
                  <button className="btn btn-ghost" style={{ padding: '5px 9px', fontSize: 11 }} onClick={() => setSelectedGroup(selectedGroup?.key === g.key && selectedGroup.tracks[0]?.id === t.id ? null : g)}>Info</button>
                  <button className="btn-icon" title="Remove from library" aria-label={'Remove ' + t.name + ' from library'} onClick={() => removeOne(t)}><Trash2 size={14} /></button>
                </div>
              ))}
              {selectedGroup && selectedGroup.key === g.key && (
                <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 4 }}>
                  Fingerprint: {g.tracks[0].fingerprint || 'not made yet'} · Keep the highest quality copy, then remove the extra library entries. The files stay on your device.
                </div>
              )}
            </div>
          ))}
        </>
      )}

      {tab === 'smart' && (
        <>
          <div className="card" style={{ marginBottom: 12 }}>
            <h3 style={{ fontSize: 15, marginBottom: 8 }}><Plus size={15} style={{ verticalAlign: 'middle' }} /> New smart collection</h3>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
              <input className="input" style={{ maxWidth: 220 }} placeholder="Collection name" value={smartName} onChange={e => setSmartName(e.target.value)} />
              <select className="select" style={{ width: 170 }} value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value as SmartRule['kind'] })}>
                <option value="any">Music and videos</option>
                <option value="music">Music only</option>
                <option value="video">Videos only</option>
              </select>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 8, marginBottom: 8 }}>
              <input className="input" placeholder="Genre" value={form.genre} onChange={e => setForm({ ...form, genre: e.target.value })} />
              <input className="input" placeholder="Artist" value={form.artist} onChange={e => setForm({ ...form, artist: e.target.value })} />
              <input className="input" placeholder="Folder or path" value={form.folder} onChange={e => setForm({ ...form, folder: e.target.value })} />
              <input className="input" placeholder="Tag" value={form.tag} onChange={e => setForm({ ...form, tag: e.target.value })} />
              <input className="input" placeholder="Format (mp3, mp4…)" value={form.format} onChange={e => setForm({ ...form, format: e.target.value })} />
              <input className="input" type="number" placeholder="Year from" value={form.minYear} onChange={e => setForm({ ...form, minYear: e.target.value })} />
              <input className="input" type="number" placeholder="Year to" value={form.maxYear} onChange={e => setForm({ ...form, maxYear: e.target.value })} />
              <input className="input" type="number" placeholder="Min length (s)" value={form.minDuration} onChange={e => setForm({ ...form, minDuration: e.target.value })} />
              <input className="input" type="number" placeholder="Max length (s)" value={form.maxDuration} onChange={e => setForm({ ...form, maxDuration: e.target.value })} />
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
              {([['unplayed', 'Not played yet'], ['favourite', 'Favourite'], ['missingArtwork', 'Missing artwork']] as const).map(([k, label]) => (
                <button key={k} className={'chip' + ((form as any)[k] ? ' active' : '')} onClick={() => setForm({ ...form, [k]: !(form as any)[k] })}>{label}</button>
              ))}
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', justifyContent: 'space-between' }}>
              <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Matches now: <b>{draftResult.tracks.length}</b> track(s), <b>{draftResult.videos.length}</b> video(s). {describeRule(draftRule)}</div>
              <button className="btn btn-primary" onClick={createSmart}><Plus size={15} /> Save smart collection</button>
            </div>
            {smartMsg && <div style={{ fontSize: 12, color: 'var(--accent)', marginTop: 6 }}>{smartMsg}</div>}
          </div>

          {smartCollections.length === 0 && <div className="empty"><h3>No smart collections yet</h3><p>Make one above. It fills itself from your library and stays up to date.</p></div>}
          {smartCollections.map(sc => {
            const res = evaluateRule(sc.rule, tracks, videos)
            return (
              <div key={sc.id} className="card" style={{ marginBottom: 10 }}>
                <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ flex: 1, minWidth: 180 }}>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>{sc.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{describeRule(sc.rule)}</div>
                    <div style={{ fontSize: 12, marginTop: 4 }}>{res.tracks.length} track(s) · {res.videos.length} video(s)</div>
                  </div>
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} disabled={!res.tracks.length} onClick={() => playTrack(res.tracks[0].id, res.tracks.map(t => t.id))}><Play size={13} /> Play</button>
                    <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} disabled={!res.tracks.length} onClick={() => { const id = createPlaylist(sc.name); res.tracks.forEach(t => addToPlaylist(id, t.id)); setSmartMsg(`Copied ${res.tracks.length} tracks into the playlist "${sc.name}".`) }}>Copy to playlist</button>
                    <button className="btn-icon" aria-label={'Delete ' + sc.name} onClick={() => deleteSmartCollection(sc.id)}><Trash2 size={15} /></button>
                  </div>
                </div>
                {res.tracks.length > 0 && (
                  <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 6, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {res.tracks.slice(0, 5).map(t => t.name).join(', ')}{res.tracks.length > 5 ? ' …' : ''}
                  </div>
                )}
              </div>
            )
          })}
        </>
      )}

      {tab === 'metadata' && (
        <>
          <div className="card" style={{ marginBottom: 12 }}>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', justifyContent: 'space-between', marginBottom: 8 }}>
              <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{selected.size} track(s) selected. Batch changes apply to the selection only.</div>
              <button className="btn btn-primary" onClick={autoCategorise}><Tags size={15} /> Auto categorise library</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 8, marginBottom: 8 }}>
              <input className="input" placeholder="Artist" value={edit.artist} onChange={e => setEdit({ ...edit, artist: e.target.value })} />
              <input className="input" placeholder="Album" value={edit.album} onChange={e => setEdit({ ...edit, album: e.target.value })} />
              <input className="input" placeholder="Genre" value={edit.genre} onChange={e => setEdit({ ...edit, genre: e.target.value })} />
              <input className="input" type="number" placeholder="Year" value={edit.year} onChange={e => setEdit({ ...edit, year: e.target.value })} />
              <input className="input" placeholder="Language (en, fr…)" value={edit.language} onChange={e => setEdit({ ...edit, language: e.target.value })} />
              <input className="input" placeholder="Add tags (a, b)" value={edit.addTag} onChange={e => setEdit({ ...edit, addTag: e.target.value })} />
              <input className="input" placeholder="Remove tag" value={edit.removeTag} onChange={e => setEdit({ ...edit, removeTag: e.target.value })} />
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-primary" onClick={applyBatch}><Check size={15} /> Apply to {selected.size} selected</button>
              <button className="btn btn-ghost" onClick={clearSel}>Clear selection</button>
            </div>
          </div>
          <div className="card">
            <div className="row" style={{ gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
              <input className="input" style={{ maxWidth: 260 }} placeholder="Filter tracks by name, artist, genre or tag" value={search} onChange={e => setSearch(e.target.value)} />
              <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={selectAllShown}>Select shown ({filteredTracks.length})</button>
            </div>
            {tracks.length === 0 && <div className="empty"><h3>No music yet</h3></div>}
            <div style={{ maxHeight: 400, overflowY: 'auto' }}>
              {filteredTracks.map(t => (
                <label key={t.id} className="list-row" style={{ gap: 10 }}>
                  <input type="checkbox" checked={selected.has(t.id)} onChange={() => toggleSel(t.id)} aria-label={'Select ' + t.name} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--fg-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {t.artist} · {t.album} · {t.genre}{t.year ? ' · ' + t.year : ''}{t.language ? ' · ' + t.language : ''}{(t.tags || []).length ? ' · #' + (t.tags || []).join(' #') : ''}
                    </div>
                  </div>
                </label>
              ))}
            </div>
            {filteredTracks.length === 300 && <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 6 }}>Showing the first 300 matches. Use the filter to narrow the list.</div>}
          </div>
        </>
      )}

      {tab === 'artwork' && (
        <>
          <div className="card" style={{ marginBottom: 12 }}>
            <h3 style={{ fontSize: 15, marginBottom: 8 }}><ImageOff size={15} style={{ verticalAlign: 'middle' }} /> Missing artwork</h3>
            <div style={{ fontSize: 13, marginBottom: 8 }}><b>{missing.tracks.length}</b> track(s) have no cover. <b>{missing.videos.length}</b> video(s) have no thumbnail.</div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <button className="btn btn-primary" onClick={() => artRef.current?.click()}>Pick artwork image</button>
              <input ref={artRef} type="file" accept="image/*" style={{ position: "absolute", opacity: 0, width: 0, height: 0, pointerEvents: "none" }} onChange={e => { const f = e.target.files?.[0]; if (f) void pickArtwork(f); e.target.value = '' }} />
              {artwork && <img src={artwork} alt="Selected artwork" style={{ width: 52, height: 52, borderRadius: 8, objectFit: 'cover' }} />}
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
              <button className="btn btn-ghost" disabled={!artwork} onClick={applyArtToMissingTracks}>Apply to {missing.tracks.length} track(s) with no cover</button>
              <button className="btn btn-ghost" disabled={!artwork} onClick={applyArtToMissingVideos}>Apply to {missing.videos.length} video(s) with no thumbnail</button>
              <button className="btn btn-ghost" disabled={!artwork} onClick={applyArtToSelected}>Apply to {selected.size} selected track(s)</button>
              <button className="btn btn-ghost" disabled={!selected.size} onClick={clearArtSelected}>Remove cover from selected</button>
            </div>
            <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 8 }}>Images are resized to 256 × 256 pixels and stored in the library. Select tracks on the Metadata tab for the selection buttons.</div>
          </div>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))' }}>
            <div className="card">
              <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>Tracks without cover ({missing.tracks.length})</div>
              <div style={{ maxHeight: 220, overflowY: 'auto' }}>
                {missing.tracks.slice(0, 80).map(t => <div key={t.id} style={{ fontSize: 12, color: 'var(--fg-muted)', padding: '3px 0' }}>{t.name} — {t.artist}</div>)}
                {missing.tracks.length === 0 && <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>All tracks have cover art.</div>}
              </div>
            </div>
            <div className="card">
              <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>Videos without thumbnail ({missing.videos.length})</div>
              <div style={{ maxHeight: 220, overflowY: 'auto' }}>
                {missing.videos.slice(0, 80).map(v => <div key={v.id} style={{ fontSize: 12, color: 'var(--fg-muted)', padding: '3px 0' }}>{v.name}</div>)}
                {missing.videos.length === 0 && <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>All videos have a thumbnail.</div>}
              </div>
            </div>
          </div>
        </>
      )}

      {tab === 'activity' && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 10, marginBottom: 12 }}>
            <Stat label="Play events" value={activity.totalPlays} />
            <Stat label="Skips recorded" value={activity.totalSkips} />
            <Stat label="Library size" value={formatBytes(storage.totalBytes)} />
            <Stat label="Estimated play time" value={formatLongTime(playHistory.filter(e => e.kind === 'audio').reduce((a, e) => a + (tracks.find(t => t.id === e.id)?.duration || 0), 0))} />
          </div>
          <div className="card" style={{ marginBottom: 12 }}>
            <h3 style={{ fontSize: 15, marginBottom: 8 }}><Activity size={15} style={{ verticalAlign: 'middle' }} /> Last 7 days</h3>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 80 }}>
              {activity.dayCounts.map((d, i) => {
                const max = Math.max(1, ...activity.dayCounts.map(x => x.count))
                return (
                  <div key={i} title={`${d.label}: ${d.count}`} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, justifyContent: 'flex-end', height: '100%' }}>
                    <div style={{ width: '100%', borderRadius: 4, background: 'linear-gradient(180deg,var(--accent-2),var(--accent))', height: Math.max(3, (d.count / max) * 56) + 'px', opacity: d.count ? 1 : 0.25 }} />
                    <span style={{ fontSize: 10, color: 'var(--fg-muted)' }}>{d.label}</span>
                  </div>
                )
              })}
            </div>
          </div>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', marginBottom: 12 }}>
            <div className="card">
              <h3 style={{ fontSize: 15, marginBottom: 8 }}>Most played</h3>
              {activity.top.length === 0 && <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>No plays recorded yet.</div>}
              {activity.top.map((x, i) => <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '3px 0' }}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginRight: 8 }}>{x.name}</span><b>{x.n}×</b></div>)}
            </div>
            <div className="card">
              <h3 style={{ fontSize: 15, marginBottom: 8 }}>Most skipped</h3>
              {activity.skipped.length === 0 && <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>No skips yet. Press "Skip" in the full player to record one.</div>}
              {activity.skipped.map((x, i) => <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '3px 0' }}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginRight: 8 }}>{x.name}</span><b>{x.n}×</b></div>)}
            </div>
            <div className="card">
              <h3 style={{ fontSize: 15, marginBottom: 8 }}><HardDrive size={15} style={{ verticalAlign: 'middle' }} /> Storage</h3>
              <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 6 }}>Music {formatBytes(storage.audioBytes)} · Videos {formatBytes(storage.videoBytes)}</div>
              {storage.largest.map((x, i) => <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '3px 0' }}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginRight: 8 }}>{x.name}</span><b>{formatBytes(x.bytes)}</b></div>)}
              {storage.largest.length === 0 && <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>File sizes are known after device folders are scanned.</div>}
            </div>
          </div>
        </>
      )}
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
