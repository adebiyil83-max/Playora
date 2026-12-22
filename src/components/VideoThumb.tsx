import { useEffect, useRef } from 'react'
import { useStore } from '../store'
import type { VideoItem } from '../types'
import { ensureVideoThumbnail } from '../utils/nativeMedia'
import { Video as VideoIcon } from 'lucide-react'

/**
 * Video thumbnail with instant cache use and lazy background building.
 * - A saved/cached thumbnail shows at once (no placeholder flash).
 * - A missing thumbnail shows the branded placeholder; it is built in the background only when
 *   the card comes near the screen (visible cards first), then replaced as soon as it is ready.
 */
export default function VideoThumb({ video, size = 26, showFormat = false, alt }: {
  video: VideoItem
  size?: number
  showFormat?: boolean
  alt?: string
}) {
  const thumb = useStore(s => s.videos.find(v => v.id === video.id)?.thumbnail || null)
  const ref = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (thumb) return
    const el = ref.current
    if (!el) return
    let done = false
    const trigger = () => {
      if (done) return
      done = true
      void ensureVideoThumbnail(video.id)
    }
    let io: IntersectionObserver | null = null
    try {
      if (typeof IntersectionObserver !== 'undefined') {
        io = new IntersectionObserver((entries) => {
          for (const e of entries) {
            if (e.isIntersecting) { trigger(); io?.disconnect(); break }
          }
        }, { rootMargin: '250px' })
        io.observe(el)
      } else trigger()
    } catch { trigger() }
    return () => { try { io?.disconnect() } catch { /* ignore */ } }
  }, [video.id, thumb])

  if (thumb) {
    return (
      <span ref={ref} className="vthumb">
        <img src={thumb} alt={alt || video.name} loading="lazy" decoding="async" draggable={false} />
      </span>
    )
  }
  return (
    <span ref={ref} className="thumb-fallback">
      <VideoIcon size={size} color="var(--accent)" />
      {showFormat && <span>{(video.format || 'VIDEO').toUpperCase()}</span>}
    </span>
  )
}
