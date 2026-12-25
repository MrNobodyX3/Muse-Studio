import { readFile } from 'node:fs/promises'
import type { ImageParams, UsageMetrics, VideoParams } from '@shared/types'
import { MetaApiError, MetaHttpClient, type RetryInfo } from './httpClient'
import type { ResolvedInputAsset } from './reasoningApi'

export interface GeneratedImageFile {
  data: Buffer
  mimeType: string
  extension: string
  revisedPrompt?: string
}

export interface ImageRunOptions {
  modelId: string
  prompt: string
  params?: ImageParams
  inputImages?: ResolvedInputAsset[]
  signal?: AbortSignal
  onRetry?: (info: RetryInfo) => void
}

export interface ImageRunResult {
  endpoint: '/v1/images/generations' | '/v1/images/edits'
  images: GeneratedImageFile[]
  usage: UsageMetrics
}

export interface VideoJobResponse {
  id: string
  status?: string
  progress?: number
  error?: { message?: string; code?: string }
  duration?: number
  duration_seconds?: number
  resolution?: string
  aspect_ratio?: string
  [key: string]: unknown
}

export interface VideoRunOptions {
  modelId: string
  prompt: string
  params?: VideoParams
  inputAssets?: ResolvedInputAsset[]
  signal?: AbortSignal
  pollIntervalMs?: number
  maxWaitMs?: number
  onRetry?: (info: RetryInfo) => void
  onJobCreated?: (jobId: string) => void
  onProgress?: (info: { status: string; progress?: number; jobId: string; message?: string }) => void
}

export interface VideoRunResult {
  endpoint: '/v1/videos'
  jobId: string
  videoBuffer: Buffer
  mimeType: string
  durationSeconds: number
  inputVideoSeconds: number
  usage: UsageMetrics
}

interface ImagesApiResponse {
  data?: Array<{
    b64_json?: string
    url?: string
    revised_prompt?: string
    mime_type?: string
  }>
}

const MAX_EDIT_IMAGES = 10

const ASPECT_RATIO_TO_SIZE: Record<string, string> = {
  '1:1': '1024x1024',
  '3:2': '1536x1024',
  '2:3': '1024x1536',
  '16:9': '1344x768',
  '9:16': '768x1344',
  '4:3': '1152x896',
  '3:4': '896x1152'
}

/**
 * Meta's image endpoints accept `size` (WIDTHxHEIGHT or "auto") and reject `aspect_ratio`.
 * Maps aspectRatio to a size unless an explicit non-default size was chosen.
 */
export function resolveImageSize(params: ImageParams): string | undefined {
  const size = params.size?.trim()
  const explicitSize = size && size !== 'auto' && size !== '1024x1024' ? size : undefined
  if (explicitSize) return explicitSize
  const mapped = params.aspectRatio ? ASPECT_RATIO_TO_SIZE[params.aspectRatio] : undefined
  if (mapped) return mapped
  return size || undefined
}

function extensionForMime(mimeType: string): string {
  const lower = mimeType.toLowerCase()
  if (lower.includes('webp')) return 'webp'
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg'
  return 'png'
}

async function resolveReturnedImages(
  client: MetaHttpClient,
  payload: ImagesApiResponse,
  signal?: AbortSignal
): Promise<GeneratedImageFile[]> {
  const items = Array.isArray(payload?.data) ? payload.data : []
  const images: GeneratedImageFile[] = []

  for (const item of items) {
    if (item.b64_json) {
      const mimeType = item.mime_type || 'image/png'
      images.push({
        data: Buffer.from(item.b64_json, 'base64'),
        mimeType,
        extension: extensionForMime(mimeType),
        revisedPrompt: item.revised_prompt
      })
    } else if (item.url) {
      const res = await client.requestUnauthenticated(item.url, {
        method: 'GET',
        signal,
        timeoutMs: 60_000
      })
      const contentType = res.headers.get('content-type') || item.mime_type || 'image/png'
      const buf = Buffer.from(await res.arrayBuffer())
      images.push({
        data: buf,
        mimeType: contentType.split(';')[0].trim(),
        extension: extensionForMime(contentType),
        revisedPrompt: item.revised_prompt
      })
    }
  }

  return images
}

