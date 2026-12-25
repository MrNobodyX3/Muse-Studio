import { readFile } from 'node:fs/promises'
import type {
  SegmentationOutputPayload,
  SegmentParams,
  SegmentResultItem,
  UsageMetrics
} from '@shared/types'
import { MetaApiError, MetaHttpClient, type RetryInfo } from './httpClient'
import { uploadFileIfLarge, type ResolvedInputAsset } from './reasoningApi'

const SEGMENT_FILE_UPLOAD_THRESHOLD_BYTES = 10 * 1024 * 1024 // 10 MB

export interface SegmentRunOptions {
  modelId?: string
  prompt?: string
  params?: SegmentParams
  sourceAsset: ResolvedInputAsset
  signal?: AbortSignal
  onRetry?: (info: RetryInfo) => void
}

export interface SegmentRunResult {
  endpoint: '/v1/responses'
  payload: SegmentationOutputPayload
  usage: UsageMetrics
}

function normalizeSegmentItem(raw: unknown, fallbackLabel: string): SegmentResultItem | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  const label =
    typeof obj.label === 'string'
      ? obj.label
      : typeof obj.name === 'string'
        ? obj.name
        : fallbackLabel

  let bbox: [number, number, number, number] | undefined
  if (Array.isArray(obj.bbox) && obj.bbox.length === 4 && obj.bbox.every((n) => typeof n === 'number')) {
    bbox = [obj.bbox[0], obj.bbox[1], obj.bbox[2], obj.bbox[3]]
  } else if (Array.isArray(obj.box) && obj.box.length === 4 && obj.box.every((n) => typeof n === 'number')) {
    bbox = [obj.box[0], obj.box[1], obj.box[2], obj.box[3]]
  }

  let maskPolygon: Array<[number, number]> | undefined
  if (Array.isArray(obj.maskPolygon)) {
    maskPolygon = obj.maskPolygon
      .filter((pt): pt is [number, number] => Array.isArray(pt) && pt.length >= 2 && typeof pt[0] === 'number' && typeof pt[1] === 'number')
      .map((pt) => [pt[0], pt[1]])
  } else if (Array.isArray(obj.polygon)) {
    maskPolygon = obj.polygon
      .filter((pt): pt is [number, number] => Array.isArray(pt) && pt.length >= 2 && typeof pt[0] === 'number' && typeof pt[1] === 'number')
      .map((pt) => [pt[0], pt[1]])
  }

  return {
    label,
    ...(typeof obj.score === 'number' ? { score: obj.score } : {}),
    ...(bbox ? { bbox } : {}),
    ...(maskPolygon && maskPolygon.length > 0 ? { maskPolygon } : {}),
    ...(typeof obj.maskBase64 === 'string'
      ? { maskBase64: obj.maskBase64 }
      : typeof obj.mask === 'string'
        ? { maskBase64: obj.mask }
        : {}),
    ...(typeof obj.frameIndex === 'number'
      ? { frameIndex: obj.frameIndex }
      : typeof obj.frame_index === 'number'
        ? { frameIndex: obj.frame_index }
        : {})
  }
}

