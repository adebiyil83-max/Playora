import { useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../store'
import {
  Home, Music, Video, ListMusic, Settings, Search, FolderOpen, Sliders, Share2, AudioWaveform,
  Sparkles, CalendarClock, Layers, Compass,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

const ITEMS: Record<string, { path: string; label: string; Icon: LucideIcon }> = {
  '/': { path: '/', label: 'Home', Icon: Home },
  '/music': { path: '/music', label: 'Music', Icon: Music },
  '/videos': { path: '/videos', label: 'Videos', Icon: Video },
  '/playlists': { path: '/playlists', label: 'Playlists', Icon: ListMusic },
  '/settings': { path: '/settings', label: 'Settings', Icon: Settings },
  '/search': { path: '/search', label: 'Search', Icon: Search },
  '/files': { path: '/files', label: 'Files', Icon: FolderOpen },
  '/modes': { path: '/modes', label: 'Modes', Icon: Sliders },
  '/share': { path: '/share', label: 'Share', Icon: Share2 },
  '/studio': { path: '/studio', label: 'Studio', Icon: AudioWaveform },
  '/intelligence': { path: '/intelligence', label: 'Smart', Icon: Sparkles },
  '/schedules': { path: '/schedules', label: 'Schedules', Icon: CalendarClock },
  '/organiser': { path: '/organiser', label: 'Organiser', Icon: Layers },
  '/music-discovery': { path: '/music-discovery', label: 'Discover', Icon: Compass },
}

const DEFAULT = ['/', '/music', '/videos', '/playlists', '/settings']

export default function BottomNav() {
  const loc = useLocation()
  const nav = useNavigate()
  const configured = useStore(s => s.settings.bottomNav)
  const paths = (Array.isArray(configured) && configured.length >= 2 ? configured : DEFAULT).filter(p => ITEMS[p]).slice(0, 5)
  return (
    <nav className="bottomnav">
      {paths.map(path => {
        const it = ITEMS[path]
        const active = loc.pathname === it.path
        return (
          <button key={it.path} className={'navitem' + (active ? ' active' : '')} onClick={() => nav(it.path)} aria-label={it.label}>
            <it.Icon />
            <span>{it.label}</span>
          </button>
        )
      })}
    </nav>
  )
}
