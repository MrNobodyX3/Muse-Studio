import { readFile } from 'node:fs/promises'
import type {
  AssetRef,
  ChatMessageInput,
  ReasoningEndpoint,
  ReasoningParams,
  UsageMetrics
} from '@shared/types'
import { isAbortError, MetaApiError, MetaHttpClient, type RetryInfo } from './httpClient'

export interface ResolvedInputAsset {
  asset: AssetRef
  absolutePath: string
}

export interface ReasoningRunOptions {
  modelId: string
  prompt: string
  params?: ReasoningParams
  assets?: ResolvedInputAsset[]
  signal?: AbortSignal
  onTextDelta?: (delta: string) => void
  onReasoningDelta?: (delta: string) => void
  onRetry?: (info: RetryInfo) => void
}

export interface ReasoningRunResult {
  endpoint: '/v1/chat/completions' | '/v1/responses'
  text: string
  reasoningText: string
  usage: UsageMetrics
  responseId?: string
}

export interface SseEvent {
  event?: string
  data: string
}

const MAX_INLINE_TEXT_BYTES = 250_000
const FILE_UPLOAD_THRESHOLD_BYTES = 10 * 1024 * 1024 // 10 MB
const STREAM_HEADER_TIMEOUT_MS = 60_000
const STREAM_IDLE_TIMEOUT_MS = 60_000

/**
 * Parses an SSE ReadableStream<Uint8Array>, yielding complete events safely across chunk boundaries.
 */
export async function* parseSseStream(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
  idleTimeoutMs = STREAM_IDLE_TIMEOUT_MS
): AsyncGenerator<SseEvent> {
  const reader = body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let pendingCarriageReturn = false

  const appendNormalized = (chunk: string): void => {
    if (!chunk) return
    let normalized = chunk
    if (pendingCarriageReturn) {
      normalized = normalized.startsWith('\n') ? normalized : `\n${normalized}`
      pendingCarriageReturn = false
    }
    if (normalized.endsWith('\r')) {
      pendingCarriageReturn = true
      normalized = normalized.slice(0, -1)
    }
    buffer += normalized.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  }

  const readWithIdleTimeout = async (): Promise<{ done: boolean; value?: Uint8Array }> => {
    if (!idleTimeoutMs || idleTimeoutMs <= 0) {
      return reader.read()
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new MetaApiError('NETWORK_ERROR', `SSE stream idle timeout after ${idleTimeoutMs}ms.`))
          }, idleTimeoutMs)
        })
      ])
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => undefined)
        throw new MetaApiError('CANCELLED', 'Stream was cancelled.')
      }
      let result: { done: boolean; value?: Uint8Array }
      try {
        result = await readWithIdleTimeout()
      } catch (err) {
        if (err instanceof MetaApiError) {
          await reader.cancel().catch(() => undefined)
          throw err
        }
        if (isAbortError(err) || signal?.aborted) {
          throw new MetaApiError('CANCELLED', 'Stream was cancelled.')
        }
        throw err
      }
      const { value, done } = result
      if (done) break

      appendNormalized(decoder.decode(value, { stream: true }))

      let separatorIndex: number
      while ((separatorIndex = buffer.indexOf('\n\n')) !== -1) {
        const rawBlock = buffer.slice(0, separatorIndex)
        buffer = buffer.slice(separatorIndex + 2)

        const event = parseSseBlock(rawBlock)
        if (event) {
          yield event
        }
      }
    }

    appendNormalized(decoder.decode())
    if (pendingCarriageReturn) {
      buffer += '\n'
    }
    const tail = parseSseBlock(buffer)
    if (tail) {
      yield tail
    }
  } finally {
    reader.releaseLock()
  }
}

function parseSseBlock(block: string): SseEvent | null {
  const trimmed = block.trim()
  if (!trimmed) return null

  let eventName: string | undefined
  const dataLines: string[] = []

  for (const line of trimmed.split('\n')) {
    if (!line || line.startsWith(':')) continue
    if (line.startsWith('event:')) {
      eventName = line.slice(6).trim()
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart())
    }
  }

  if (dataLines.length === 0) return null
  return {
    event: eventName,
    data: dataLines.join('\n')
  }
}

