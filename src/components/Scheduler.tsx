import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store'
import { dateKey, isDue, resolveScheduleTarget, scheduleModeSettings } from '../utils/scheduler'
import { Bell, Play, X } from 'lucide-react'

interface Reminder { id: string; title: string; message: string; ids: string[] }

/** Runs saved playback schedules while PLAYORA is open. Checks the clock every 10 seconds. */
export default function Scheduler() {
  const schedules = useStore(s => s.schedules)
  const [reminder, setReminder] = useState<Reminder | null>(null)
  const navigate = useNavigate()
  const busy = useRef(false)

  useEffect(() => {
    const tick = () => {
      if (busy.current) return
      const now = new Date()
      const st = useStore.getState()
      const due = st.schedules.filter(sc => isDue(sc, now))
      if (!due.length) return
      busy.current = true
      try {
        for (const sc of due) {
          const target = resolveScheduleTarget(sc, { tracks: st.tracks, playlists: st.playlists, savedQueues: st.savedQueues })
          st.updateSchedule(sc.id, { lastRunDate: dateKey(now) })
          if (!target.ids.length) {
            setReminder({ id: sc.id, title: sc.name, message: `"${target.label}" has no playable tracks in the library today.`, ids: [] })
            continue
          }
          const notify = (body: string) => {
            try {
              if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification('PLAYORA · ' + sc.name, { body })
            } catch {}
          }
          if (target.reminderOnly || sc.kind === 'audiobook') {
            setReminder({ id: sc.id, title: sc.name, message: `${sc.kind === 'audiobook' ? 'Audiobook' : 'Playlist'} reminder: ${target.label}`, ids: target.ids })
            notify('Reminder: ' + target.label)
            continue
          }
          const modeSettings = scheduleModeSettings(sc.mode)
          if (modeSettings) st.setSettings(modeSettings)
          const ids = [...target.ids]
          if (sc.shuffle) {
            for (let i = ids.length - 1; i > 0; i--) {
              const j = Math.floor(Math.random() * (i + 1))
              ;[ids[i], ids[j]] = [ids[j], ids[i]]
            }
          }
          st.playTrack(ids[0], ids)
          st.setSettings({ sleepTimerMinutes: sc.stopAfterMinutes && sc.stopAfterMinutes > 0 ? sc.stopAfterMinutes : null })
          notify('Started ' + target.label)
        }
      } catch (e) {
        console.warn('PLAYORA schedule failed', e)
      }
      busy.current = false
    }
    tick()
    const timer = window.setInterval(tick, 10000)
    return () => window.clearInterval(timer)
  }, [schedules])

  if (!reminder) return null
  return (
    <div className="card" style={{ position: 'fixed', top: 70, left: 12, right: 12, maxWidth: 460, margin: '0 auto', zIndex: 80, borderColor: 'var(--accent)', boxShadow: 'var(--shadow)', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }} role="status">
      <Bell size={18} color="var(--accent)" />
      <div style={{ flex: 1, minWidth: 160 }}>
        <div style={{ fontWeight: 700, fontSize: 13 }}>{reminder.title}</div>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{reminder.message}</div>
      </div>
      {reminder.ids.length > 0 && (
        <button className="btn btn-primary" style={{ padding: '6px 12px', fontSize: 12 }} onClick={() => { const ids = reminder.ids; useStore.getState().playTrack(ids[0], ids); setReminder(null); navigate('/') }}>
          <Play size={13} /> Play
        </button>
      )}
      <button className="btn-icon" onClick={() => setReminder(null)} aria-label="Dismiss reminder"><X size={15} /></button>
    </div>
  )
}
