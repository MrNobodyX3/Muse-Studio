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
const WS_CONNECT_TIMEOUT_MS = 15_000

export interface TranscribeBatchOptions {
  modelId: string
  audioAsset: ResolvedInputAsset
  params?: VoiceParams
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

  const form = new FormData()
  form.append('model', options.modelId)
  if (options.params?.language) {
    form.append('language', options.params.language)
  }
  if (options.params?.diarize !== undefined) {
    form.append('diarize', String(options.params.diarize))
  }
  const blob = new Blob([new Uint8Array(buffer)], { type: asset.mimeType || 'audio/wav' })
  form.append('file', blob, asset.filename)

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
  closed: boolean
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
    const wsUrl = `${this.wsBaseUrl}${endpointPath}`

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
          // Handshake frame with credentials per Meta Model API WebSocket docs.
          const handshake: Record<string, unknown> = {
            type: 'session.start',
            authorization: `Bearer ${apiKey}`,
            api_key: apiKey,
            model: request.modelId
          }
          if (request.language) handshake.language = request.language
          if (request.sampleRate) handshake.sample_rate = request.sampleRate
          if (request.delegatedModelId) handshake.delegated_model = request.delegatedModelId
          try {
            socket.send(JSON.stringify(handshake))
          } catch (err) {
            socket.close()
            reject(mapErrorToMetaApiError(err, this.client.redact))
            return
          }
          resolve(socket)
        }

        const errorHandler = () => {
          if (settled) {
            if (sessionRef && !sessionRef.closed) {
              callbacks.onError(
                new MetaApiError('NETWORK_ERROR', `WebSocket error on ${sessionRef.endpoint}.`)
              )
            }
            return
          }
          settled = true
          clearTimeout(connectTimeout)
          reject(new MetaApiError('NETWORK_ERROR', `WebSocket connection failed for ${endpointPath}.`))
        }

        const messageHandler = (event: MessageEvent) => {
          if (sessionRef) {
            this.handleMessage(sessionRef, event.data)
          }
        }

        const closeHandler = () => {
          clearTimeout(connectTimeout)
          if (sessionRef) {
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
      closed: false,
      callbacks
    }
    sessionRef = session
    this.sessions.set(sessionId, session)

    if (ws.readyState === WebSocket.CLOSING || ws.readyState === WebSocket.CLOSED) {
      this.finalizeSession(session)
      return { sessionId, runId, state: 'connecting' }
    }

    callbacks.onState('connected', `Connected to ${session.endpoint}.`)
    return { sessionId, runId, state: 'connected' }
  }

  private handleMessage(session: ActiveRealtimeSession, raw: unknown): void {
    if (typeof raw !== 'string') return
    let payload: Record<string, unknown>
    try {
      payload = JSON.parse(raw) as Record<string, unknown>
    } catch {
      return
    }

    const type = typeof payload.type === 'string' ? payload.type : ''

    if (type === 'error') {
      const errObj = payload.error as { message?: string } | undefined
      session.callbacks.onError(
        new MetaApiError('API_ERROR', this.client.redact(errObj?.message ?? 'Realtime session error.'))
      )
      return
    }

    if (
      type.includes('audio') &&
      typeof (payload.delta ?? payload.audio) === 'string'
    ) {
      session.callbacks.onAudio({
        audioBase64: (payload.delta ?? payload.audio) as string,
        mimeType: typeof payload.mime_type === 'string' ? payload.mime_type : 'audio/pcm'
      })
      return
    }

    const text =
      typeof payload.text === 'string'
        ? payload.text
        : typeof payload.transcript === 'string'
          ? payload.transcript
          : typeof payload.delta === 'string'
            ? payload.delta
            : undefined

    if (text) {
      const isFinal =
        type.includes('final') || type.includes('completed') || payload.is_final === true
      const speaker = typeof payload.speaker === 'string' ? payload.speaker : undefined
      if (isFinal) {
        session.transcriptParts.push(speaker ? `${speaker}: ${text}` : text)
      }
      session.callbacks.onTranscript({ text, speaker, isFinal })
    }
  }

  send(request: RealtimeSendRequest): boolean {
    const session = this.sessions.get(request.sessionId)
    if (!session || session.closed || session.ws.readyState !== WebSocket.OPEN) {
      return false
    }

    try {
      if (request.type === 'audio_chunk' && request.audioBase64) {
        session.ws.send(
          JSON.stringify({
            type: 'input_audio_buffer.append',
            audio: request.audioBase64,
            ...(request.mimeType ? { mime_type: request.mimeType } : {})
          })
        )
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

  stopSession(sessionId: string): boolean {
    const session = this.sessions.get(sessionId)
    if (!session) return false
    try {
      if (session.ws.readyState === WebSocket.OPEN) {
        session.ws.send(JSON.stringify({ type: 'session.close' }))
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
    this.sessions.delete(session.sessionId)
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
