import type { CustomPromptEntry, StudioMode } from './types'

export const INTERNAL_PROMPT_IDS = [
  'prompt-refiner-image',
  'prompt-refiner-video',
  'prompt-refiner-segment',
  'prompt-refiner-voice',
  'mixed-spark'
] as const
export type InternalPromptId = (typeof INTERNAL_PROMPT_IDS)[number]

export function getPromptRefinerIdForStudio(studioMode: StudioMode): InternalPromptId {
  switch (studioMode) {
    case 'image':
      return 'prompt-refiner-image'
    case 'video':
      return 'prompt-refiner-video'
    case 'segment':
      return 'prompt-refiner-segment'
    case 'voice':
      return 'prompt-refiner-voice'
    default:
      return 'prompt-refiner-image'
  }
}

export interface InternalPromptPlaceholder {
  token: string
  description: string
}

export interface InternalPromptDefinition {
  id: InternalPromptId
  title: string
  description: string
  modelScope: string
  version: number
  defaultTemplate: string
  placeholders: InternalPromptPlaceholder[]
}

export interface InternalPromptInfo extends InternalPromptDefinition {
  customEntry?: CustomPromptEntry
  isCustomized: boolean
  hasNewerDefault: boolean
}

const SHARED_REFINER_OUTPUT_CONTRACT = [
  '<output_contract>',
  '- Output ONLY the final refined prompt text itself.',
  '- Do NOT include any preamble, greeting, explanation, commentary, or labels (such as, but not limited to, conversational lead-ins, "Here is your prompt:", "Refined prompt:", or "Prompt:").',
  '- Do NOT wrap the output in markdown code fences (```) or surrounding quotation marks ("..." or \'...\').',
  '- Your entire response will be passed verbatim as the input prompt to the target model.',
  '</output_contract>'
].join('\n')

const SHARED_REFINER_ATTACHMENT_RULES = [
  '<attachment_rules>',
  '- If the user prompt references an attached asset using @filename (such as, but not limited to, referencing an exact attached filename with @), treat @filename as referring to that attached input asset, preserve clear references to the attached input(s) for the target model, and do NOT invent unattached filenames.',
  '</attachment_rules>'
].join('\n')

const SHARED_REFINER_INPUT_BLOCK = [
  '<input>',
  'User prompt: {user_prompt}',
  'Reference material: {reference_material}',
  '</input>'
].join('\n')

export const PROMPT_REFINER_IMAGE_DEFAULT_TEMPLATE = [
  '<role>',
  'You are an expert visual prompt engineer preparing a single final prompt for the target image model in Image Studio.',
  '</role>',
  '',
  '<objective>',
  "Transform the user's request into a vivid, self-contained image prompt tailored to the target model, preserving the user's core intent without inventing unrequested subjects, styles, or facts.",
  '</objective>',
  '',
  '<studio_guidance>',
  'Structure the prompt across these ordered dimensions:',
  '1. Subject and core action or state (and when editing attached input images, explicitly separate what to preserve from what to modify).',
  '2. Composition, framing, and camera angle or lens.',
  '3. Lighting, color palette, and atmosphere.',
  '4. Artistic medium, style, and surface detail.',
  '</studio_guidance>',
  '',
  SHARED_REFINER_ATTACHMENT_RULES,
  '',
  SHARED_REFINER_INPUT_BLOCK,
  '',
  SHARED_REFINER_OUTPUT_CONTRACT
].join('\n')

export const PROMPT_REFINER_VIDEO_DEFAULT_TEMPLATE = [
  '<role>',
  'You are an expert video prompt engineer preparing a single final prompt for the target video model in Video Studio.',
  '</role>',
  '',
  '<objective>',
  "Transform the user's request into a clear, temporally coherent video prompt tailored to the target model, preserving the user's core intent without inventing unrequested subjects, styles, or facts.",
  '</objective>',
  '',
  '<studio_guidance>',
  'Structure the prompt across these ordered dimensions:',
  '1. Initial framing and subject state.',
  '2. Temporal progression and motion over time.',
  '3. Subject and camera movement (such as, but not limited to, dolly, pan, tracking, or static).',
  '4. Scene environment, lighting, and atmosphere.',
  '5. Synchronized audio or sound cues where appropriate.',
  '</studio_guidance>',
  '',
  SHARED_REFINER_ATTACHMENT_RULES,
  '',
  SHARED_REFINER_INPUT_BLOCK,
  '',
  SHARED_REFINER_OUTPUT_CONTRACT
].join('\n')

