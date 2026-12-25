import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useStore } from '../store'
import { Trash2, Moon, Sun, Contrast, FolderOpen, HardDrive, RefreshCw, Plus, X, Captions, Palette } from 'lucide-react'
import { checkSubtitleProxy, DEFAULT_SUBTITLE_PROXY_URL, SUBTITLE_LANGUAGES } from '../utils/subtitles'
import { addFolderRootInteractive, addSessionRoot, grantRoot, removeRoot, rescanAll, supportsDirPicker } from '../utils/device'
import {
  describeDiagnostics, getNativeScanState, importNativeMedia, nativeMediaSupported, nativeOpenSettings,
  subscribeNativeScan,
} from '../utils/nativeMedia'
import { hasNative, isNative, nativePlatform, nativeRequestNotificationPermission } from '../utils/native'

export default function Settings() {
  const settings = useStore(s => s.settings)
  const setSettings = useStore(s => s.setSettings)
  const tracks = useStore(s => s.tracks)
  const videos = useStore(s => s.videos)
  const roots = useStore(s => s.deviceRoots)
  const scanState = useSyncExternalStore(subscribeNativeScan, getNativeScanState, getNativeScanState)
  const clearTracks = () => useStore.setState({ tracks: [] })
  const clearVideos = () => useStore.setState({ videos: [] })
  const [devBusy, setDevBusy] = useState(false)
  const [devMsg, setDevMsg] = useState('')
  const profiles = useStore(s => s.playbackProfiles)
  const addProfile = useStore(s => s.addPlaybackProfile)
  const applyProfile = useStore(s => s.applyPlaybackProfile)
  const deleteProfile = useStore(s => s.deletePlaybackProfile)
  const [profileName, setProfileName] = useState('')
  const folderRef = useRef<HTMLInputElement>(null)
  const filesRef = useRef<HTMLInputElement>(null)
  const [proxyCheck, setProxyCheck] = useState<{ ok: boolean; checking: boolean; error?: string }>({ ok: false, checking: true })
  const [proxyCheckTick, setProxyCheckTick] = useState(0)
  const [showDev, setShowDev] = useState(false)
  const [lockMsg, setLockMsg] = useState('')
  const [notifMsg, setNotifMsg] = useState('')
  const devTaps = useRef(0)
  const subtitleProxyUrl = settings.opensubtitlesProxyUrl || ''
  const tapVersion = () => {
    devTaps.current += 1
    if (devTaps.current >= 5) {
      devTaps.current = 0
      setShowDev(true)
      window.setTimeout(() => { document.getElementById('developer-options')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, 60)
    }
  }

  useEffect(() => {
    let alive = true
    setProxyCheck({ ok: false, checking: true })
    const timer = window.setTimeout(() => {
      void checkSubtitleProxy(subtitleProxyUrl).then(r => {
        if (alive) setProxyCheck({ ok: r.ok && r.keyConfigured, checking: false, error: r.error })
      })
    }, 150)
    return () => { alive = false; window.clearTimeout(timer) }
  }, [subtitleProxyUrl, proxyCheckTick])

  const devRun = async (fn: () => Promise<string | void>) => {
    if (devBusy) return
    setDevBusy(true); setDevMsg('')
    try {
      const m = await fn()
      if (m) setDevMsg(m)
    } catch (e: any) {
      if (e?.name !== 'AbortError') setDevMsg(e?.message || 'The action failed.')
    }
    setDevBusy(false)
  }

  const addRoot = (kind: 'folder' | 'sd') => devRun(async () => { await addFolderRootInteractive(kind); return 'Folder added and scanned.' })
  const rescan = () => devRun(async () => { await rescanAll(false); return 'Library refreshed.' })
  const nativeScan = () => devRun(async () => await importNativeMedia('all', { userInitiated: true }))
  const grant = (id: string) => devRun(async () => { const ok = await grantRoot(id); return ok ? 'Access granted and folder scanned.' : 'Access was not granted.' })
  const dropRoot = (id: string, name: string) => {
    if (!window.confirm(`Remove "${name}" from PLAYORA?\n\nThis removes its files from the PLAYORA library. Files on your device are NOT deleted.`)) return
    void devRun(async () => { await removeRoot(id); return 'Folder removed from the library.' })
  }
  const restoreFolder = (which: 'excludedFolders' | 'hiddenFolders', path: string) => {
    const cur = useStore.getState().settings
    setSettings({ [which]: cur[which].filter(p => p !== path) } as any)
    void rescanAll(false)
  }

  const Row = ({ label, children }: any) => (
    <div className="row" style={{ justifyContent: 'space-between', padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
      <div style={{ fontWeight: 500 }}>{label}</div>
      <div>{children}</div>
    </div>
  )

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 16 }}>Settings</h2>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Appearance</h3>
        <Row label="Theme">
          <div className="row" style={{ gap: 6 }}>
            <button className={'chip' + (settings.theme === 'dark' ? ' active' : '')} onClick={() => setSettings({ theme: 'dark' })}><Moon size={14} /> Dark</button>
            <button className={'chip' + (settings.theme === 'light' ? ' active' : '')} onClick={() => setSettings({ theme: 'light' })}><Sun size={14} /> Light</button>
            <button className={'chip' + (settings.theme === 'high-contrast' ? ' active' : '')} onClick={() => setSettings({ theme: 'high-contrast' })}><Contrast size={14} /> HC</button>
          </div>
        </Row>
        <Row label="Accent color">
          <div className="row" style={{ gap: 6 }}>
            {(['green','blue','pink'] as const).map(c => (
              <button key={c} className={'chip' + (settings.accent === c ? ' active' : '')} onClick={() => setSettings({ accent: c })} style={{ textTransform: 'capitalize' }}>{c === 'green' ? 'PLAYORA Green' : c === 'blue' ? 'Ocean Blue' : 'Rose Pink'}</button>
            ))}
          </div>
        </Row>
        <Row label="Font scale">
          <input className="range" type="range" min={0.8} max={1.6} step={0.1} value={settings.fontScale} onChange={e => setSettings({ fontScale: +e.target.value })} style={{ width: 160 }} />
        </Row>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Playback</h3>
        <Row label="Default speed">
          <select className="select" style={{ width: 100 }} value={settings.playbackSpeed} onChange={e => setSettings({ playbackSpeed: +e.target.value })}>
            {[0.5,0.75,1,1.25,1.5,2].map(s => <option key={s} value={s}>{s}x</option>)}
          </select>
        </Row>
        <Row label="Bass boost">
          <input className="range" type="range" min={0} max={10} step={1} value={settings.bassBoost} onChange={e => setSettings({ bassBoost: +e.target.value })} style={{ width: 160 }} />
        </Row>
        <Row label="Equalizer preset">
          <select className="select" style={{ width: 140 }} value={settings.equalizerPreset} onChange={e => setSettings({ equalizerPreset: e.target.value })}>
            {['Flat','Bass Boost','Treble Boost','Vocal','Rock','Pop','Jazz','Classical'].map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        </Row>
        <Row label="Sleep timer (min)">
          <select className="select" style={{ width: 100 }} value={settings.sleepTimerMinutes ?? ''} onChange={e => setSettings({ sleepTimerMinutes: e.target.value ? +e.target.value : null })}>
            <option value="">Off</option>
            {[5,10,15,30,45,60].map(m => <option key={m} value={m}>{m}</option>)}
          </select>
        </Row>
        <Row label="Headphone profile">
          <select className="select" style={{ width: 140 }} value={settings.headphoneProfile} onChange={e => setSettings({ headphoneProfile: e.target.value })}>
            {['Default','Flat','Warm','Bright','Bass Boost'].map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        </Row>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Volume &amp; audio output</h3>
        <Row label="Music volume">
          <div className="row" style={{ gap: 8 }}>
            <input className="range" type="range" min={0} max={1} step={0.01} value={settings.volume} aria-label="Music volume" onChange={e => setSettings({ volume: +e.target.value })} style={{ width: 150 }} />
            <span style={{ fontSize: 12, width: 40, textAlign: 'right' }}>{Math.round(settings.volume * 100)}%</span>
          </div>
        </Row>
        <Row label="Volume boost (100% to 200%)">
          <div className="row" style={{ gap: 8 }}>
            <input className="range" type="range" min={0} max={1} step={0.05} value={Math.max(0, Math.min(1, settings.volumeBoost || 0))} aria-label="Volume boost" onChange={e => setSettings({ volumeBoost: +e.target.value })} style={{ width: 150 }} />
            <span style={{ fontSize: 12, width: 46, textAlign: 'right' }} className="row" >
              {(settings.volumeBoost || 0) > 0 && <span className="boost-badge">Boost</span>}
              {Math.round(100 + Math.max(0, Math.min(1, settings.volumeBoost || 0)) * 100)}%
            </span>
          </div>
        </Row>
        <div style={{ fontSize: 11.5, lineHeight: 1.55, color: (settings.volumeBoost || 0) > 0 ? '#fcd34d' : 'var(--fg-muted)', padding: '0 0 8px' }}>
          {(settings.volumeBoost || 0) > 0
            ? `Boost is active: ${Math.round(100 + settings.volumeBoost * 100)}% output. Extra gain is applied by the audio engine (Web Audio) in both music and video playback, with a limiter that reduces clipping. Loud sound can damage your hearing. Use with care.`
            : 'Move the slider above 0% to raise the output from 100% up to 200%. The extra gain is real audio amplification (Web Audio gain with a limiter), not only a display. It works for music and video playback.'}
        </div>
        <div style={{ fontSize: 11, lineHeight: 1.5, color: 'var(--fg-muted)', padding: '0 0 4px' }}>
          The phone's own volume buttons still control the system volume. {typeof window !== 'undefined' && typeof (window as any).AudioContext === 'undefined'
            ? 'This device does not offer Web Audio, so amplification above 100% is not available here.'
            : 'If the device audio engine cannot apply the extra gain, playback stays at normal volume instead of showing a fake boost.'}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Playback preferences</h3>
        <Row label="Resume where you stopped">
          <button className={'toggle' + (settings.resumePlayback ? ' on' : '')} onClick={() => setSettings({ resumePlayback: !settings.resumePlayback })} aria-label="Resume where you stopped" />
        </Row>
        <Row label="Pause when headphones disconnect">
          <button className={'toggle' + (settings.pauseOnHeadphoneUnplug ? ' on' : '')} onClick={() => setSettings({ pauseOnHeadphoneUnplug: !settings.pauseOnHeadphoneUnplug })} aria-label="Pause when headphones disconnect" />
        </Row>
        <Row label="Mono audio (single earbud)">
          <button className={'toggle' + (settings.monoAudio ? ' on' : '')} onClick={() => setSettings({ monoAudio: !settings.monoAudio })} aria-label="Mono audio" />
        </Row>
        <Row label="Auto-play next episode">
          <button className={'toggle' + (settings.autoNextEpisode ? ' on' : '')} onClick={() => setSettings({ autoNextEpisode: !settings.autoNextEpisode })} aria-label="Auto-play next episode" />
        </Row>
        <Row label="Pause music when a video plays">
          <button className={'toggle' + (settings.pauseMusicOnVideo ? ' on' : '')} onClick={() => setSettings({ pauseMusicOnVideo: !settings.pauseMusicOnVideo })} aria-label="Pause music when a video plays" />
        </Row>
        <div style={{ fontSize: 11, color: 'var(--fg-muted)', lineHeight: 1.5, padding: '0 0 8px' }}>
          When on, music pauses as soon as a video starts, so music and video sound never play together. Turn it off only if you want both at once.
        </div>
        {hasNative('requestNotificationPermission') && (
          <Row label="Playback notifications">
            <button type="button" className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => { try { nativeRequestNotificationPermission() } catch { /* ignore */ } setNotifMsg('Notification permission requested. Allow it so background playback controls appear in the notification shade.') }}>Allow notifications</button>
          </Row>
        )}
        {notifMsg && <div style={{ fontSize: 11.5, color: 'var(--accent)', padding: '0 0 8px' }}>{notifMsg}</div>}
        <Row label="Sleep fade-out">
          <select className="select" style={{ width: 110 }} value={settings.sleepFadeSeconds} onChange={e => setSettings({ sleepFadeSeconds: +e.target.value })}>
            {[0, 5, 10, 15, 30].map(s => <option key={s} value={s}>{s} sec</option>)}
          </select>
        </Row>
        <Row label="Visualiser style">
          <select className="select" style={{ width: 130 }} value={settings.visualizerStyle} onChange={e => setSettings({ visualizerStyle: e.target.value as any })}>
            <option value="bars">Bars</option>
            <option value="wave">Wave</option>
            <option value="ring">Ring</option>
            <option value="off">Off</option>
          </select>
        </Row>
        <Row label="Player background">
          <select className="select" style={{ width: 130 }} value={settings.playerBackground} onChange={e => setSettings({ playerBackground: e.target.value as any })}>
            <option value="aurora">Aurora</option>
            <option value="midnight">Midnight</option>
            <option value="ember">Ember</option>
            <option value="forest">Forest</option>
            <option value="plain">Plain</option>
          </select>
        </Row>
        <Row label="Quick Control floating button">
          <button className={'toggle' + (settings.quickControl ? ' on' : '')} onClick={() => setSettings({ quickControl: !settings.quickControl })} aria-label="Quick Control" />
        </Row>
        <Row label="Lyrics source">
          <span style={{ fontSize: 12, color: 'var(--fg-muted)', textAlign: 'right', maxWidth: 220 }}>Lyrics come from LRCLIB (free, no key). Open them from the full music player or More → Lyrics.</span>
        </Row>
        <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
          <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>Playback profiles</div>
          <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>A profile stores the current speed, EQ preset, bass boost, volume and headphone profile. Apply it later with one tap.</div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <input className="input" style={{ maxWidth: 200 }} placeholder="Profile name (for example Car)" value={profileName} onChange={e => setProfileName(e.target.value)} aria-label="Profile name" />
            <button className="btn btn-primary" disabled={!profileName.trim()} onClick={() => { if (addProfile(profileName)) { setProfileName(''); setDevMsg('Playback profile saved.') } }}>Save current settings</button>
          </div>
          {profiles.length === 0 ? <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>No profiles saved yet.</div> : (
            <div style={{ display: 'grid', gap: 6 }}>
              {profiles.map(p => (
                <div key={p.id} className="row" style={{ gap: 8, padding: '6px 8px', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 120 }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{p.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{p.equalizerPreset} · {p.speed}x · bass {p.bassBoost} · vol {Math.round(p.volume * 100)}%</div>
                  </div>
                  <button className="btn btn-ghost" style={{ padding: '5px 10px', fontSize: 12 }} onClick={() => { applyProfile(p.id); setDevMsg(`Profile "${p.name}" applied.`) }}>Apply</button>
                  <button className="btn-icon" onClick={() => deleteProfile(p.id)} aria-label={'Delete profile ' + p.name}><Trash2 size={14} /></button>
                </div>
              ))}
            </div>
          )}
        </div>
        <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 8 }}>Headset buttons and lock-screen controls use the browser Media Session API. Bluetooth output uses your device audio settings. Dashboard layout is on the Home page (Customise dashboard).</div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Captions size={16} style={{ verticalAlign: 'middle' }} /> Subtitles &amp; lyrics</h3>
        <Row label="Subtitle text size">
          <div className="row" style={{ gap: 6 }}>
            <input className="range" type="range" min={12} max={34} step={1} value={settings.subtitlePrefs.fontSize} onChange={e => setSettings({ subtitlePrefs: { ...settings.subtitlePrefs, fontSize: +e.target.value } })} style={{ width: 130 }} aria-label="Subtitle text size" />
            <span style={{ fontSize: 12, width: 34 }}>{settings.subtitlePrefs.fontSize}px</span>
          </div>
        </Row>
        <Row label="Subtitle colour">
          <div className="row" style={{ gap: 6 }}>
            <input type="color" value={settings.subtitlePrefs.color || '#ffffff'} onChange={e => setSettings({ subtitlePrefs: { ...settings.subtitlePrefs, color: e.target.value } })} aria-label="Subtitle colour" />
            {(['#ffffff', '#ffe066', '#7df9ff', '#ffb3c1'] as const).map(c => (
              <button key={c} onClick={() => setSettings({ subtitlePrefs: { ...settings.subtitlePrefs, color: c } })} aria-label={'Subtitle colour ' + c} style={{ width: 22, height: 22, borderRadius: '50%', background: c, border: (settings.subtitlePrefs.color || '#ffffff') === c ? '2px solid var(--accent)' : '2px solid var(--border)' }} />
            ))}
          </div>
        </Row>
        <Row label="Subtitle position">
          <div className="row" style={{ gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {(['bottom', 'center', 'top'] as const).map(p => (
              <button key={p} className={'chip' + (settings.subtitlePrefs.position === p && settings.subtitlePrefs.y == null ? ' active' : '')} onClick={() => setSettings({ subtitlePrefs: { ...settings.subtitlePrefs, position: p, y: null } })} style={{ textTransform: 'capitalize' }}>{p}</button>
            ))}
            {settings.subtitlePrefs.y != null && (
              <button className="chip" onClick={() => setSettings({ subtitlePrefs: { ...settings.subtitlePrefs, position: 'bottom', y: null } })}>Reset dragged position</button>
            )}
          </div>
        </Row>
        <div style={{ fontSize: 11, color: 'var(--fg-muted)', lineHeight: 1.5, padding: '0 0 8px' }}>
          In the video player, press and hold the subtitle text and drag it up or down. It stays inside the movie picture, is saved for that video, and becomes your default position.
          {settings.subtitlePrefs.y != null ? ` Current saved height: ${Math.round(settings.subtitlePrefs.y * 100)}% from the top.` : ''}
        </div>
        <Row label="Subtitle background">
          <button className={'toggle' + (settings.subtitlePrefs.background ? ' on' : '')} onClick={() => setSettings({ subtitlePrefs: { ...settings.subtitlePrefs, background: !settings.subtitlePrefs.background } })} aria-label="Subtitle background" />
        </Row>
        <Row label="Subtitle sync">
          <div className="row" style={{ gap: 6 }}>
            <button className="btn btn-ghost" style={{ padding: '5px 9px' }} onClick={() => setSettings({ subtitleOffset: Math.round(((settings.subtitleOffset || 0) - 0.5) * 10) / 10 })}>-0.5s</button>
            <span style={{ fontSize: 12, minWidth: 46, textAlign: 'center' }}>{((settings.subtitleOffset || 0) >= 0 ? '+' : '') + (settings.subtitleOffset || 0).toFixed(1)}s</span>
            <button className="btn btn-ghost" style={{ padding: '5px 9px' }} onClick={() => setSettings({ subtitleOffset: Math.round(((settings.subtitleOffset || 0) + 0.5) * 10) / 10 })}>+0.5s</button>
            <button className="btn btn-ghost" style={{ padding: '5px 9px' }} onClick={() => setSettings({ subtitleOffset: 0 })}>Reset</button>
          </div>
        </Row>
        <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
            <strong style={{ fontSize: 13 }}><Captions size={13} style={{ verticalAlign: 'middle' }} /> Online subtitles (OpenSubtitles.com)</strong>
            <span className={'chip' + (proxyCheck.ok ? ' active' : '')} style={{ padding: '3px 9px', fontSize: 11 }}>
              {proxyCheck.checking ? 'Checking…' : proxyCheck.ok ? 'Connected' : 'Not available'}
            </span>
            <button type="button" className="btn btn-ghost" style={{ padding: '4px 9px', fontSize: 11 }} onClick={() => setProxyCheckTick(n => n + 1)} disabled={proxyCheck.checking}>Check again</button>
          </div>
          {!proxyCheck.checking && !proxyCheck.ok && (
            <div style={{ fontSize: 12, color: 'var(--danger)', marginBottom: 6 }}>
              {proxyCheck.error || 'The subtitle server is not available. Check your internet connection and press Check again.'}
            </div>
          )}
          <div style={{ fontSize: 11, color: 'var(--fg-muted)', lineHeight: 1.5, marginBottom: 8 }}>
            Search and download subtitles in the video player. PLAYORA uses its own subtitle server; the OpenSubtitles API key is kept on that server and is never stored in this app or the APK. OpenSubtitles gives the key a daily download quota (100 downloads per day for this key when it was tested).
          </div>
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <label style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Subtitle language</label>
            <select className="select" style={{ width: 170 }} value={settings.subtitleSearchLanguage || 'en'} onChange={e => setSettings({ subtitleSearchLanguage: e.target.value })} aria-label="Preferred subtitle language">
              {SUBTITLE_LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}
            </select>
          </div>
          <div style={{ fontSize: 11, color: 'var(--fg-muted)', lineHeight: 1.5, marginTop: 8 }}>
            This is the language PLAYORA uses first when you search for subtitles in the video player. Subtitle account and server details are kept out of ordinary settings. Developers can open them from About (tap Version 5 times).
          </div>
        </div>
        <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)', fontSize: 11, color: 'var(--fg-muted)', lineHeight: 1.6 }}>
          Subtitle style, position and sync can also be changed inside the video player (CC and Sub Sync). Embedded subtitles are detected automatically from MKV, MP4 and WebM files on Android. Lyrics come from LRCLIB (free, no key).
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Palette size={16} style={{ verticalAlign: 'middle' }} /> Home-screen widgets</h3>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', lineHeight: 1.6 }}>
          PLAYORA has real Android home-screen widgets: PLAYORA Music (compact and expanded sizes) and PLAYORA Video. Long-press an empty place on your phone home screen → Widgets → PLAYORA → drag the widget out. The widgets show the current song or video, artwork, progress and working Previous, Play/Pause and Next buttons.
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Privacy & security</h3>
        <Row label="App lock (PIN)">
          <div className="row" style={{ gap: 8 }}>
            <input
              className="input"
              style={{ width: 110 }}
              type="password"
              inputMode="numeric"
              maxLength={6}
              placeholder="4–6 digits"
              value={settings.appLockPin}
              aria-label="App lock PIN"
              onChange={e => { setSettings({ appLockPin: e.target.value.replace(/\D/g, '').slice(0, 6) }); setLockMsg('') }}
            />
            <button
              className={'toggle' + (settings.appLock ? ' on' : '')}
              aria-label="App lock (PIN)"
              onClick={() => {
                if (settings.appLock) { setSettings({ appLock: false }); setLockMsg('App lock off.'); return }
                if (!/^\d{4,6}$/.test(settings.appLockPin || '')) { setLockMsg('Enter a 4 to 6 digit PIN first, then turn on App lock.'); return }
                setSettings({ appLock: true })
                setLockMsg('App lock on. PLAYORA will ask for this PIN the next time the app opens.')
              }}
            />
          </div>
        </Row>
        {lockMsg && <div style={{ fontSize: 12, color: 'var(--accent)', marginTop: 8 }}>{lockMsg}</div>}
        <div style={{ fontSize: 11, color: 'var(--fg-muted)', lineHeight: 1.5, marginTop: 8 }}>
          App lock asks for your PIN when PLAYORA opens. Use 4 to 6 digits. Keep the PIN safe; there is no recovery if you forget it.
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Storage</h3>
        <Row label="Tracks"><span>{tracks.length}</span></Row>
        <Row label="Videos"><span>{videos.length}</span></Row>
        <Row label="Clear music library">
          <button className="btn btn-ghost" onClick={() => { if (window.confirm('Clear the music library in PLAYORA? Files on your device are NOT deleted.')) clearTracks() }}><Trash2 size={14} /> Clear</button>
        </Row>
        <Row label="Clear video library">
          <button className="btn btn-ghost" onClick={() => { if (window.confirm('Clear the video library in PLAYORA? Files on your device are NOT deleted.')) clearVideos() }}><Trash2 size={14} /> Clear</button>
        </Row>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}>Device storage & files</h3>
        {devMsg && <div style={{ fontSize: 12, color: 'var(--accent)', marginBottom: 8 }}>{devMsg}</div>}
        <Row label="Automatic scan">
          <button className={'toggle' + (settings.autoScan ? ' on' : '')} onClick={() => setSettings({ autoScan: !settings.autoScan })} aria-label="Automatic scan" />
        </Row>
        <Row label="Last scan">
          <span style={{ fontSize: 12, color: 'var(--fg-muted)' }}>{settings.lastScanAt ? new Date(settings.lastScanAt).toLocaleString() : 'Not scanned yet'}</span>
        </Row>
        <Row label="Rescan now">
          <button className="btn btn-primary" disabled={devBusy || roots.length === 0} onClick={rescan}><RefreshCw size={14} /> Rescan</button>
        </Row>
        <Row label="Device media library (Android MediaStore / iOS)">
          {nativeMediaSupported() ? (
            <button className="btn btn-primary" disabled={devBusy} onClick={nativeScan}><HardDrive size={14} /> Refresh media library</button>
          ) : (
            <span style={{ fontSize: 11, color: 'var(--fg-muted)', textAlign: 'right', maxWidth: 240 }}>
              {isNative() ? 'The native media bridge is not available in this build.' : `Requires the ${nativePlatform() === 'web' ? 'Android or iOS' : nativePlatform()} app. The web build uses folder access and file pickers above.`}
            </span>
          )}
        </Row>
        <Row label="Add device folder">
          <div className="row" style={{ gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {supportsDirPicker() ? (
              <>
                <button className="btn btn-ghost" disabled={devBusy} onClick={() => addRoot('folder')}><Plus size={14} /> Folder</button>
                <button className="btn btn-ghost" disabled={devBusy} onClick={() => addRoot('sd')}><HardDrive size={14} /> SD card folder</button>
              </>
            ) : (
              <>
                <button className="btn btn-ghost" disabled={devBusy} onClick={() => folderRef.current?.click()}><Plus size={14} /> Folder</button>
                <button className="btn btn-ghost" onClick={() => filesRef.current?.click()}>Select files</button>
              </>
            )}
          </div>
          <input ref={folderRef} type="file" multiple style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }} {...({ webkitdirectory: '', directory: '' } as any)} onChange={e => { const f = e.target.files; if (f?.length && addSessionRoot(f)) setDevMsg('Folder added for this session.'); e.target.value = '' }} />
          <input ref={filesRef} type="file" multiple style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }} accept="audio/*,video/*,.srt,.vtt,.ass,.ssa" onChange={e => { const f = e.target.files; if (f?.length && addSessionRoot(f, { name: 'Selected files' })) setDevMsg('Files added for this session.'); e.target.value = '' }} />
        </Row>
        {roots.length > 0 && (
          <div style={{ marginTop: 8, display: 'grid', gap: 6 }}>
            {roots.map(r => (
              <div key={r.id} className="row" style={{ gap: 8, padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', flexWrap: 'wrap' }}>
                <FolderOpen size={16} color="var(--accent)" />
                <div style={{ flex: 1, minWidth: 120 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{r.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
                    {r.kind === 'sd' ? 'SD card / external folder' : r.kind === 'picked' ? 'Selected files' : r.kind === 'native' ? 'Native device media (MediaStore / iOS library)' : 'Internal storage folder'}
                    {' · '}{r.persistent ? (r.needsPermission ? 'Access needs to be confirmed' : 'Access remembered') : 'Session only'}
                  </div>
                </div>
                {r.persistent && r.needsPermission && (
                  <button className="btn btn-primary" disabled={devBusy} onClick={() => grant(r.id)}>Grant access</button>
                )}
                <button className="btn-icon" onClick={() => dropRoot(r.id, r.name)} title="Remove from PLAYORA (files on device stay)" aria-label={'Remove ' + r.name}><Trash2 size={15} /></button>
              </div>
            ))}
          </div>
        )}
        {settings.excludedFolders.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 6 }}>Excluded from automatic scanning (not scanned):</div>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {settings.excludedFolders.map(p => (
                <span key={p} className="chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  {p}
                  <button className="btn-icon" style={{ padding: 0, width: 16, height: 16 }} onClick={() => restoreFolder('excludedFolders', p)} aria-label={'Restore ' + p}><X size={12} /></button>
                </span>
              ))}
            </div>
          </div>
        )}
        {settings.hiddenFolders.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 6 }}>Hidden from the media library (still on device):</div>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {settings.hiddenFolders.map(p => (
                <span key={p} className="chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  {p}
                  <button className="btn-icon" style={{ padding: 0, width: 16, height: 16 }} onClick={() => restoreFolder('hiddenFolders', p)} aria-label={'Restore ' + p}><X size={12} /></button>
                </span>
              ))}
            </div>
          </div>
        )}
        {nativeMediaSupported() && (
          <details style={{ marginTop: 12 }}>
            <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>Advanced diagnostics (background scanning)</summary>
            <div style={{ marginTop: 8, fontSize: 12, color: 'var(--fg-muted)', lineHeight: 1.6 }}>
              <div><strong>Phase:</strong> {scanState.phase}</div>
              {scanState.message && <div><strong>Last message:</strong> {scanState.message}</div>}
              <div><strong>Found:</strong> {scanState.found.video} videos, {scanState.found.audio} music files</div>
              <div><strong>New in last scan:</strong> {scanState.added.video} videos, {scanState.added.audio} music files</div>
              {scanState.progress.total > 0 && <div><strong>Thumbnails:</strong> {scanState.progress.done} / {scanState.progress.total}</div>}
              {scanState.detail && <div><strong>Details:</strong> {scanState.detail}</div>}
              {describeDiagnostics(scanState.diagnostics) && <div><strong>Device:</strong> {describeDiagnostics(scanState.diagnostics)}</div>}
              <div style={{ marginTop: 6 }}>Scanning runs silently in the background using Android MediaStore change notifications. Music and Videos pages do not show scan messages.</div>
              {scanState.permissionDenied && (
                <button className="btn btn-primary" style={{ marginTop: 8, padding: '7px 12px', fontSize: 12 }} onClick={() => { void nativeOpenSettings() }}>Open Android settings</button>
              )}
            </div>
          </details>
        )}
        <div style={{ fontSize: 11, color: 'var(--fg-muted)', marginTop: 10 }}>
          PLAYORA reads only the media and folders you allow. It never opens private app folders. In Chrome and Edge, folder access is remembered between visits. Other browsers let you pick a folder for the current session.
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 8 }}>About</h3>
        <Row label="App"><span>PLAYORA</span></Row>
        <Row label="Tagline"><span>Music. Videos. Your World.</span></Row>
        <Row label="Version">
          <button type="button" className="btn btn-ghost" style={{ padding: '4px 10px', fontSize: 12 }} onClick={tapVersion} aria-label="Version 5.1.0">5.1.0</button>
        </Row>
        <Row label="Platform"><span>Android app (WebView) and web</span></Row>
      </div>

      {showDev && (
        <div className="card" style={{ marginTop: 16, borderColor: 'var(--accent)' }} id="developer-options">
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
            <h3 style={{ margin: 0 }}>Developer options</h3>
            <button type="button" className="btn btn-ghost" style={{ padding: '5px 10px', fontSize: 12 }} onClick={() => setShowDev(false)}>Lock</button>
          </div>
          <div style={{ fontSize: 11, color: 'var(--fg-muted)', lineHeight: 1.5, marginBottom: 10 }}>
            Hidden configuration for subtitle account and AI services. Values stay on this device only. Passwords and keys use hidden fields. Do not share this screen.
          </div>
          <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>OpenSubtitles account (optional)</div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <input className="input" style={{ maxWidth: 200 }} placeholder="OpenSubtitles username" value={settings.opensubtitlesUsername || ''} onChange={e => setSettings({ opensubtitlesUsername: e.target.value.trim() })} aria-label="OpenSubtitles username" autoComplete="off" />
            <input className="input" type="password" style={{ maxWidth: 200 }} placeholder="OpenSubtitles password" value={settings.opensubtitlesPassword || ''} onChange={e => setSettings({ opensubtitlesPassword: e.target.value })} aria-label="OpenSubtitles password" autoComplete="off" />
          </div>
          <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>Subtitle server</div>
          <input className="input" style={{ maxWidth: 480, width: '100%', marginBottom: 4 }} placeholder={DEFAULT_SUBTITLE_PROXY_URL} value={settings.opensubtitlesProxyUrl || ''} onChange={e => setSettings({ opensubtitlesProxyUrl: e.target.value.trim() })} aria-label="Subtitle server address" autoComplete="off" />
          <div style={{ fontSize: 11, color: 'var(--fg-muted)', lineHeight: 1.5, marginBottom: 12 }}>
            Leave empty to use the built-in PLAYORA subtitle server. A custom server must accept /health, /subtitles and /subtitle and add the OpenSubtitles Api-Key itself. No API key is stored in this app.
          </div>
          <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>AI service for Pro AI Translate</div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <input className="input" style={{ maxWidth: 300 }} placeholder="Endpoint (OpenAI compatible)" value={settings.aiEndpoint || ''} onChange={e => setSettings({ aiEndpoint: e.target.value.trim() })} aria-label="AI service endpoint" autoComplete="off" />
            <input className="input" style={{ maxWidth: 180 }} placeholder="Model" value={settings.aiModel || ''} onChange={e => setSettings({ aiModel: e.target.value.trim() })} aria-label="AI model" autoComplete="off" />
            <input className="input" type="password" style={{ maxWidth: 220 }} placeholder="API key (not needed for localhost)" value={settings.aiApiKey || ''} onChange={e => setSettings({ aiApiKey: e.target.value.trim() })} aria-label="AI service API key" autoComplete="off" />
          </div>
          <div style={{ fontSize: 11, color: 'var(--fg-muted)', lineHeight: 1.5 }}>
            Pro AI Translate sends subtitle lines to this service. A paid AI service may charge for those requests. AI Generate is not part of this build because it needs audio or video upload and a speech-to-text service.
          </div>
          <div style={{ marginTop: 10 }}>
            <button type="button" className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => setSettings({ opensubtitlesUsername: '', opensubtitlesPassword: '', aiApiKey: '' })}>Clear stored account and AI key</button>
          </div>
        </div>
      )}
    </div>
  )
}