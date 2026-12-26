import {
  getPromptRefinerIdForStudio,
  selectPromptTemplate,
  substitutePromptPlaceholders
} from '@shared/internalPrompts'
import type { CustomPromptEntry, ModelInfo, RunRequest, StudioMode } from '@shared/types'

export function isNonReasoningTarget(studioMode: StudioMode, targetModel?: ModelInfo): boolean {
  return studioMode !== 'reasoning' && targetModel?.capability !== 'reasoning'
}

function buildStudioDetails(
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
      return `Target modality: ${mode}${details ? ` (${details})` : ''}.`
    }
    case 'video': {
      const details = [
        request.video?.durationSeconds ? `${request.video.durationSeconds}s duration` : null,
        request.video?.aspectRatio ? `aspect ratio ${request.video.aspectRatio}` : null,
        request.video?.resolution ? `resolution ${request.video.resolution}` : null
      ]
        .filter(Boolean)
        .join(', ')
      return `Target modality: video generation${details ? ` (${details})` : ''}.`
    }
    case 'voice': {
      const details = [
        request.voice?.mode ? `mode ${request.voice.mode}` : null,
        request.voice?.language ? `language ${request.voice.language}` : null
      ]
        .filter(Boolean)
        .join(', ')
      return `Target modality: voice/audio${details ? ` (${details})` : ''}.`
    }
    case 'segment':
      return 'Target modality: object detection & segmentation (SAM 3.1).'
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
  customPrompts?: Record<string, CustomPromptEntry>
}

export function buildPromptRefinementSystemPrompt(
  options: PromptRefinementSystemPromptOptions
): string {
  const {
    studioMode,
    targetModelId,
    targetModel,
    request,
    inputAssetCount,
    inputAssetNames,
    customPrompts
  } = options
  const modelLabel = targetModel ? `${targetModel.name} (${targetModelId})` : targetModelId
  const modelDesc = targetModel?.description ? `Model notes: ${targetModel.description}` : ''
  const studioDetails = buildStudioDetails(studioMode, request, inputAssetCount)
  const attachmentGuidance =
    inputAssetCount > 0 || (inputAssetNames && inputAssetNames.length > 0)
      ? [
          inputAssetNames && inputAssetNames.length > 0
            ? `Attached input assets: ${inputAssetNames.join(', ')}.`
            : null,
          'If the user prompt references an attached asset using @filename (such as, but not limited to, referencing an exact attached filename with @), treat @filename as referring to that attached input asset, preserve clear references to the attached input(s) for the target model, and do NOT invent unattached filenames.'
        ]
          .filter(Boolean)
          .join(' ')
      : ''

  const promptId = getPromptRefinerIdForStudio(studioMode)
  const { template, isCustomized } = selectPromptTemplate(promptId, customPrompts)
  let rendered = substitutePromptPlaceholders(template, {
    modelLabel,
    studioMode,
    modelDesc,
    studioDetails,
    studioGuidance: studioDetails,
    attachmentGuidance
  })

  if (!isCustomized) {
    rendered = rendered
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .join('\n')
  }

  if (
    studioDetails &&
    !template.includes('{{studioDetails}}') &&
    !template.includes('{{studioGuidance}}')
  ) {
    rendered = `${rendered.trimEnd()}\n\n${studioDetails}`
  }

  if (attachmentGuidance && !template.includes('{{attachmentGuidance}}')) {
    rendered = `${rendered.trimEnd()}\n\n${attachmentGuidance}`
  }

  return rendered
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
