import type { ModelInfo, RunRequest, StudioMode } from '@shared/types'

export function isNonReasoningTarget(studioMode: StudioMode, targetModel?: ModelInfo): boolean {
  return studioMode !== 'reasoning' && targetModel?.capability !== 'reasoning'
}

function buildStudioGuidance(
  studioMode: StudioMode,
  request: RunRequest,
  inputAssetCount: number
): string {
  switch (studioMode) {
    case 'image': {
      const mode =
        request.image?.mode === 'edit' || inputAssetCount > 0 ? 'image editing' : 'image generation'
      const details = [
        request.image?.aspectRatio ? `aspect ratio ${request.image.aspectRatio}` : null,
        request.image?.size ? `size ${request.image.size}` : null,
        request.image?.quality ? `quality ${request.image.quality}` : null
      ]
        .filter(Boolean)
        .join(', ')
      return [
        `Target modality: ${mode}${details ? ` (${details})` : ''}.`,
        'Write a vivid, concrete visual prompt specifying subject, composition, framing, camera angle/lens, lighting, color palette, mood, and artistic medium/style.',
        inputAssetCount > 0
          ? 'Reference the attached image(s) clearly, specifying what to preserve and what to change.'
          : null
      ]
        .filter(Boolean)
        .join(' ')
    }
    case 'video': {
      const details = [
        request.video?.durationSeconds ? `${request.video.durationSeconds}s duration` : null,
        request.video?.aspectRatio ? `aspect ratio ${request.video.aspectRatio}` : null,
        request.video?.resolution ? `resolution ${request.video.resolution}` : null
      ]
        .filter(Boolean)
        .join(', ')
      return [
        `Target modality: video generation${details ? ` (${details})` : ''}.`,
        'Describe temporal progression and motion over time, camera movement (e.g., dolly, pan, tracking, static), scene environment, lighting, atmosphere, and synchronized audio/sound cues where appropriate.'
      ].join(' ')
    }
    case 'voice': {
      const details = [
        request.voice?.mode ? `mode ${request.voice.mode}` : null,
        request.voice?.language ? `language ${request.voice.language}` : null
      ]
        .filter(Boolean)
        .join(', ')
      return [
        `Target modality: voice/audio${details ? ` (${details})` : ''}.`,
        'Produce a clear, concise, natural prompt or spoken-audio instruction with relevant domain/terminology context and zero meta-commentary.'
      ].join(' ')
    }
    case 'segment': {
      return [
        'Target modality: object detection & segmentation (SAM 3.1).',
        'Convert the user request into a single short, concrete target object noun phrase (e.g., "yellow school bus" or "red sports car") — no conversational phrasing or comma-separated lists.'
      ].join(' ')
    }
    default:
      return 'Refine the user request into a clear, effective prompt for the target model.'
  }
}

export interface PromptRefinementSystemPromptOptions {
  studioMode: StudioMode
  targetModelId: string
  targetModel?: ModelInfo
  request: RunRequest
  inputAssetCount: number
  inputAssetNames?: string[]
}

export function buildPromptRefinementSystemPrompt(
  options: PromptRefinementSystemPromptOptions
): string {
  const { studioMode, targetModelId, targetModel, request, inputAssetCount, inputAssetNames } =
    options
  const modelLabel = targetModel ? `${targetModel.name} (${targetModelId})` : targetModelId
  const modelDesc = targetModel?.description ? `Model notes: ${targetModel.description}` : ''
  const studioGuidance = buildStudioGuidance(studioMode, request, inputAssetCount)
  const attachmentGuidance =
    inputAssetCount > 0 || (inputAssetNames && inputAssetNames.length > 0)
      ? [
          inputAssetNames && inputAssetNames.length > 0
            ? `Attached input assets: ${inputAssetNames.join(', ')}.`
            : null,
          'If the user prompt references an attached asset using @filename (e.g. @dog.png), treat @filename as referring to that attached input asset, preserve clear references to the attached input(s) for the target model, and do NOT invent unattached filenames.'
        ]
          .filter(Boolean)
          .join(' ')
      : ''

  return [
    `You are an expert prompt engineer preparing a single final prompt for ${modelLabel} in the ${studioMode} studio.`,
    modelDesc,
    studioGuidance,
    attachmentGuidance,
    'STRICT OUTPUT RULES:',
    '- Output ONLY the final refined prompt text itself.',
    '- Do NOT include any preamble, greeting, explanation, commentary, or labels (such as "Here is your prompt:", "Refined prompt:", or "Prompt:").',
    '- Do NOT wrap the output in markdown code fences (```) or surrounding quotation marks ("..." or \'...\').',
    '- Your entire response will be passed verbatim as the input prompt to the target model.'
  ]
    .filter(Boolean)
    .join('\n')
}

const LEAD_IN_PREFIX_RE =
  /^(?:here(?:'s| is)\s+(?:the\s+|your\s+)?(?:refined\s+|final\s+)?prompt|refined\s+prompt|final\s+prompt|prompt)\s*:\s*/i

function stripSurroundingQuotes(text: string): string {
  const pairs: Array<[string, string]> = [
    ['"', '"'],
    ["'", "'"],
    ['`', '`'],
    ['\u201c', '\u201d'],
    ['\u2018', '\u2019']
  ]
  for (const [open, close] of pairs) {
    if (text.length >= 2 && text.startsWith(open) && text.endsWith(close)) {
      return text.slice(open.length, text.length - close.length).trim()
    }
  }
  return text
}

/**
 * Strips accidental markdown code fences, conversational lead-ins, and surrounding quotes
 * from a reasoning model's prompt-refinement output.
 */
export function sanitizeRefinedPrompt(raw: string): string {
  let cleaned = raw.trim()
  if (!cleaned) return ''

  // Unwrap a single outer markdown code fence block if present.
  const fenceMatch = cleaned.match(/^```[^\n]*\n([\s\S]*?)\n?```$/)
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim()
  }

  // Strip common conversational prefixes like "Here is your prompt:" or "Prompt:".
  cleaned = cleaned.replace(LEAD_IN_PREFIX_RE, '').trim()

  // Strip surrounding quotes (up to 2 passes in case quotes wrapped a prefixed string or vice versa).
  cleaned = stripSurroundingQuotes(cleaned)
  cleaned = cleaned.replace(LEAD_IN_PREFIX_RE, '').trim()
  cleaned = stripSurroundingQuotes(cleaned)

  return cleaned
}
