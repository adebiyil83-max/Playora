import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore, DEFAULT_BOTTOM_NAV, DEFAULT_PLAYER_CONTROLS } from '../store'
import { ensureDefaultProfile, createProfile, switchProfile, deleteProfile, getActiveProfileId, type ProfileMeta } from '../utils/userProfiles'
import { Home, Navigation, SlidersHorizontal, Hand, Palette, Users, Check, Trash2, Plus, RotateCcw, ArrowUp, ArrowDown } from 'lucide-react'

const NAV_OPTIONS = [
  { path: '/', label: 'Home' }, { path: '/music', label: 'Music' }, { path: '/videos', label: 'Videos' },
  { path: '/playlists', label: 'Playlists' }, { path: '/settings', label: 'Settings' }, { path: '/search', label: 'Search' },
  { path: '/files', label: 'File Manager' }, { path: '/modes', label: 'Modes' }, { path: '/share', label: 'Share' },
  { path: '/studio', label: 'Studio' }, { path: '/intelligence', label: 'Intelligence' }, { path: '/schedules', label: 'Schedules' },
  { path: '/organiser', label: 'Organiser' }, { path: '/music-discovery', label: 'Discovery' },
]
const CONTROL_OPTIONS: { id: string; label: string }[] = [
  { id: 'prev', label: 'Previous' }, { id: 'play', label: 'Play / Pause' }, { id: 'next', label: 'Next' }, { id: 'queue', label: 'Queue button' },
  { id: 'favourite', label: 'Favourite' }, { id: 'shuffle', label: 'Shuffle' }, { id: 'repeat', label: 'Repeat' }, { id: 'skip', label: 'Skip (not for me)' },
]
const ACCENTS = ['#7c3aed', '#3b82f6', '#ec4899', '#22c55e', '#f59e0b', '#ef4444', '#14b8a6', '#eab308']

