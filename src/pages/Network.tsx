import { useState } from 'react'
import { useStore } from '../store'
import { uid } from '../utils/format'
import { formatBytes } from '../utils/format'
import {
  webdavList, webdavFetchBlob, isRemotePlaybackSupported, isWebDavSupported, normalizeServerUrl, type DavEntry,
} from '../utils/network'
import { hasNative, isNative, nativePlatform, nativeCast, nativeScanNetwork, nativeStreamUrl, type NativeMediaItem } from '../utils/native'
import type { NetworkServer, Track, VideoItem } from '../types'
import { FolderOpen, Folder, Music2, Video as VideoIcon, File as FileIcon, ArrowLeft, Trash2, Plus, Wifi, Cast, Bluetooth, Server, Play, RefreshCw } from 'lucide-react'

const TYPE_LABEL: Record<NetworkServer['type'], string> = {
  webdav: 'WebDAV', smb: 'SMB', ftp: 'FTP', dlna: 'DLNA', upnp: 'UPnP', chromecast: 'Chromecast',
}

export default function Network() {
  const servers = useStore(s => s.networkServers)
  const addServer = useStore(s => s.addNetworkServer)
  const removeServer = useStore(s => s.removeNetworkServer)
  const settings = useStore(s => s.settings)
  const setSettings = useStore(s => s.setSettings)

  const [name, setName] = useState('')
  const [type, setType] = useState<NetworkServer['type']>('webdav')
  const [url, setUrl] = useState('')
  const [username, setUsername] = useState('')
  const [pw, setPw] = useState('')
  const [activeId, setActiveId] = useState<string>('')
  const [path, setPath] = useState('')
  const [entries, setEntries] = useState<DavEntry[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')

  // native scan results (DLNA / UPnP / SMB / FTP / Chromecast devices)
  const [scanType, setScanType] = useState<'dlna' | 'upnp' | 'smb' | 'ftp' | 'chromecast'>('dlna')
  const [nativeResults, setNativeResults] = useState<NativeMediaItem[]>([])
  const [nativeMsg, setNativeMsg] = useState('')

  const active = servers.find(s => s.id === activeId) || null
  const platform = nativePlatform()

  const flash = (m: string) => { setToast(m); window.setTimeout(() => setToast(''), 3500) }

  const add = () => {
    setError('')
    try {
      const clean = normalizeServerUrl(url)
      if (!name.trim()) throw new Error('Give the server a name, for example "Home NAS".')
      const srv: NetworkServer = { id: uid(), name: name.trim(), type, url: clean, username: username.trim() || undefined, addedAt: Date.now() }
      addServer(srv)
      setName(''); setUrl(''); setUsername('')
      flash(type === 'webdav' ? 'Server saved. Press Browse to open it.' : 'Server saved. Browsing this type needs the native bridge (see below).')
    } catch (e: any) { setError(e?.message || 'Could not save the server.') }
  }

  const browse = async (srv: NetworkServer, nextPath: string) => {
    setBusy(true); setError('')
    try {
      const list = await webdavList(srv.url, nextPath, srv.username, pw || undefined)
      setActiveId(srv.id); setPath(nextPath); setEntries(list)
    } catch (e: any) {
      setError(e?.message || 'Could not list the folder.')
      setEntries([])
    }
    setBusy(false)
  }

  const openEntry = async (e: DavEntry) => {
    if (!active) return
    if (e.isDir) {
      // WebDAV paths are relative to the server root
      const rootPath = new URL(active.url).pathname.replace(/\/+$/, '')
      const entryPath = new URL(e.url).pathname
      const rel = entryPath.startsWith(rootPath) ? entryPath.slice(rootPath.length) : entryPath
      void browse(active, rel || '/')
      return
    }
    if (e.kind !== 'audio' && e.kind !== 'video') return
    setBusy(true); setError('')
    try {
      const blob = await webdavFetchBlob(e.url, active.username, pw || undefined)
      const localUrl = URL.createObjectURL(blob)
      const base = e.name.replace(/\.[^.]+$/, '')
      const ext = e.name.split('.').pop()?.toLowerCase() || ''
      const st = useStore.getState()
      if (e.kind === 'audio') {
        const t: Track = {
          id: uid(), name: base, artist: active.name, album: 'Network (WebDAV)', genre: 'Unknown', duration: 0, url: localUrl, cover: null,
          addedAt: Date.now(), lastPlayedAt: null, playCount: 0, favorite: false, source: 'picked', fileName: e.name, format: ext, size: blob.size,
        }
        st.addTracks([t])
        st.playTrack(t.id, [t.id])
        flash('Streamed into PLAYORA and playing now. Network files stay for this session only.')
      } else {
        const v: VideoItem = {
          id: uid(), name: base, duration: 0, url: localUrl, thumbnail: null, folder: 'Network (WebDAV)', addedAt: Date.now(),
          lastWatchedAt: null, position: 0, favorite: false, subtitleUrl: null, source: 'picked', fileName: e.name, format: ext, size: blob.size,
        }
        st.addVideos([v])
        st.playVideo(v.id)
        window.location.hash = ''
        flash('Video added and ready. Open it from the Videos page.')
      }
    } catch (err: any) { setError(err?.message || 'Could not download this file.') }
    setBusy(false)
  }

  const scanNative = async () => {
    setNativeMsg(''); setNativeResults([])
    if (!hasNative('scanNetwork')) { setNativeMsg('The native bridge is not connected.'); return }
    const list = await nativeScanNetwork(scanType)
    setNativeResults(list)
    if (!list.length) setNativeMsg('No devices were found. Check that this device is on the same network as the media server.')
  }

  const goUpDav = () => {
    if (!active) return
    const up = path.replace(/\/+$/, '').split('/').slice(0, -1).join('/')
    void browse(active, up ? up : '')
  }

  return (
    <div className="fade-in">
      <h2 className="section-title" style={{ marginBottom: 12 }}>Network & Devices</h2>
      <div className="card" style={{ marginBottom: 14, fontSize: 12, color: 'var(--fg-muted)' }}>
        Platform: <b>{platform}</b>{isNative() ? ' (native shell connected)' : ' (web browser)'}. The web build can talk to WebDAV servers and can use browser casting where the browser supports it. DLNA, UPnP, SMB, FTP, Chromecast, Bluetooth and Android Auto use the native bridge when it is present. Without the bridge, those items stay marked as not available here.
      </div>

      {/* WebDAV */}
      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Server size={16} style={{ verticalAlign: 'middle' }} /> Media servers (WebDAV works in the browser)</h3>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 10 }}>
          Add a WebDAV address (Nextcloud, ownCloud, NAS, Apache/nginx with DAV). To play a file, PLAYORA downloads it into memory for this session. The server must allow CORS. Passwords are never saved on the device; enter the password when you browse.
        </div>
        <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', marginBottom: 8 }}>
          <input className="input" placeholder="Server name" value={name} onChange={e => setName(e.target.value)} aria-label="Server name" />
          <select className="select" value={type} onChange={e => setType(e.target.value as NetworkServer['type'])} aria-label="Server type">
            {(Object.keys(TYPE_LABEL) as NetworkServer['type'][]).map(t => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
          </select>
          <input className="input" placeholder="https://server.example.com/dav" value={url} onChange={e => setUrl(e.target.value)} aria-label="Server address" />
          <input className="input" placeholder="Username (optional)" value={username} onChange={e => setUsername(e.target.value)} aria-label="Server username" />
          <input className="input" type="password" placeholder="Password for browsing (not saved)" value={pw} onChange={e => setPw(e.target.value)} aria-label="Server password" />
        </div>
        <button className="btn btn-primary" onClick={add}><Plus size={15} /> Add server</button>
        {error && <div style={{ marginTop: 8, fontSize: 12, color: 'var(--danger)' }}>{error}</div>}

        {servers.length > 0 && (
          <div style={{ marginTop: 12, display: 'grid', gap: 6 }}>
            {servers.map(s => (
              <div key={s.id} className="row" style={{ gap: 8, padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', flexWrap: 'wrap' }}>
                <Server size={15} color="var(--accent)" />
                <div style={{ flex: 1, minWidth: 140 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{s.name} <span style={{ fontSize: 11, color: 'var(--fg-muted)' }}>· {TYPE_LABEL[s.type]}</span></div>
                  <div style={{ fontSize: 11, color: 'var(--fg-muted)', wordBreak: 'break-all' }}>{s.url}</div>
                </div>
                {s.type === 'webdav' && (
                  <button className="btn btn-ghost" disabled={busy} onClick={() => browse(s, '')}><FolderOpen size={14} /> Browse</button>
                )}
                <button className="btn-icon" onClick={() => { removeServer(s.id); if (activeId === s.id) { setActiveId(''); setEntries([]) } }} aria-label={'Remove ' + s.name}><Trash2 size={15} /></button>
              </div>
            ))}
          </div>
        )}

        {active && (
          <div style={{ marginTop: 12, border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: 10 }}>
            <div className="row" style={{ gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 13 }}>{active.name}</strong>
              <span style={{ fontSize: 12, color: 'var(--fg-muted)', flex: 1, wordBreak: 'break-all' }}>/{path.replace(/^\/+/, '')}</span>
              {path && <button className="btn btn-ghost" onClick={goUpDav}><ArrowLeft size={14} /> Up</button>}
              <button className="btn btn-ghost" disabled={busy} onClick={() => browse(active, path)}><RefreshCw size={14} /></button>
            </div>
            {busy && <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Loading…</div>}
            {!busy && entries.length === 0 && <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>This folder is empty or has no readable entries.</div>}
            {entries.map(e => (
              <div key={e.url} className="list-row" onClick={() => openEntry(e)} style={{ gap: 10 }}>
                {e.isDir ? <Folder size={18} color="var(--accent)" /> : e.kind === 'audio' ? <Music2 size={18} /> : e.kind === 'video' ? <VideoIcon size={18} /> : <FileIcon size={18} color="var(--fg-muted)" />}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{e.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
                    {e.isDir ? 'Folder' : `${(e.kind === 'audio' || e.kind === 'video') ? 'Tap to play · ' : ''}${e.size ? formatBytes(e.size) : 'Unknown size'}`}
                  </div>
                </div>
                {(e.kind === 'audio' || e.kind === 'video') && <Play size={15} color="var(--accent)" />}
              </div>
            ))}
          </div>
        )}
        {toast && <div style={{ marginTop: 8, fontSize: 12, color: 'var(--accent)' }}>{toast}</div>}
        {!isWebDavSupported() && <div style={{ marginTop: 8, fontSize: 12, color: '#f59e0b' }}>This browser cannot read WebDAV folders.</div>}
      </div>

      {/* Casting */}
      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Cast size={16} style={{ verticalAlign: 'middle' }} /> Chromecast / Cast</h3>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
          Browser Remote Playback API: <b>{isRemotePlaybackSupported() ? 'supported in this browser' : 'not supported in this browser'}</b>.
          {isRemotePlaybackSupported()
            ? ' Open a video and press the Cast button in the video player controls to send it to a cast device on your network.'
            : ' In Chrome on a computer, the Cast button appears in the video player when a cast device is available.'}
        </div>
        {hasNative('cast') && (
          <button className="btn btn-ghost" style={{ marginTop: 8 }} onClick={() => { void nativeCast({ action: 'status' }); flash('Cast request sent to the native bridge.') }}>Cast with native bridge</button>
        )}
        {!hasNative('cast') && <div style={{ marginTop: 6, fontSize: 12, color: '#f59e0b' }}>Full Chromecast session control (device list, queue, volume) needs the native bridge or the Cast SDK.</div>}
      </div>

      {/* Bluetooth */}
      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 8 }}><Bluetooth size={16} style={{ verticalAlign: 'middle' }} /> Bluetooth audio & headset controls</h3>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
          Bluetooth speakers and headsets play PLAYORA audio through the system audio output. Headset play/pause/next/previous buttons work through the browser Media Session API (lock-screen and notification controls). Auto-pause when headphones disconnect is a playback preference.
        </div>
        <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          <button className={'chip' + (settings.pauseOnHeadphoneUnplug ? ' active' : '')} onClick={() => setSettings({ pauseOnHeadphoneUnplug: !settings.pauseOnHeadphoneUnplug })}>
            Pause when audio output disconnects: {settings.pauseOnHeadphoneUnplug ? 'On' : 'Off'}
          </button>
          <button className={'chip' + (settings.monoAudio ? ' active' : '')} onClick={() => setSettings({ monoAudio: !settings.monoAudio })}>
            Mono audio (single earbud): {settings.monoAudio ? 'On' : 'Off'}
          </button>
        </div>
        <div style={{ marginTop: 6, fontSize: 11, color: 'var(--fg-muted)' }}>Browsers do not tell apps when a headphone jack is unplugged; PLAYORA watches the audio output device list instead, which may react a moment later.</div>
      </div>

      {/* DLNA / UPnP / SMB / FTP */}
      <div className="card">
        <h3 style={{ marginBottom: 8 }}><Wifi size={16} style={{ verticalAlign: 'middle' }} /> Local network servers (DLNA, UPnP, SMB, FTP)</h3>
        <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginBottom: 8 }}>
          Browsers cannot open raw network sockets, SMB shares, FTP, or send DLNA/UPnP discovery packets. These features call the native bridge (<code>PlayoraNative.scanNetwork</code>) in the Android and iOS shells. Without a native shell they are not available here and are listed as "Requires native" on the Status page.
        </div>
        {hasNative('scanNetwork') ? (
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <select className="select" style={{ width: 'auto' }} value={scanType} onChange={e => setScanType(e.target.value as any)} aria-label="Network scan type">
              {(['dlna', 'upnp', 'smb', 'ftp', 'chromecast'] as const).map(t => <option key={t} value={t}>{t.toUpperCase()}</option>)}
            </select>
            <button className="btn btn-primary" onClick={scanNative}>Scan network</button>
          </div>
        ) : (
          <div style={{ fontSize: 12, color: '#f59e0b' }}>Native bridge not connected on this device.</div>
        )}
        {nativeMsg && <div style={{ marginTop: 8, fontSize: 12, color: 'var(--fg-muted)' }}>{nativeMsg}</div>}
        {nativeResults.length > 0 && (
          <div style={{ marginTop: 8 }}>
            {nativeResults.map((d, i) => (
              <div key={d.id || i} className="list-row" onClick={async () => {
                const playUrl = d.uri ? await nativeStreamUrl(d.uri) : null
                if (playUrl) { flash('Stream URL received: ' + d.name); window.open(playUrl, '_blank', 'noopener') } else flash('The native bridge did not return a playable URL.')
              }}>
                <Server size={15} /><div style={{ flex: 1, fontSize: 13 }}>{d.name || d.title}</div>
              </div>
            ))}
          </div>
        )}
        <div style={{ marginTop: 10, fontSize: 11, color: 'var(--fg-muted)' }}>You can still add the server address above. WebDAV servers work in the browser when the server allows CORS.</div>
      </div>
    </div>
  )
}
