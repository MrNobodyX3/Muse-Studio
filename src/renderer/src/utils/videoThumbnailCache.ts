const MAX_CACHE_ENTRIES = 200
const MAX_CONCURRENT_CAPTURES = 2
const MAX_THUMB_DIMENSION = 160
const CAPTURE_TIMEOUT_MS = 8_000

const thumbnailCache = new Map<string, string | null>()
const inFlight = new Map<string, Promise<string | null>>()
const queue: Array<() => void> = []
let activeCaptures = 0

function setCacheEntry(key: string, value: string | null): void {
  if (thumbnailCache.has(key)) {
    thumbnailCache.delete(key)
  } else if (thumbnailCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = thumbnailCache.keys().next().value
    if (oldestKey !== undefined) {
      thumbnailCache.delete(oldestKey)
    }
  }
  thumbnailCache.set(key, value)
}

function drainQueue(): void {
  while (activeCaptures < MAX_CONCURRENT_CAPTURES && queue.length > 0) {
    const next = queue.shift()
    if (next) next()
  }
}

type CaptureResult =
  | { status: 'ok'; dataUrl: string }
  | { status: 'timeout' }
  | { status: 'error' }

function runWithConcurrency(task: () => Promise<CaptureResult>): Promise<CaptureResult> {
  return new Promise((resolve) => {
    const execute = () => {
      activeCaptures += 1
      task()
        .then(resolve, () => resolve({ status: 'error' }))
        .finally(() => {
          activeCaptures -= 1
          drainQueue()
        })
    }

    if (activeCaptures < MAX_CONCURRENT_CAPTURES) {
      execute()
    } else {
      queue.push(execute)
    }
  })
}

async function captureFrameDataUrl(url: string): Promise<CaptureResult> {
  const video = document.createElement('video')
  video.crossOrigin = 'anonymous'
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'

  let timeoutId: ReturnType<typeof setTimeout> | null = null

  const cleanup = () => {
    if (timeoutId !== null) {
      clearTimeout(timeoutId)
      timeoutId = null
    }
    video.pause()
    video.removeAttribute('src')
    video.load()
  }

  try {
    return await new Promise<CaptureResult>((resolve) => {
      let settled = false
      const finish = (result: CaptureResult) => {
        if (settled) return
        settled = true
        video.removeEventListener('loadeddata', onLoadedData)
        video.removeEventListener('seeked', onSeeked)
        video.removeEventListener('error', onError)
        resolve(result)
      }

      const drawFrame = () => {
        const vw = video.videoWidth
        const vh = video.videoHeight
        if (!vw || !vh) {
          finish({ status: 'error' })
          return
        }
        const scale = Math.min(1, MAX_THUMB_DIMENSION / Math.max(vw, vh))
        const width = Math.max(1, Math.round(vw * scale))
        const height = Math.max(1, Math.round(vh * scale))
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          finish({ status: 'error' })
          return
        }
        try {
          ctx.drawImage(video, 0, 0, width, height)
          const exported = canvas.toDataURL('image/jpeg', 0.78)
          finish(exported ? { status: 'ok', dataUrl: exported } : { status: 'error' })
        } catch {
          finish({ status: 'error' })
        }
      }

      const onSeeked = () => {
        drawFrame()
      }

      const onLoadedData = () => {
        const duration = video.duration
        if (Number.isFinite(duration) && duration > 0.15) {
          const targetTime = Math.min(0.1, duration * 0.1)
          if (targetTime > 0.01 && Math.abs(video.currentTime - targetTime) > 0.01) {
            try {
              video.currentTime = targetTime
              return
            } catch {
              // Fall back to drawing the already-loaded initial frame
            }
          }
        }
        drawFrame()
      }

      const onError = () => {
        finish({ status: 'error' })
      }

      timeoutId = setTimeout(() => finish({ status: 'timeout' }), CAPTURE_TIMEOUT_MS)
      video.addEventListener('loadeddata', onLoadedData, { once: true })
      video.addEventListener('seeked', onSeeked, { once: true })
      video.addEventListener('error', onError, { once: true })
      video.src = url
      video.load()
    })
  } catch {
    return { status: 'error' }
  } finally {
    cleanup()
  }
}

/**
 * Returns the cached JPEG data URL for a video thumbnail, `null` if extraction
 * previously failed, or `undefined` if not yet attempted.
 */
export function getCachedVideoThumbnail(cacheKey: string): string | null | undefined {
  return thumbnailCache.get(cacheKey)
}

/**
 * Extracts and caches a JPEG frame thumbnail from a video URL with concurrency limiting
 * and in-flight deduplication.
 */
export function requestVideoThumbnail(url: string, cacheKey: string): Promise<string | null> {
  if (thumbnailCache.has(cacheKey)) {
    return Promise.resolve(thumbnailCache.get(cacheKey) ?? null)
  }
  const existing = inFlight.get(cacheKey)
  if (existing) return existing

  const promise = runWithConcurrency(() => captureFrameDataUrl(url))
    .then((result) => {
      if (result.status === 'ok') {
        setCacheEntry(cacheKey, result.dataUrl)
        return result.dataUrl
      }
      return null
    })
    .finally(() => {
      inFlight.delete(cacheKey)
    })

  inFlight.set(cacheKey, promise)
  return promise
}
