// Multiple user profiles. Each profile keeps its own copy of the PLAYORA data in local storage.
// Switching profiles saves the current one first, so no user data is lost.
import { useStore } from '../store'
import { uid } from './format'

const META_KEY = 'playora-profiles-meta'
const ACTIVE_KEY = 'playora-active-profile'
const DATA_PREFIX = 'playora-profile-data-'

export interface ProfileMeta { id: string; name: string; createdAt: number }

const DATA_KEYS = [
  'tracks', 'videos', 'playlists', 'collections', 'watchlist', 'playHistory', 'deviceRoots',
  'savedQueues', 'playbackProfiles', 'videoBookmarks', 'networkServers', 'smartCollections',
  'listeningModes', 'schedules', 'recordingProjects', 'transferHistory', 'skipHistory', 'settings', 'player',
] as const

function snapshot(): Record<string, any> {
  const s = useStore.getState() as any
  const out: Record<string, any> = {}
  for (const k of DATA_KEYS) out[k] = s[k]
  return JSON.parse(JSON.stringify(out))
}

export function getProfiles(): ProfileMeta[] {
  try {
    const raw = JSON.parse(localStorage.getItem(META_KEY) || '[]')
    return Array.isArray(raw) ? raw.filter(x => x && typeof x.id === 'string') : []
  } catch { return [] }
}

function saveProfiles(list: ProfileMeta[]) {
  try { localStorage.setItem(META_KEY, JSON.stringify(list)) } catch {}
}

export function getActiveProfileId(): string | null {
  return localStorage.getItem(ACTIVE_KEY)
}

/** Make sure a default profile exists. Safe to call at any time. */
export function ensureDefaultProfile(): ProfileMeta[] {
  let list = getProfiles()
  if (!list.length) {
    const meta: ProfileMeta = { id: 'default', name: 'Default', createdAt: Date.now() }
    list = [meta]
    saveProfiles(list)
    try { localStorage.setItem(DATA_PREFIX + meta.id, JSON.stringify(snapshot())) } catch {}
    localStorage.setItem(ACTIVE_KEY, meta.id)
  }
  if (!getActiveProfileId() || !list.some(p => p.id === getActiveProfileId())) {
    localStorage.setItem(ACTIVE_KEY, list[0].id)
  }
  return list
}

/** Save the current app data into the active profile. */
export function saveActiveProfile() {
  const id = getActiveProfileId()
  if (!id) return
  try { localStorage.setItem(DATA_PREFIX + id, JSON.stringify(snapshot())) } catch {}
}

export function createProfile(name: string, copyCurrent = true): ProfileMeta | null {
  const clean = name.trim()
  if (!clean) return null
  ensureDefaultProfile()
  saveActiveProfile()
  const list = getProfiles()
  if (list.some(p => p.name.toLowerCase() === clean.toLowerCase())) return null
  const meta: ProfileMeta = { id: uid(), name: clean, createdAt: Date.now() }
  list.push(meta)
  saveProfiles(list)
  if (copyCurrent) {
    try { localStorage.setItem(DATA_PREFIX + meta.id, JSON.stringify(snapshot())) } catch {}
  }
  return meta
}

/** Switch to another profile. The current profile is saved first. */
export function switchProfile(id: string): boolean {
  const list = ensureDefaultProfile()
  const target = list.find(p => p.id === id)
  if (!target) return false
  const current = getActiveProfileId()
  if (current === id) return false
  if (current) saveActiveProfile()
  let data: Record<string, any> | null = null
  try { data = JSON.parse(localStorage.getItem(DATA_PREFIX + id) || 'null') } catch { data = null }
  if (!data) {
    // a new empty profile: keep settings, clear the library and personal lists
    const cur = useStore.getState() as any
    data = {
      tracks: [], videos: [], playlists: [], collections: [], watchlist: [], playHistory: [], deviceRoots: [],
      savedQueues: [], playbackProfiles: [], videoBookmarks: [], networkServers: [], smartCollections: [],
      recordingProjects: [], transferHistory: [], skipHistory: [], player: cur.player,
    }
  }
  // apply the profile. State keys that are missing stay as they are (settings, modes, schedules).
  const patch: Record<string, any> = {}
  for (const k of DATA_KEYS) if (k in data) patch[k] = data[k]
  patch.floatingVideoId = null
  useStore.setState(patch as any)
  localStorage.setItem(ACTIVE_KEY, id)
  saveActiveProfile()
  return true
}

export function renameProfile(id: string, name: string): boolean {
  const clean = name.trim()
  if (!clean) return false
  const list = getProfiles()
  const p = list.find(x => x.id === id)
  if (!p) return false
  p.name = clean
  saveProfiles(list)
  return true
}

export function deleteProfile(id: string): boolean {
  const list = getProfiles()
  if (list.length <= 1) return false
  if (getActiveProfileId() === id) return false
  saveProfiles(list.filter(p => p.id !== id))
  try { localStorage.removeItem(DATA_PREFIX + id) } catch {}
  return true
}

/** Save the active profile when the page closes, so the next visit shows the same data. */
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => { try { saveActiveProfile() } catch {} })
}
