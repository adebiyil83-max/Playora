import { useEffect } from 'react'
import { useStore } from '../store'
import { loadStoredRoots, pruneStaleDeviceItems, rescanAll } from '../utils/device'

// Keeps the library in sync with connected device folders:
// scans on start, when the app comes back to the foreground, and on a short timer.
export default function DeviceScanner() {
  useEffect(() => {
    let stopped = false
    const boot = async () => {
      await loadStoredRoots()
      pruneStaleDeviceItems()
      if (stopped) return
      if (useStore.getState().deviceRoots.some((r) => !r.needsPermission)) await rescanAll(false)
    }
    void boot()

    const onForeground = () => {
      if (document.visibilityState !== 'visible') return
      if (!useStore.getState().deviceRoots.length) return
      void rescanAll(false)
    }
    document.addEventListener('visibilitychange', onForeground)
    window.addEventListener('focus', onForeground)
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      const s = useStore.getState()
      if (!s.settings.autoScan || !s.deviceRoots.length) return
      void rescanAll(false)
    }, 25000)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', onForeground)
      window.removeEventListener('focus', onForeground)
      window.clearInterval(timer)
    }
  }, [])
  return null
}
