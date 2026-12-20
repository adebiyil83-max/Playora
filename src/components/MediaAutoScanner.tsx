import { useEffect, useRef } from 'react'
import { getNativeScanState, importNativeMedia, nativeMediaSupported } from '../utils/nativeMedia'

export default function MediaAutoScanner() {
  const running = useRef(false)
  const lastRun = useRef(0)

  const scan = async () => {
    if (!nativeMediaSupported()) return
    if (running.current) return
    // throttle: at most once every 30s
    if (Date.now() - lastRun.current < 30000) return
    // If the user refused permission, wait for a manual Rescan (no repeated dialogs).
    if (getNativeScanState().permissionDenied) return
    running.current = true
    lastRun.current = Date.now()
    try { await importNativeMedia('all') } catch { /* status is kept in the scan state */ } finally { running.current = false }
  }

  useEffect(() => {
    // initial scan on mount: detects music and videos that already exist on the phone
    void scan()
    const onVis = () => { if (document.visibilityState === 'visible') void scan() }
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('focus', onVis)
    // periodic refresh every 60s while visible
    const iv = window.setInterval(() => { if (document.visibilityState === 'visible') void scan() }, 60000)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('focus', onVis)
      window.clearInterval(iv)
    }
  }, [])

  return null
}