export default function Personalise() {
  const settings = useStore(s => s.settings)
  const setSettings = useStore(s => s.setSettings)
  const navigate = useNavigate()
  const [navMsg, setNavMsg] = useState('')
  const [profiles, setProfiles] = useState<ProfileMeta[]>(() => ensureDefaultProfile())
  const [activeId, setActiveId] = useState<string | null>(() => getActiveProfileId())
  const [newName, setNewName] = useState('')
  const [copyCurrent, setCopyCurrent] = useState(true)
  const [profMsg, setProfMsg] = useState('')

  // ----- custom navigation (max 5 slots in the bottom bar) -----
  const nav = settings.bottomNav.filter(p => NAV_OPTIONS.some(o => o.path === p)).slice(0, 5)
  const toggleNav = (path: string) => {
    if (nav.includes(path)) { if (nav.length <= 2) { setNavMsg('Keep at least two navigation items.'); return } setSettings({ bottomNav: nav.filter(x => x !== path) }); setNavMsg('') }
    else if (nav.length >= 5) setNavMsg('The bottom bar has 5 places. Remove one item first.')
    else { setSettings({ bottomNav: [...nav, path] }); setNavMsg('') }
  }
  const moveNav = (path: string, dir: -1 | 1) => {
    const arr = [...nav]
    const i = arr.indexOf(path), j = i + dir
    if (i < 0 || j < 0 || j >= arr.length) return
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
    setSettings({ bottomNav: arr })
  }

  // ----- adjustable playback controls -----
  const controls = settings.playerControls
  const toggleControl = (id: string) => {
    if (controls.includes(id)) {
      if (id === 'play') { setNavMsg('Play and pause must stay on the player bar.'); return }
      setSettings({ playerControls: controls.filter(x => x !== id) })
    } else {
      setSettings({ playerControls: CONTROL_OPTIONS.map(c => c.id).filter(c => c === id || controls.includes(c)) })
    }
  }

  // ----- gestures -----
  const setGesture = (key: 'swipeSeek' | 'doubleTapPlay' | 'longPressFav', value: boolean) => {
    setSettings({ gestures: { ...settings.gestures, [key]: value } })
  }

  // ----- profiles -----
  const refreshProfiles = () => { const list = ensureDefaultProfile(); setProfiles([...list]); setActiveId(getActiveProfileId()) }
  const addProfile = () => {
    const clean = newName.trim()
    if (!clean) { setProfMsg('Enter a profile name.'); return }
    const meta = createProfile(clean, copyCurrent)
    if (!meta) { setProfMsg('A profile with this name already exists.'); return }
    setNewName('')
    refreshProfiles()
    setProfMsg(`Profile "${clean}" created${copyCurrent ? ' as a copy of the current data' : ' with an empty library'}. Press Switch to use it.`)
  }
  const useProfile = (p: ProfileMeta) => {
    if (p.id === activeId) return
    if (!window.confirm(`Switch to the profile "${p.name}"?\n\nThe current profile is saved first. Your library and lists change to the data of "${p.name}".`)) return
    const ok = switchProfile(p.id)
    refreshProfiles()
    setProfMsg(ok ? `Now using profile "${p.name}".` : 'The profile could not be switched.')
  }
  const removeProfile = (p: ProfileMeta) => {
    if (p.id === activeId) { setProfMsg('You cannot delete the active profile. Switch to another profile first.'); return }
    if (!window.confirm(`Delete the profile "${p.name}"? Its saved library list and settings copy are removed from this browser.`)) return
    deleteProfile(p.id)
    refreshProfiles()
    setProfMsg(`Profile "${p.name}" deleted.`)
  }

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 6 }}>PLAYORA Personalise</h2>
      <p style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 12 }}>Make PLAYORA yours: home layout, navigation bar, player buttons, gestures, colours and user profiles.</p>

      {navMsg && <div className="card" style={{ marginBottom: 12, padding: 10, fontSize: 12, color: 'var(--accent)' }}>{navMsg}</div>}

      <div className="card" style={{ marginBottom: 12 }}>
        <h3 style={{ fontSize: 15, marginBottom: 8 }}><Home size={15} style={{ verticalAlign: 'middle' }} /> Home screen layout</h3>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>Show, hide and reorder the home sections on the Home page with "Customise dashboard". Your current layout: {settings.dashboardWidgets.length} section(s) on.</div>
        <button className="btn btn-ghost" onClick={() => navigate('/')}>Open Home to rearrange</button>
      </div>

      <div className="card" style={{ marginBottom: 12 }}>
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
          <h3 style={{ fontSize: 15 }}><Navigation size={15} style={{ verticalAlign: 'middle' }} /> Custom navigation bar</h3>
          <button className="btn btn-ghost" style={{ padding: '5px 10px', fontSize: 11 }} onClick={() => { setSettings({ bottomNav: [...DEFAULT_BOTTOM_NAV] }); setNavMsg('') }}><RotateCcw size={12} /> Reset</button>
        </div>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>Pick up to 5 items for the bottom bar, in your order.</div>
        <div style={{ display: 'grid', gap: 6, marginBottom: 10 }}>
          {nav.map((path, i) => (
            <div key={path} className="row" style={{ gap: 6, padding: '5px 8px', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)' }}>
              <span style={{ flex: 1, fontSize: 13 }}>{NAV_OPTIONS.find(o => o.path === path)?.label || path}</span>
              <button className="btn-icon" disabled={i === 0} onClick={() => moveNav(path, -1)} aria-label="Move up"><ArrowUp size={13} /></button>
              <button className="btn-icon" disabled={i === nav.length - 1} onClick={() => moveNav(path, 1)} aria-label="Move down"><ArrowDown size={13} /></button>
              <button className="btn-icon" onClick={() => toggleNav(path)} aria-label={'Remove ' + path}><Trash2 size={13} /></button>
            </div>
          ))}
        </div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {NAV_OPTIONS.filter(o => !nav.includes(o.path)).map(o => (
            <button key={o.path} className="chip" onClick={() => toggleNav(o.path)}><Plus size={12} style={{ verticalAlign: 'middle' }} /> {o.label}</button>
          ))}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 12 }}>
        <h3 style={{ fontSize: 15, marginBottom: 8 }}><SlidersHorizontal size={15} style={{ verticalAlign: 'middle' }} /> Adjustable playback controls</h3>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>Choose the buttons on the player bar at the bottom of the screen.</div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {CONTROL_OPTIONS.map(c => (
            <button key={c.id} className={'chip' + (controls.includes(c.id) ? ' active' : '')} onClick={() => toggleControl(c.id)}>{controls.includes(c.id) ? <Check size={12} style={{ verticalAlign: 'middle' }} /> : null} {c.label}</button>
          ))}
          <button className="chip" onClick={() => setSettings({ playerControls: [...DEFAULT_PLAYER_CONTROLS] })}><RotateCcw size={12} style={{ verticalAlign: 'middle' }} /> Reset</button>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 12 }}>
        <h3 style={{ fontSize: 15, marginBottom: 8 }}><Hand size={15} style={{ verticalAlign: 'middle' }} /> Custom gestures</h3>
        {([
          ['swipeSeek', 'Swipe left or right in the video player to seek continuously', 'Video player'],
          ['doubleTapPlay', 'Double-tap the artwork in the full music player to play or pause', 'Full music player'],
          ['longPressFav', 'Long-press the artwork in the full music player to add or remove a favourite', 'Full music player'],
        ] as const).map(([key, label, where]) => (
          <div key={key} className="row" style={{ justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
            <div>
              <div style={{ fontSize: 13 }}>{label}</div>
              <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{where}</div>
            </div>
            <button className={'toggle' + (settings.gestures[key] ? ' on' : '')} onClick={() => setGesture(key, !settings.gestures[key])} aria-label={label} />
          </div>
        ))}
      </div>

      <div className="card" style={{ marginBottom: 12 }}>
        <h3 style={{ fontSize: 15, marginBottom: 8 }}><Palette size={15} style={{ verticalAlign: 'middle' }} /> Custom themes and layouts</h3>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
          {(['dark', 'light', 'high-contrast'] as const).map(t => (
            <button key={t} className={'chip' + (settings.theme === t ? ' active' : '')} onClick={() => setSettings({ theme: t })}>{t === 'high-contrast' ? 'High contrast' : t === 'dark' ? 'Dark' : 'Light'}</button>
          ))}
        </div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
          {ACCENTS.map(c => (
            <button key={c} onClick={() => setSettings({ customAccent: c })} title={'Accent ' + c} aria-label={'Accent ' + c} style={{ width: 28, height: 28, borderRadius: '50%', background: c, border: settings.customAccent === c ? '2px solid var(--fg)' : '2px solid transparent' }} />
          ))}
          <button className="chip" onClick={() => setSettings({ customAccent: null })}>Default accent</button>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-ghost" onClick={() => navigate('/settings')}>Font size, large controls, player background</button>
          <button className="btn btn-ghost" onClick={() => navigate('/accessibility')}>Accessibility settings</button>
          <button className="btn btn-ghost" onClick={() => navigate('/modes')}>Listening modes</button>
          <button className="btn btn-ghost" onClick={() => navigate('/')}>Home layout</button>
        </div>
      </div>

      <div className="card">
        <h3 style={{ fontSize: 15, marginBottom: 8 }}><Users size={15} style={{ verticalAlign: 'middle' }} /> User profiles</h3>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>
          Each profile keeps its own library list, playlists, history, settings and modes in this browser. Switching saves the current profile first.
        </div>
        {profMsg && <div style={{ fontSize: 12, color: 'var(--accent)', marginBottom: 8 }}>{profMsg}</div>}
        <div style={{ display: 'grid', gap: 6, marginBottom: 10 }}>
          {profiles.map(p => (
            <div key={p.id} className="row" style={{ gap: 8, padding: '6px 8px', border: '1px solid ' + (p.id === activeId ? 'var(--accent)' : 'var(--border)'), borderRadius: 'var(--radius-sm)', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 120 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{p.name} {p.id === activeId && <span style={{ fontSize: 11, color: 'var(--accent)' }}>· active</span>}</div>
                <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>created {new Date(p.createdAt).toLocaleDateString()}</div>
              </div>
              {p.id !== activeId && <button className="btn btn-primary" style={{ padding: '6px 12px', fontSize: 12 }} onClick={() => useProfile(p)}>Switch</button>}
              {p.id !== activeId && <button className="btn-icon" aria-label={'Delete profile ' + p.name} onClick={() => removeProfile(p)}><Trash2 size={14} /></button>}
            </div>
          ))}
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input className="input" style={{ maxWidth: 200 }} placeholder="New profile name" value={newName} onChange={e => setNewName(e.target.value)} />
          <label style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <input type="checkbox" checked={copyCurrent} onChange={e => setCopyCurrent(e.target.checked)} /> Copy current data
          </label>
          <button className="btn btn-primary" onClick={addProfile}><Plus size={15} /> Create profile</button>
        </div>
        <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 8 }}>Device folders must be reconnected after a page reload or a profile switch. Files on your device are never copied or deleted by profiles.</div>
      </div>
    </div>
  )
}
