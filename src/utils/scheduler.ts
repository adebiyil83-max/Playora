// Playback scheduling helpers: due checks, morning/evening settings and queue lookup.
import type { AppSettings, PlaybackSchedule, Playlist, SavedQueue, Track } from '../types'

export function dateKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function hhmm(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}`
}

export const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** A schedule is due when it is enabled, today is one of its days, the time matches and it has not run today. */
export function isDue(sc: PlaybackSchedule, now: Date): boolean {
  if (!sc.enabled) return false
  if (!Array.isArray(sc.days) || !sc.days.includes(now.getDay())) return false
  if (sc.startTime !== hhmm(now)) return false
  return sc.lastRunDate !== dateKey(now)
}

/** Morning and evening modes: small saved setting presets used by schedules. */
export function scheduleModeSettings(mode: PlaybackSchedule['mode']): Partial<AppSettings> | null {
  if (mode === 'morning') {
    return { equalizerPreset: 'Vocal', bassBoost: 1, volume: 0.65, visualizerStyle: 'wave', playerBackground: 'aurora', playbackSpeed: 1, sleepTimerMinutes: null }
  }
  if (mode === 'evening') {
    return { equalizerPreset: 'Jazz', bassBoost: 2, volume: 0.5, visualizerStyle: 'wave', playerBackground: 'midnight', playbackSpeed: 0.9, sleepTimerMinutes: null }
  }
  return null
}

export interface ScheduleTarget {
  ids: string[]
  reminderOnly: boolean
  label: string
}

export function resolveScheduleTarget(
  sc: PlaybackSchedule,
  data: { tracks: Track[]; playlists: Playlist[]; savedQueues: SavedQueue[]; videos?: { id: string }[] },
): ScheduleTarget {
  const trackIds = new Set(data.tracks.map(t => t.id))
  if (sc.kind === 'playlist') {
    const p = data.playlists.find(x => x.id === sc.refId)
    const ids = (p?.trackIds || []).filter(id => trackIds.has(id))
    return { ids, reminderOnly: sc.remindOnly, label: p?.name || 'Playlist' }
  }
  if (sc.kind === 'queue') {
    const q = data.savedQueues.find(x => x.id === sc.refId)
    const ids = (q?.trackIds || []).filter(id => trackIds.has(id))
    return { ids, reminderOnly: sc.remindOnly, label: q?.name || 'Saved queue' }
  }
  if (sc.kind === 'favourites') {
    const ids = data.tracks.filter(t => t.favorite).map(t => t.id)
    return { ids, reminderOnly: sc.remindOnly, label: 'Favourite tracks' }
  }
  // audiobook / single track reminder
  const t = data.tracks.find(x => x.id === sc.refId)
  return { ids: t ? [t.id] : [], reminderOnly: true, label: t?.name || 'Audiobook' }
}

export function scheduleSummary(sc: PlaybackSchedule): string {
  const days = sc.days.length === 7 ? 'Every day' : sc.days.length === 0 ? 'No days' : [...sc.days].sort().map(d => DAY_LABELS[d]).join(', ')
  const parts = [days, sc.startTime]
  if (sc.mode !== 'none') parts.push(sc.mode + ' mode')
  if (sc.stopAfterMinutes) parts.push('stops after ' + sc.stopAfterMinutes + ' min')
  if (sc.shuffle) parts.push('shuffle')
  if (sc.remindOnly) parts.push('reminder only')
  return parts.join(' · ')
}