function extractSegmentsFromResponse(
  raw: Record<string, unknown>,
  fallbackLabel: string
): SegmentResultItem[] {
  const segments: SegmentResultItem[] = []

  const directArrays = [raw.segments, raw.detections, raw.masks]
  for (const arr of directArrays) {
    if (Array.isArray(arr)) {
      for (const item of arr) {
        const normalized = normalizeSegmentItem(item, fallbackLabel)
        if (normalized) segments.push(normalized)
      }
    }
  }

  if (segments.length > 0) return segments

  // Try parsing JSON embedded in Responses API output_text / output[].content[].text
  const candidateTexts: string[] = []
  if (typeof raw.output_text === 'string' && raw.output_text.trim()) {
    candidateTexts.push(raw.output_text)
  }
  if (Array.isArray(raw.output)) {
    for (const outItem of raw.output) {
      if (!outItem || typeof outItem !== 'object') continue
      const o = outItem as Record<string, unknown>
      if (o.type === 'mask' || o.type === 'segmentation' || o.bbox || o.box) {
        const normalized = normalizeSegmentItem(o, fallbackLabel)
        if (normalized) segments.push(normalized)
      }
      if (Array.isArray(o.content)) {
        for (const c of o.content) {
          if (c && typeof c === 'object') {
            const text = (c as Record<string, unknown>).text
            if (typeof text === 'string' && text.trim()) {
              candidateTexts.push(text)
            }
          }
        }
      }
    }
  }

  for (const text of candidateTexts) {
    const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
    try {
      const parsed = JSON.parse(cleaned) as unknown
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const normalized = normalizeSegmentItem(item, fallbackLabel)
          if (normalized) segments.push(normalized)
        }
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>
        const nested = (obj.segments ?? obj.detections ?? obj.masks) as unknown[] | undefined
        if (Array.isArray(nested)) {
          for (const item of nested) {
            const normalized = normalizeSegmentItem(item, fallbackLabel)
            if (normalized) segments.push(normalized)
          }
        } else {
          const normalized = normalizeSegmentItem(obj, fallbackLabel)
          if (normalized) segments.push(normalized)
        }
      }
    } catch {
      // Non-JSON text output; leave raw attached in payload.
    }
  }

  return segments
}

export async function runSegmentation(
  client: MetaHttpClient,
  options: SegmentRunOptions
): Promise<SegmentRunResult> {
  const modelId = options.modelId || 'sam-3.1'
  const params = options.params ?? {}
  const { asset, absolutePath } = options.sourceAsset

  if (asset.modality !== 'image' && asset.modality !== 'video') {
    throw new MetaApiError(
      'VALIDATION_ERROR',
      `SAM segmentation requires an image or video input asset (received "${asset.modality}").`
    )
  }

  const buffer = await readFile(absolutePath)
  const mimeType = asset.mimeType || (asset.modality === 'video' ? 'video/mp4' : 'image/png')

  const textPrompts = [
    ...(params.textPrompts ?? []),
    ...(options.prompt?.trim() ? [options.prompt.trim()] : [])
  ].filter(Boolean)

  const hasGeometricPrompts =
    Boolean(params.points && params.points.length > 0) ||
    Boolean(params.boxes && params.boxes.length > 0)

  const inputText = hasGeometricPrompts
    ? JSON.stringify({
        text_prompts: textPrompts,
        ...(params.points && params.points.length > 0 ? { points: params.points } : {}),
        ...(params.boxes && params.boxes.length > 0 ? { boxes: params.boxes } : {}),
        ...(params.frameCount !== undefined ? { frame_count: params.frameCount } : {})
      })
    : textPrompts.join(', ')

  let mediaPart: Record<string, unknown>
  if (buffer.byteLength > SEGMENT_FILE_UPLOAD_THRESHOLD_BYTES) {
    const fileId = await uploadFileIfLarge(client, asset, buffer, options.signal)
    mediaPart = { type: 'input_file', file_id: fileId }
  } else {
    const dataUri = `data:${mimeType};base64,${buffer.toString('base64')}`
    mediaPart =
      asset.modality === 'image'
        ? { type: 'input_image', image_url: dataUri }
        : { type: 'input_file', filename: asset.filename, file_data: dataUri }
  }

  const contentParts: Array<Record<string, unknown>> = [
    ...(inputText
      ? [{ type: 'input_text', text: inputText }]
      : []),
    mediaPart
  ]

  const response = await client.requestJson<Record<string, unknown>>('/responses', {
    method: 'POST',
    json: {
      model: modelId,
      input: [{ role: 'user', content: contentParts }]
    },
    signal: options.signal,
    timeoutMs: 180_000,
    onRetry: options.onRetry
  })

  const segments = extractSegmentsFromResponse(response, textPrompts[0] ?? 'object')
  const payload: SegmentationOutputPayload = {
    modelId,
    sourceAssetId: asset.id,
    prompts: textPrompts,
    segments,
    raw: response
  }

  const usage: UsageMetrics =
    asset.modality === 'video'
      ? { samVideoFrames: Math.max(50, params.frameCount ?? asset.metadata?.frameCount ?? 50) }
      : { samImages: 1 }

  return {
    endpoint: '/v1/responses',
    payload,
    usage
  }
}
