import { useMemo, useState } from 'react'
import { useStore } from '../store'
import { DAY_LABELS, resolveScheduleTarget, scheduleModeSettings, scheduleSummary } from '../utils/scheduler'
import { formatTime } from '../utils/format'
import type { PlaybackSchedule } from '../types'
import { CalendarClock, Bell, Play, Trash2, Plus, Volume2 } from 'lucide-react'

export default function Schedules() {
  const schedules = useStore(s => s.schedules)
  const playlists = useStore(s => s.playlists)
  const savedQueues = useStore(s => s.savedQueues)
  const tracks = useStore(s => s.tracks)
  const addSchedule = useStore(s => s.addSchedule)
  const updateSchedule = useStore(s => s.updateSchedule)
  const deleteSchedule = useStore(s => s.deleteSchedule)

  const [name, setName] = useState('')
  const [kind, setKind] = useState<PlaybackSchedule['kind']>('playlist')
  const [refId, setRefId] = useState('')
  const [startTime, setStartTime] = useState('07:00')
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5])
  const [mode, setMode] = useState<PlaybackSchedule['mode']>('morning')
  const [stopAfter, setStopAfter] = useState('30')
  const [shuffle, setShuffle] = useState(false)
  const [remindOnly, setRemindOnly] = useState(false)
  const [msg, setMsg] = useState('')
  const [notice, setNotice] = useState('')

  const audioTracks = useMemo(() => tracks.filter(t => t.duration > 0 || t.source === 'device').slice(0, 500), [tracks])

  const toggleDay = (d: number) => setDays(prev => prev.includes(d) ? prev.filter(x => x !== d) : [...prev, d].sort())

  const add = () => {
    if (!startTime) { setMsg('Pick a start time.'); return }
    if (!days.length) { setMsg('Pick at least one day.'); return }
    if (kind === 'playlist' && !playlists.some(p => p.id === refId)) { setMsg('Choose a playlist.'); return }
    if (kind === 'queue' && !savedQueues.some(q => q.id === refId)) { setMsg('Choose a saved queue.'); return }
    if (kind === 'audiobook' && !tracks.some(t => t.id === refId)) { setMsg('Choose a track or audiobook.'); return }
    const label = kind === 'playlist' ? playlists.find(p => p.id === refId)?.name : kind === 'queue' ? savedQueues.find(q => q.id === refId)?.name : kind === 'audiobook' ? tracks.find(t => t.id === refId)?.name : 'Favourites'
    addSchedule({
      name: name.trim() || `${kind === 'audiobook' ? 'Audiobook reminder' : 'Play'} ${label || 'favourites'}`,
      kind, refId: kind === 'favourites' ? undefined : refId, startTime, days, mode,
      stopAfterMinutes: kind === 'audiobook' ? null : (stopAfter.trim() && +stopAfter > 0 ? Math.round(+stopAfter) : null),
      shuffle, remindOnly: kind === 'audiobook' ? true : remindOnly, enabled: true,
    })
    setName(''); setMsg('Schedule saved. Keep PLAYORA open at that time, or use the Android build for background alarms.')
  }

  const runNow = (sc: PlaybackSchedule) => {
    const st = useStore.getState()
    const target = resolveScheduleTarget(sc, { tracks: st.tracks, playlists: st.playlists, savedQueues: st.savedQueues })
    if (!target.ids.length) { setNotice(`"${sc.name}": "${target.label}" has no playable tracks in the library.`); return }
    if (target.reminderOnly || sc.kind === 'audiobook') {
      setNotice(`Reminder for "${sc.name}": ${target.label}`)
      return
    }
    const modeSettings = scheduleModeSettings(sc.mode)
    if (modeSettings) st.setSettings(modeSettings)
    const ids = [...target.ids]
    if (sc.shuffle) ids.sort(() => Math.random() - 0.5)
    st.playTrack(ids[0], ids)
    st.setSettings({ sleepTimerMinutes: sc.stopAfterMinutes && sc.stopAfterMinutes > 0 ? sc.stopAfterMinutes : null })
    setNotice(`"${sc.name}" started: ${target.label} (${ids.length} track${ids.length === 1 ? '' : 's'})${sc.stopAfterMinutes ? `, stops after ${sc.stopAfterMinutes} min` : ''}.`)
  }

  const enableNotifications = async () => {
    try {
      if (typeof Notification === 'undefined') { setNotice('This browser does not offer system notifications. The in-app reminder banner still works.'); return }
      const p = await Notification.requestPermission()
      setNotice(p === 'granted' ? 'System notifications are on. You will get a notification when a schedule starts or a reminder is due.' : 'Notification permission was not granted. The in-app reminder banner still works while PLAYORA is open.')
    } catch { setNotice('Could not ask for notification permission.') }
  }

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 6 }}><CalendarClock size={18} style={{ verticalAlign: 'middle' }} /> Playback Scheduling</h2>
      <p style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 12 }}>
        Start playlists, saved queues or favourite tracks at a set time. Schedules can repeat on chosen days, use morning or evening settings, shuffle and stop after a set time. Audiobook schedules show a reminder.
      </p>

      {notice && <div className="card" style={{ marginBottom: 12, padding: 10, fontSize: 12, color: 'var(--accent)' }}>{notice}</div>}

      <div className="card" style={{ marginBottom: 14 }}>
        <h3 style={{ fontSize: 15, marginBottom: 8 }}><Plus size={15} style={{ verticalAlign: 'middle' }} /> New schedule</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 8, marginBottom: 8 }}>
          <input className="input" placeholder="Name (for example Morning mix)" value={name} onChange={e => setName(e.target.value)} />
          <select className="select" value={kind} onChange={e => { setKind(e.target.value as PlaybackSchedule['kind']); setRefId('') }} aria-label="Schedule kind">
            <option value="playlist">Play a playlist</option>
            <option value="queue">Play a saved queue</option>
            <option value="favourites">Play favourite tracks</option>
            <option value="audiobook">Audiobook / track reminder</option>
          </select>
          {kind === 'playlist' && (
            <select className="select" value={refId} onChange={e => setRefId(e.target.value)} aria-label="Playlist">
              <option value="">Choose a playlist…</option>
              {playlists.map(p => <option key={p.id} value={p.id}>{p.name} ({p.trackIds.length})</option>)}
            </select>
          )}
          {kind === 'queue' && (
            <select className="select" value={refId} onChange={e => setRefId(e.target.value)} aria-label="Saved queue">
              <option value="">Choose a saved queue…</option>
              {savedQueues.map(q => <option key={q.id} value={q.id}>{q.name} ({q.trackIds.length})</option>)}
            </select>
          )}
          {kind === 'audiobook' && (
            <select className="select" value={refId} onChange={e => setRefId(e.target.value)} aria-label="Audiobook or track">
              <option value="">Choose a track…</option>
              {audioTracks.map(t => <option key={t.id} value={t.id}>{t.name} — {t.artist}</option>)}
            </select>
          )}
          <input className="input" type="time" value={startTime} onChange={e => setStartTime(e.target.value)} aria-label="Start time" />
          <select className="select" value={mode} onChange={e => setMode(e.target.value as PlaybackSchedule['mode'])} aria-label="Playback mode">
            <option value="none">No mode change</option>
            <option value="morning">Morning mode</option>
            <option value="evening">Evening mode</option>
          </select>
          {kind !== 'audiobook' && <input className="input" type="number" min={0} placeholder="Stop after minutes (0 = off)" value={stopAfter} onChange={e => setStopAfter(e.target.value)} aria-label="Stop after minutes" />}
        </div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
          {DAY_LABELS.map((d, i) => <button key={d} className={'chip' + (days.includes(i) ? ' active' : '')} onClick={() => toggleDay(i)}>{d}</button>)}
          <button className="chip" onClick={() => setDays(days.length === 7 ? [] : [0, 1, 2, 3, 4, 5, 6])}>{days.length === 7 ? 'Clear days' : 'Every day'}</button>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
          {kind !== 'audiobook' && <button className={'chip' + (shuffle ? ' active' : '')} onClick={() => setShuffle(!shuffle)}>Shuffle order</button>}
          {kind !== 'audiobook' && <button className={'chip' + (remindOnly ? ' active' : '')} onClick={() => setRemindOnly(!remindOnly)}><Bell size={13} style={{ verticalAlign: 'middle' }} /> Reminder only</button>}
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', justifyContent: 'space-between' }}>
          <button className="btn btn-primary" onClick={add}><Plus size={15} /> Add schedule</button>
          <button className="btn btn-ghost" onClick={enableNotifications}><Bell size={15} /> Enable system notifications</button>
        </div>
        {msg && <div style={{ fontSize: 12, color: 'var(--accent)', marginTop: 8 }}>{msg}</div>}
        <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 8 }}>
          Schedules run while PLAYORA is open. The page checks the clock every 10 seconds. "Stop after" uses the sleep timer with its normal fade-out. Background alarms when the app is closed need the Android build.
        </div>
      </div>

      {schedules.length === 0 && <div className="empty"><h3>No schedules yet</h3><p>Add a morning playlist, an evening wind-down queue or an audiobook reminder above.</p></div>}
      {schedules.map(sc => {
        const target = resolveScheduleTarget(sc, { tracks, playlists, savedQueues })
        return (
          <div key={sc.id} className="card" style={{ marginBottom: 10, opacity: sc.enabled ? 1 : 0.65 }}>
            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ flex: 1, minWidth: 180 }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>{sc.name} <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--fg-muted)' }}>· {target.label}{target.ids.length ? ` (${target.ids.length})` : ''}{target.ids[0] ? ` · ${formatTime(tracks.find(t => t.id === target.ids[0])?.duration || 0)}` : ''}</span></div>
                <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 2 }}>{scheduleSummary(sc)}{sc.lastRunDate ? ` · last run ${sc.lastRunDate}` : ''}</div>
              </div>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <button className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => runNow(sc)}><Play size={13} /> Run now</button>
                <button className={'toggle' + (sc.enabled ? ' on' : '')} onClick={() => updateSchedule(sc.id, { enabled: !sc.enabled })} aria-label={'Enable ' + sc.name} />
                <button className="btn-icon" aria-label={'Delete ' + sc.name} onClick={() => { if (window.confirm(`Delete the schedule "${sc.name}"?`)) deleteSchedule(sc.id) }}><Trash2 size={15} /></button>
              </div>
            </div>
          </div>
        )
      })}

      <div className="card" style={{ marginTop: 14 }}>
        <h3 style={{ fontSize: 15, marginBottom: 6 }}><Volume2 size={15} style={{ verticalAlign: 'middle' }} /> Morning and evening modes</h3>
        <p style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
          Morning uses a clear vocal EQ, a gentle wave visualiser and 65% volume. Evening uses soft jazz EQ, 50% volume and the midnight player background. A schedule with a mode applies these settings each time it starts. More listening environments are on the PLAYORA Modes page.
        </p>
      </div>
    </div>
  )
}
