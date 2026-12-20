import { useEffect, useState } from 'react'
import { isUsableCover, DEFAULT_COVER } from '../utils/artwork'

/** Album artwork that always fills its box. Shows the PLAYORA default cover when artwork is missing or fails to load. */
export default function Cover({ src, alt = '', className, style, radius }: {
  src?: string | null
  alt?: string
  className?: string
  style?: React.CSSProperties
  radius?: number | string
}) {
  const [failed, setFailed] = useState(false)
  useEffect(() => { setFailed(false) }, [src])
  const usable = !failed && isUsableCover(src)
  if (!usable) {
    return (
      <img
        src={DEFAULT_COVER}
        alt={alt}
        className={className}
        draggable={false}
        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', borderRadius: radius, ...style }}
      />
    )
  }
  return (
    <img
      src={src as string}
      alt={alt}
      className={className}
      loading="lazy"
      draggable={false}
      onError={() => setFailed(true)}
      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', borderRadius: radius, ...style }}
    />
  )
}
