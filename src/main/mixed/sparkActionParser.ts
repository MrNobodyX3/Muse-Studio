import { selectPromptTemplate, substitutePromptPlaceholders } from '@shared/internalPrompts'
import { MuseActionsBlockSchema } from '@shared/ipcSchemas'
import { DEFAULT_MODEL_BY_STUDIO } from '@shared/modelCatalog'
import type {
  AssetRef,
  CustomPromptEntry,
  MixedGenerationAction,
  MixedGenerationCard,
  MixedInteractiveQuestion
} from '@shared/types'

export interface ParsedSparkResponse {
  displayText: string
  questions: MixedInteractiveQuestion[]
  generations: MixedGenerationCard[]
  rawActionBlocks: string[]
}

const ACTION_FENCE_REGEX = /```muse-actions\s*([\s\S]*?)```/gi

export function studioModeForAction(
  action: MixedGenerationAction
): 'image' | 'video' | 'voice' | 'segment' {
  switch (action) {
    case 'image_generate':
    case 'image_edit':
      return 'image'
    case 'video_generate':
    case 'video_extend':
      return 'video'
    case 'voice_transcribe':
      return 'voice'
    case 'segment':
      return 'segment'
  }
}

function defaultModelForAction(action: MixedGenerationAction): string {
  const mode = studioModeForAction(action)
  return DEFAULT_MODEL_BY_STUDIO[mode]
}

export function buildMixedSparkSystemPrompt(options: {
  customSystemPrompt?: string
  assets?: AssetRef[]
  customPrompts?: Record<string, CustomPromptEntry>
}): string {
  const referenceMaterial =
    options.assets && options.assets.length > 0
      ? options.assets
          .slice(0, 40)
          .map((a) => `- id="${a.id}" name="${a.filename}" modality="${a.modality}" kind="${a.kind}"`)
          .join('\n')
      : '(no assets in project yet)'

  const { template } = selectPromptTemplate('mixed-spark', options.customPrompts)
  let rendered = substitutePromptPlaceholders(template, {
    reference_material: referenceMaterial,
    assetList: referenceMaterial,
    assets: referenceMaterial
  })

  const hasAssetPlaceholder =
    template.includes('{reference_material}') ||
    template.includes('{{reference_material}}') ||
    template.includes('{{assetList}}') ||
    template.includes('{assetList}') ||
    template.includes('{{assets}}') ||
    template.includes('{assets}')

  if (!hasAssetPlaceholder) {
    rendered = `${rendered.trimEnd()}\n\nAvailable project assets (you may reference their ids in inputAssetIds):\n${referenceMaterial}`
  }

  if (options.customSystemPrompt?.trim()) {
    return `${options.customSystemPrompt.trim()}\n\n${rendered}`
  }

  return rendered
}

export function stripMuseActionBlocks(rawText: string): string {
  return rawText.replace(ACTION_FENCE_REGEX, '').trim()
}

export function parseSparkActions(rawText: string): ParsedSparkResponse {
  const questions: MixedInteractiveQuestion[] = []
  const generations: MixedGenerationCard[] = []
  const rawActionBlocks: string[] = []

  ACTION_FENCE_REGEX.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = ACTION_FENCE_REGEX.exec(rawText)) !== null) {
    const jsonText = match[1]?.trim()
    if (!jsonText) continue
    rawActionBlocks.push(jsonText)

    let parsedJson: unknown
    try {
      parsedJson = JSON.parse(jsonText)
    } catch {
      continue
    }

    const validated = MuseActionsBlockSchema.safeParse(parsedJson)
    if (!validated.success) continue

    if (validated.data.questions) {
      questions.push(...validated.data.questions)
    }

    if (validated.data.generations) {
      for (const gen of validated.data.generations) {
        generations.push({
          id: gen.id,
          studioMode: studioModeForAction(gen.action),
          action: gen.action,
          modelId: gen.modelId?.trim() || defaultModelForAction(gen.action),
          prompt: gen.prompt,
          inputAssetIds: gen.inputAssetIds ? [...gen.inputAssetIds] : [],
          ...(gen.params ? { params: gen.params } : {}),
          status: 'queued',
          outputAssetIds: [],
          ...(gen.dependsOn?.length ? { dependsOn: [...gen.dependsOn] } : {})
        })
      }
    }
  }

  return {
    displayText: stripMuseActionBlocks(rawText),
    questions,
    generations,
    rawActionBlocks
  }
}
