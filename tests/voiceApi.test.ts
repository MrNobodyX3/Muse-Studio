import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MetaHttpClient } from '../src/main/api/httpClient'
import { RealtimeVoiceManager, transcribeBatch } from '../src/main/api/voiceApi'
import type { AssetRef } from '../src/shared/types'

describe('voiceApi transcribeBatch', () => {
  const tempDirs: string[] = []

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('sends multipart FormData with request JSON part and audio file part', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'muse-voice-test-'))
    tempDirs.push(dir)
    const audioPath = join(dir, 'clip.wav')
    await writeFile(audioPath, Buffer.from('RIFF-fake-wav'))

    const asset: AssetRef = {
      id: 'asset-aud-1',
      projectId: 'proj-1',
      kind: 'reference',
      modality: 'audio',
      filename: 'clip.wav',
      relativePath: 'references/clip.wav',
      mimeType: 'audio/wav',
      sizeBytes: 13,
      sha256: 'abc',
      createdAt: '2026-12-24T00:00:00.000Z',
      url: 'muse-asset://proj-1/asset-aud-1'
    }

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          text: 'Hello world',
          language: 'en',
          duration: 30,
          segments: [{ start: 0, end: 2, speaker: 'S1', text: 'Hello world' }]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    )
    const client = new MetaHttpClient({
      secretProvider: { withApiKey: (fn) => fn('test-key') },
      fetchImpl: fetchMock as unknown as typeof fetch
    })

    const res = await transcribeBatch(client, {
      modelId: 'muse-voice-transcribe-1.0',
      audioAsset: { asset, absolutePath: audioPath },
      params: { language: 'en', diarize: true },
      prompt: 'Transcribe carefully'
    })

    expect(res.endpoint).toBe('/v1/asr/transcribe')
    expect(res.text).toBe('Hello world')
    expect(res.usage.audioMinutes).toBe(0.5)

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(init.body instanceof FormData).toBe(true)
    const form = init.body as FormData
    const reqPart = form.get('request') as Blob
    expect(reqPart.type).toBe('application/json')
    expect(JSON.parse(await reqPart.text())).toEqual({
      model: 'muse-voice-transcribe-1.0',
      audioEncoding: 'WAV',
      mode: 'DIARIZATION',
      language: 'en',
      prompt: 'Transcribe carefully'
    })
    const file = form.get('audio') as File
    expect(file.name).toBe('clip.wav')
  })
})