function extractChatCompletionsUsage(raw: Record<string, unknown> | undefined): UsageMetrics | undefined {
  if (!raw) return undefined
  const promptTokens = typeof raw.prompt_tokens === 'number' ? raw.prompt_tokens : undefined
  const completionTokens = typeof raw.completion_tokens === 'number' ? raw.completion_tokens : undefined
  const promptDetails = raw.prompt_tokens_details as Record<string, unknown> | undefined
  const completionDetails = raw.completion_tokens_details as Record<string, unknown> | undefined
  const cachedTokens =
    typeof promptDetails?.cached_tokens === 'number' ? promptDetails.cached_tokens : undefined
  const reasoningTokens =
    typeof completionDetails?.reasoning_tokens === 'number'
      ? completionDetails.reasoning_tokens
      : typeof raw.reasoning_tokens === 'number'
        ? raw.reasoning_tokens
        : undefined

  const nonCachedInput =
    promptTokens !== undefined
      ? Math.max(0, promptTokens - (cachedTokens ?? 0))
      : undefined
  // Reasoning tokens are often included inside completion_tokens by OpenAI-compatible APIs.
  const nonReasoningOutput =
    completionTokens !== undefined
      ? Math.max(0, completionTokens - (reasoningTokens ?? 0))
      : undefined

  return {
    ...(nonCachedInput !== undefined ? { inputTokens: nonCachedInput } : {}),
    ...(cachedTokens !== undefined ? { cachedInputTokens: cachedTokens } : {}),
    ...(nonReasoningOutput !== undefined ? { outputTokens: nonReasoningOutput } : {}),
    ...(reasoningTokens !== undefined ? { reasoningTokens } : {})
  }
}

function extractResponsesUsage(raw: Record<string, unknown> | undefined): UsageMetrics | undefined {
  if (!raw) return undefined
  const inputTokens = typeof raw.input_tokens === 'number' ? raw.input_tokens : undefined
  const outputTokens = typeof raw.output_tokens === 'number' ? raw.output_tokens : undefined
  const inputDetails = raw.input_tokens_details as Record<string, unknown> | undefined
  const outputDetails = raw.output_tokens_details as Record<string, unknown> | undefined
  const cachedTokens =
    typeof inputDetails?.cached_tokens === 'number' ? inputDetails.cached_tokens : undefined
  const reasoningTokens =
    typeof outputDetails?.reasoning_tokens === 'number'
      ? outputDetails.reasoning_tokens
      : typeof raw.reasoning_tokens === 'number'
        ? raw.reasoning_tokens
        : undefined

  const nonCachedInput =
    inputTokens !== undefined
      ? Math.max(0, inputTokens - (cachedTokens ?? 0))
      : undefined
  const nonReasoningOutput =
    outputTokens !== undefined
      ? Math.max(0, outputTokens - (reasoningTokens ?? 0))
      : undefined

  return {
    ...(nonCachedInput !== undefined ? { inputTokens: nonCachedInput } : {}),
    ...(cachedTokens !== undefined ? { cachedInputTokens: cachedTokens } : {}),
    ...(nonReasoningOutput !== undefined ? { outputTokens: nonReasoningOutput } : {}),
    ...(reasoningTokens !== undefined ? { reasoningTokens } : {})
  }
}

export async function uploadFileIfLarge(
  client: MetaHttpClient,
  asset: AssetRef,
  buffer: Buffer,
  signal?: AbortSignal
): Promise<string> {
  const form = new FormData()
  form.append('purpose', 'user_data')
  const blob = new Blob([new Uint8Array(buffer)], { type: asset.mimeType || 'application/octet-stream' })
  form.append('file', blob, asset.filename)

  const uploaded = await client.requestJson<{ id?: string }>('/files', {
    method: 'POST',
    body: form,
    signal,
    timeoutMs: 120_000
  })

  if (!uploaded?.id) {
    throw new MetaApiError('API_ERROR', `File upload succeeded for ${asset.filename} but returned no file id.`)
  }
  return uploaded.id
}

