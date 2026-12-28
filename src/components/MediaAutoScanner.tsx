import { useEffect, useRef } from 'react'
import { useStore } from '../store'
import { getNativeScanState, importNativeMedia, nativeMediaSupported, refreshNativeStreamUrls } from '../utils/nativeMedia'
import { importNativePhotos } from '../utils/photos'
import { getNative } from '../utils/native'

// Silent background media library sync (Android MediaStore / iOS):
// 1. Scan once after install (or when the saved library has never been scanned) to fill the library.
// 2. Every app start rebases saved loopback media URLs onto the current media server and runs
//    one quiet library sync when permission is already allowed (new, changed and deleted files).
// 3. Keep the saved library on every page change. Never rescan just because Music or Videos opened.
// 4. Android MediaStore change notifications (ContentObserver -> window.__playoraMediaChanged)
//    start one silent scan: new, deleted and moved files update the library.
// 5. While the app is open, a quiet refresh runs at most every 15 minutes and when the app returns
//    to the foreground. Short loopback URL refresh runs on every foreground return and each minute.
// 6. Only one scan runs at a time. Nothing is shown on the Music or Videos pages. Details are
//    available in Settings -> Advanced diagnostics.
const REFRESH_MS = 15 * 60 * 1000

function permissionAllowedNow(): boolean {
  const n = getNative() as any
  if (!n) return false
  try {
    if (typeof n.hasMediaPermission === 'function') return !!n.hasMediaPermission('all')
  } catch { /* ignore */ }
  return false
}

export default function MediaAutoScanner() {
  const running = useRef(false)
  const pending = useRef(false)
  const lastRun = useRef(0)

  const scan = async (opts: { allowPrompt?: boolean } = {}) => {
    if (!nativeMediaSupported()) return
    if (running.current) { pending.current = true; return }
    const st = useStore.getState()
    const allowed = permissionAllowedNow()
    const neverScanned = !st.settings.lastScanAt
    if (!allowed && !(opts.allowPrompt && neverScanned)) return
    if (Date.now() - lastRun.current < 3000) return
    running.current = true
    lastRun.current = Date.now()
    try {
      await importNativeMedia('all')
      // Photos are loaded quietly when the photo permission is already allowed.
      try {
        const n = getNative() as any
        if (n && typeof n.hasMediaPermission === 'function' && (await n.hasMediaPermission('photo'))) {
          await importNativePhotos({ silent: true })
        }
      } catch { /* photos stay as they are */ }
    } catch {
      /* the scan state keeps the reason; Settings diagnostics shows it */
    } finally {
      running.current = false
      if (pending.current) {
        pending.current = false
        window.setTimeout(() => { void scan({}) }, 3000)
      }
    }
  }

  // Rebase saved loopback URLs onto the current local media server. Cheap and safe:
  // it makes no MediaStore query and does not modify the library unless an URL changed.
  const refreshUrls = () => {
    refreshNativeStreamUrls().catch(() => { /* ignore */ })
  }

  useEffect(() => {
    const w = window as any

    // Fix saved loopback URLs at once (before any resume/play action), then again after start-up.
    refreshUrls()

    // Android ContentObserver: new, deleted or moved music / video.
    const onChange = () => { void scan({}) }
    w.__playoraMediaChanged = onChange

    // App start: fix stream URLs for the current process, then sync the library quietly once
    // (or ask for permission once, right after install).
    const startTimer = window.setTimeout(() => {
      refreshUrls()
      const st = useStore.getState()
      const empty = st.videos.length === 0 && st.tracks.length === 0
      if (!st.settings.lastScanAt || (empty && !getNativeScanState().permissionDenied)) {
        void scan({ allowPrompt: true })
      } else if (st.settings.autoScan && permissionAllowedNow()) {
        void scan({})
      }
    }, 1200)

    // Returning to the foreground: always fix URLs (the Activity may have been recreated),
    // and run a library sync when the last scan is old.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      refreshUrls()
      const st = useStore.getState()
      if (!st.settings.autoScan) return
      const since = st.settings.lastScanAt ? Date.now() - st.settings.lastScanAt : Infinity
      if (since > REFRESH_MS) void scan({})
    }
    document.addEventListener('visibilitychange', onVisible)

    // Quiet periodic refresh while the app stays open.
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      refreshUrls()
      const st = useStore.getState()
      if (!st.settings.autoScan) return
      if (!permissionAllowedNow()) return
      if (Date.now() - lastRun.current < REFRESH_MS) return
      void scan({})
    }, 60 * 1000)

    return () => {
      window.clearTimeout(startTimer)
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      if (w.__playoraMediaChanged === onChange) delete w.__playoraMediaChanged
    }
  }, [])

  return null
}