describe('RealtimeVoiceManager', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends realtime_voice handshake with session_id query, session.audio, preseeded_history, gates connected on session.created, and routes protocol events', async () => {
    const sentFrames: Array<Record<string, unknown>> = []
    const openedUrls: string[] = []
    const listeners = new Map<string, Array<(event?: unknown) => void>>()

    class FakeWebSocket {
      static OPEN = 1
      static CLOSING = 2
      static CLOSED = 3
      readyState = 1

      constructor(public url: string) {
        openedUrls.push(url)
        queueMicrotask(() => {
          for (const fn of listeners.get('open') ?? []) fn()
        })
      }

      addEventListener(event: string, fn: (event?: unknown) => void) {
        const list = listeners.get(event) ?? []
        list.push(fn)
        listeners.set(event, list)
      }

      send(data: string) {
        sentFrames.push(JSON.parse(data) as Record<string, unknown>)
      }

      close() {
        this.readyState = 3
        for (const fn of listeners.get('close') ?? []) fn()
      }
    }

    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket)

    const client = new MetaHttpClient({
      secretProvider: { withApiKey: (fn) => fn('test-secret-key') }
    })
    const manager = new RealtimeVoiceManager(client, 'wss://example.test/v1')

    const audioEvents: Array<{ audioBase64: string; mimeType?: string }> = []
    const transcriptEvents: Array<{ text: string; speaker?: string; isFinal?: boolean }> = []
    const states: string[] = []
    const errors: string[] = []
    let interruptedCount = 0

    const started = await manager.startSession(
      {
        projectId: 'proj-1',
        sessionId: 'sess-1',
        modelId: 'muse-realtime-voice-1.0',
        mode: 'realtime_voice',
        sampleRate: 24000,
        instructions: 'Context from mixed chat',
        preseededHistory: [
          { role: 'user', text: 'Earlier question' },
          { role: 'assistant', text: 'Earlier answer' }
        ]
      },
      'run-1',
      'audio',
      {
        onState: (state) => states.push(state),
        onTranscript: (info) => transcriptEvents.push(info),
        onAudio: (info) => audioEvents.push(info),
        onInterrupted: () => {
          interruptedCount += 1
        },
        onError: (err) => errors.push(err.message),
        onClose: () => {}
      }
    )

    expect(openedUrls[0]).toBe('wss://example.test/v1/voice/realtime?session_id=sess-1')
    expect(started).toEqual({ sessionId: 'sess-1', runId: 'run-1', state: 'connecting' })
    expect(states).toEqual(['connecting'])
    expect(sentFrames[0]).toEqual({
      model: 'muse-realtime-voice-1.0',
      authorization: {
        access_token: 'test-secret-key'
      },
      session: {
        instructions: 'Context from mixed chat',
        audio: {
          input: {
            format: { type: 'audio/pcm', rate: 24000 },
            turn_detection: {
              create_response: true,
              vad_settings: { type: 'native_vad', endpointing_delay_ms: 600 }
            }
          },
          output: {
            format: { type: 'audio/pcm', rate: 24000 },
            voice: 'jade'
          }
        },
        preseeded_history: [
          { role: 'user', content: [{ type: 'input_text', text: 'Earlier question' }] },
          { role: 'assistant', content: [{ type: 'text', text: 'Earlier answer' }] }
        ]
      }
    })

    // send() is gated until session.created arrives
    expect(
      manager.send({
        sessionId: 'sess-1',
        type: 'audio_chunk',
        audioBase64: 'AQID',
        mimeType: 'audio/pcm'
      })
    ).toBe(false)

    // Server sends session.created -> transitions to connected
    for (const fn of listeners.get('message') ?? []) {
      fn({
        data: JSON.stringify({
          event_id: 'evt_srv_0',
          type: 'session.created',
          message: { type: 'session.created' }
        })
      })
    }
    expect(states).toEqual(['connecting', 'connected'])

    // Send audio_chunk, text, commit, cancel, and unsupported config (ignored)
    expect(
      manager.send({
        sessionId: 'sess-1',
        type: 'audio_chunk',
        audioBase64: 'AQID',
        mimeType: 'audio/pcm'
      })
    ).toBe(true)
    expect(manager.send({ sessionId: 'sess-1', type: 'text', text: 'Hi' })).toBe(true)
    expect(manager.send({ sessionId: 'sess-1', type: 'commit' })).toBe(true)
    expect(manager.send({ sessionId: 'sess-1', type: 'cancel' })).toBe(true)
    expect(
      manager.send({
        sessionId: 'sess-1',
        type: 'config',
        config: { instructions: 'Updated instructions' }
      })
    ).toBe(false)

    expect(sentFrames.slice(1)).toEqual([
      {
        event_id: expect.stringMatching(/^evt_[0-9a-f]{32}$/),
        type: 'input_audio_buffer.append',
        message: { type: 'input_audio_buffer.append', audio: 'AQID' }
      },
      {
        event_id: expect.stringMatching(/^evt_[0-9a-f]{32}$/),
        type: 'conversation.item.create',
        message: {
          type: 'conversation.item.create',
          item: {
            type: 'instruction',
            role: 'developer',
            content: [{ type: 'input_text', text: 'Hi' }]
          }
        }
      },
      {
        event_id: expect.stringMatching(/^evt_[0-9a-f]{32}$/),
        type: 'response.create',
        message: { type: 'response.create' }
      },
      {
        event_id: expect.stringMatching(/^evt_[0-9a-f]{32}$/),
        type: 'input_audio_buffer.commit',
        message: { type: 'input_audio_buffer.commit' }
      },
      {
        event_id: expect.stringMatching(/^evt_[0-9a-f]{32}$/),
        type: 'response.cancel',
        message: { type: 'response.cancel' }
      }
    ])

    // Simulate incoming speech_started (barge-in), audio delta, input/output transcripts, and safety_violation
    for (const fn of listeners.get('message') ?? []) {
      fn({
        data: JSON.stringify({
          type: 'input_audio_buffer.speech_started',
          message: { type: 'input_audio_buffer.speech_started' }
        })
      })
      fn({
        data: JSON.stringify({
          event_id: 'evt_srv_1',
          type: 'response.output_audio.delta',
          message: { type: 'response.output_audio.delta', delta: 'BBBB', mime_type: 'audio/pcm' }
        })
      })
      fn({
        data: JSON.stringify({
          type: 'conversation.item.input_audio_transcription.completed',
          message: {
            type: 'conversation.item.input_audio_transcription.completed',
            transcript: 'What is this?'
          }
        })
      })
      fn({
        data: JSON.stringify({
          type: 'response.output_audio_transcript.done',
          message: {
            type: 'response.output_audio_transcript.done',
            transcript: 'Hello there'
          }
        })
      })
      fn({
        data: JSON.stringify({
          type: 'safety_violation',
          message: { type: 'safety_violation', reason: 'Disallowed content' }
        })
      })
    }

    expect(interruptedCount).toBe(1)
    expect(audioEvents).toEqual([{ audioBase64: 'BBBB', mimeType: 'audio/pcm' }])
    expect(transcriptEvents).toEqual([
      { text: 'What is this?', speaker: 'user', isFinal: true },
      { text: 'Hello there', speaker: 'assistant', isFinal: true }
    ])
    expect(errors).toEqual(['Safety violation: Disallowed content'])

    manager.stopSession('sess-1')
    expect(states).toContain('closed')
  })

  it('extracts server error messages from message, error string, detail, code, and fallback JSON frames', async () => {
    const listeners = new Map<string, Array<(event?: unknown) => void>>()

    class FakeWebSocket {
      static OPEN = 1
      static CLOSING = 2
      static CLOSED = 3
      readyState = 1

      constructor(public url: string) {
        queueMicrotask(() => {
          for (const fn of listeners.get('open') ?? []) fn()
        })
      }

      addEventListener(event: string, fn: (event?: unknown) => void) {
        const list = listeners.get(event) ?? []
        list.push(fn)
        listeners.set(event, list)
      }

      send(_data: string) {}

      close() {
        this.readyState = 3
        for (const fn of listeners.get('close') ?? []) fn()
      }
    }

    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket)

    const client = new MetaHttpClient({
      secretProvider: { withApiKey: (fn) => fn('test-secret-key') }
    })
    const manager = new RealtimeVoiceManager(client, 'wss://example.test/v1')
    const errors: string[] = []

    await manager.startSession(
      {
        projectId: 'proj-1',
        sessionId: 'sess-err',
        modelId: 'muse-realtime-voice-1.0',
        mode: 'realtime_voice'
      },
      'run-err',
      'audio',
      {
        onState: () => {},
        onTranscript: () => {},
        onAudio: () => {},
        onError: (err) => errors.push(err.message),
        onClose: () => {}
      }
    )

    const emitMessage = (payload: Record<string, unknown>) => {
      for (const fn of listeners.get('message') ?? []) {
        fn({ data: JSON.stringify(payload) })
      }
    }

    emitMessage({ type: 'error', message: 'Invalid sample_rate field' })
    emitMessage({ type: 'error', error: 'Unsupported delegated_model' })
    emitMessage({ type: 'error', detail: 'Token quota exceeded' })
    emitMessage({ type: 'error', error: { code: 'invalid_handshake' } })
    emitMessage({
      message: {
        error: { message: "Bad event: unsupported event type ''", type: 'invalid_request_error' },
        type: 'error'
      },
      type: 'error',
      event_id: ''
    })
    emitMessage({ type: 'error', reason: 'unexpected_frame', authorization: 'Bearer secret-token-123' })

    expect(errors).toEqual([
      'Invalid sample_rate field',
      'Unsupported delegated_model',
      'Token quota exceeded',
      'invalid_handshake',
      "Bad event: unsupported event type ''",
      '{"type":"error","reason":"unexpected_frame","authorization":"[REDACTED]"}'
    ])

    manager.stopSession('sess-err')
  })

  it('sends realtime_asr handshake with authorization.accessToken object and audioEncoding', async () => {
    const sentFrames: Array<Record<string, unknown>> = []
    const listeners = new Map<string, Array<(event?: unknown) => void>>()

    class FakeWebSocket {
      static OPEN = 1
      static CLOSING = 2
      static CLOSED = 3
      readyState = 1

      constructor(public url: string) {
        queueMicrotask(() => {
          for (const fn of listeners.get('open') ?? []) fn()
        })
      }

      addEventListener(event: string, fn: (event?: unknown) => void) {
        const list = listeners.get(event) ?? []
        list.push(fn)
        listeners.set(event, list)
      }

      send(data: string) {
        sentFrames.push(JSON.parse(data) as Record<string, unknown>)
      }

      close() {
        this.readyState = 3
        for (const fn of listeners.get('close') ?? []) fn()
      }
    }

    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket)

    const client = new MetaHttpClient({
      secretProvider: { withApiKey: (fn) => fn('test-secret-key') }
    })
    const manager = new RealtimeVoiceManager(client, 'wss://example.test/v1')

    await manager.startSession(
      {
        projectId: 'proj-1',
        sessionId: 'sess-asr',
        modelId: 'muse-voice-transcribe-1.0',
        mode: 'realtime_asr',
        sampleRate: 16000,
        language: 'en'
      },
      'run-asr',
      'audio',
      {
        onState: () => {},
        onTranscript: () => {},
        onAudio: () => {},
        onError: () => {},
        onClose: () => {}
      }
    )

    expect(sentFrames[0]).toEqual({
      model: 'muse-voice-transcribe-1.0',
      authorization: {
        accessToken: 'Bearer test-secret-key'
      },
      audioEncoding: 'PCM_16KHZ',
      language: 'en'
    })

    manager.stopSession('sess-asr')
  })

  it('includes session.delegation and delegation_instructions in handshake, emits onDelegation on conversation.delegation.created, and sends delegation_output + response.create', async () => {
    const sentFrames: Array<Record<string, unknown>> = []
    const listeners = new Map<string, Array<(event?: unknown) => void>>()

    class FakeWebSocket {
      static OPEN = 1
      static CLOSING = 2
      static CLOSED = 3
      readyState = 1

      constructor(public url: string) {
        queueMicrotask(() => {
          for (const fn of listeners.get('open') ?? []) fn()
        })
      }

      addEventListener(event: string, fn: (event?: unknown) => void) {
        const list = listeners.get(event) ?? []
        list.push(fn)
        listeners.set(event, list)
      }

      send(data: string) {
        sentFrames.push(JSON.parse(data) as Record<string, unknown>)
      }

      close() {
        this.readyState = 3
        for (const fn of listeners.get('close') ?? []) fn()
      }
    }

    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket)

    const client = new MetaHttpClient({
      secretProvider: { withApiKey: (fn) => fn('test-secret-key') }
    })
    const manager = new RealtimeVoiceManager(client, 'wss://example.test/v1')
    const delegations: string[] = []

    await manager.startSession(
      {
        projectId: 'proj-1',
        sessionId: 'sess-del',
        modelId: 'muse-realtime-voice-1.0',
        mode: 'realtime_voice',
        delegation: { type: 'CLIENT' },
        delegationInstructions: 'Delegate image and video generation to Mixed Spark.'
      },
      'run-del',
      'audio',
      {
        onState: () => {},
        onTranscript: () => {},
        onAudio: () => {},
        onDelegation: (id) => delegations.push(id),
        onError: () => {},
        onClose: () => {}
      }
    )

    expect(sentFrames[0]).toMatchObject({
      model: 'muse-realtime-voice-1.0',
      session: {
        delegation: { type: 'CLIENT' },
        delegation_instructions: 'Delegate image and video generation to Mixed Spark.'
      }
    })

    // Simulate incoming session.created -> transitions to connected
    for (const fn of listeners.get('message') ?? []) {
      fn({
        data: JSON.stringify({
          event_id: 'evt_srv_0',
          type: 'session.created',
          message: { type: 'session.created' }
        })
      })
    }

    expect(delegations).toEqual([])
    for (const fn of listeners.get('message') ?? []) {
      fn({
        data: JSON.stringify({
          type: 'conversation.delegation.created',
          message: {
            type: 'conversation.delegation.created',
            delegation_id: 'del_abc123'
          }
        })
      })
    }

    expect(delegations).toEqual(['del_abc123'])

    expect(
      manager.sendDelegationOutput('sess-del', 'del_abc123', 'Generated 1 image of a dog playing basketball.')
    ).toBe(true)

    expect(sentFrames.slice(1)).toEqual([
      {
        event_id: expect.stringMatching(/^evt_[0-9a-f]{32}$/),
        type: 'conversation.item.create',
        message: {
          type: 'conversation.item.create',
          item: {
            type: 'commentary',
            role: 'delegation_output',
            delegation_id: 'del_abc123',
            content: [
              {
                type: 'input_text',
                text: 'Generated 1 image of a dog playing basketball.'
              }
            ]
          }
        }
      },
      {
        event_id: expect.stringMatching(/^evt_[0-9a-f]{32}$/),
        type: 'response.create',
        message: {
          type: 'response.create'
        }
      }
    ])

    manager.stopSession('sess-del')
  })
})
