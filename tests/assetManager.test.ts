import { existsSync } from 'fs'
import { mkdtemp, rm } from 'fs/promises'
import { tmpdir } from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { RenameAssetRequestSchema, RunRequestSchema } from '../src/shared/ipcSchemas'
import { AssetManager } from '../src/main/workspace/assetManager'
import type { ProjectManager } from '../src/main/workspace/projectManager'

describe('AssetManager output naming & rename', () => {
  let root: string
  let manager: AssetManager

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'muse-asset-test-'))
    manager = new AssetManager({ getProjectRoot: () => root } as unknown as ProjectManager)
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  const save = (name?: string, exact = true) =>
    manager.saveOutputBinary({
      projectId: 'p1',
      subfolder: 'images',
      extension: '.png',
      data: Buffer.from('x'),
      filenamePrefix: name,
      exactName: exact
    })

  it('uses exact sanitized outputName and dedups with -2, -3', async () => {
    const a = await save('Hero Shot/../1')
    const b = await save('Hero Shot/../1')
    const c = await save('Hero Shot/../1')
    expect(a.filename).toMatch(/^[\w.-]+\.png$/)
    expect(a.filename).not.toMatch(/[\\/]/)
    const base = a.filename.replace('.png', '')
    expect(b.filename).toBe(`${base}-2.png`)
    expect(c.filename).toBe(`${base}-3.png`)
  })

  it('keeps random suffix when exactName is not set', async () => {
    const a = await save('shot', false)
    expect(a.filename).toMatch(/^shot-[0-9a-f]{8}\.png$/)
  })

  it('renames a file on disk and in the index, keeping the extension', async () => {
    const a = await save('first')
    const renamed = await manager.renameAsset('p1', a.id, 'my cool name')
    expect(renamed.filename).toBe('my-cool-name.png')
    expect(renamed.relativePath).toBe('outputs/images/my-cool-name.png')
    expect(existsSync(path.join(root, 'outputs', 'images', 'my-cool-name.png'))).toBe(true)
    expect(existsSync(path.join(root, a.relativePath))).toBe(false)
    const listed = await manager.getAsset('p1', a.id)
    expect(listed?.filename).toBe('my-cool-name.png')
  })

  it('rejects traversal and name collisions', async () => {
    const a = await save('one')
    const b = await save('two')
    await expect(manager.renameAsset('p1', a.id, '../evil')).rejects.toThrow(/Invalid/)
    await expect(manager.renameAsset('p1', a.id, 'sub/dir')).rejects.toThrow(/Invalid/)
    await expect(manager.renameAsset('p1', a.id, b.filename)).rejects.toMatchObject({
      code: 'CONFLICT'
    })
  })

  it('validates schemas', () => {
    expect(RenameAssetRequestSchema.safeParse({ projectId: 'p', assetId: 'a', newName: ' ' }).success).toBe(false)
    expect(
      RunRequestSchema.parse({
        projectId: 'p',
        studioMode: 'image',
        modelId: 'muse-image-2.0',
        prompt: 'x',
        inputAssetIds: [],
        outputName: 'hero-1'
      }).outputName
    ).toBe('hero-1')
  })

  it('round-trips originalPrompt, enhancedPrompt, promptReasoningModelId, and remoteVideoId', async () => {
    const originalPrompt = 'A detailed cinematic shot '.repeat(20).trim()
    const enhancedPrompt = 'Ultra-detailed 35mm film still with dramatic rim lighting '.repeat(12).trim()
    const saved = await manager.saveOutputBinary({
      projectId: 'p1',
      subfolder: 'video',
      extension: '.mp4',
      data: Buffer.from('video-bytes'),
      modality: 'video',
      metadata: {
        modelId: 'muse-video-2.0',
        prompt: enhancedPrompt,
        originalPrompt,
        enhancedPrompt,
        promptReasoningModelId: 'muse-spark-1.3',
        remoteVideoId: 'job-abc-123'
      }
    })

    const listed = await manager.getAsset('p1', saved.id)
    expect(listed?.metadata?.originalPrompt).toBe(originalPrompt)
    expect(listed?.metadata?.enhancedPrompt).toBe(enhancedPrompt)
    expect(listed?.metadata?.promptReasoningModelId).toBe('muse-spark-1.3')
    expect(listed?.metadata?.remoteVideoId).toBe('job-abc-123')
  })
})
