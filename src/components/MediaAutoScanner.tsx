import { useEffect, useRef } from 'react'
import { useStore } from '../store'
import { getNativeScanState, importNativeMedia, nativeMediaSupported } from '../utils/nativeMedia'

// Native media library sync (no repeated full scans):
// 1. Scan once after install (or when the saved library has never been scanned).
// 2. Reuse the saved library on every Music / Videos / player page change.
// 3. Rescan only when Android reports a media library change. The native ContentObserver
//    calls window.__playoraMediaChanged(), and one scan (never two at once) runs.
export default function MediaAutoScanner() {
  const running = useRef(false)
  const pending = useRef(false)
  const lastRun = useRef(0)

  const scan = async (force: boolean) => {
    if (!nativeMediaSupported()) return
    if (running.current) { pending.current = true; return }
    if (getNativeScanState().permissionDenied && !force) return
    if (force && Date.now() - lastRun.current < 2500) return
    running.current = true
    lastRun.current = Date.now()
    try {
      await importNativeMedia('all')
    } catch {
      /* the scan state keeps the reason */
    } finally {
      running.current = false
      if (pending.current) {
        pending.current = false
        window.setTimeout(() => { void scan(true) }, 2600)
      }
    }
  }

  useEffect(() => {
    const w = window as any
    const onChange = () => { void scan(true) }
    w.__playoraMediaChanged = onChange
    // Quiet background refresh when the app returns to the foreground (throttled, never shown).
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastRun.current < 30000) return
      if (!useStore.getState().settings.autoScan) return
      void scan(true)
    }
    document.addEventListener('visibilitychange', onVisible)

    // First open after install: one automatic scan so the library is filled and saved.
    // Later opens use the saved library and do not scan again unless media changed.
    const startTimer = window.setTimeout(() => {
      const st = useStore.getState()
      const hasSaved = !!st.settings.lastScanAt
      const empty = st.videos.length === 0 && st.tracks.length === 0
      if (!hasSaved || (empty && !getNativeScanState().permissionDenied)) void scan(false)
    }, 1200)

    return () => {
      window.clearTimeout(startTimer)
      document.removeEventListener('visibilitychange', onVisible)
      if (w.__playoraMediaChanged === onChange) delete w.__playoraMediaChanged
    }
  }, [])

  return null
}
