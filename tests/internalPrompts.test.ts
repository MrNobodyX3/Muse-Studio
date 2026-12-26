import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  BUILTIN_INTERNAL_PROMPTS,
  buildInternalPromptViewModels,
  getPromptRefinerIdForStudio,
  resolveInternalPrompt,
  type InternalPromptDefinition
} from '../src/shared/internalPrompts'
import { getBuiltinModel } from '../src/shared/modelCatalog'
import type { CustomPromptEntry, RunRequest } from '../src/shared/types'
import * as reasoningApi from '../src/main/api/reasoningApi'
import { MixedChatOrchestrator } from '../src/main/mixed/mixedChatOrchestrator'
import { MixedChatStore } from '../src/main/mixed/mixedChatStore'
import { buildMixedSparkSystemPrompt, studioModeForAction } from '../src/main/mixed/sparkActionParser'
import { buildPromptRefinementSystemPrompt } from '../src/main/runs/promptRefiner'
import type { RunOrchestrator } from '../src/main/runs/runOrchestrator'
import { SettingsStore } from '../src/main/storage/settingsStore'
import type { AssetManager } from '../src/main/workspace/assetManager'
import type { ProjectManager } from '../src/main/workspace/projectManager'

describe('internalPrompts registry & resolution', () => {
  it('resolves uncustomized prompts to built-in defaults and picks up bumped default versions', () => {
    const v4Defs: readonly InternalPromptDefinition[] = BUILTIN_INTERNAL_PROMPTS
    const v4Resolved = resolveInternalPrompt(
      'prompt-refiner-image',
      undefined,
      {
        user_prompt: 'a cabin in snow',
        reference_material: 'Attached assets: cabin.png'
      },
      v4Defs
    )
    expect(v4Resolved).toContain('User prompt: a cabin in snow')
    expect(v4Resolved).toContain('Reference material: Attached assets: cabin.png')
    expect(v4Resolved).toContain('<attachment_rules>')
    expect(v4Resolved).toContain('@filename')

    const v5Defs: readonly InternalPromptDefinition[] = BUILTIN_INTERNAL_PROMPTS.map((def) =>
      def.id === 'prompt-refiner-image'
        ? {
            ...def,
            version: 5,
            defaultTemplate: 'V5 SYSTEM PROMPT: {user_prompt} / {reference_material}'
          }
        : def
    )

    const v5Resolved = resolveInternalPrompt(
      'prompt-refiner-image',
      undefined,
      {
        user_prompt: 'a cabin in snow',
        reference_material: 'None'
      },
      v5Defs
    )
    expect(v5Resolved).toBe('V5 SYSTEM PROMPT: a cabin in snow / None')

    const viewModels = buildInternalPromptViewModels(undefined, v5Defs)
    const refinerVm = viewModels.find((item) => item.id === 'prompt-refiner-image')
    expect(refinerVm?.version).toBe(5)
    expect(refinerVm?.isCustomized).toBe(false)
    expect(refinerVm?.hasNewerDefault).toBe(false)
  })

  it('preserves customized prompts across default version bumps and flags hasNewerDefault', () => {
    const customPrompts: Record<string, CustomPromptEntry> = {
      'mixed-spark': {
        content: 'My custom Spark prompt.\nAssets:\n{{assetList}}',
        updatedAt: '2026-12-26T00:00:00.000Z',
        baseVersion: 1
      }
    }

    const bumpedDefs: readonly InternalPromptDefinition[] = BUILTIN_INTERNAL_PROMPTS.map((def) =>
      def.id === 'mixed-spark'
        ? {
            ...def,
            version: 2,
            defaultTemplate: 'New built-in v2 default {{assetList}}'
          }
        : def
    )

    const resolved = resolveInternalPrompt(
      'mixed-spark',
      customPrompts,
      { assetList: '- id="a1" name="hero.png"' },
      bumpedDefs
    )
    expect(resolved).toBe('My custom Spark prompt.\nAssets:\n- id="a1" name="hero.png"')
    expect(resolved).not.toContain('New built-in v2 default')

    const viewModels = buildInternalPromptViewModels(customPrompts, bumpedDefs)
    const sparkVm = viewModels.find((item) => item.id === 'mixed-spark')
    expect(sparkVm?.isCustomized).toBe(true)
    expect(sparkVm?.hasNewerDefault).toBe(true)
    expect(sparkVm?.customEntry?.content).toBe('My custom Spark prompt.\nAssets:\n{{assetList}}')
  })

  it('appends runtime context cleanly for custom refiner prompts and falls back if user removes {{assetList}}', () => {
    const baseRequest: RunRequest = {
      projectId: 'proj-1',
      studioMode: 'image',
      modelId: 'muse-image-2.0',
      prompt: 'a cabin',
      inputAssetIds: []
    }

    const refinerWithoutPlaceholder = buildPromptRefinementSystemPrompt({
      studioMode: 'image',
      targetModelId: 'muse-image-2.0',
      targetModel: getBuiltinModel('muse-image-2.0'),
      request: { ...baseRequest, image: { aspectRatio: '16:9' } },
      inputAssetCount: 1,
      inputAssetNames: ['ref.png'],
      customPrompts: {
        'prompt-refiner-image': {
          content: 'Custom refiner instructions only.',
          updatedAt: '2026-12-26T00:00:00.000Z',
          baseVersion: 3
        }
      }
    })
    expect(refinerWithoutPlaceholder).toContain('Custom refiner instructions only.')
    expect(refinerWithoutPlaceholder).toContain('<runtime_context>')
    expect(refinerWithoutPlaceholder).toContain('aspect ratio 16:9')
    expect(refinerWithoutPlaceholder).toContain('Attached input assets: ref.png.')

    const sparkWithoutPlaceholder = buildMixedSparkSystemPrompt({
      customSystemPrompt: 'Session override.',
      assets: [
        {
          id: 'asset-1',
          projectId: 'proj-1',
          kind: 'reference',
          modality: 'image',
          filename: 'scene.png',
          relativePath: 'references/scene.png',
          mimeType: 'image/png',
          sizeBytes: 123,
          sha256: 'abc123',
          url: 'muse-asset://proj-1/references/scene.png',
          createdAt: '2026-12-26T00:00:00.000Z'
        }
      ],
      customPrompts: {
        'mixed-spark': {
          content: 'Custom Spark director prompt without asset token.',
          updatedAt: '2026-12-26T00:00:00.000Z',
          baseVersion: 1
        }
      }
    })
    expect(sparkWithoutPlaceholder).toContain('Session override.')
    expect(sparkWithoutPlaceholder).toContain('Custom Spark director prompt without asset token.')
    expect(sparkWithoutPlaceholder).toContain('id="asset-1" name="scene.png"')
  })
})

