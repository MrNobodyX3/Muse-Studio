import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBuiltinModel } from '../src/shared/modelCatalog'
import { RunRequestSchema } from '../src/shared/ipcSchemas'
import type { AssetRef, RunRequest, RunStreamEvent } from '../src/shared/types'
import {
  buildPromptRefinementSystemPrompt,
  isNonReasoningTarget,
  sanitizeRefinedPrompt
} from '../src/main/runs/promptRefiner'

const mockRunReasoning = vi.fn()
const mockGenerateImages = vi.fn()
const mockEditImages = vi.fn()

vi.mock('../src/main/api/reasoningApi', () => ({
  runReasoning: (...args: unknown[]) => mockRunReasoning(...args)
}))

vi.mock('../src/main/api/mediaApi', () => ({
  generateImages: (...args: unknown[]) => mockGenerateImages(...args),
  editImages: (...args: unknown[]) => mockEditImages(...args),
  generateVideoWithPolling: vi.fn()
}))

import { RunOrchestrator } from '../src/main/runs/runOrchestrator'

describe('promptRefiner', () => {
  describe('isNonReasoningTarget', () => {
    it('returns true for non-reasoning studios and models', () => {
      expect(isNonReasoningTarget('image', getBuiltinModel('muse-image-2.0'))).toBe(true)
      expect(isNonReasoningTarget('video', getBuiltinModel('muse-video-2.0'))).toBe(true)
      expect(isNonReasoningTarget('voice', getBuiltinModel('muse-voice-transcribe-1.0'))).toBe(true)
      expect(isNonReasoningTarget('segment', getBuiltinModel('sam-3.1'))).toBe(true)
    })

    it('returns false for reasoning studio or reasoning capability model', () => {
      expect(isNonReasoningTarget('reasoning', getBuiltinModel('muse-spark-1.3'))).toBe(false)
      expect(isNonReasoningTarget('image', getBuiltinModel('muse-spark-1.3'))).toBe(false)
    })
  })

  describe('buildPromptRefinementSystemPrompt', () => {
    const baseRequest: RunRequest = {
      projectId: 'proj-1',
      studioMode: 'image',
      modelId: 'muse-image-2.0',
      prompt: 'a cozy cabin',
      inputAssetIds: []
    }

    it('includes strict prompt-only rules and image guidance', () => {
      const prompt = buildPromptRefinementSystemPrompt({
        studioMode: 'image',
        targetModelId: 'muse-image-2.0',
        targetModel: getBuiltinModel('muse-image-2.0'),
        request: { ...baseRequest, image: { aspectRatio: '16:9', quality: 'high' } },
        inputAssetCount: 0
      })

      expect(prompt).toContain('Target model: Muse Image 2.0 (muse-image-2.0)')
      expect(prompt).toContain('aspect ratio 16:9')
      expect(prompt).toContain('User prompt: (provided in user message)')
      expect(prompt).toContain('Reference material: None')
      expect(prompt).toContain('Output ONLY the final refined prompt text itself.')
      expect(prompt).toContain('Here is your prompt:')
      expect(prompt).toContain('markdown code fences')
      expect(prompt).toContain('<attachment_rules>')
      expect(prompt).toContain('@filename')
      expect(prompt).toContain('do NOT invent unattached filenames')
      expect(prompt).toContain('<runtime_context>')
    })

    it('includes video, voice, and segment modality guidance', () => {
      const videoPrompt = buildPromptRefinementSystemPrompt({
        studioMode: 'video',
        targetModelId: 'muse-video-2.0',
        targetModel: getBuiltinModel('muse-video-2.0'),
        request: { ...baseRequest, studioMode: 'video', modelId: 'muse-video-2.0', video: { durationSeconds: 8 } },
        userPrompt: 'a drone flyover',
        inputAssetCount: 0
      })
      expect(videoPrompt).toContain('8s duration')
      expect(videoPrompt).toContain('camera movement')
      expect(videoPrompt).toContain('User prompt: a drone flyover')
      expect(videoPrompt).toContain('Reference material: None')

      const voicePrompt = buildPromptRefinementSystemPrompt({
        studioMode: 'voice',
        targetModelId: 'muse-voice-transcribe-1.0',
        targetModel: getBuiltinModel('muse-voice-transcribe-1.0'),
        request: { ...baseRequest, studioMode: 'voice', modelId: 'muse-voice-transcribe-1.0' },
        inputAssetCount: 1
      })
      expect(voicePrompt).toContain('voice/audio')
      expect(voicePrompt).toContain('dialogue or spoken/voice text')
      expect(voicePrompt).toContain('as close as possible')
      expect(voicePrompt).toContain('Reference material: 1 attached asset(s)')

      const segmentPrompt = buildPromptRefinementSystemPrompt({
        studioMode: 'segment',
        targetModelId: 'sam-3.1',
        targetModel: getBuiltinModel('sam-3.1'),
        request: { ...baseRequest, studioMode: 'segment', modelId: 'sam-3.1' },
        inputAssetCount: 1,
        inputAssetNames: ['dog.png']
      })
      expect(segmentPrompt).toContain('SAM 3.1')
      expect(segmentPrompt).toContain('noun phrase')
      expect(segmentPrompt).toContain('Reference material: Attached assets: dog.png')
      expect(segmentPrompt).toContain('Attached input assets: dog.png.')
      expect(segmentPrompt).toContain('@filename')
      expect(segmentPrompt).toContain('do NOT invent unattached filenames')
    })
  })

  describe('sanitizeRefinedPrompt', () => {
    it('strips markdown code fences, lead-in labels, and surrounding quotes', () => {
      expect(sanitizeRefinedPrompt('  "A misty pine forest at dawn"  ')).toBe(
        'A misty pine forest at dawn'
      )
      expect(
        sanitizeRefinedPrompt("```text\nHere is your prompt: 'Cyberpunk alley in rain'\n```")
      ).toBe('Cyberpunk alley in rain')
      expect(sanitizeRefinedPrompt('Refined prompt:\n“Golden hour desert dunes”')).toBe(
        'Golden hour desert dunes'
      )
      expect(sanitizeRefinedPrompt('Prompt: red sports car, pedestrian on sidewalk')).toBe(
        'red sports car, pedestrian on sidewalk'
      )
    })

    it('preserves clean multi-line prompts without stripping internal quotes', () => {
      const clean = 'A neon sign reading "MUSE" above a wet cobblestone street.\nWarm reflections.'
      expect(sanitizeRefinedPrompt(clean)).toBe(clean)
    })
  })

  describe('RunRequestSchema', () => {
    it('accepts optional promptWithReasoning configuration', () => {
      const parsed = RunRequestSchema.parse({
        projectId: 'proj-1',
        studioMode: 'image',
        modelId: 'muse-image-2.0',
        prompt: 'a cat',
        inputAssetIds: [],
        promptWithReasoning: {
          enabled: true,
          modelId: 'muse-spark-1.3',
          reasoningEffort: 'medium'
        }
      })

      expect(parsed.promptWithReasoning).toEqual({
        enabled: true,
        modelId: 'muse-spark-1.3',
        reasoningEffort: 'medium'
      })
    })
  })
})