export async function generateImages(
  client: MetaHttpClient,
  options: ImageRunOptions
): Promise<ImageRunResult> {
  const params = options.params ?? {}
  const body: Record<string, unknown> = {
    model: options.modelId,
    prompt: options.prompt,
    response_format: 'b64_json'
  }
  const resolvedSize = resolveImageSize(params)
  if (resolvedSize) body.size = resolvedSize
  if (params.count !== undefined) body.n = params.count
  if (params.quality && params.quality !== 'auto') body.quality = params.quality

  const payload = await client.requestJson<ImagesApiResponse>('/images/generations', {
    method: 'POST',
    json: body,
    signal: options.signal,
    timeoutMs: 180_000,
    onRetry: options.onRetry
  })

  const images = await resolveReturnedImages(client, payload, options.signal)
  if (images.length === 0) {
    throw new MetaApiError('API_ERROR', 'Image generation returned no images.')
  }

  return {
    endpoint: '/v1/images/generations',
    images,
    usage: {
      imagesGenerated: images.length
    }
  }
}

export async function editImages(
  client: MetaHttpClient,
  options: ImageRunOptions
): Promise<ImageRunResult> {
  const params = options.params ?? {}
  const inputImages = (options.inputImages ?? []).slice(0, MAX_EDIT_IMAGES)
  if (inputImages.length === 0) {
    return generateImages(client, options)
  }

  const images: Array<{ image_url: string }> = []
  for (const item of inputImages) {
    const buffer = await readFile(item.absolutePath)
    const mimeType = item.asset.mimeType || 'image/png'
    images.push({ image_url: `data:${mimeType};base64,${buffer.toString('base64')}` })
  }

  const body: Record<string, unknown> = {
    model: options.modelId,
    prompt: options.prompt,
    images,
    response_format: 'b64_json'
  }
  const resolvedSize = resolveImageSize(params)
  if (resolvedSize) body.size = resolvedSize
  if (params.count !== undefined) body.n = params.count
  if (params.quality && params.quality !== 'auto') body.quality = params.quality

  const payload = await client.requestJson<ImagesApiResponse>('/images/edits', {
    method: 'POST',
    json: body,
    signal: options.signal,
    timeoutMs: 180_000,
    onRetry: options.onRetry
  })

  const returnedImages = await resolveReturnedImages(client, payload, options.signal)
  if (returnedImages.length === 0) {
    throw new MetaApiError('API_ERROR', 'Image edit returned no images.')
  }

  return {
    endpoint: '/v1/images/edits',
    images: returnedImages,
    usage: {
      imagesGenerated: returnedImages.length
    }
  }
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new MetaApiError('CANCELLED', 'Video generation cancelled.'))
  }
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new MetaApiError('CANCELLED', 'Video generation cancelled.'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export async function createVideoJob(
  client: MetaHttpClient,
  options: Omit<VideoRunOptions, 'pollIntervalMs' | 'maxWaitMs' | 'onProgress' | 'onJobCreated'>
): Promise<VideoJobResponse> {
  const params = options.params ?? {}
  const inputAssets = options.inputAssets ?? []

  // Meta Model API POST /v1/videos strictly requires application/json (not multipart/form-data).
  const body: Record<string, unknown> = {
    model: options.modelId,
    prompt: options.prompt
  }
  if (params.durationSeconds !== undefined) body.duration = params.durationSeconds
  if (params.aspectRatio) body.ratio = params.aspectRatio

  if (inputAssets.length > 0) {
    const imageRefs: Array<{ image_url: string }> = []
    const videoRefs: Array<{ video_url: string }> = []
    const audioRefs: Array<{ audio_url: string }> = []
    let previousVideo: { video_url: string } | undefined

    const extendTargetId =
      params.mode === 'extend'
        ? params.extendFromAssetId ??
          inputAssets.find((item) => item.asset.modality === 'video')?.asset.id
        : undefined

    for (const item of inputAssets) {
      const buffer = await readFile(item.absolutePath)
      const mimeType = item.asset.mimeType || 'application/octet-stream'
      const dataUrl = `data:${mimeType};base64,${buffer.toString('base64')}`
      if (item.asset.modality === 'video') {
        if (params.mode === 'extend' && !previousVideo && item.asset.id === extendTargetId) {
          previousVideo = { video_url: dataUrl }
        } else {
          videoRefs.push({ video_url: dataUrl })
        }
      } else if (item.asset.modality === 'audio') {
        audioRefs.push({ audio_url: dataUrl })
      } else {
        imageRefs.push({ image_url: dataUrl })
      }
    }

    if (previousVideo) {
      body.previous_video = previousVideo
    }
    if (imageRefs.length > 0) {
      body.reference_images = imageRefs
    }
    if (videoRefs.length > 0) {
      body.reference_videos = videoRefs
    }
    if (audioRefs.length > 0) {
      body.reference_audios = audioRefs
    }
  }

  return client.requestJson<VideoJobResponse>('/videos', {
    method: 'POST',
    json: body,
    signal: options.signal,
    timeoutMs: inputAssets.length > 0 ? 120_000 : 60_000,
    onRetry: options.onRetry
  })
}

export async function getVideoJob(
  client: MetaHttpClient,
  videoId: string,
  signal?: AbortSignal,
  onRetry?: (info: RetryInfo) => void
): Promise<VideoJobResponse> {
  return client.requestJson<VideoJobResponse>(`/videos/${encodeURIComponent(videoId)}`, {
    method: 'GET',
    signal,
    timeoutMs: 30_000,
    onRetry
  })
}

export async function downloadVideoContent(
  client: MetaHttpClient,
  videoId: string,
  signal?: AbortSignal,
  onRetry?: (info: RetryInfo) => void
): Promise<Buffer> {
  return client.downloadBinary(`/videos/${encodeURIComponent(videoId)}/content`, {
    method: 'GET',
    signal,
    timeoutMs: 300_000,
    onRetry
  })
}

export async function generateVideoWithPolling(
  client: MetaHttpClient,
  options: VideoRunOptions
): Promise<VideoRunResult> {
  const pollIntervalMs = options.pollIntervalMs ?? 3_000
  const maxWaitMs = options.maxWaitMs ?? 15 * 60_000
  const inputVideoSeconds = (options.inputAssets ?? [])
    .filter((a) => a.asset.modality === 'video')
    .reduce((sum, a) => sum + (a.asset.metadata?.durationSec ?? 0), 0)

  const created = await createVideoJob(client, options)
  if (!created?.id) {
    throw new MetaApiError('API_ERROR', 'Video job creation returned no job id.')
  }

  const jobId = created.id
  options.onJobCreated?.(jobId)
  options.onProgress?.({
    jobId,
    status: created.status ?? 'queued',
    progress: typeof created.progress === 'number' ? created.progress : 0,
    message: `Video job ${jobId} queued.`
  })

  const deadline = Date.now() + maxWaitMs
  let job: VideoJobResponse = created

  while (true) {
    const status = (job.status ?? '').toLowerCase()
    if (status === 'completed' || status === 'succeeded' || status === 'done') {
      break
    }
    if (status === 'failed' || status === 'error' || status === 'cancelled') {
      const msg = job.error?.message ?? `Video job ${jobId} ended with status "${job.status}".`
      throw new MetaApiError('API_ERROR', client.redact(msg))
    }

    if (Date.now() >= deadline) {
      throw new MetaApiError('NETWORK_ERROR', `Video job ${jobId} timed out while polling.`)
    }

    await sleepAbortable(pollIntervalMs, options.signal)
    job = await getVideoJob(client, jobId, options.signal, options.onRetry)

    options.onProgress?.({
      jobId,
      status: job.status ?? 'polling',
      progress: typeof job.progress === 'number' ? job.progress : undefined,
      message: `Video job ${jobId}: ${job.status ?? 'in progress'}`
    })
  }

  options.onProgress?.({
    jobId,
    status: 'downloading',
    progress: 98,
    message: `Downloading video ${jobId}...`
  })

  const videoBuffer = await downloadVideoContent(client, jobId, options.signal, options.onRetry)
  const durationSeconds =
    typeof job.duration_seconds === 'number'
      ? job.duration_seconds
      : typeof job.duration === 'number'
        ? job.duration
        : (options.params?.durationSeconds ?? 5)

  return {
    endpoint: '/v1/videos',
    jobId,
    videoBuffer,
    mimeType: 'video/mp4',
    durationSeconds,
    inputVideoSeconds,
    usage: {
      videoSeconds: durationSeconds,
      ...(inputVideoSeconds > 0 ? { inputVideoSeconds } : {})
    }
  }
}
