import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const runReasoningMock = vi.fn()

vi.mock('../src/main/api/reasoningApi', () => ({
  runReasoning: (...args: unknown[]) => runReasoningMock(...args)
}))

import {
  buildMixedVoiceInstructions,
  MixedChatOrchestrator
} from '../src/main/mixed/mixedChatOrchestrator'
import { MixedChatStore } from '../src/main/mixed/mixedChatStore'
import type { RunOrchestrator } from '../src/main/runs/runOrchestrator'
import type { AssetManager } from '../src/main/workspace/assetManager'
import type { ProjectManager } from '../src/main/workspace/projectManager'

describe('MixedChatOrchestrator background generations', () => {
  let tempDir: string | null = null

  afterEach(async () => {
    runReasoningMock.mockReset()
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true })
      tempDir = null
    }
  })

  it('does not cancel earlier turn generations when sending a new message and preserves both on disk', async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'muse-mixed-orch-'))
    const fakeProjectManager = {
      getProjectRoot: (id: string) => (id === 'proj-1' ? tempDir : null)
    } as unknown as ProjectManager
    const store = new MixedChatStore(fakeProjectManager)

    let releaseFirstRun!: () => void
    const firstRunGate = new Promise<void>((resolve) => {
      releaseFirstRun = resolve
    })
    let firstRunSignal: AbortSignal | undefined
    const cancelRun = vi.fn()

    const fakeRunOrchestrator = {
      httpClient: {},
      onStreamEvent: () => () => undefined,
      cancelRun,
      executeRun: vi.fn(async (req: { runId: string; prompt: string }) => {
        await firstRunGate
        return {
          runId: req.runId,
          projectId: 'proj-1',
          studioMode: 'image',
          modelId: 'muse-image-2.0',
          prompt: req.prompt,
          status: 'completed',
          outputAssetIds: ['asset-peony-1'],
          costUsd: 0.01,
          createdAt: new Date().toISOString()
        }
      })
    } as unknown as RunOrchestrator

    const fakeAssetManager = {
      listAssets: vi.fn(async () => []),
      resolveAssetAbsolutePath: vi.fn()
    } as unknown as AssetManager

    const orchestrator = new MixedChatOrchestrator({
      store,
      runOrchestrator: fakeRunOrchestrator,
      assetManager: fakeAssetManager
    })

    const chat = await orchestrator.create({ projectId: 'proj-1', title: 'Test Chat' })

    const events: Array<{ type: string; generationId?: string; status?: string }> = []
    orchestrator.onEvent((evt) => {
      events.push({
        type: evt.type,
        generationId: evt.generationId,
        status: evt.generation?.status
      })
    })

    // 1. First Spark turn returns a generation action
    runReasoningMock.mockImplementationOnce(async (_client: unknown, opts: { signal?: AbortSignal }) => {
      expect(opts.signal?.aborted).toBe(false)
      return {
        text: [
          'Generating your peony.',
          '```muse-actions',
          JSON.stringify({
            generations: [
              {
                id: 'gen-peony',
                action: 'image_generate',
                modelId: 'muse-image-2.0',
                prompt: 'Pink peony flower'
              }
            ]
          }),
          '```'
        ].join('\n'),
        reasoningText: '',
        usage: { inputTokens: 10, outputTokens: 20 }
      }
    })
    // Prompt refinement for gen-peony captures its abort signal
    runReasoningMock.mockImplementationOnce(async (_client: unknown, opts: { signal?: AbortSignal }) => {
      firstRunSignal = opts.signal
      return {
        text: 'Refined pink peony flower prompt',
        reasoningText: '',
        usage: { inputTokens: 5, outputTokens: 10 }
      }
    })
    // 2. Second Spark turn replies with plain text
    runReasoningMock.mockImplementationOnce(async () => ({
      text: 'Making a neon green Mustang next.',
      reasoningText: '',
      usage: { inputTokens: 10, outputTokens: 10 }
    }))

    await orchestrator.sendMessage({
      projectId: 'proj-1',
      chatId: chat.id,
      text: 'Show the full peony'
    })

    await vi.waitFor(() => {
      expect(fakeRunOrchestrator.executeRun).toHaveBeenCalledTimes(1)
    })

    // Send a second message while gen-peony is still running
    await orchestrator.sendMessage({
      projectId: 'proj-1',
      chatId: chat.id,
      text: 'Neon green Mustang'
    })

    await vi.waitFor(() => {
      expect(runReasoningMock).toHaveBeenCalledTimes(3)
    })

    expect(firstRunSignal?.aborted).toBe(false)
    expect(cancelRun).not.toHaveBeenCalled()

    // Let the first turn's generation finish
    releaseFirstRun()

    await vi.waitFor(() => {
      expect(
        events.some(
          (e) =>
            e.type === 'generation_update' &&
            e.generationId === 'gen-peony' &&
            e.status === 'completed'
        )
      ).toBe(true)
    })

    const saved = await store.get('proj-1', chat.id)
    expect(saved.messages).toHaveLength(4)
    expect(saved.messages[1].generations?.[0].status).toBe('completed')
    expect(saved.messages[1].generations?.[0].outputAssetIds).toEqual(['asset-peony-1'])
    expect(saved.messages[2].text).toBe('Neon green Mustang')
    expect(saved.messages[3].text).toBe('Making a neon green Mustang next.')
  })

  it('cancels in-flight generations when the chat is deleted', async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'muse-mixed-del-'))
    const fakeProjectManager = {
      getProjectRoot: (id: string) => (id === 'proj-1' ? tempDir : null)
    } as unknown as ProjectManager
    const store = new MixedChatStore(fakeProjectManager)

    let releaseRun!: () => void
    const runGate = new Promise<void>((resolve) => {
      releaseRun = resolve
    })
    const cancelRun = vi.fn()

    const fakeRunOrchestrator = {
      httpClient: {},
      onStreamEvent: () => () => undefined,
      cancelRun,
      executeRun: vi.fn(async (req: { runId: string; prompt: string }) => {
        await runGate
        return {
          runId: req.runId,
          projectId: 'proj-1',
          studioMode: 'image',
          modelId: 'muse-image-2.0',
          prompt: req.prompt,
          status: 'cancelled',
          outputAssetIds: [],
          createdAt: new Date().toISOString()
        }
      })
    } as unknown as RunOrchestrator

    const fakeAssetManager = {
      listAssets: vi.fn(async () => []),
      resolveAssetAbsolutePath: vi.fn()
    } as unknown as AssetManager

    const orchestrator = new MixedChatOrchestrator({
      store,
      runOrchestrator: fakeRunOrchestrator,
      assetManager: fakeAssetManager
    })

    const chat = await orchestrator.create({ projectId: 'proj-1', title: 'Delete Test' })

    runReasoningMock.mockResolvedValueOnce({
      text: [
        'Starting.',
        '```muse-actions',
        JSON.stringify({
          generations: [
            {
              id: 'gen-1',
              action: 'image_generate',
              modelId: 'muse-image-2.0',
              prompt: 'Test image'
            }
          ]
        }),
        '```'
      ].join('\n'),
      reasoningText: '',
      usage: { inputTokens: 1, outputTokens: 1 }
    })
    runReasoningMock.mockResolvedValueOnce({
      text: 'Refined test image',
      reasoningText: '',
      usage: { inputTokens: 1, outputTokens: 1 }
    })

    await orchestrator.sendMessage({
      projectId: 'proj-1',
      chatId: chat.id,
      text: 'Generate'
    })

    await vi.waitFor(() => {
      expect(fakeRunOrchestrator.executeRun).toHaveBeenCalledTimes(1)
    })

    await orchestrator.delete('proj-1', chat.id)
    expect(cancelRun).toHaveBeenCalledTimes(1)
    releaseRun()
  })

  it('appends completed voice turns, emits chat_updated, and builds voice instructions from chat context', async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'muse-mixed-voice-'))
    const fakeProjectManager = {
      getProjectRoot: (id: string) => (id === 'proj-1' ? tempDir : null)
    } as unknown as ProjectManager
    const store = new MixedChatStore(fakeProjectManager)

    const fakeRunOrchestrator = {
      httpClient: {},
      onStreamEvent: () => () => undefined,
      cancelRun: vi.fn()
    } as unknown as RunOrchestrator

    const fakeAssetManager = {
      listAssets: vi.fn(async () => []),
      resolveAssetAbsolutePath: vi.fn()
    } as unknown as AssetManager

    const orchestrator = new MixedChatOrchestrator({
      store,
      runOrchestrator: fakeRunOrchestrator,
      assetManager: fakeAssetManager
    })

    const chat = await orchestrator.create({
      projectId: 'proj-1',
      systemPrompt: 'Focus on product photography'
    })

    const events: Array<{ type: string; text?: string; title?: string }> = []
    orchestrator.onEvent((evt) => {
      events.push({
        type: evt.type,
        text: evt.message?.text,
        title: evt.summary?.title
      })
    })

    await orchestrator.appendVoiceTurn({
      projectId: 'proj-1',
      chatId: chat.id,
      role: 'user',
      text: 'Let us design a summer campaign'
    })
    const updated = await orchestrator.appendVoiceTurn({
      projectId: 'proj-1',
      chatId: chat.id,
      role: 'assistant',
      text: 'Sure, we can start with bright studio lighting.'
    })

    expect(updated.title).toBe('Let us design a summer campaign')
    expect(updated.messages).toHaveLength(2)
    expect(updated.messages[0].role).toBe('user')
    expect(updated.messages[1].role).toBe('assistant')
    expect(updated.messages[1].modelId).toBe('muse-realtime-voice-1.0')
    expect(events.filter((e) => e.type === 'chat_updated')).toHaveLength(2)

    const instructions = buildMixedVoiceInstructions(updated, [], 'Keep replies under 2 sentences.')
    expect(instructions).toContain('Focus on product photography')
    expect(instructions).toContain('User: Let us design a summer campaign')
    expect(instructions).toContain('Assistant: Sure, we can start with bright studio lighting.')
    expect(instructions).toContain('Keep replies under 2 sentences.')
  })
})