async function encodeAssetPart(
  client: MetaHttpClient,
  item: ResolvedInputAsset,
  endpoint: ReasoningEndpoint,
  signal?: AbortSignal
): Promise<Record<string, unknown>> {
  const { asset, absolutePath } = item

  if (asset.modality === 'text' || asset.modality === 'json' || asset.modality === 'mask') {
    const raw = await readFile(absolutePath, 'utf-8')
    const byteLength = Buffer.byteLength(raw, 'utf-8')
    const truncated =
      byteLength > MAX_INLINE_TEXT_BYTES
        ? `${Buffer.from(raw, 'utf-8').subarray(0, MAX_INLINE_TEXT_BYTES).toString('utf-8')}\n\n[Truncated after ${MAX_INLINE_TEXT_BYTES} bytes]`
        : raw
    return {
      type: endpoint === 'responses' ? 'input_text' : 'text',
      text: `--- Attachment: ${asset.originalName ?? asset.filename} (${asset.modality}) ---\n${truncated}`
    }
  }

  const buffer = await readFile(absolutePath)
  const mimeType = asset.mimeType || 'application/octet-stream'

  if (asset.modality === 'image') {
    const dataUri = `data:${mimeType};base64,${buffer.toString('base64')}`
    if (endpoint === 'responses') {
      return {
        type: 'input_image',
        image_url: dataUri
      }
    }
    return {
      type: 'image_url',
      image_url: { url: dataUri }
    }
  }

  if (asset.modality === 'pdf') {
    if (buffer.byteLength > FILE_UPLOAD_THRESHOLD_BYTES) {
      const fileId = await uploadFileIfLarge(client, asset, buffer, signal)
      if (endpoint === 'responses') {
        return { type: 'input_file', file_id: fileId }
      }
      return { type: 'file', file: { file_id: fileId } }
    }
    const dataUri = `data:application/pdf;base64,${buffer.toString('base64')}`
    if (endpoint === 'responses') {
      return { type: 'input_file', filename: asset.filename, file_data: dataUri }
    }
    return { type: 'file', file: { filename: asset.filename, file_data: dataUri } }
  }

  if (asset.modality === 'audio') {
    if (buffer.byteLength > FILE_UPLOAD_THRESHOLD_BYTES) {
      const fileId = await uploadFileIfLarge(client, asset, buffer, signal)
      return endpoint === 'responses'
        ? { type: 'input_file', file_id: fileId }
        : { type: 'file', file: { file_id: fileId } }
    }
    const format = detectAudioFormat(mimeType)
    if (endpoint === 'responses') {
      return {
        type: 'input_audio',
        input_audio: { data: buffer.toString('base64'), format }
      }
    }
    return {
      type: 'input_audio',
      input_audio: { data: buffer.toString('base64'), format }
    }
  }

  // Video or other binary attachment
  if (buffer.byteLength > FILE_UPLOAD_THRESHOLD_BYTES) {
    const fileId = await uploadFileIfLarge(client, asset, buffer, signal)
    return endpoint === 'responses'
      ? { type: 'input_file', file_id: fileId }
      : { type: 'file', file: { file_id: fileId } }
  }

  const dataUri = `data:${mimeType};base64,${buffer.toString('base64')}`
  if (endpoint === 'responses') {
    return { type: 'input_file', filename: asset.filename, file_data: dataUri }
  }
  return { type: 'video_url', video_url: { url: dataUri } }
}

function detectAudioFormat(mimeType: string): string {
  const lower = mimeType.toLowerCase()
  if (lower.includes('mp3') || lower.includes('mpeg')) return 'mp3'
  if (lower.includes('ogg')) return 'ogg'
  if (lower.includes('flac')) return 'flac'
  if (lower.includes('aac')) return 'aac'
  if (lower.includes('m4a') || lower.includes('mp4')) return 'm4a'
  if (lower.includes('webm')) return 'webm'
  return 'wav'
}

function normalizeHistory(history?: ChatMessageInput[]): ChatMessageInput[] {
  if (!history) return []
  return history.filter((m) => m && typeof m.content === 'string' && m.content.length > 0)
}

