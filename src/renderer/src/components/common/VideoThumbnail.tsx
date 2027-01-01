import { useEffect, useRef, useState } from 'react'
import { FileVideo, Play } from 'lucide-react'
import {
  getCachedVideoThumbnail,
  requestVideoThumbnail
} from '../../utils/videoThumbnailCache'

export interface VideoThumbnailProps {
  src: string
  cacheKey?: string
  alt?: string
  className?: string
  iconClassName?: string
  showBadge?: boolean
}

export function VideoThumbnail({
  src,
  cacheKey,
  alt = '',
  className = 'w-full h-full object-cover',
  iconClassName = 'w-4 h-4',
  showBadge = false
}: VideoThumbnailProps) {
  const key = cacheKey || src
  const containerRef = useRef<HTMLSpanElement | null>(null)
  const [thumbUrl, setThumbUrl] = useState<string | null | undefined>(() =>
    getCachedVideoThumbnail(key)
  )
  const [isVisible, setIsVisible] = useState<boolean>(
    () =>
      getCachedVideoThumbnail(key) !== undefined ||
      typeof IntersectionObserver === 'undefined'
  )
  const [videoError, setVideoError] = useState(false)

  useEffect(() => {
    setVideoError(false)
    const cached = getCachedVideoThumbnail(key)
    setThumbUrl(cached)
    if (cached !== undefined) {
      setIsVisible(true)
      return
    }
    if (typeof IntersectionObserver === 'undefined') {
      setIsVisible(true)
      return
    }
    const el = containerRef.current
    if (!el) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: '120px' }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [src, key])

  useEffect(() => {
    if (!isVisible) return
    const cached = getCachedVideoThumbnail(key)
    if (cached !== undefined) {
      setThumbUrl(cached)
      return
    }

    let cancelled = false
    void requestVideoThumbnail(src, key).then((result) => {
      if (!cancelled) {
        setThumbUrl(result)
      }
    })
    return () => {
      cancelled = true
    }
  }, [isVisible, src, key])

  const wrapWithBadge = (media: React.ReactNode) => {
    if (!showBadge) return media
    return (
      <span className="relative block w-full h-full">
        {media}
        <span
          className="pointer-events-none absolute bottom-0.5 right-0.5 flex items-center justify-center rounded-sm"
          style={{
            width: '12px',
            height: '12px',
            backgroundColor: 'rgba(11, 14, 20, 0.72)',
            color: '#ffffff'
          }}
        >
          <Play className="w-2 h-2 fill-current" />
        </span>
      </span>
    )
  }

  let content: React.ReactNode
  if (typeof thumbUrl === 'string' && thumbUrl.length > 0) {
    content = wrapWithBadge(
      <img src={thumbUrl} alt={alt} draggable={false} className={className} />
    )
  } else if (thumbUrl === null && !videoError) {
    content = wrapWithBadge(
      <video
        src={`${src}#t=0.1`}
        muted
        playsInline
        preload="metadata"
        onError={() => setVideoError(true)}
        className={className}
      />
    )
  } else {
    content = (
      <FileVideo
        className={iconClassName}
        style={{ color: 'var(--status-streaming)' }}
      />
    )
  }

  return (
    <span
      ref={containerRef}
      className={
        showBadge
          ? 'relative inline-flex items-center justify-center w-full h-full'
          : 'inline-flex items-center justify-center shrink-0'
      }
    >
      {content}
    </span>
  )
}