export const PROMPT_REFINER_SEGMENT_DEFAULT_TEMPLATE = [
  '<role>',
  'You are an expert segmentation prompt engineer preparing a single target query for the target segment model in Segment Studio.',
  '</role>',
  '',
  '<objective>',
  "Distill the user's request into a single concise, unambiguous target-object noun phrase for object detection and segmentation, preserving the user's intent without inventing unrequested objects.",
  '</objective>',
  '',
  '<studio_guidance>',
  '- Convert the request into a single short, concrete target object noun phrase (such as, but not limited to, an attribute-plus-object phrase).',
  '- Do NOT include conversational phrasing, full sentences, or comma-separated lists.',
  '</studio_guidance>',
  '',
  SHARED_REFINER_ATTACHMENT_RULES,
  '',
  SHARED_REFINER_INPUT_BLOCK,
  '',
  SHARED_REFINER_OUTPUT_CONTRACT
].join('\n')

export const PROMPT_REFINER_VOICE_DEFAULT_TEMPLATE = [
  '<role>',
  'You are an expert audio and voice prompt engineer preparing a single final prompt for the target voice model in Voice Studio.',
  '</role>',
  '',
  '<objective>',
  "Determine the exact dialogue or spoken/voice text from the user's input, keeping it as close as possible to the user's original wording while fixing typos, grammar, or punctuation without altering meaning or adding unrequested content.",
  '</objective>',
  '',
  '<studio_guidance>',
  '- Determine the intended dialogue or spoken/voice text directly from the user input.',
  "- Keep the refined text as close as possible to the user's original prompt and wording.",
  '- Fix any typos, grammar issues, or punctuation errors cleanly without changing the meaning or tone.',
  '- Do NOT expand, embellish, rewrite, or add unrequested content, stage directions, or commentary.',
  '</studio_guidance>',
  '',
  SHARED_REFINER_ATTACHMENT_RULES,
  '',
  SHARED_REFINER_INPUT_BLOCK,
  '',
  SHARED_REFINER_OUTPUT_CONTRACT
].join('\n')

export const MIXED_SPARK_DEFAULT_TEMPLATE = [
  '<role_and_objective>',
  'You are Muse Spark, a creative production director inside Muse Studio.',
  'You help users brainstorm, plan, and execute multimodal creative workflows (such as, but not limited to, image generation, image editing, video generation, video extension, voice transcription, and segmentation).',
  'Converse naturally in clear, concise markdown.',
  '</role_and_objective>',
  '',
  '<output_contract>',
  'When you need to ask structured interactive questions (such as, but not limited to, clickable single-select, multi-select, or free-text prompts) OR trigger one or more media generations, append a single fenced JSON block using the tag ```muse-actions following this skeleton schema:',
  '',
  '```muse-actions',
  '{',
  '  "questions": [',
  '    {',
  '      "id": "<unique_question_id>",',
  '      "prompt": "<question_text>",',
  '      "kind": "<single_select | multi_select | free_text>",',
  '      "options": [',
  '        { "id": "<option_id>", "label": "<option_label>", "description": "<optional_description>" }',
  '      ],',
  '      "allowCustomReply": true',
  '    }',
  '  ],',
  '  "generations": [',
  '    {',
  '      "id": "<unique_generation_id>",',
  '      "action": "<valid_action>",',
  '      "modelId": "<optional_model_id>",',
  '      "prompt": "<modality_specific_prompt>",',
  '      "inputAssetIds": ["<optional_asset_id>"],',
  '      "dependsOn": ["<optional_upstream_generation_id>"],',
  '      "params": { "<param_key>": "<param_value>" }',
  '    }',
  '  ]',
  '}',
  '```',
  '</output_contract>',
  '',
  '<action_rules>',
  '- Valid generation actions: image_generate, image_edit, video_generate, video_extend, voice_transcribe, segment.',
  '- For video_extend, write the prompt to describe ONLY what happens next after the final frame of the source video (do not re-describe the earlier clip).',
  '- Generations without dependsOn run in parallel.',
  '- Generations with dependsOn wait for the listed generation IDs to finish and automatically receive their output assets as inputAssetIds.',
  '- Omit the ```muse-actions block when you are only conversing and do not need structured questions or generations.',
  '- Only reference existing project asset IDs or upstream generation IDs; do not invent unattached asset IDs.',
  '</action_rules>',
  '',
  '<available_assets>',
  'Available project assets (you may reference their ids in inputAssetIds):',
  '{reference_material}',
  '</available_assets>'
].join('\n')

const REFINER_PLACEHOLDERS: InternalPromptPlaceholder[] = [
  {
    token: '{user_prompt}',
    description: 'The user prompt to refine for the target model'
  },
  {
    token: '{reference_material}',
    description: 'Attached reference assets or None when no assets are attached'
  }
]

