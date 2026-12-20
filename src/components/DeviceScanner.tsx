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
      // The native device media library is handled by MediaAutoScanner (saved library + change events).
      if (useStore.getState().deviceRoots.some((r) => r.kind !== 'native' && r.id !== 'native-media' && !r.needsPermission)) await rescanAll(false)
    }
    void boot()

    const hasFolderRoots = () => useStore.getState().deviceRoots.some((r) => r.kind !== 'native' && r.id !== 'native-media')
    const onForeground = () => {
      if (document.visibilityState !== 'visible') return
      if (!hasFolderRoots()) return
      void rescanAll(false)
    }
    document.addEventListener('visibilitychange', onForeground)
    window.addEventListener('focus', onForeground)
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      const s = useStore.getState()
      if (!s.settings.autoScan || !hasFolderRoots()) return
      // Quiet background refresh for browser folders (Android MediaStore uses MediaAutoScanner).
      void rescanAll(false)
    }, 120000)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', onForeground)
      window.removeEventListener('focus', onForeground)
      window.clearInterval(timer)
    }
  }, [])
  return null
}
