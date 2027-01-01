import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MetaHttpClient } from '../src/main/api/httpClient'
import { createVideoJob, editImages, generateImages, listVideoJobs, resolveImageSize } from '../src/main/api/mediaApi'
import type { AssetRef } from '../src/shared/types'

describe('createVideoJob', () => {
  const tempDirs: string[] = []

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('sends valid JSON with duration, ratio, and resolution (omitting aspect_ratio)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: 'vid-1', status: 'queued' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    )
    const client = new MetaHttpClient({
      secretProvider: { withApiKey: (fn) => fn('test-key') },
      fetchImpl: fetchMock as unknown as typeof fetch
    })

    const res = await createVideoJob(client, {
      modelId: 'muse-video-2.0',
      prompt: 'A drone shot over snowy mountains at sunrise',
      params: { durationSeconds: 8, aspectRatio: '16:9', resolution: '720p' }
    })

    expect(res.id).toBe('vid-1')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    const headers = new Headers(init.headers)
    expect(headers.get('content-type')).toBe('application/json')
    expect(typeof init.body).toBe('string')
    const parsed = JSON.parse(init.body as string) as Record<string, unknown>
    expect(parsed).toEqual({
      model: 'muse-video-2.0',
      prompt: 'A drone shot over snowy mountains at sunrise',
      duration: 8,
      ratio: '16:9',
      resolution: '720p'
    })
    expect(parsed.aspect_ratio).toBeUndefined()
  })

  it('sends application/json (not multipart FormData) when input assets are attached', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'muse-video-test-'))
    tempDirs.push(dir)
    const imgPath = join(dir, 'frame.png')
    await writeFile(imgPath, Buffer.from('fake-png-bytes'))

    const asset: AssetRef = {
      id: 'asset-1',
      projectId: 'proj-1',
      kind: 'reference',
      modality: 'image',
      filename: 'frame.png',
      relativePath: 'references/frame.png',
      mimeType: 'image/png',
      sizeBytes: 14,
      sha256: 'abc',
      createdAt: '2026-12-24T00:00:00.000Z',
      url: 'muse-asset://proj-1/asset-1'
    }

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: 'vid-2', status: 'queued' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    )
    const client = new MetaHttpClient({
      secretProvider: { withApiKey: (fn) => fn('test-key') },
      fetchImpl: fetchMock as unknown as typeof fetch
    })

    await createVideoJob(client, {
      modelId: 'muse-video-2.0',
      prompt: 'Animate @frame.png gently',
      params: { durationSeconds: 5, aspectRatio: '16:9' },
      inputAssets: [{ asset, absolutePath: imgPath }]
    })

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    const headers = new Headers(init.headers)
    expect(headers.get('content-type')).toBe('application/json')
    expect(init.body instanceof FormData).toBe(false)
    const parsed = JSON.parse(init.body as string) as Record<string, unknown>
    expect(parsed.reference_images).toEqual([
      { image_url: `data:image/png;base64,${Buffer.from('fake-png-bytes').toString('base64')}` }
    ])
    expect(parsed.input_reference).toBeUndefined()
    expect(parsed.ratio).toBe('16:9')
  })

  it('sends previous_video in extend mode and keeps extra videos in reference_videos', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'muse-video-extend-'))
    tempDirs.push(dir)
    const srcPath = join(dir, 'source.mp4')
    const refPath = join(dir, 'style.mp4')
    await writeFile(srcPath, Buffer.from('source-video-bytes'))
    await writeFile(refPath, Buffer.from('ref-video-bytes'))

    const srcAsset: AssetRef = {
      id: 'vid-src',
      projectId: 'proj-1',
      kind: 'output',
      modality: 'video',
      filename: 'source.mp4',
      relativePath: 'outputs/video/source.mp4',
      mimeType: 'video/mp4',
      sizeBytes: 18,
      sha256: 'src',
      createdAt: '2026-12-24T00:00:00.000Z',
      url: 'muse-asset://proj-1/vid-src',
      metadata: { durationSec: 5 }
    }
    const refAsset: AssetRef = {
      id: 'vid-ref',
      projectId: 'proj-1',
      kind: 'reference',
      modality: 'video',
      filename: 'style.mp4',
      relativePath: 'references/style.mp4',
      mimeType: 'video/mp4',
      sizeBytes: 15,
      sha256: 'ref',
      createdAt: '2026-12-24T00:00:00.000Z',
      url: 'muse-asset://proj-1/vid-ref'
    }

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: 'vid-ext-1', status: 'queued' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    )
    const client = new MetaHttpClient({
      secretProvider: { withApiKey: (fn) => fn('test-key') },
      fetchImpl: fetchMock as unknown as typeof fetch
    })

    await createVideoJob(client, {
      modelId: 'muse-video-2.0',
      prompt: 'Continue the camera pan smoothly',
      params: { mode: 'extend', extendFromAssetId: 'vid-src', durationSeconds: 6, aspectRatio: '16:9' },
      inputAssets: [
        { asset: refAsset, absolutePath: refPath },
        { asset: srcAsset, absolutePath: srcPath }
      ]
    })

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    const parsed = JSON.parse(init.body as string) as Record<string, unknown>
    expect(parsed.previous_video).toEqual({
      video_url: `data:video/mp4;base64,${Buffer.from('source-video-bytes').toString('base64')}`
    })
    expect(parsed.reference_videos).toEqual([
      { video_url: `data:video/mp4;base64,${Buffer.from('ref-video-bytes').toString('base64')}` }
    ])
  })

  it('editImages sends JSON images[] with image_url data URLs (not FormData)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'muse-image-test-'))
    tempDirs.push(dir)
    const imgPath = join(dir, 'cat.png')
    await writeFile(imgPath, Buffer.from('fake-cat-png'))

    const asset: AssetRef = {
      id: 'asset-img-1',
      projectId: 'proj-1',
      kind: 'reference',
      modality: 'image',
      filename: 'cat.png',
      relativePath: 'references/cat.png',
      mimeType: 'image/png',
      sizeBytes: 12,
      sha256: 'def',
      createdAt: '2026-12-24T00:00:00.000Z',
      url: 'muse-asset://proj-1/asset-img-1'
    }

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ data: [{ b64_json: Buffer.from('out').toString('base64') }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    )
    const client = new MetaHttpClient({
      secretProvider: { withApiKey: (fn) => fn('test-key') },
      fetchImpl: fetchMock as unknown as typeof fetch
    })

    const res = await editImages(client, {
      modelId: 'muse-image-2.0',
      prompt: 'Put @Image1 on a sunlit beach',
      inputImages: [{ asset, absolutePath: imgPath }]
    })

    expect(res.endpoint).toBe('/v1/images/edits')
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    const headers = new Headers(init.headers)
    expect(headers.get('content-type')).toBe('application/json')
    expect(init.body instanceof FormData).toBe(false)
    const parsed = JSON.parse(init.body as string) as Record<string, unknown>
    expect(parsed.images).toEqual([
      { image_url: `data:image/png;base64,${Buffer.from('fake-cat-png').toString('base64')}` }
    ])
    expect(parsed.aspect_ratio).toBeUndefined()
  })

  it('generateImages sends JSON payload and parses b64_json output', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [{ b64_json: Buffer.from('gen-img').toString('base64'), revised_prompt: 'refined' }]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    )
    const client = new MetaHttpClient({
      secretProvider: { withApiKey: (fn) => fn('test-key') },
      fetchImpl: fetchMock as unknown as typeof fetch
    })

    const res = await generateImages(client, {
      modelId: 'muse-image-2.0',
      prompt: 'A neon skyline',
      params: { size: '1280x720', aspectRatio: '16:9', count: 1, quality: 'high' }
    })

    expect(res.endpoint).toBe('/v1/images/generations')
    expect(res.images).toHaveLength(1)
    expect(res.images[0].revisedPrompt).toBe('refined')
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(JSON.parse(init.body as string)).toEqual({
      model: 'muse-image-2.0',
      prompt: 'A neon skyline',
      response_format: 'b64_json',
      size: '1280x720',
      n: 1
    })
  })

  it('maps aspectRatio (including 21:9 and auto) to size, never sends aspect_ratio, and omits quality for muse-image-2.0', async () => {
    const fetchMock = vi.fn().mockImplementation(
      async () =>
        new Response(
          JSON.stringify({ data: [{ b64_json: Buffer.from('x').toString('base64') }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
    )
    const client = new MetaHttpClient({
      secretProvider: { withApiKey: (fn) => fn('test-key') },
      fetchImpl: fetchMock as unknown as typeof fetch
    })

    await generateImages(client, {
      modelId: 'muse-image-2.0',
      prompt: 'wide',
      params: { size: '1024x1024', aspectRatio: '16:9', quality: 'auto' }
    })
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    const body = JSON.parse(init.body as string) as Record<string, unknown>
    expect(body.size).toBe('1344x768')
    expect(body.aspect_ratio).toBeUndefined()
    expect(body.quality).toBeUndefined()

    expect(resolveImageSize({ aspectRatio: '9:16' })).toBe('768x1344')
    expect(resolveImageSize({ aspectRatio: '4:3' })).toBe('1152x896')
    expect(resolveImageSize({ aspectRatio: '3:4' })).toBe('896x1152')
    expect(resolveImageSize({ aspectRatio: '21:9' })).toBe('1344x576')
    expect(resolveImageSize({ aspectRatio: 'auto' })).toBe('auto')
    expect(resolveImageSize({ size: '1536x1024', aspectRatio: '1:1' })).toBe('1536x1024')
  })

  it('rejects more than 5 reference audios before calling fetch', async () => {
    const fetchMock = vi.fn()
    const client = new MetaHttpClient({
      secretProvider: { withApiKey: (fn) => fn('test-key') },
      fetchImpl: fetchMock as unknown as typeof fetch
    })

    const audioInputs = Array.from({ length: 6 }, (_, i) => ({
      asset: {
        id: `aud-${i}`,
        projectId: 'proj-1',
        kind: 'reference' as const,
        modality: 'audio' as const,
        filename: `clip-${i}.wav`,
        relativePath: `references/clip-${i}.wav`,
        mimeType: 'audio/wav',
        sizeBytes: 100,
        sha256: `sha-${i}`,
        createdAt: '2026-12-24T00:00:00.000Z',
        url: `muse-asset://proj-1/aud-${i}`
      },
      absolutePath: `/nonexistent/clip-${i}.wav`
    }))

    await expect(
      createVideoJob(client, {
        modelId: 'muse-video-2.0',
        prompt: 'Too many audio clips',
        inputAssets: audioInputs
      })
    ).rejects.toThrow(/at most 5 reference audios/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('listVideoJobs sends GET /v1/videos with limit, order, and cursor query params', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [{ id: 'vid-1', status: 'completed' }], has_more: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    )
    const client = new MetaHttpClient({
      secretProvider: { withApiKey: (fn) => fn('test-key') },
      fetchImpl: fetchMock as unknown as typeof fetch
    })

    const res = await listVideoJobs(client, { limit: 10, order: 'desc', cursor: 'cur-1' })
    expect(res.data).toHaveLength(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toContain('/v1/videos?limit=10&order=desc&cursor=cur-1')
    expect(init.method).toBe('GET')
  })
})