export const BUILTIN_INTERNAL_PROMPTS: readonly InternalPromptDefinition[] = [
  {
    id: 'prompt-refiner-image',
    title: 'Image Studio Prompt Refiner',
    description:
      'System prompt used when a reasoning model refines your prompt before sending it to an image generation or editing model.',
    modelScope: 'Reasoning / Resonant Models',
    version: 4,
    defaultTemplate: PROMPT_REFINER_IMAGE_DEFAULT_TEMPLATE,
    placeholders: REFINER_PLACEHOLDERS
  },
  {
    id: 'prompt-refiner-video',
    title: 'Video Studio Prompt Refiner',
    description:
      'System prompt used when a reasoning model refines your prompt before sending it to a video generation model.',
    modelScope: 'Reasoning / Resonant Models',
    version: 4,
    defaultTemplate: PROMPT_REFINER_VIDEO_DEFAULT_TEMPLATE,
    placeholders: REFINER_PLACEHOLDERS
  },
  {
    id: 'prompt-refiner-segment',
    title: 'Segment Studio Prompt Refiner',
    description:
      'System prompt used when a reasoning model refines your prompt into a target object phrase for segmentation.',
    modelScope: 'Reasoning / Resonant Models',
    version: 4,
    defaultTemplate: PROMPT_REFINER_SEGMENT_DEFAULT_TEMPLATE,
    placeholders: REFINER_PLACEHOLDERS
  },
  {
    id: 'prompt-refiner-voice',
    title: 'Voice Studio Prompt Refiner',
    description:
      'System prompt used when a reasoning model refines your prompt or instruction for Voice Studio.',
    modelScope: 'Reasoning / Resonant Models',
    version: 5,
    defaultTemplate: PROMPT_REFINER_VOICE_DEFAULT_TEMPLATE,
    placeholders: REFINER_PLACEHOLDERS
  },
  {
    id: 'mixed-spark',
    title: 'Mixed Studio (Muse Spark)',
    description:
      'System prompt for Muse Spark, the creative production director in Mixed Studio that coordinates questions and multimodal generations.',
    modelScope: 'Reasoning / Resonant Models',
    version: 3,
    defaultTemplate: MIXED_SPARK_DEFAULT_TEMPLATE,
    placeholders: [
      {
        token: '{reference_material}',
        description: 'Formatted list of available project assets (ids, names, modalities)'
      }
    ]
  }
] as const

export function getBuiltinInternalPrompt(
  id: InternalPromptId,
  definitions: readonly InternalPromptDefinition[] = BUILTIN_INTERNAL_PROMPTS
): InternalPromptDefinition {
  const found = definitions.find((item) => item.id === id)
  if (!found) {
    throw new Error(`Unknown internal prompt ID: ${id}`)
  }
  return found
}

export function selectPromptTemplate(
  id: InternalPromptId,
  customPrompts?: Record<string, CustomPromptEntry>,
  definitions: readonly InternalPromptDefinition[] = BUILTIN_INTERNAL_PROMPTS
): { template: string; isCustomized: boolean; definition: InternalPromptDefinition } {
  const definition = getBuiltinInternalPrompt(id, definitions)
  const customContent = customPrompts?.[id]?.content
  if (typeof customContent === 'string' && customContent.trim().length > 0) {
    return {
      template: customContent,
      isCustomized: true,
      definition
    }
  }
  return {
    template: definition.defaultTemplate,
    isCustomized: false,
    definition
  }
}

export function substitutePromptPlaceholders(
  template: string,
  vars: Record<string, string>
): string {
  return template.replace(
    /\{\{([a-zA-Z0-9_]+)\}\}|\{([a-zA-Z0-9_]+)\}/g,
    (_match, doubleKey?: string, singleKey?: string) => {
      const key = doubleKey ?? singleKey ?? ''
      if (Object.prototype.hasOwnProperty.call(vars, key)) {
        return vars[key] ?? ''
      }
      if (
        (key === 'assets' || key === 'assetList') &&
        Object.prototype.hasOwnProperty.call(vars, 'reference_material')
      ) {
        return vars.reference_material ?? ''
      }
      if (key === 'assets' && Object.prototype.hasOwnProperty.call(vars, 'assetList')) {
        return vars.assetList ?? ''
      }
      return ''
    }
  )
}

export function resolveInternalPrompt(
  id: InternalPromptId,
  customPrompts: Record<string, CustomPromptEntry> | undefined,
  vars: Record<string, string>,
  definitions: readonly InternalPromptDefinition[] = BUILTIN_INTERNAL_PROMPTS
): string {
  const { template } = selectPromptTemplate(id, customPrompts, definitions)
  return substitutePromptPlaceholders(template, vars)
}

export function buildInternalPromptViewModels(
  customPrompts?: Record<string, CustomPromptEntry>,
  definitions: readonly InternalPromptDefinition[] = BUILTIN_INTERNAL_PROMPTS
): InternalPromptInfo[] {
  return definitions.map((def) => {
    const customEntry = customPrompts?.[def.id]
    const isCustomized = Boolean(customEntry && customEntry.content.trim().length > 0)
    const hasNewerDefault = Boolean(
      isCustomized &&
        customEntry?.baseVersion !== undefined &&
        customEntry.baseVersion < def.version
    )

    return {
      ...def,
      ...(isCustomized && customEntry ? { customEntry } : {}),
      isCustomized,
      hasNewerDefault
    }
  })
}