describe('SettingsStore customPrompts persistence & reset', () => {
  let tempDir: string | null = null

  afterEach(async () => {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true })
      tempDir = null
    }
  })

  it('never writes built-in defaults to settings.json, persists overrides, and deletes on reset', async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'muse-prompts-settings-'))
    const store = new SettingsStore(tempDir)

    const initial = await store.get()
    expect(initial.customPrompts).toBeUndefined()

    // Touch settings via unrelated update and verify customPrompts is not persisted
    await store.update({ theme: 'light' })
    const rawBefore = JSON.parse(
      await readFile(path.join(tempDir, 'settings.json'), 'utf8')
    ) as Record<string, unknown>
    expect(rawBefore.customPrompts).toBeUndefined()

    // Save custom prompt override
    const afterSet = await store.setCustomPrompt('prompt-refiner-image', 'Custom refiner {{modelLabel}}')
    expect(afterSet.customPrompts?.['prompt-refiner-image']?.content).toBe(
      'Custom refiner {{modelLabel}}'
    )
    expect(afterSet.customPrompts?.['prompt-refiner-image']?.baseVersion).toBe(4)

    const rawAfterSet = JSON.parse(
      await readFile(path.join(tempDir, 'settings.json'), 'utf8')
    ) as Record<string, unknown>
    expect(rawAfterSet.customPrompts).toBeDefined()
    expect((rawAfterSet.customPrompts as Record<string, unknown>)['mixed-spark']).toBeUndefined()

    // Reset deletes the override and restores latest built-in default
    const afterReset = await store.resetCustomPrompt('prompt-refiner-image')
    expect(afterReset.customPrompts).toBeUndefined()

    const rawAfterReset = JSON.parse(
      await readFile(path.join(tempDir, 'settings.json'), 'utf8')
    ) as Record<string, unknown>
    expect(rawAfterReset.customPrompts).toBeUndefined()

    const vms = buildInternalPromptViewModels(afterReset.customPrompts)
    expect(vms.every((vm) => !vm.isCustomized)).toBe(true)
  })

  it('maps each studio mode to its own per-studio prompt ID and isolates custom overrides', () => {
    expect(getPromptRefinerIdForStudio('image')).toBe('prompt-refiner-image')
    expect(getPromptRefinerIdForStudio('video')).toBe('prompt-refiner-video')
    expect(getPromptRefinerIdForStudio('segment')).toBe('prompt-refiner-segment')
    expect(getPromptRefinerIdForStudio('voice')).toBe('prompt-refiner-voice')

    const baseRequest: RunRequest = {
      projectId: 'proj-1',
      studioMode: 'image',
      modelId: 'muse-image-2.0',
      prompt: 'test',
      inputAssetIds: []
    }
    const customPrompts: Record<string, CustomPromptEntry> = {
      'prompt-refiner-image': {
        content: 'ONLY IMAGE CUSTOM {{modelLabel}}',
        updatedAt: '2026-12-26T00:00:00.000Z',
        baseVersion: 3
      }
    }

    const imagePrompt = buildPromptRefinementSystemPrompt({
      studioMode: 'image',
      targetModelId: 'muse-image-2.0',
      request: baseRequest,
      inputAssetCount: 0,
      customPrompts
    })
    expect(imagePrompt).toContain('ONLY IMAGE CUSTOM')

    const videoPrompt = buildPromptRefinementSystemPrompt({
      studioMode: 'video',
      targetModelId: 'muse-video-2.0',
      request: { ...baseRequest, studioMode: 'video', modelId: 'muse-video-2.0' },
      inputAssetCount: 0,
      customPrompts
    })
    expect(videoPrompt).not.toContain('ONLY IMAGE CUSTOM')
    expect(videoPrompt).toContain('Video Studio')
  })

  it('uses bumped v5 voice / v4 refiner / v3 spark defaults with only {user_prompt} and {reference_material} placeholders and no {{...}} brackets', () => {
    const bareSuchAsRe = /such as(?!,\s*but not limited to)/i
    const doubleBraceRe = /\{\{[^}]+\}\}/
    for (const def of BUILTIN_INTERNAL_PROMPTS) {
      expect(def.defaultTemplate).not.toMatch(doubleBraceRe)
      expect(def.defaultTemplate).not.toMatch(bareSuchAsRe)
      if (def.id === 'prompt-refiner-voice') {
        expect(def.version).toBe(5)
        expect(def.defaultTemplate).toContain('<attachment_rules>')
        expect(def.defaultTemplate).toContain('@filename')
        expect(def.defaultTemplate).toContain('{user_prompt}')
        expect(def.defaultTemplate).toContain('{reference_material}')
        expect(def.defaultTemplate).toContain('dialogue or spoken/voice text')
        expect(def.defaultTemplate).toContain('as close as possible')
        expect(def.defaultTemplate).toContain('typos, grammar')
        expect(def.placeholders.map((p) => p.token)).toEqual([
          '{user_prompt}',
          '{reference_material}'
        ])
      } else if (def.id.startsWith('prompt-refiner-')) {
        expect(def.version).toBe(4)
        expect(def.defaultTemplate).toContain('<attachment_rules>')
        expect(def.defaultTemplate).toContain('@filename')
        expect(def.defaultTemplate).toContain('{user_prompt}')
        expect(def.defaultTemplate).toContain('{reference_material}')
        expect(def.placeholders.map((p) => p.token)).toEqual([
          '{user_prompt}',
          '{reference_material}'
        ])
      } else {
        expect(def.version).toBe(3)
        expect(def.defaultTemplate).toContain('{reference_material}')
        expect(def.placeholders.map((p) => p.token)).toEqual(['{reference_material}'])
      }
    }

    const baseRequest: RunRequest = {
      projectId: 'proj-1',
      studioMode: 'image',
      modelId: 'muse-image-2.0',
      prompt: 'test',
      inputAssetIds: []
    }
    for (const studioMode of ['image', 'video', 'voice', 'segment'] as const) {
      const rendered = buildPromptRefinementSystemPrompt({
        studioMode,
        targetModelId: 'muse-image-2.0',
        request: { ...baseRequest, studioMode },
        userPrompt: 'a dramatic mountain',
        inputAssetCount: 1,
        inputAssetNames: ['input.png']
      })
      expect(rendered).toContain('<role>')
      expect(rendered).toContain('<attachment_rules>')
      expect(rendered).toContain('<input>')
      expect(rendered).toContain('User prompt: a dramatic mountain')
      expect(rendered).toContain('Reference material: Attached assets: input.png')
      expect(rendered).toContain('<output_contract>')
      expect(rendered).toContain('<runtime_context>')
      expect(rendered).toContain('Target model: muse-image-2.0')
      expect(rendered).not.toMatch(bareSuchAsRe)
    }

    const sparkRendered = buildMixedSparkSystemPrompt({
      assets: [
        {
          id: 'asset-1',
          projectId: 'proj-1',
          kind: 'reference',
          modality: 'image',
          filename: 'hero.png',
          relativePath: 'references/hero.png',
          mimeType: 'image/png',
          sizeBytes: 123,
          sha256: 'abc123',
          url: 'muse-asset://proj-1/references/hero.png',
          createdAt: '2026-12-26T00:00:00.000Z'
        }
      ]
    })
    expect(sparkRendered).toContain('<role_and_objective>')
    expect(sparkRendered).toContain('<output_contract>')
    expect(sparkRendered).toContain('<action_rules>')
    expect(sparkRendered).toContain('id="asset-1" name="hero.png"')
    expect(sparkRendered).not.toContain('{reference_material}')
    expect(sparkRendered).not.toMatch(bareSuchAsRe)
  })
})

