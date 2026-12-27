import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MetaHttpClient } from '../src/main/api/httpClient'
import { runChatCompletionsStream, runResponsesStream } from '../src/main/api/reasoningApi'
import type { AssetRef } from '../src/shared/types'

function makeAsset(id: string, modality: AssetRef['modality'], filename: string, mimeType: string): AssetRef {
  return {
    id,
    projectId: 'proj-1',
    kind: 'reference',
    modality,
    filename,
    relativePath: `references/${filename}`,
    mimeType,
    sizeBytes: 10,
    sha256: 'abc',
    createdAt: '2026-12-24T00:00:00.000Z',
    url: `muse-asset://proj-1/${id}`
  }
}

describe('reasoningApi attachment payloads', () => {
  const tempDirs: string[] = []

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('encodes image, video, audio, pdf, and text attachments for /v1/chat/completions', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'muse-reason-chat-'))
    tempDirs.push(dir)

    const imgPath = join(dir, 'img.png')
    const vidPath = join(dir, 'vid.mp4')
    const audPath = join(dir, 'aud.wav')
    const pdfPath = join(dir, 'doc.pdf')
    const txtPath = join(dir, 'note.txt')

    await Promise.all([
      writeFile(imgPath, Buffer.from('img')),
      writeFile(vidPath, Buffer.from('vid')),
      writeFile(audPath, Buffer.from('aud')),
      writeFile(pdfPath, Buffer.from('pdf')),
      writeFile(txtPath, 'hello attachment')
    ])

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'chat-1',
          choices: [{ message: { content: 'ok' } }],
          usage: { prompt_tokens: 10, completion_tokens: 5 }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    )
    const client = new MetaHttpClient({
      secretProvider: { withApiKey: (fn) => fn('test-key') },
      fetchImpl: fetchMock as unknown as typeof fetch
    })

    const res = await runChatCompletionsStream(client, {
      modelId: 'muse-wonder-1.0',
      prompt: 'Analyze all attachments',
      params: { reasoningEffort: 'high', systemPrompt: 'Be concise' },
      assets: [
        { asset: makeAsset('1', 'image', 'img.png', 'image/png'), absolutePath: imgPath },
        { asset: makeAsset('2', 'video', 'vid.mp4', 'video/mp4'), absolutePath: vidPath },
        { asset: makeAsset('3', 'audio', 'aud.wav', 'audio/wav'), absolutePath: audPath },
        { asset: makeAsset('4', 'pdf', 'doc.pdf', 'application/pdf'), absolutePath: pdfPath },
        { asset: makeAsset('5', 'text', 'note.txt', 'text/plain'), absolutePath: txtPath }
      ]
    })

    expect(res.endpoint).toBe('/v1/chat/completions')
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    const body = JSON.parse(init.body as string) as {
      model: string
      reasoning_effort: string
      messages: Array<{ role: string; content: unknown }>
    }
    expect(body.model).toBe('muse-wonder-1.0')
    expect(body.reasoning_effort).toBe('high')
    const userContent = body.messages[1].content as Array<Record<string, unknown>>
    expect(userContent.map((p) => p.type)).toEqual([
      'image_url',
      'video_url',
      'input_audio',
      'file',
      'text',
      'text'
    ])
  })

  it('encodes image, video, audio, pdf, and text attachments for /v1/responses', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'muse-reason-resp-'))
    tempDirs.push(dir)

    const imgPath = join(dir, 'img.png')
    const vidPath = join(dir, 'vid.mp4')
    const audPath = join(dir, 'aud.wav')
    const pdfPath = join(dir, 'doc.pdf')
    const txtPath = join(dir, 'note.txt')

    await Promise.all([
      writeFile(imgPath, Buffer.from('img')),
      writeFile(vidPath, Buffer.from('vid')),
      writeFile(audPath, Buffer.from('aud')),
      writeFile(pdfPath, Buffer.from('pdf')),
      writeFile(txtPath, 'hello attachment')
    ])

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'resp-1',
          output_text: 'ok',
          usage: { input_tokens: 10, output_tokens: 5 }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    )
    const client = new MetaHttpClient({
      secretProvider: { withApiKey: (fn) => fn('test-key') },
      fetchImpl: fetchMock as unknown as typeof fetch
    })

    const res = await runResponsesStream(client, {
      modelId: 'muse-spark-1.3',
      prompt: 'Analyze all attachments',
      params: { reasoningEffort: 'medium', systemPrompt: 'Be concise' },
      assets: [
        { asset: makeAsset('1', 'image', 'img.png', 'image/png'), absolutePath: imgPath },
        { asset: makeAsset('2', 'video', 'vid.mp4', 'video/mp4'), absolutePath: vidPath },
        { asset: makeAsset('3', 'audio', 'aud.wav', 'audio/wav'), absolutePath: audPath },
        { asset: makeAsset('4', 'pdf', 'doc.pdf', 'application/pdf'), absolutePath: pdfPath },
        { asset: makeAsset('5', 'text', 'note.txt', 'text/plain'), absolutePath: txtPath }
      ]
    })

    expect(res.endpoint).toBe('/v1/responses')
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    const body = JSON.parse(init.body as string) as {
      model: string
      reasoning: { effort: string }
      input: Array<{ role: string; content: Array<Record<string, unknown>> }>
    }
    expect(body.model).toBe('muse-spark-1.3')
    expect(body.reasoning).toEqual({ effort: 'medium' })
    expect(body.input[0].content.map((p) => p.type)).toEqual([
      'input_image',
      'input_file',
      'input_audio',
      'input_file',
      'input_text',
      'input_text'
    ])
  })

  it('uses max_completion_tokens instead of max_tokens and detects audio/mpeg as mp3', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'muse-reason-opts-'))
    tempDirs.push(dir)
    const mp3Path = join(dir, 'clip.mp3')
    await writeFile(mp3Path, Buffer.from('mp3bytes'))

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'chat-2',
          choices: [{ message: { content: 'done' } }],
          usage: { prompt_tokens: 4, completion_tokens: 2 }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    )
    const client = new MetaHttpClient({
      secretProvider: { withApiKey: (fn) => fn('test-key') },
      fetchImpl: fetchMock as unknown as typeof fetch
    })

    await runChatCompletionsStream(client, {
      modelId: 'muse-wonder-1.0',
      prompt: 'Transcribe',
      params: { maxTokens: 256 },
      assets: [{ asset: makeAsset('1', 'audio', 'clip.mp3', 'audio/mpeg'), absolutePath: mp3Path }]
    })

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    const body = JSON.parse(init.body as string) as {
      max_completion_tokens?: number
      max_tokens?: number
      messages: Array<{ content: Array<{ input_audio?: { format?: string } }> }>
    }
    expect(body.max_completion_tokens).toBe(256)
    expect(body.max_tokens).toBeUndefined()
    expect(body.messages[0].content[0].input_audio?.format).toBe('mp3')
  })
})
