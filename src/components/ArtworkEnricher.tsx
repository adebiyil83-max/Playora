import { useEffect } from 'react'
import { useStore } from '../store'
import { enrichMissingArtwork, isUsableCover } from '../utils/artwork'

// Background job: find artwork for songs that have no usable cover.
// Runs on library changes without blocking the interface or showing messages.
export default function ArtworkEnricher() {
  const missingCount = useStore(s => s.tracks.reduce((n, t) => n + (isUsableCover(t.cover) ? 0 : 1), 0))

  useEffect(() => {
    if (missingCount === 0) return
    const timer = window.setTimeout(() => { void enrichMissingArtwork() }, 1500)
    return () => window.clearTimeout(timer)
  }, [missingCount])

  return null
}