describe('MixedChatOrchestrator per-studio prompt refinement', () => {
  let tempDir: string | null = null

  afterEach(async () => {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true })
      tempDir = null
    }
  })

  it('refines each Mixed generation action using its respective studio internal prompt', async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'muse-mixed-refiner-'))
    const settingsStore = new SettingsStore(tempDir)
    await settingsStore.setCustomPrompt('prompt-refiner-image', 'CUSTOM IMAGE REFINER {{modelLabel}}')
    await settingsStore.setCustomPrompt('prompt-refiner-segment', 'CUSTOM SEGMENT REFINER {{modelLabel}}')

    const fakeProjectManager = {
      getProjectRoot: (id: string) => (id === 'proj-1' ? tempDir : null)
    } as unknown as ProjectManager
    const chatStore = new MixedChatStore(fakeProjectManager)
    const session = await chatStore.create({
      projectId: 'proj-1',
      title: 'Test Mixed',
      sparkModelId: 'muse-spark-1.0'
    })

    const capturedSystemPrompts: Array<{ action: string; systemPrompt: string }> = []
    const executedPrompts: Array<{ studioMode: string; prompt: string }> = []

    const reasoningSpy = vi.spyOn(reasoningApi, 'runReasoning').mockImplementation(
      async (_client, input) => {
        capturedSystemPrompts.push({
          action: input.prompt,
          systemPrompt: input.params?.systemPrompt ?? ''
        })
        return {
          endpoint: '/v1/chat/completions',
          text: `REFINED: ${input.prompt}`,
          reasoningText: '',
          usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 }
        }
      }
    )

    const fakeRunOrchestrator = {
      httpClient: {},
      onStreamEvent: () => () => {},
      executeRun: vi.fn(async (req: RunRequest) => {
        executedPrompts.push({ studioMode: req.studioMode, prompt: req.prompt })
        return {
          runId: req.runId ?? 'run-1',
          projectId: req.projectId,
          studioMode: req.studioMode,
          modelId: req.modelId,
          prompt: req.prompt,
          inputAssetIds: req.inputAssetIds,
          outputAssetIds: [],
          status: 'completed' as const,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        }
      })
    } as unknown as RunOrchestrator

    const fakeAssetManager = {
      listAssets: vi.fn(async () => [])
    } as unknown as AssetManager

    const orchestrator = new MixedChatOrchestrator({
      store: chatStore,
      runOrchestrator: fakeRunOrchestrator,
      assetManager: fakeAssetManager,
      settingsStore
    })

    expect(studioModeForAction('image_generate')).toBe('image')
    expect(studioModeForAction('image_edit')).toBe('image')
    expect(studioModeForAction('video_generate')).toBe('video')
    expect(studioModeForAction('video_extend')).toBe('video')
    expect(studioModeForAction('segment')).toBe('segment')
    expect(studioModeForAction('voice_transcribe')).toBe('voice')

    const message = {
      id: 'msg-1',
      role: 'assistant' as const,
      content: 'Running...',
      createdAt: new Date().toISOString(),
      generations: []
    }

    const runCard = async (
      id: string,
      action: 'image_generate' | 'video_generate' | 'segment' | 'voice_transcribe',
      modelId: string,
      prompt: string
    ) => {
      const studioMode = studioModeForAction(action)
      await (
        orchestrator as unknown as {
          runSingleGeneration: (
            projectId: string,
            chatId: string,
            sparkModelId: string,
            messageId: string,
            c: {
              id: string
              studioMode: typeof studioMode
              action: typeof action
              modelId: string
              prompt: string
              inputAssetIds: string[]
              status: 'queued'
              outputAssetIds: string[]
            }
          ) => Promise<boolean>
        }
      ).runSingleGeneration(session.projectId, session.id, session.sparkModelId, message.id, {
        id,
        studioMode,
        action,
        modelId,
        prompt,
        inputAssetIds: [],
        status: 'queued',
        outputAssetIds: []
      })
    }

    await runCard('g1', 'image_generate', 'muse-image-2.0', 'raw image prompt')
    await runCard('g2', 'video_generate', 'muse-video-2.0', 'raw video prompt')
    await runCard('g3', 'segment', 'sam-3.1', 'raw segment prompt')
    await runCard('g4', 'voice_transcribe', 'muse-voice-transcribe-1.0', 'raw voice prompt')
    await runCard('g5', 'voice_transcribe', 'muse-voice-transcribe-1.0', '   ')

    reasoningSpy.mockRestore()

    expect(capturedSystemPrompts).toHaveLength(4)
    expect(capturedSystemPrompts[0].systemPrompt).toContain('CUSTOM IMAGE REFINER')
    expect(capturedSystemPrompts[1].systemPrompt).toContain('Video Studio')
    expect(capturedSystemPrompts[2].systemPrompt).toContain('CUSTOM SEGMENT REFINER')
    expect(capturedSystemPrompts[3].systemPrompt).toContain('Voice Studio')

    expect(executedPrompts).toEqual([
      { studioMode: 'image', prompt: 'REFINED: raw image prompt' },
      { studioMode: 'video', prompt: 'REFINED: raw video prompt' },
      { studioMode: 'segment', prompt: 'REFINED: raw segment prompt' },
      { studioMode: 'voice', prompt: 'REFINED: raw voice prompt' },
      { studioMode: 'voice', prompt: '   ' }
    ])
  })
})