export async function runChatCompletionsStream(
  client: MetaHttpClient,
  options: ReasoningRunOptions
): Promise<ReasoningRunResult> {
  const params = options.params ?? {}
  const assets = options.assets ?? []

  const messages: Array<Record<string, unknown>> = []
  if (params.systemPrompt?.trim()) {
    messages.push({ role: 'system', content: params.systemPrompt.trim() })
  }
  for (const h of normalizeHistory(params.history)) {
    messages.push({ role: h.role, content: h.content })
  }

  if (assets.length === 0) {
    messages.push({ role: 'user', content: options.prompt })
  } else {
    const parts: Array<Record<string, unknown>> = []
    for (const item of assets) {
      parts.push(await encodeAssetPart(client, item, 'chat_completions', options.signal))
    }
    parts.push({ type: 'text', text: options.prompt })
    messages.push({ role: 'user', content: parts })
  }

  const body: Record<string, unknown> = {
    model: options.modelId,
    messages,
    stream: true,
    stream_options: { include_usage: true }
  }
  const extraParams = params as ReasoningParams & Record<string, unknown>
  if (params.reasoningEffort) {
    body.reasoning_effort = params.reasoningEffort
  }
  if (params.maxTokens !== undefined) {
    body.max_completion_tokens = params.maxTokens
  }
  if (params.temperature !== undefined) {
    body.temperature = params.temperature
  }
  if (extraParams.topP !== undefined) body.top_p = extraParams.topP
  if (extraParams.seed !== undefined) body.seed = extraParams.seed
  if (extraParams.stop !== undefined) body.stop = extraParams.stop
  if (extraParams.responseFormat !== undefined) body.response_format = extraParams.responseFormat
  if (extraParams.tools !== undefined) body.tools = extraParams.tools
  if (extraParams.toolChoice !== undefined) body.tool_choice = extraParams.toolChoice
  if (extraParams.parallelToolCalls !== undefined) body.parallel_tool_calls = extraParams.parallelToolCalls

  const response = await client.request('/chat/completions', {
    method: 'POST',
    json: body,
    headers: { Accept: 'text/event-stream' },
    signal: options.signal,
    timeoutMs: STREAM_HEADER_TIMEOUT_MS,
    onRetry: options.onRetry
  })

  if (!response.body) {
    let fallback: {
      id?: string
      choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>
      usage?: Record<string, unknown>
    }
    try {
      fallback = (await response.json()) as typeof fallback
    } catch (error) {
      throw new MetaApiError(
        'API_ERROR',
        client.redact(`Failed to parse JSON response: ${error instanceof Error ? error.message : String(error)}`)
      )
    }
    const text = fallback.choices?.[0]?.message?.content ?? ''
    const reasoningText = fallback.choices?.[0]?.message?.reasoning_content ?? ''
    if (reasoningText) options.onReasoningDelta?.(reasoningText)
    if (text) options.onTextDelta?.(text)
    return {
      endpoint: '/v1/chat/completions',
      text,
      reasoningText,
      usage: extractChatCompletionsUsage(fallback.usage) ?? {},
      responseId: fallback.id
    }
  }

  let text = ''
  let reasoningText = ''
  let usage: UsageMetrics = {}
  let responseId: string | undefined

  for await (const evt of parseSseStream(response.body, options.signal)) {
    if (evt.data === '[DONE]') break

    let chunk: {
      id?: string
      choices?: Array<{
        delta?: { content?: string | null; reasoning_content?: string | null }
      }>
      usage?: Record<string, unknown>
      error?: { message?: string }
    }
    try {
      chunk = JSON.parse(evt.data)
    } catch {
      continue
    }

    if (chunk.error?.message) {
      throw new MetaApiError('API_ERROR', client.redact(chunk.error.message))
    }

    if (chunk.id && !responseId) {
      responseId = chunk.id
    }

    const delta = chunk.choices?.[0]?.delta
    if (delta?.reasoning_content) {
      reasoningText += delta.reasoning_content
      options.onReasoningDelta?.(delta.reasoning_content)
    }
    if (delta?.content) {
      text += delta.content
      options.onTextDelta?.(delta.content)
    }

    const parsedUsage = extractChatCompletionsUsage(chunk.usage)
    if (parsedUsage) {
      usage = { ...usage, ...parsedUsage }
    }
  }

  return {
    endpoint: '/v1/chat/completions',
    text,
    reasoningText,
    usage,
    responseId
  }
}