describe('RunOrchestrator prompt chaining', () => {
  const savedAsset: AssetRef = {
    id: 'out-1',
    projectId: 'proj-1',
    kind: 'output',
    modality: 'image',
    filename: 'muse-image-2.0-1.png',
    relativePath: 'outputs/images/muse-image-2.0-1.png',
    mimeType: 'image/png',
    sizeBytes: 16,
    sha256: 'abc',
    createdAt: '2026-12-24T00:00:00.000Z',
    url: 'muse-asset://proj-1/out-1'
  }

  let recordUsage: ReturnType<typeof vi.fn>
  let saveOutputBinary: ReturnType<typeof vi.fn>
  let orchestrator: RunOrchestrator

  beforeEach(() => {
    vi.clearAllMocks()

    recordUsage = vi.fn().mockResolvedValue(undefined)
    saveOutputBinary = vi.fn().mockResolvedValue(savedAsset)

    orchestrator = new RunOrchestrator({
      secretVault: { getSecret: vi.fn().mockResolvedValue('sk-test') } as never,
      projectManager: {
        getProjectRoot: vi.fn().mockReturnValue('C:/tmp/proj-1'),
        getActiveProject: vi.fn().mockReturnValue({ id: 'proj-1', name: 'Test Project' })
      } as never,
      assetManager: {
        resolveAssetAbsolutePath: vi.fn(),
        saveOutputBinary,
        saveOutputText: vi.fn()
      } as never,
      usageLedger: {
        assertWithinMonthlyBudget: vi.fn().mockResolvedValue(undefined),
        recordUsage
      } as never
    })
  })

  it('chains reasoning model before image generation, strips output, and records both usages', async () => {
    mockRunReasoning.mockResolvedValue({
      endpoint: '/v1/chat/completions',
      text: '```text\nHere is your prompt: "A sunlit timber cabin in alpine snow, 35mm lens"\n```',
      reasoningText: 'Thinking about composition...',
      usage: { inputTokens: 1000, outputTokens: 500 }
    })
    mockGenerateImages.mockResolvedValue({
      endpoint: '/v1/images/generations',
      images: [
        {
          data: Buffer.from('png'),
          mimeType: 'image/png',
          extension: 'png'
        }
      ],
      usage: { imagesGenerated: 1 }
    })

    const events: RunStreamEvent[] = []
    orchestrator.onStreamEvent((evt) => events.push(evt))

    const result = await orchestrator.executeRun({
      projectId: 'proj-1',
      studioMode: 'image',
      modelId: 'muse-image-2.0',
      prompt: 'cozy cabin',
      inputAssetIds: [],
      promptWithReasoning: {
        enabled: true,
        modelId: 'muse-spark-1.3'
      }
    })

    expect(result.status).toBe('completed')
    expect(result.refinedPrompt).toBe('A sunlit timber cabin in alpine snow, 35mm lens')
    expect(result.promptReasoningModelId).toBe('muse-spark-1.3')
    expect(result.promptReasoningUsage).toEqual({ inputTokens: 1000, outputTokens: 500 })
    expect(result.promptReasoningCostUsd).toBeGreaterThan(0)
    expect(result.costUsd).toBeCloseTo((result.promptReasoningCostUsd ?? 0) + 0.01, 8)

    expect(mockRunReasoning).toHaveBeenCalledTimes(1)
    expect(mockRunReasoning.mock.calls[0][1].modelId).toBe('muse-spark-1.3')
    expect(mockRunReasoning.mock.calls[0][1].prompt).toBe('cozy cabin')
    expect(mockRunReasoning.mock.calls[0][1].params.systemPrompt).toContain(
      'Output ONLY the final refined prompt text itself.'
    )

    expect(mockGenerateImages).toHaveBeenCalledTimes(1)
    expect(mockGenerateImages.mock.calls[0][1].prompt).toBe(
      'A sunlit timber cabin in alpine snow, 35mm lens'
    )

    const refinedEvent = events.find((e) => e.type === 'prompt_refined')
    expect(refinedEvent).toBeDefined()
    expect(refinedEvent?.refinedPrompt).toBe('A sunlit timber cabin in alpine snow, 35mm lens')

    expect(recordUsage).toHaveBeenCalledTimes(2)
    expect(recordUsage.mock.calls[0][0].modelId).toBe('muse-spark-1.3')
    expect(recordUsage.mock.calls[0][0].studioMode).toBe('reasoning')
    expect(recordUsage.mock.calls[1][0].modelId).toBe('muse-image-2.0')
    expect(recordUsage.mock.calls[1][0].studioMode).toBe('image')
  })

  it('does not chain when promptWithReasoning is disabled or target is reasoning', async () => {
    mockGenerateImages.mockResolvedValue({
      endpoint: '/v1/images/generations',
      images: [{ data: Buffer.from('png'), mimeType: 'image/png', extension: 'png' }],
      usage: { imagesGenerated: 1 }
    })

    const directResult = await orchestrator.executeRun({
      projectId: 'proj-1',
      studioMode: 'image',
      modelId: 'muse-image-2.0',
      prompt: 'raw prompt',
      inputAssetIds: [],
      promptWithReasoning: {
        enabled: false,
        modelId: 'muse-spark-1.3'
      }
    })

    expect(directResult.status).toBe('completed')
    expect(directResult.refinedPrompt).toBeUndefined()
    expect(mockRunReasoning).not.toHaveBeenCalled()
    expect(mockGenerateImages.mock.calls[0][1].prompt).toBe('raw prompt')

    mockRunReasoning.mockResolvedValue({
      endpoint: '/v1/chat/completions',
      text: 'Direct answer',
      reasoningText: '',
      usage: { inputTokens: 100, outputTokens: 50 }
    })

    await orchestrator.executeRun({
      projectId: 'proj-1',
      studioMode: 'reasoning',
      modelId: 'muse-spark-1.3',
      prompt: 'hello',
      inputAssetIds: [],
      promptWithReasoning: {
        enabled: true,
        modelId: 'muse-wonder-1.0'
      }
    })

    expect(mockRunReasoning).toHaveBeenCalledTimes(1)
    expect(mockRunReasoning.mock.calls[0][1].modelId).toBe('muse-spark-1.3')
  })

  it('skips prompt refinement for blank prompts and chains refinement for voice studio', async () => {
    mockGenerateImages.mockResolvedValue({
      endpoint: '/v1/images/generations',
      images: [{ data: Buffer.from('png'), mimeType: 'image/png', extension: 'png' }],
      usage: { imagesGenerated: 1 }
    })

    const blankPromptResult = await orchestrator.executeRun({
      projectId: 'proj-1',
      studioMode: 'image',
      modelId: 'muse-image-2.0',
      prompt: '   ',
      inputAssetIds: [],
      promptWithReasoning: {
        enabled: true,
        modelId: 'muse-spark-1.3'
      }
    })

    expect(blankPromptResult.status).toBe('completed')
    expect(blankPromptResult.refinedPrompt).toBeUndefined()
    expect(mockRunReasoning).not.toHaveBeenCalled()

    mockRunReasoning.mockResolvedValue({
      endpoint: '/v1/chat/completions',
      text: 'Transcribe the meeting clearly.',
      reasoningText: '',
      usage: { inputTokens: 100, outputTokens: 20 }
    })

    const voiceResult = await orchestrator.executeRun({
      projectId: 'proj-1',
      studioMode: 'voice',
      modelId: 'muse-voice-transcribe-1.0',
      prompt: 'transcribe meeting',
      inputAssetIds: [],
      promptWithReasoning: {
        enabled: true,
        modelId: 'muse-spark-1.3'
      }
    })

    expect(voiceResult.status).toBe('failed')
    expect(voiceResult.refinedPrompt).toBe('Transcribe the meeting clearly.')
    expect(mockRunReasoning).toHaveBeenCalledTimes(1)
    expect(mockRunReasoning.mock.calls[0][1].params.systemPrompt).toContain(
      'dialogue or spoken/voice text'
    )
  })

  it('preserves promptReasoningCostUsd on record.costUsd when downstream generation fails', async () => {
    mockRunReasoning.mockResolvedValue({
      endpoint: '/v1/chat/completions',
      text: 'Refined cosmic landscape',
      reasoningText: '',
      usage: { inputTokens: 1000, outputTokens: 500 }
    })
    mockGenerateImages.mockRejectedValue(new Error('Downstream image API error'))

    const failedResult = await orchestrator.executeRun({
      projectId: 'proj-1',
      studioMode: 'image',
      modelId: 'muse-image-2.0',
      prompt: 'cosmic landscape',
      inputAssetIds: [],
      promptWithReasoning: {
        enabled: true,
        modelId: 'muse-spark-1.3'
      }
    })

    expect(failedResult.status).toBe('failed')
    expect(failedResult.refinedPrompt).toBe('Refined cosmic landscape')
    expect(failedResult.promptReasoningCostUsd).toBeGreaterThan(0)
    expect(failedResult.costUsd).toBe(failedResult.promptReasoningCostUsd)
  })

  it('injects extend_mode_rules when refining a video extend prompt', () => {
    const systemPrompt = buildPromptRefinementSystemPrompt({
      studioMode: 'video',
      targetModelId: 'muse-video-2.0',
      request: {
        projectId: 'proj-1',
        studioMode: 'video',
        modelId: 'muse-video-2.0',
        prompt: 'the camera pulls back to reveal the city',
        inputAssetIds: ['vid-1'],
        video: { mode: 'extend', durationSeconds: 8 }
      },
      inputAssetCount: 1,
      inputAssetNames: ['clip.mp4']
    })

    expect(systemPrompt).toContain('video continuation/extension (previous_video)')
    expect(systemPrompt).toContain('<extend_mode_rules>')
    expect(systemPrompt).toContain('Describe ONLY what happens next in the new extension segment')
  })
})

