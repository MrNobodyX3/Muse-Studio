import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MetaHttpClient } from '../src/main/api/httpClient'
import { transcribeBatch } from '../src/main/api/voiceApi'
import type { AssetRef } from '../src/shared/types'

describe('voiceApi transcribeBatch', () => {
  const tempDirs: string[] = []

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('sends multipart FormData with model, file, language, and diarize', async () => {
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
      params: { language: 'en', diarize: true }
    })

    expect(res.endpoint).toBe('/v1/asr/transcribe')
    expect(res.text).toBe('Hello world')
    expect(res.usage.audioMinutes).toBe(0.5)

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(init.body instanceof FormData).toBe(true)
    const form = init.body as FormData
    expect(form.get('model')).toBe('muse-voice-transcribe-1.0')
    expect(form.get('language')).toBe('en')
    expect(form.get('diarize')).toBe('true')
    const file = form.get('file') as File
    expect(file.name).toBe('clip.wav')
  })
})