export async function runResponsesStream(
  client: MetaHttpClient,
  options: ReasoningRunOptions
): Promise<ReasoningRunResult> {
  const params = options.params ?? {}
  const assets = options.assets ?? []

  const inputItems: Array<Record<string, unknown>> = []
  for (const h of normalizeHistory(params.history)) {
    inputItems.push({ role: h.role, content: h.content })
  }

  if (assets.length === 0) {
    inputItems.push({ role: 'user', content: options.prompt })
  } else {
    const parts: Array<Record<string, unknown>> = []
    for (const item of assets) {
      parts.push(await encodeAssetPart(client, item, 'responses', options.signal))
    }
    parts.push({ type: 'input_text', text: options.prompt })
    inputItems.push({ role: 'user', content: parts })
  }

  const body: Record<string, unknown> = {
    model: options.modelId,
    input: inputItems,
    stream: true
  }
  const extraParams = params as ReasoningParams & Record<string, unknown>
  if (params.systemPrompt?.trim()) {
    body.instructions = params.systemPrompt.trim()
  }
  if (params.reasoningEffort) {
    body.reasoning = { effort: params.reasoningEffort }
  }
  if (params.maxTokens !== undefined) {
    body.max_output_tokens = params.maxTokens
  }
  if (params.temperature !== undefined) {
    body.temperature = params.temperature
  }
  if (extraParams.topP !== undefined) body.top_p = extraParams.topP
  if (extraParams.seed !== undefined) body.seed = extraParams.seed
  if (extraParams.stop !== undefined) body.stop = extraParams.stop
  if (extraParams.responseFormat !== undefined) body.response_format = extraParams.responseFormat
  if (extraParams.tools !== undefined) body.tools = extraParams.tools
  if (extraParams.toolChoice !== undefined) body.tool_choice = extraParams.toolChoice
  if (extraParams.parallelToolCalls !== undefined) body.parallel_tool_calls = extraParams.parallelToolCalls
  if (extraParams.previousResponseId !== undefined) body.previous_response_id = extraParams.previousResponseId

  const response = await client.request('/responses', {
    method: 'POST',
    json: body,
    headers: { Accept: 'text/event-stream' },
    signal: options.signal,
    timeoutMs: STREAM_HEADER_TIMEOUT_MS,
    onRetry: options.onRetry
  })

  if (!response.body) {
    let fallback: {
      id?: string
      output_text?: string
      usage?: Record<string, unknown>
    }
    try {
      fallback = (await response.json()) as typeof fallback
    } catch (error) {
      throw new MetaApiError(
        'API_ERROR',
        client.redact(`Failed to parse JSON response: ${error instanceof Error ? error.message : String(error)}`)
      )
    }
    const text = fallback.output_text ?? ''
    if (text) options.onTextDelta?.(text)
    return {
      endpoint: '/v1/responses',
      text,
      reasoningText: '',
      usage: extractResponsesUsage(fallback.usage) ?? {},
      responseId: fallback.id
    }
  }

  let text = ''
  let reasoningText = ''
  let usage: UsageMetrics = {}
  let responseId: string | undefined

  for await (const evt of parseSseStream(response.body, options.signal)) {
    if (evt.data === '[DONE]') break

    let payload: Record<string, unknown>
    try {
      payload = JSON.parse(evt.data) as Record<string, unknown>
    } catch {
      continue
    }

    const type = (typeof payload.type === 'string' ? payload.type : evt.event) ?? ''

    if (type === 'response.created' || type === 'response.in_progress') {
      const resp = payload.response as Record<string, unknown> | undefined
      if (typeof resp?.id === 'string' && !responseId) {
        responseId = resp.id
      }
      continue
    }

    if (type === 'response.output_text.delta' && typeof payload.delta === 'string') {
      text += payload.delta
      options.onTextDelta?.(payload.delta)
      continue
    }

    if (
      (type === 'response.reasoning_summary_text.delta' ||
        type === 'response.reasoning.delta' ||
        type === 'response.reasoning_text.delta') &&
      typeof payload.delta === 'string'
    ) {
      reasoningText += payload.delta
      options.onReasoningDelta?.(payload.delta)
      continue
    }

    if (type === 'response.completed') {
      const resp = payload.response as Record<string, unknown> | undefined
      if (typeof resp?.id === 'string') responseId = resp.id
      const parsedUsage = extractResponsesUsage(resp?.usage as Record<string, unknown> | undefined)
      if (parsedUsage) {
        usage = { ...usage, ...parsedUsage }
      }
      continue
    }

    if (type === 'response.failed' || type === 'error') {
      const errObj =
        (payload.error as { message?: string } | undefined) ??
        ((payload.response as Record<string, unknown> | undefined)?.error as
          | { message?: string }
          | undefined)
      throw new MetaApiError('API_ERROR', client.redact(errObj?.message ?? 'Responses stream failed.'))
    }
  }

  return {
    endpoint: '/v1/responses',
    text,
    reasoningText,
    usage,
    responseId
  }
}

export async function runReasoning(
  client: MetaHttpClient,
  options: ReasoningRunOptions
): Promise<ReasoningRunResult> {
  const endpoint = options.params?.endpoint ?? 'chat_completions'
  if (endpoint === 'responses') {
    return runResponsesStream(client, options)
  }
  return runChatCompletionsStream(client, options)
}