import { resolveGenerationPrompts } from '../src/shared/promptRecovery'

describe('resolveGenerationPrompts', () => {
  it('prefers asset metadata originalPrompt and enhancedPrompt', () => {
    const resolved = resolveGenerationPrompts({
      id: 'a1',
      projectId: 'p1',
      kind: 'output',
      modality: 'image',
      filename: 'img.png',
      relativePath: 'outputs/images/img.png',
      mimeType: 'image/png',
      sizeBytes: 100,
      sha256: 'abc',
      createdAt: new Date().toISOString(),
      url: 'muse-asset://p1/a1',
      metadata: {
        originalPrompt: 'cat in space',
        enhancedPrompt: 'photorealistic tabby cat floating in deep space',
        promptReasoningModelId: 'muse-spark-1.3'
      }
    })

    expect(resolved.originalPrompt).toBe('cat in space')
    expect(resolved.enhancedPrompt).toBe('photorealistic tabby cat floating in deep space')
    expect(resolved.enhancerModelId).toBe('muse-spark-1.3')
    expect(resolved.hasAny).toBe(true)
  })

  it('falls back to legacy metadata.prompt when originalPrompt is absent', () => {
    const resolved = resolveGenerationPrompts({
      id: 'a2',
      projectId: 'p1',
      kind: 'output',
      modality: 'image',
      filename: 'legacy.png',
      relativePath: 'outputs/images/legacy.png',
      mimeType: 'image/png',
      sizeBytes: 100,
      sha256: 'def',
      createdAt: new Date().toISOString(),
      url: 'muse-asset://p1/a2',
      metadata: {
        prompt: 'legacy prompt text'
      }
    })

    expect(resolved.originalPrompt).toBe('legacy prompt text')
    expect(resolved.enhancedPrompt).toBe('')
    expect(resolved.hasAny).toBe(true)
  })
})
