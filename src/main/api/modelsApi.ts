import { BUILTIN_MODEL_CATALOG, getBuiltinModel } from '@shared/modelCatalog'
import type {
  ApiStatusInfo,
  ConnectionTestResult,
  ModelCapability,
  ModelInfo,
  StudioMode
} from '@shared/types'
import { MetaHttpClient, mapErrorToMetaApiError } from './httpClient'

interface LiveModelEntry {
  id: string
  object?: string
  created?: number
  owned_by?: string
  description?: string
  context_length?: number
  context_window?: number
}

interface LiveModelsResponse {
  object?: string
  data?: LiveModelEntry[]
}

function normalizeModelId(rawId: string): string {
  return rawId.startsWith('meta/') ? rawId.slice(5) : rawId
}

function defaultEndpointsForCapability(capability: ModelCapability): string[] {
  switch (capability) {
    case 'image':
      return ['/v1/images/generations', '/v1/images/edits']
    case 'video':
      return ['/v1/videos/generations']
    case 'segmentation':
      return ['/v1/segments']
    case 'voice_realtime':
      return ['/v1/voice/realtime']
    case 'voice_asr':
      return ['/v1/audio/transcriptions']
    default:
      return ['/v1/chat/completions', '/v1/responses']
  }
}

function inferCapability(modelId: string): { capability: ModelCapability; studioMode: StudioMode } {
  const lower = modelId.toLowerCase()
  if (lower.includes('sam-')) {
    return { capability: 'segmentation', studioMode: 'segment' }
  }
  if (lower.includes('video')) {
    return { capability: 'video', studioMode: 'video' }
  }
  if (lower.includes('image')) {
    return { capability: 'image', studioMode: 'image' }
  }
  if (lower.includes('realtime-voice')) {
    return { capability: 'voice_realtime', studioMode: 'voice' }
  }
  if (lower.includes('transcribe') || lower.includes('asr')) {
    return { capability: 'voice_asr', studioMode: 'voice' }
  }
  return { capability: 'reasoning', studioMode: 'reasoning' }
}

/**
 * Merges live models returned by GET /v1/models with BUILTIN_MODEL_CATALOG.
 */
export function mergeModelsWithCatalog(liveEntries: LiveModelEntry[]): ModelInfo[] {
  const result: ModelInfo[] = []
  const seenIds = new Set<string>()

  for (const live of liveEntries) {
    if (!live || typeof live.id !== 'string' || !live.id.trim()) continue
    const normalizedId = normalizeModelId(live.id.trim())
    if (seenIds.has(normalizedId)) continue
    seenIds.add(normalizedId)

    const builtin = getBuiltinModel(normalizedId)
    if (builtin) {
      result.push({
        ...builtin,
        id: normalizedId,
        source: 'merged',
        availableInApi: true,
        createdAt: live.created ?? builtin.createdAt,
        contextWindow: live.context_window ?? live.context_length ?? builtin.contextWindow
      })
    } else {
      const inferred = inferCapability(normalizedId)
      result.push({
        id: normalizedId,
        name: normalizedId,
        provider: 'meta',
        capability: inferred.capability,
        studioMode: inferred.studioMode,
        description: live.description ?? 'Model discovered from live Meta Model API.',
        contextWindow: live.context_window ?? live.context_length,
        inputModalities:
          inferred.capability === 'image'
            ? ['text', 'image']
            : inferred.capability === 'video'
              ? ['text', 'image', 'video']
              : inferred.capability === 'voice_asr' || inferred.capability === 'voice_realtime'
                ? ['audio', 'text']
                : ['text'],
        outputModalities:
          inferred.capability === 'image'
            ? ['image']
            : inferred.capability === 'video'
              ? ['video', 'audio']
              : inferred.capability === 'segmentation'
                ? ['mask', 'json']
                : ['text'],
        endpoints: defaultEndpointsForCapability(inferred.capability),
        supportsStreaming: inferred.capability === 'reasoning',
        pricing: {
          unitType: inferred.capability === 'reasoning' ? 'tokens' : 'free',
          notes: 'Live model discovered from API (verify pricing on dev.meta.ai).'
        },
        source: 'live',
        availableInApi: true,
        createdAt: live.created
      })
    }
  }

  for (const builtin of BUILTIN_MODEL_CATALOG) {
    if (seenIds.has(builtin.id)) continue
    result.push({
      ...builtin,
      availableInApi: false
    })
  }

  return result
}

/**
 * Unauthenticated service health check: GET /v1/status
 */
export async function getApiStatus(
  client: MetaHttpClient,
  signal?: AbortSignal
): Promise<ApiStatusInfo> {
  const checkedAt = new Date().toISOString()
  try {
    const response = await client.requestUnauthenticated('/status', {
      method: 'GET',
      timeoutMs: 10_000,
      maxRetries: 0,
      signal
    })
    const body = await response.json().catch(() => ({})) as {
      status?: string
      message?: string
      models?: Record<string, unknown>
    }
    const statusText = typeof body.status === 'string' ? body.status : 'ok'
    const modelsSummary =
      body.models && typeof body.models === 'object'
        ? Object.entries(body.models)
            .map(([id, state]) => `${id}: ${String(state)}`)
            .join(', ')
        : ''
    const rawMessage = typeof body.message === 'string' ? body.message : modelsSummary || undefined
    return {
      ok: response.ok,
      status: statusText,
      checkedAt,
      message: rawMessage ? client.redact(rawMessage) : undefined
    }
  } catch (error) {
    const mapped = mapErrorToMetaApiError(error, client.redact)
    if (mapped.statusCode === 503) {
      return {
        ok: false,
        status: 'degraded',
        checkedAt,
        message: mapped.message
      }
    }
    return {
      ok: false,
      status: 'unavailable',
      checkedAt,
      message: mapped.message
    }
  }
}

/**
 * Authenticated live model sync: GET /v1/models merged with built-in catalog.
 */
export async function syncModels(
  client: MetaHttpClient,
  signal?: AbortSignal
): Promise<ModelInfo[]> {
  const payload = await client.requestJson<LiveModelsResponse>('/models', {
    method: 'GET',
    timeoutMs: 15_000,
    signal
  })
  const data = Array.isArray(payload?.data) ? payload.data : []
  return mergeModelsWithCatalog(data)
}

/**
 * Tests the currently stored API key against GET /v1/models and measures latency.
 * Never exposes or logs key material.
 */
export async function testConnection(
  client: MetaHttpClient,
  signal?: AbortSignal
): Promise<ConnectionTestResult> {
  const startedAt = Date.now()
  try {
    const payload = await client.requestJson<LiveModelsResponse>('/models', {
      method: 'GET',
      timeoutMs: 15_000,
      maxRetries: 0,
      signal
    })
    const latencyMs = Math.max(0, Date.now() - startedAt)
    const modelCount = Array.isArray(payload?.data) ? payload.data.length : 0
    return {
      connected: true,
      modelCount,
      latencyMs,
      message: `Connected (${modelCount} live models, ${latencyMs}ms).`
    }
  } catch (error) {
    const mapped = mapErrorToMetaApiError(error, client.redact)
    return {
      connected: false,
      message: mapped.message
    }
  }
}
