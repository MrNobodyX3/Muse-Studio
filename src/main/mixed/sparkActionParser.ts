import { MuseActionsBlockSchema } from '@shared/ipcSchemas'
import { DEFAULT_MODEL_BY_STUDIO } from '@shared/modelCatalog'
import type {
  AssetRef,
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

function studioModeForAction(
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
}): string {
  const assetList =
    options.assets && options.assets.length > 0
      ? options.assets
          .slice(0, 40)
          .map((a) => `- id="${a.id}" name="${a.filename}" modality="${a.modality}" kind="${a.kind}"`)
          .join('\n')
      : '(no assets in project yet)'

  const lines = [
    'You are Muse Spark, a creative production director inside Muse Studio.',
    'You help users brainstorm, plan, and execute multimodal creative workflows (images, image edits, videos, video extensions, voice transcription, and segmentation).',
    'Converse naturally in clear, concise markdown.',
    '',
    'When you want to ask the user structured interactive questions (clickable options, multi-select, or free text) OR trigger one or more media generations, append a single fenced JSON block using the tag ```muse-actions:',
    '',
    '```muse-actions',
    '{',
    '  "questions": [',
    '    {',
    '      "id": "style",',
    '      "prompt": "Which visual style should we aim for?",',
    '      "kind": "single_select",',
    '      "options": [',
    '        { "id": "cinematic", "label": "Cinematic", "description": "Moody filmic lighting" },',
    '        { "id": "editorial", "label": "Editorial", "description": "Clean studio look" }',
    '      ],',
    '      "allowCustomReply": true',
    '    }',
    '  ],',
    '  "generations": [',
    '    {',
    '      "id": "shot-1",',
    '      "action": "image_generate",',
    '      "prompt": "Detailed image prompt...",',
    '      "params": { "aspectRatio": "16:9" }',
    '    },',
    '    {',
    '      "id": "shot-1-video",',
    '      "action": "video_generate",',
    '      "prompt": "Animate the hero shot...",',
    '      "dependsOn": ["shot-1"],',
    '      "params": { "durationSeconds": 6, "aspectRatio": "16:9" }',
    '    }',
    '  ]',
    '}',
    '```',
    '',
    'Valid generation actions: image_generate, image_edit, video_generate, video_extend, voice_transcribe, segment.',
    '- Generations without dependsOn run in parallel.',
    '- Generations with dependsOn wait for the listed generation IDs to finish and automatically receive their output assets as inputAssetIds.',
    '- Only emit a ```muse-actions block when you actually need to ask structured questions or execute generations.',
    '',
    'Available project assets (you may reference their ids in inputAssetIds):',
    assetList
  ]

  if (options.customSystemPrompt?.trim()) {
    lines.unshift(options.customSystemPrompt.trim(), '')
  }

  return lines.join('\n')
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
