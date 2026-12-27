import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MetaHttpClient } from '../src/main/api/httpClient'
import { runSegmentation } from '../src/main/api/segmentApi'
import type { AssetRef } from '../src/shared/types'

describe('runSegmentation', () => {
  const tempDirs: string[] = []

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('sends a plain noun phrase input_text alongside input_image when no geometric prompts are set', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'muse-seg-test-'))
    tempDirs.push(dir)
    const imgPath = join(dir, 'street.png')
    await writeFile(imgPath, Buffer.from('fake-street-png'))

    const asset: AssetRef = {
      id: 'asset-seg-1',
      projectId: 'proj-1',
      kind: 'reference',
      modality: 'image',
      filename: 'street.png',
      relativePath: 'references/street.png',
      mimeType: 'image/png',
      sizeBytes: 15,
      sha256: 'ghi',
      createdAt: '2026-12-24T00:00:00.000Z',
      url: 'muse-asset://proj-1/asset-seg-1'
    }

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ segments: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    )
    const client = new MetaHttpClient({
      secretProvider: { withApiKey: (fn) => fn('test-key') },
      fetchImpl: fetchMock as unknown as typeof fetch
    })

    await runSegmentation(client, {
      modelId: 'sam-3.1',
      prompt: 'yellow school bus',
      sourceAsset: { asset, absolutePath: imgPath }
    })

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    const parsed = JSON.parse(init.body as string) as {
      model: string
      input: Array<{ role: string; content: Array<Record<string, unknown>> }>
    }
    expect(parsed.model).toBe('sam-3.1')
    expect(parsed.input[0].content[0]).toEqual({
      type: 'input_text',
      text: 'yellow school bus'
    })
    expect(parsed.input[0].content[1]).toEqual({
      type: 'input_image',
      image_url: `data:image/png;base64,${Buffer.from('fake-street-png').toString('base64')}`
    })
  })

  it('uploads video via /v1/files, sends stream:true SSE request, and enforces min 50 video frames in usage', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'muse-seg-vid-'))
    tempDirs.push(dir)
    const vidPath = join(dir, 'clip.mp4')
    await writeFile(vidPath, Buffer.from('fake-video'))

    const asset: AssetRef = {
      id: 'asset-seg-vid',
      projectId: 'proj-1',
      kind: 'reference',
      modality: 'video',
      filename: 'clip.mp4',
      relativePath: 'references/clip.mp4',
      mimeType: 'video/mp4',
      sizeBytes: 10,
      sha256: 'jkl',
      createdAt: '2026-12-24T00:00:00.000Z',
      url: 'muse-asset://proj-1/asset-seg-vid'
    }

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'file_vid_123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(
          'data: {"output_text":"<0f> label=runner [10,20,30,40]"}\n\ndata: [DONE]\n\n',
          {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' }
          }
        )
      )
    const client = new MetaHttpClient({
      secretProvider: { withApiKey: (fn) => fn('test-key') },
      fetchImpl: fetchMock as unknown as typeof fetch
    })

    const res = await runSegmentation(client, {
      modelId: 'sam-3.1',
      prompt: 'runner',
      params: {
        points: [{ x: 10, y: 20, label: 1 }],
        boxes: [{ x1: 0, y1: 0, x2: 50, y2: 50 }],
        frameCount: 25
      },
      sourceAsset: { asset, absolutePath: vidPath }
    })

    expect(res.usage.samVideoFrames).toBe(50)
    expect(res.payload.segments).toEqual([
      { label: 'runner', frameIndex: 0, bbox: [10, 20, 30, 40] }
    ])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const [uploadUrl] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(uploadUrl).toContain('/files')
    const [, init] = fetchMock.mock.calls[1] as [string, RequestInit]
    const parsed = JSON.parse(init.body as string) as {
      stream?: boolean
      input: Array<{ content: Array<Record<string, unknown>> }>
    }
    expect(parsed.stream).toBe(true)
    const descriptor = JSON.parse(parsed.input[0].content[0].text as string) as Record<string, unknown>
    expect(descriptor.text_prompts).toEqual(['runner'])
    expect(descriptor.points).toEqual([{ x: 10, y: 20, label: 1 }])
    expect(descriptor.boxes).toEqual([{ x1: 0, y1: 0, x2: 50, y2: 50 }])
    expect(descriptor.frame_count).toBe(25)
    expect(parsed.input[0].content[1]).toEqual({
      type: 'input_file',
      file_id: 'file_vid_123'
    })
  })
})
