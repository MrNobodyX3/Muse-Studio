import { randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { META_WS_BASE_URL } from '@shared/modelCatalog'
import type {
  RealtimeSendRequest,
  RealtimeStartRequest,
  UsageMetrics,
  VoiceParams
} from '@shared/types'
import { MetaApiError, MetaHttpClient, mapErrorToMetaApiError, type RetryInfo } from './httpClient'
import type { ResolvedInputAsset } from './reasoningApi'

const MAX_BATCH_AUDIO_BYTES = 32 * 1024 * 1024 // 32 MB per META_API_RESEARCH.md
const MAX_BATCH_DURATION_SECONDS = 600 // 10-minute cap per dev.meta.ai/docs
const WS_CONNECT_TIMEOUT_MS = 15_000
const WS_HANDSHAKE_TIMEOUT_MS = 15_000

export interface TranscribeBatchOptions {
  modelId: string
  audioAsset: ResolvedInputAsset
  params?: VoiceParams
  prompt?: string
  signal?: AbortSignal
  onRetry?: (info: RetryInfo) => void
}

export interface TranscribeSegment {
  start?: number
  end?: number
  speaker?: string
  text: string
}

export interface TranscribeBatchResult {
  endpoint: '/v1/asr/transcribe'
  text: string
  language?: string
  durationSeconds: number
  segments?: TranscribeSegment[]
  raw: unknown
  usage: UsageMetrics
}

export async function transcribeBatch(
  client: MetaHttpClient,
  options: TranscribeBatchOptions
): Promise<TranscribeBatchResult> {
  const { asset, absolutePath } = options.audioAsset
  const fileInfo = await stat(absolutePath)
  if (fileInfo.size > MAX_BATCH_AUDIO_BYTES) {
    throw new MetaApiError(
      'VALIDATION_ERROR',
      `Audio file "${asset.filename}" exceeds the 32 MB batch transcription limit.`
    )
  }
  const buffer = await readFile(absolutePath)
  if (buffer.byteLength > MAX_BATCH_AUDIO_BYTES) {
    throw new MetaApiError(
      'VALIDATION_ERROR',
      `Audio file "${asset.filename}" exceeds the 32 MB batch transcription limit.`
    )
  }

  const durationMeta = asset.metadata?.durationSec
  if (typeof durationMeta === 'number' && durationMeta > MAX_BATCH_DURATION_SECONDS) {
    throw new MetaApiError(
      'VALIDATION_ERROR',
      `Audio file "${asset.filename}" exceeds the 10-minute batch transcription limit.`
    )
  }

  const mimeLower = (asset.mimeType || '').toLowerCase()
  const nameLower = asset.filename.toLowerCase()
  const isOgg =
    mimeLower.includes('ogg') ||
    mimeLower.includes('opus') ||
    nameLower.endsWith('.ogg') ||
    nameLower.endsWith('.opus')
  const audioEncoding = isOgg ? 'OGG_OPUS' : 'WAV'

  if (!isOgg && buffer.byteLength >= 44 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WAVE') {
    const audioFormat = buffer.readUInt16LE(20)
    const channels = buffer.readUInt16LE(22)
    const sampleRate = buffer.readUInt32LE(24)
    const bitsPerSample = buffer.readUInt16LE(34)
    if (audioFormat !== 1 || channels !== 1 || bitsPerSample !== 16 || (sampleRate !== 16000 && sampleRate !== 24000)) {
      throw new MetaApiError(
        'VALIDATION_ERROR',
        `Audio file "${asset.filename}" must be mono 16-bit PCM WAV at 16 kHz or 24 kHz (or Ogg Opus).`
      )
    }
  }

  const requestJson: Record<string, unknown> = {
    model: options.modelId,
    audioEncoding,
    mode: options.params?.diarize ? 'DIARIZATION' : 'PUSH_TO_TALK'
  }
  if (options.params?.language) {
    requestJson.language = options.params.language
  }
  const trimmedPrompt = options.prompt?.trim()
  if (trimmedPrompt) {
    requestJson.prompt = trimmedPrompt
  }

  const form = new FormData()
  form.append(
    'request',
    new Blob([JSON.stringify(requestJson)], { type: 'application/json' })
  )
  const blob = new Blob([new Uint8Array(buffer)], { type: asset.mimeType || (isOgg ? 'audio/ogg' : 'audio/wav') })
  form.append('audio', blob, asset.filename)

  const payload = await client.requestJson<Record<string, unknown>>('/asr/transcribe', {
    method: 'POST',
    body: form,
    signal: options.signal,
    timeoutMs: 180_000,
    onRetry: options.onRetry
  })

  const text =
    typeof payload.text === 'string'
      ? payload.text
      : typeof payload.transcript === 'string'
        ? payload.transcript
        : ''

  const durationSeconds =
    typeof payload.duration === 'number'
      ? payload.duration
      : typeof payload.duration_seconds === 'number'
        ? payload.duration_seconds
        : (asset.metadata?.durationSec ?? 0)

  const segmentsRaw = Array.isArray(payload.segments) ? payload.segments : undefined
  const segments = segmentsRaw
    ?.filter((s): s is Record<string, unknown> => Boolean(s) && typeof s === 'object')
    .map((s) => ({
      start: typeof s.start === 'number' ? s.start : undefined,
      end: typeof s.end === 'number' ? s.end : undefined,
      speaker: typeof s.speaker === 'string' ? s.speaker : undefined,
      text: typeof s.text === 'string' ? s.text : ''
    }))

  return {
    endpoint: '/v1/asr/transcribe',
    text,
    language: typeof payload.language === 'string' ? payload.language : options.params?.language,
    durationSeconds,
    segments,
    raw: payload,
    usage: {
      audioSeconds: durationSeconds,
      audioMinutes: durationSeconds / 60
    }
  }
}

// ---------------------------------------------------------------------------
// Realtime WebSocket Session Manager (Node 22 built-in WebSocket)
// ---------------------------------------------------------------------------

export interface RealtimeSessionCallbacks {
  onState: (state: 'connecting' | 'connected' | 'closed', message?: string) => void
  onTranscript: (info: { text: string; speaker?: string; isFinal?: boolean }) => void
  onAudio: (info: { audioBase64: string; mimeType?: string }) => void
  onInterrupted?: () => void
  onDelegation?: (delegationId: string) => void
  onError: (error: MetaApiError) => void
  onClose: (summary: {
    sessionId: string
    runId: string
    durationSeconds: number
    transcript: string
    endpoint: string
  }) => void
}

interface ActiveRealtimeSession {
  sessionId: string
  runId: string
  projectId: string
  modelId: string
  mode: 'realtime_asr' | 'realtime_voice'
  endpoint: string
  outputSubfolder: string
  startedAt: number
  ws: WebSocket
  transcriptParts: string[]
  interimParts: Map<string, string>
  connected: boolean
  closed: boolean
  handshakeTimer?: ReturnType<typeof setTimeout>
  callbacks: RealtimeSessionCallbacks
}

export class RealtimeVoiceManager {
  private readonly sessions = new Map<string, ActiveRealtimeSession>()
  private readonly wsBaseUrl: string

  constructor(
    private readonly client: MetaHttpClient,
    wsBaseUrl: string = META_WS_BASE_URL
  ) {
    this.wsBaseUrl = wsBaseUrl.replace(/\/+$/, '')
  }

  hasSession(sessionId: string): boolean {
    return this.sessions.has(sessionId)
  }

  async startSession(
    request: RealtimeStartRequest,
    runId: string,
    outputSubfolder: string,
    callbacks: RealtimeSessionCallbacks
  ): Promise<{ sessionId: string; runId: string; state: 'connecting' | 'connected' }> {
    const sessionId = request.sessionId || randomUUID()
    if (this.sessions.has(sessionId)) {
      throw new MetaApiError(
        'CONFLICT',
        `A realtime session with id "${sessionId}" is already active.`
      )
    }
    const endpointPath =
      request.mode === 'realtime_voice' ? '/voice/realtime' : '/asr/realtime'
    const wsUrl =
      request.mode === 'realtime_voice'
        ? `${this.wsBaseUrl}${endpointPath}?session_id=${encodeURIComponent(sessionId)}`
        : `${this.wsBaseUrl}${endpointPath}`

    callbacks.onState('connecting', `Connecting to ${endpointPath}...`)

    let sessionRef: ActiveRealtimeSession | undefined

    // Obtain API key strictly inside main process and pass in the initial JSON handshake frame.
    const ws = await this.client.secretProvider.withApiKey(async (apiKey) => {
      return new Promise<WebSocket>((resolve, reject) => {
        const socket = new WebSocket(wsUrl)
        let settled = false
        const connectTimeout = setTimeout(() => {
          if (settled) return
          settled = true
          try {
            socket.close()
          } catch {
            // Ignore close error
          }
          reject(new MetaApiError('NETWORK_ERROR', `WebSocket connection timed out for ${endpointPath}.`))
        }, WS_CONNECT_TIMEOUT_MS)

        const openHandler = () => {
          if (settled) return
          settled = true
          clearTimeout(connectTimeout)
          const handshake = this.buildHandshake(request, apiKey)
          try {
            socket.send(JSON.stringify(handshake))
          } catch (err) {
            socket.close()
            reject(mapErrorToMetaApiError(err, this.client.redact))
            return
          }
          resolve(socket)
        }

        const extractWsErrorDetail = (event: unknown): string | undefined => {
          if (!event || typeof event !== 'object') return undefined
          const ev = event as { message?: unknown; error?: unknown }
          if (typeof ev.message === 'string' && ev.message.trim()) return ev.message.trim()
          if (ev.error instanceof Error && ev.error.message.trim()) return ev.error.message.trim()
          if (typeof ev.error === 'string' && ev.error.trim()) return ev.error.trim()
          return undefined
        }

        const errorHandler = (event: Event) => {
          const detail = extractWsErrorDetail(event)
          if (settled) {
            if (sessionRef && !sessionRef.closed) {
              callbacks.onError(
                new MetaApiError(
                  'NETWORK_ERROR',
                  this.client.redact(
                    detail
                      ? `WebSocket error on ${sessionRef.endpoint}: ${detail}`
                      : `WebSocket error on ${sessionRef.endpoint}.`
                  )
                )
              )
            }
            return
          }
          settled = true
          clearTimeout(connectTimeout)
          reject(
            new MetaApiError(
              'NETWORK_ERROR',
              this.client.redact(
                detail
                  ? `WebSocket connection failed for ${endpointPath}: ${detail}`
                  : `WebSocket connection failed for ${endpointPath}.`
              )
            )
          )
        }

        const messageHandler = (event: MessageEvent) => {
          if (sessionRef) {
            this.handleMessage(sessionRef, event.data)
          }
        }

        const closeHandler = (event: Event & { code?: number; reason?: string }) => {
          clearTimeout(connectTimeout)
          const code = typeof event?.code === 'number' ? event.code : undefined
          const reason = typeof event?.reason === 'string' ? event.reason.trim() : ''
          if (!settled) {
            settled = true
            const detail = code !== undefined ? `code ${code}${reason ? `: ${reason}` : ''}` : reason
            reject(
              new MetaApiError(
                'NETWORK_ERROR',
                this.client.redact(
                  detail
                    ? `WebSocket closed before open for ${endpointPath} (${detail}).`
                    : `WebSocket closed before open for ${endpointPath}.`
                )
              )
            )
            return
          }
          if (sessionRef && !sessionRef.closed) {
            if ((code !== undefined && code !== 1000 && code !== 1005) || reason) {
              const codePart = code !== undefined ? `code ${code}` : 'unknown code'
              const reasonPart = reason ? `: ${reason}` : ''
              callbacks.onError(
                new MetaApiError(
                  'NETWORK_ERROR',
                  this.client.redact(`WebSocket closed unexpectedly (${codePart}${reasonPart}).`)
                )
              )
            }
            this.finalizeSession(sessionRef)
          }
        }

        socket.addEventListener('open', openHandler, { once: true })
        socket.addEventListener('error', errorHandler)
        socket.addEventListener('message', messageHandler)
        socket.addEventListener('close', closeHandler)
      })
    })

    const session: ActiveRealtimeSession = {
      sessionId,
      runId,
      projectId: request.projectId,
      modelId: request.modelId,
      mode: request.mode,
      endpoint: `/v1${endpointPath}`,
      outputSubfolder,
      startedAt: Date.now(),
      ws,
      transcriptParts: [],
      interimParts: new Map(),
      connected: false,
      closed: false,
      callbacks
    }
    sessionRef = session
    this.sessions.set(sessionId, session)

    if (ws.readyState === WebSocket.CLOSING || ws.readyState === WebSocket.CLOSED) {
      this.finalizeSession(session)
      return { sessionId, runId, state: 'connecting' }
    }

    if (request.mode === 'realtime_voice') {
      // Remain in 'connecting' until the server confirms with `session.created`.
      session.handshakeTimer = setTimeout(() => {
        if (!session.connected && !session.closed) {
          callbacks.onError(
            new MetaApiError('NETWORK_ERROR', `Timed out waiting for session.created on ${session.endpoint}.`)
          )
          this.stopSession(sessionId)
        }
      }, WS_HANDSHAKE_TIMEOUT_MS)
      return { sessionId, runId, state: 'connecting' }
    }

    session.connected = true
    callbacks.onState('connected', `Connected to ${session.endpoint}.`)
    return { sessionId, runId, state: 'connected' }
  }

  private buildHandshake(
    request: RealtimeStartRequest,
    apiKey: string
  ): Record<string, unknown> {
    if (request.mode === 'realtime_voice') {
      const rate = request.sampleRate || 24000
      const extraReq = request as unknown as Record<string, unknown>
      const voice = typeof extraReq.voice === 'string' && extraReq.voice.trim() ? extraReq.voice.trim() : 'jade'
      const sessionConfig: Record<string, unknown> = {
        audio: {
          input: {
            format: { type: 'audio/pcm', rate },
            turn_detection: {
              create_response: true,
              vad_settings: { type: 'native_vad', endpointing_delay_ms: 600 }
            }
          },
          output: {
            format: { type: 'audio/pcm', rate },
            voice
          }
        }
      }
      const trimmedInstructions = request.instructions?.trim()
      if (trimmedInstructions) {
        sessionConfig.instructions = trimmedInstructions
      }
      if (request.language) {
        sessionConfig.language = request.language
      }
      if (request.delegatedModelId) {
        sessionConfig.delegated_model = request.delegatedModelId
      }
      if (request.preseededHistory && request.preseededHistory.length > 0) {
        sessionConfig.preseeded_history = request.preseededHistory.map((item) => {
          const raw = item as unknown as Record<string, unknown>
          if (Array.isArray(raw.content)) {
            return { role: item.role, content: raw.content }
          }
          const contentType = item.role === 'assistant' ? 'text' : 'input_text'
          return {
            role: item.role,
            content: [{ type: contentType, text: typeof raw.text === 'string' ? raw.text : '' }]
          }
        })
      }
      if (request.delegation) {
        sessionConfig.delegation = request.delegation
      }
      const trimmedDelegationInstructions = request.delegationInstructions?.trim()
      if (trimmedDelegationInstructions) {
        sessionConfig.delegation_instructions = trimmedDelegationInstructions
      }
      return {
        model: request.modelId,
        authorization: {
          access_token: apiKey
        },
        session: sessionConfig
      }
    }

    const handshake: Record<string, unknown> = {
      model: request.modelId,
      authorization: {
        accessToken: `Bearer ${apiKey}`
      },
      audioEncoding: request.sampleRate === 16000 ? 'PCM_16KHZ' : 'PCM_24KHZ'
    }
    if (request.language) {
      handshake.language = request.language
    }
    return handshake
  }

  private buildRealtimeVoiceEvent(
    eventType: string,
    fields?: Record<string, unknown>
  ): Record<string, unknown> {
    return {
      event_id: `evt_${randomUUID().replace(/-/g, '')}`,
      type: eventType,
      message: {
        type: eventType,
        ...fields
      }
    }
  }

  private handleMessage(session: ActiveRealtimeSession, raw: unknown): void {
    if (typeof raw !== 'string') return
    let payload: Record<string, unknown>
    try {
      payload = JSON.parse(raw) as Record<string, unknown>
    } catch {
      return
    }

    const inner =
      payload.message && typeof payload.message === 'object' && !Array.isArray(payload.message)
        ? (payload.message as Record<string, unknown>)
        : undefined
    const event = inner ? { ...payload, ...inner } : payload
    const type = typeof event.type === 'string' ? event.type : ''

    if (
      type === 'error' ||
      (event.error !== undefined && event.error !== null && event.error !== false)
    ) {
      const errObj =
        event.error && typeof event.error === 'object'
          ? (event.error as { message?: unknown; code?: unknown })
          : undefined
      const rawMessage =
        (typeof errObj?.message === 'string' && errObj.message.trim()
          ? errObj.message
          : undefined) ??
        (typeof event.error === 'string' && event.error.trim() ? event.error : undefined) ??
        (typeof event.message === 'string' && event.message.trim()
          ? event.message
          : undefined) ??
        (typeof event.detail === 'string' && event.detail.trim() ? event.detail : undefined) ??
        (typeof errObj?.code === 'string' && errObj.code.trim() ? errObj.code : undefined)

      let fallbackSnippet = 'Realtime session error.'
      if (!rawMessage) {
        try {
          const serialized = JSON.stringify(payload)
          if (serialized && serialized !== '{}') {
            fallbackSnippet =
              serialized.length > 400 ? `${serialized.slice(0, 400)}...` : serialized
          }
        } catch {
          fallbackSnippet = 'Realtime session error.'
        }
      }

      const message = this.client.redact(
        (rawMessage ?? fallbackSnippet).trim() || 'Realtime session error.'
      )
      session.callbacks.onError(new MetaApiError('API_ERROR', message))
      return
    }

    if (type === 'session.created') {
      if (session.handshakeTimer) {
        clearTimeout(session.handshakeTimer)
        session.handshakeTimer = undefined
      }
      if (session.mode === 'realtime_voice' && !session.connected) {
        session.connected = true
        session.callbacks.onState('connected', `Connected to ${session.endpoint}.`)
      }
      return
    }

    if (type === 'input_audio_buffer.speech_started') {
      session.callbacks.onInterrupted?.()
      return
    }

    if (type === 'conversation.delegation.created') {
      const item =
        event.item && typeof event.item === 'object' && !Array.isArray(event.item)
          ? (event.item as Record<string, unknown>)
          : undefined
      const delegationObj =
        event.delegation && typeof event.delegation === 'object' && !Array.isArray(event.delegation)
          ? (event.delegation as Record<string, unknown>)
          : undefined
      const delegationId =
        (typeof event.delegation_id === 'string' && event.delegation_id.trim()
          ? event.delegation_id.trim()
          : undefined) ??
        (typeof item?.delegation_id === 'string' && item.delegation_id.trim()
          ? item.delegation_id.trim()
          : undefined) ??
        (typeof delegationObj?.id === 'string' && delegationObj.id.trim()
          ? delegationObj.id.trim()
          : undefined) ??
        (typeof event.id === 'string' && event.id.trim() ? event.id.trim() : undefined) ??
        (typeof item?.id === 'string' && item.id.trim() ? item.id.trim() : undefined) ??
        `del_${randomUUID().replace(/-/g, '')}`

      session.callbacks.onDelegation?.(delegationId)
      return
    }

    if (type === 'safety_violation') {
      const detail =
        (typeof event.reason === 'string' && event.reason.trim() ? event.reason : undefined) ??
        (typeof event.detail === 'string' && event.detail.trim() ? event.detail : undefined) ??
        (typeof inner?.message === 'string' && inner.message.trim() ? inner.message : undefined) ??
        (typeof payload.message === 'string' && payload.message.trim()
          ? payload.message
          : undefined)
      const message = this.client.redact(
        detail ? `Safety violation: ${detail.trim()}` : 'Safety violation reported by realtime session.'
      )
      session.callbacks.onError(new MetaApiError('API_ERROR', message))
      return
    }

    if (
      (type === 'response.output_audio.delta' ||
        type === 'response.audio.delta' ||
        (type.includes('audio') && !type.includes('transcript'))) &&
      typeof (event.delta ?? event.audio) === 'string'
    ) {
      session.callbacks.onAudio({
        audioBase64: (event.delta ?? event.audio) as string,
        mimeType:
          typeof event.mime_type === 'string'
            ? event.mime_type
            : typeof event.mimeType === 'string'
              ? event.mimeType
              : 'audio/pcm'
      })
      return
    }

    let text: string | undefined
    let isFinal = false
    let speaker: string | undefined

    if (
      type === 'conversation.item.input_audio_transcription.delta' ||
      type === 'conversation.item.input_audio_transcription.completed'
    ) {
      text =
        typeof event.transcript === 'string'
          ? event.transcript
          : typeof event.delta === 'string'
            ? event.delta
            : undefined
      isFinal = type.endsWith('.completed') || event.is_final === true
      speaker = 'user'
    } else if (
      type === 'response.output_audio_transcript.delta' ||
      type === 'response.output_audio_transcript.done' ||
      type === 'response.audio_transcript.delta' ||
      type === 'response.audio_transcript.done'
    ) {
      text =
        typeof event.transcript === 'string'
          ? event.transcript
          : typeof event.delta === 'string'
            ? event.delta
            : undefined
      isFinal = type.endsWith('.done') || type.endsWith('.completed') || event.is_final === true
      speaker = 'assistant'
    } else {
      text =
        typeof event.text === 'string'
          ? event.text
          : typeof event.transcript === 'string'
            ? event.transcript
            : typeof event.delta === 'string'
              ? event.delta
              : undefined
      isFinal =
        type.includes('final') ||
        type.includes('completed') ||
        type.endsWith('.done') ||
        event.is_final === true
      speaker = typeof event.speaker === 'string' ? event.speaker : undefined
    }

    if (text) {
      const speakerKey = speaker ?? ''
      if (isFinal) {
        session.interimParts.delete(speakerKey)
        session.transcriptParts.push(speaker ? `${speaker}: ${text}` : text)
      } else {
        const prev = session.interimParts.get(speakerKey) ?? ''
        session.interimParts.set(speakerKey, prev + text)
      }
      session.callbacks.onTranscript({ text, speaker, isFinal })
    }
  }

  send(request: RealtimeSendRequest): boolean {
    const session = this.sessions.get(request.sessionId)
    if (!session || session.closed || session.ws.readyState !== WebSocket.OPEN) {
      return false
    }
    if (session.mode === 'realtime_voice' && !session.connected) {
      return false
    }

    try {
      if (session.mode === 'realtime_voice') {
        if (request.type === 'audio_chunk' && request.audioBase64) {
          session.ws.send(
            JSON.stringify(
              this.buildRealtimeVoiceEvent('input_audio_buffer.append', {
                audio: request.audioBase64
              })
            )
          )
          return true
        }

        if (request.type === 'text' && request.text !== undefined) {
          session.ws.send(
            JSON.stringify(
              this.buildRealtimeVoiceEvent('conversation.item.create', {
                item: {
                  type: 'instruction',
                  role: 'developer',
                  content: [{ type: 'input_text', text: request.text }]
                }
              })
            )
          )
          session.ws.send(JSON.stringify(this.buildRealtimeVoiceEvent('response.create')))
          return true
        }

        if (request.type === 'commit') {
          session.ws.send(
            JSON.stringify(this.buildRealtimeVoiceEvent('input_audio_buffer.commit'))
          )
          return true
        }

        if (request.type === 'cancel') {
          session.ws.send(JSON.stringify(this.buildRealtimeVoiceEvent('response.cancel')))
          return true
        }

        if (
          request.type === 'delegation_output' &&
          request.delegationId &&
          request.text !== undefined
        ) {
          session.ws.send(
            JSON.stringify(
              this.buildRealtimeVoiceEvent('conversation.item.create', {
                item: {
                  type: 'commentary',
                  role: 'delegation_output',
                  delegation_id: request.delegationId,
                  content: [{ type: 'input_text', text: request.text }]
                }
              })
            )
          )
          session.ws.send(JSON.stringify(this.buildRealtimeVoiceEvent('response.create', {})))
          return true
        }

        if (request.type === 'config') {
          // session.update is unsupported by muse-realtime-voice-1.0; ignore safely.
          return false
        }

        return false
      }

      if (request.type === 'audio_chunk' && request.audioBase64) {
        session.ws.send(Buffer.from(request.audioBase64, 'base64'))
        return true
      }

      if (request.type === 'text' && request.text !== undefined) {
        session.ws.send(
          JSON.stringify({
            type: 'conversation.item.create',
            text: request.text
          })
        )
        return true
      }

      if (request.type === 'commit') {
        session.ws.send(JSON.stringify({ type: 'input_audio_buffer.commit' }))
        return true
      }

      if (request.type === 'config' && request.config) {
        session.ws.send(
          JSON.stringify({
            type: 'session.update',
            ...request.config
          })
        )
        return true
      }
    } catch (err) {
      session.callbacks.onError(mapErrorToMetaApiError(err, this.client.redact))
      return false
    }

    return false
  }

  sendDelegationOutput(sessionId: string, delegationId: string, text: string): boolean {
    return this.send({
      sessionId,
      type: 'delegation_output',
      delegationId,
      text
    })
  }

  stopSession(sessionId: string): boolean {
    const session = this.sessions.get(sessionId)
    if (!session) return false
    try {
      if (session.ws.readyState === WebSocket.OPEN) {
        const closeFrame =
          session.mode === 'realtime_voice'
            ? this.buildRealtimeVoiceEvent('session.close')
            : { type: 'session.close' }
        session.ws.send(JSON.stringify(closeFrame))
      }
      session.ws.close()
    } catch {
      // Ignore close error
    }
    this.finalizeSession(session)
    return true
  }

  stopAll(): void {
    for (const sessionId of Array.from(this.sessions.keys())) {
      this.stopSession(sessionId)
    }
  }

  private finalizeSession(session: ActiveRealtimeSession): void {
    if (session.closed) return
    session.closed = true
    if (session.handshakeTimer) {
      clearTimeout(session.handshakeTimer)
      session.handshakeTimer = undefined
    }
    this.sessions.delete(session.sessionId)
    for (const [speakerKey, text] of session.interimParts.entries()) {
      if (text) {
        session.transcriptParts.push(speakerKey ? `${speakerKey}: ${text}` : text)
      }
    }
    session.interimParts.clear()
    const durationSeconds = Math.max(0, (Date.now() - session.startedAt) / 1000)
    session.callbacks.onState('closed', 'Realtime session closed.')
    session.callbacks.onClose({
      sessionId: session.sessionId,
      runId: session.runId,
      durationSeconds,
      transcript: session.transcriptParts.join('\n'),
      endpoint: session.endpoint
    })
  }
}
