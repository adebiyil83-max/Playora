import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { ensureTrackArtwork } from '../utils/artwork'

/** Beautiful PLAYORA default album artwork used when a song has no picture. */
export function DefaultArt({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <div className={'playora-default-art' + (className ? ' ' + className : '')} style={style} role="img" aria-label="PLAYORA default artwork">
      <svg viewBox="0 0 200 200" preserveAspectRatio="xMidYMid slice" width="100%" height="100%" aria-hidden="true">
        <defs>
          <linearGradient id="pa-bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#1a0b2e" />
            <stop offset="0.55" stopColor="#3b0f5c" />
            <stop offset="1" stopColor="#0b0b14" />
          </linearGradient>
          <radialGradient id="pa-glow" cx="0.74" cy="0.22" r="0.75">
            <stop offset="0" stopColor="#e879f9" stopOpacity="0.9" />
            <stop offset="0.5" stopColor="#7c3aed" stopOpacity="0.35" />
            <stop offset="1" stopColor="#7c3aed" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="pa-ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#f0abfc" />
            <stop offset="0.5" stopColor="#a855f7" />
            <stop offset="1" stopColor="#7c3aed" />
          </linearGradient>
        </defs>
        <rect width="200" height="200" fill="url(#pa-bg)" />
        <rect width="200" height="200" fill="url(#pa-glow)" />
        <g opacity="0.18" stroke="#fff" strokeWidth="1">
          <path d="M0 52 H200 M0 100 H200 M0 148 H200" />
        </g>
        <circle cx="100" cy="100" r="60" fill="#0b0b14" opacity="0.7" />
        <circle cx="100" cy="100" r="58" fill="none" stroke="url(#pa-ring)" strokeWidth="5" />
        <circle cx="100" cy="100" r="40" fill="none" stroke="url(#pa-ring)" strokeWidth="1.5" opacity="0.65" />
        <circle cx="100" cy="100" r="34" fill="none" stroke="url(#pa-ring)" strokeWidth="1" opacity="0.4" />
        <circle cx="100" cy="100" r="15" fill="url(#pa-ring)" />
        <circle cx="100" cy="100" r="5" fill="#0b0b14" />
        <path d="M168 44 v34 a10 10 0 1 1 -5 -8.7 V54 l-18 4 v27 a10 10 0 1 1 -5 -8.7 V50 Z" fill="#f5d0fe" opacity="0.92" />
        <text x="100" y="184" textAnchor="middle" fontSize="13" fontWeight="800" letterSpacing="4.5" fill="#ffffff" opacity="0.78" fontFamily="system-ui, -apple-system, sans-serif">PLAYORA</text>
      </svg>
    </div>
  )
}

export default function TrackArt({
  cover, track, lookup = false, className, style, imgStyle, alt = '', rounded,
}: {
  cover?: string | null
  track?: { id: string; name: string; artist: string; cover: string | null }
  /** Ask the artwork provider when the song has no picture (use for the current song). */
  lookup?: boolean
  className?: string
  style?: CSSProperties
  imgStyle?: CSSProperties
  alt?: string
  rounded?: number | string
}) {
  const trackCover = track?.cover ?? null
  const [src, setSrc] = useState<string | null>(cover || trackCover)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const initial = cover || trackCover || null
    setSrc(initial)
    setFailed(false)
    if (initial || !lookup || !track) return
    let alive = true
    ensureTrackArtwork({ id: track.id, name: track.name, artist: track.artist, cover: null })
      .then(url => { if (alive && url) setSrc(url) })
      .catch(() => { /* keep default art */ })
    return () => { alive = false }
  }, [cover, trackCover, lookup, track?.id])

  const radius = rounded !== undefined ? rounded : undefined
  const baseStyle: CSSProperties = {
    width: '100%', height: '100%', display: 'block', overflow: 'hidden',
    borderRadius: radius as any, background: '#12061f', ...style,
  }
  if (src && !failed) {
    return (
      <div className={className} style={baseStyle}>
        <img
          src={src}
          alt={alt}
          loading="lazy"
          onError={() => setFailed(true)}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', ...imgStyle }}
        />
      </div>
    )
  }
  return <DefaultArt className={className} style={baseStyle} />
}
