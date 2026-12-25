import { getBuiltinModel } from './modelCatalog'
import type {
  AssetRef,
  ImageParams,
  ModelInfo,
  SegmentParams,
  StudioMode,
  VideoParams,
  VoiceParams
} from './types'

export type ModelDescriptor = ModelInfo

export interface PreRunCostEstimateInput {
  model: ModelDescriptor | undefined
  studioMode: StudioMode
  attachedInputs: AssetRef[]
  videoParams?: VideoParams
  imageParams?: ImageParams
  segmentParams?: SegmentParams
  voiceParams?: VoiceParams
  promptText?: string
  promptWithReasoning?: boolean
  refinementModel?: ModelDescriptor
}

export interface PreRunCostEstimate {
  totalUsd: number | null
  label: string
  tooltip: string
  hasUnknownInputDuration: boolean
  breakdown: Array<{ item: string; usd?: number; note?: string }>
}

const DEFAULT_REFINEMENT_OUTPUT_TOKENS = 400
const DEFAULT_REFINEMENT_OVERHEAD_TOKENS = 350
const SAM_MIN_VIDEO_FRAMES = 50
const SAM_EST_FPS = 30

function estimateTextTokens(text: string): number {
  if (!text) return 0
  return Math.ceil(text.length / 4)
}

function formatUsd(amount: number, decimals?: number): string {
  if (decimals !== undefined) return `$${amount.toFixed(decimals)}`
  if (amount === 0) return '$0.00'
  if (amount < 0.01) return `$${amount.toFixed(4)}`
  if (amount < 0.1) return `$${amount.toFixed(3)}`
  return `$${amount.toFixed(2)}`
}

export function estimatePreRunCost(input: PreRunCostEstimateInput): PreRunCostEstimate | null {
  const {
    model,
    studioMode,
    attachedInputs,
    videoParams,
    imageParams,
    segmentParams,
    voiceParams,
    promptText = '',
    promptWithReasoning = false,
    refinementModel
  } = input

  if (!model) return null
  const pricing = model.pricing
  if (!pricing || pricing.unitType === 'free') return null

  const breakdown: Array<{ item: string; usd?: number; note?: string }> = []
  let hasUnknownInputDuration = false

  // Optional prompt refinement add-on for non-reasoning studios
  let refinementUsd = 0
  if (promptWithReasoning && studioMode !== 'reasoning' && studioMode !== 'mixed') {
    const rModel = refinementModel ?? getBuiltinModel('muse-spark-1.3')
    const rp = rModel?.pricing
    if (rp && rp.unitType === 'tokens') {
      const estInputTokens = estimateTextTokens(promptText) + DEFAULT_REFINEMENT_OVERHEAD_TOKENS
      const estOutputTokens = DEFAULT_REFINEMENT_OUTPUT_TOKENS
      refinementUsd =
        (estInputTokens * (rp.inputPer1MTokens ?? 0) +
          estOutputTokens * (rp.outputPer1MTokens ?? 0)) /
        1_000_000
      breakdown.push({
        item: `${rModel?.name ?? 'Prompt refinement'}`,
        usd: refinementUsd,
        note: `~${estInputTokens} in / ~${estOutputTokens} out est. tokens`
      })
    }
  }

  // 1. Video
  if (studioMode === 'video' || pricing.unitType === 'video_second') {
    const rate = pricing.perVideoSecond ?? 0
    if (rate <= 0) return null

    const outSecs = videoParams?.durationSeconds ?? model.parameterCapabilities?.video?.defaultDurationSeconds ?? 5
    const outUsd = outSecs * rate
    const isExtend = videoParams?.mode === 'extend'
    breakdown.push({
      item: `Output video ${outSecs}s`,
      usd: outUsd,
      ...(isExtend ? { note: 'Extend mode' } : {})
    })

    const videoInputs = attachedInputs.filter((a) => a.modality === 'video')
    let inputUsd = 0
    let knownInputSecs = 0
    for (const v of videoInputs) {
      const dur = v.metadata?.durationSec
      if (typeof dur === 'number' && dur > 0) {
        knownInputSecs += dur
        inputUsd += dur * rate
      } else {
        hasUnknownInputDuration = true
      }
    }

    if (knownInputSecs > 0) {
      breakdown.push({
        item: `Input video ${knownInputSecs}s`,
        usd: inputUsd,
        note: isExtend ? 'Includes extended source video' : undefined
      })
    }
    if (hasUnknownInputDuration) {
      breakdown.push({
        item: 'Input video (duration unknown)',
        note: `+${formatUsd(rate, 2)}/s per input video second`
      })
    }

    const totalUsd = outUsd + inputUsd + refinementUsd
    const label = hasUnknownInputDuration
      ? `~${formatUsd(totalUsd)} + input`
      : `~${formatUsd(totalUsd)}`
    const parts = breakdown.map((b) =>
      b.usd !== undefined
        ? `${b.item} (${formatUsd(b.usd)})${b.note ? ` [${b.note}]` : ''}`
        : `${b.item}${b.note ? ` (${b.note})` : ''}`
    )
    return {
      totalUsd,
      label,
      tooltip: parts.join(' + '),
      hasUnknownInputDuration,
      breakdown
    }
  }

  // 2. Image
  if (studioMode === 'image' || pricing.unitType === 'image') {
    const rate = pricing.perImage ?? 0
    if (rate <= 0) return null

    const maxCount = model.parameterCapabilities?.image?.maxCount ?? 10
    const count = Math.max(1, Math.min(imageParams?.count ?? 1, maxCount))
    const imageUsd = count * rate
    const refImages = attachedInputs.filter((a) => a.modality === 'image')

    breakdown.unshift({
      item: `${count} image${count === 1 ? '' : 's'}`,
      usd: imageUsd,
      ...(refImages.length > 0
        ? { note: `${refImages.length} edit reference${refImages.length === 1 ? '' : 's'}` }
        : {})
    })

    const totalUsd = imageUsd + refinementUsd
    const parts = breakdown.map((b) =>
      b.usd !== undefined
        ? `${b.item} (${formatUsd(b.usd)})${b.note ? ` [${b.note}]` : ''}`
        : b.item
    )
    return {
      totalUsd,
      label: `~${formatUsd(totalUsd, refinementUsd > 0 ? 4 : 2)}`,
      tooltip: parts.join(' + '),
      hasUnknownInputDuration: false,
      breakdown
    }
  }

  // 3. Segment (SAM 3.1)
  if (studioMode === 'segment' || pricing.unitType === 'sam_image' || pricing.unitType === 'sam_video_frame') {
    const videoInput = attachedInputs.find((a) => a.modality === 'video')
    if (videoInput && pricing.per1KSamVideoFrames) {
      const ratePerFrame = pricing.per1KSamVideoFrames / 1000
      let frames: number
      if (segmentParams?.frameCount !== undefined) {
        frames = Math.max(SAM_MIN_VIDEO_FRAMES, segmentParams.frameCount)
      } else if (videoInput.metadata?.frameCount !== undefined) {
        frames = Math.max(SAM_MIN_VIDEO_FRAMES, videoInput.metadata.frameCount)
      } else if (typeof videoInput.metadata?.durationSec === 'number' && videoInput.metadata.durationSec > 0) {
        frames = Math.max(SAM_MIN_VIDEO_FRAMES, Math.ceil(videoInput.metadata.durationSec * SAM_EST_FPS))
      } else {
        frames = SAM_MIN_VIDEO_FRAMES
        hasUnknownInputDuration = true
      }
      const samUsd = frames * ratePerFrame
      breakdown.unshift({
        item: `Video segment (${frames} frames${hasUnknownInputDuration ? ' min' : ''})`,
        usd: samUsd,
        ...(hasUnknownInputDuration ? { note: 'duration unknown; minimum 50 frames billed' } : {})
      })
      const totalUsd = samUsd + refinementUsd
      const parts = breakdown.map((b) =>
        b.usd !== undefined
          ? `${b.item} (${formatUsd(b.usd, 4)})${b.note ? ` [${b.note}]` : ''}`
          : b.item
      )
      return {
        totalUsd,
        label: hasUnknownInputDuration ? `~${formatUsd(totalUsd, 4)}+` : `~${formatUsd(totalUsd, 4)}`,
        tooltip: parts.join(' + '),
        hasUnknownInputDuration,
        breakdown
      }
    }

    const per1K = pricing.per1KSamImages ?? 0
    if (per1K <= 0) return null
    const imageCount = Math.max(1, attachedInputs.filter((a) => a.modality === 'image').length)
    const samUsd = imageCount * (per1K / 1000)
    breakdown.unshift({
      item: `${imageCount} image${imageCount === 1 ? '' : 's'} segment`,
      usd: samUsd
    })
    const totalUsd = samUsd + refinementUsd
    const parts = breakdown.map((b) =>
      b.usd !== undefined ? `${b.item} (${formatUsd(b.usd, 4)})` : b.item
    )
    return {
      totalUsd,
      label: `~${formatUsd(totalUsd, 4)}`,
      tooltip: parts.join(' + '),
      hasUnknownInputDuration: false,
      breakdown
    }
  }

  // 4. Voice
  if (studioMode === 'voice' || pricing.unitType === 'audio_minute') {
    const rate = pricing.perAudioMinute ?? 0
    if (rate <= 0) return null

    const isRealtime =
      model.capability === 'voice_realtime' ||
      voiceParams?.mode === 'realtime_asr' ||
      voiceParams?.mode === 'realtime_voice'

    if (isRealtime) {
      breakdown.push({ item: 'Realtime voice', note: `${formatUsd(rate, 3)}/min` })
      return {
        totalUsd: null,
        label: `${formatUsd(rate, 3)}/min`,
        tooltip: `Realtime streaming billed at ${formatUsd(rate, 3)} per minute`,
        hasUnknownInputDuration: false,
        breakdown
      }
    }

    const audioInputs = attachedInputs.filter((a) => a.modality === 'audio')
    if (audioInputs.length === 0) {
      breakdown.push({ item: 'Batch transcribe', note: `${formatUsd(rate, 3)}/min` })
      return {
        totalUsd: null,
        label: `${formatUsd(rate, 3)}/min`,
        tooltip: `Batch transcription billed at ${formatUsd(rate, 3)} per audio minute`,
        hasUnknownInputDuration: false,
        breakdown
      }
    }

    let knownSecs = 0
    for (const a of audioInputs) {
      const dur = a.metadata?.durationSec
      if (typeof dur === 'number' && dur > 0) {
        knownSecs += dur
      } else {
        hasUnknownInputDuration = true
      }
    }

    if (knownSecs > 0) {
      const audioUsd = (knownSecs / 60) * rate
      breakdown.push({
        item: `Audio ${knownSecs}s (${(knownSecs / 60).toFixed(2)}m)`,
        usd: audioUsd
      })
      if (hasUnknownInputDuration) {
        breakdown.push({
          item: 'Additional audio (duration unknown)',
          note: `+${formatUsd(rate, 3)}/min`
        })
      }
      const totalUsd = audioUsd + refinementUsd
      return {
        totalUsd,
        label: hasUnknownInputDuration ? `~${formatUsd(totalUsd, 4)} + input` : `~${formatUsd(totalUsd, 4)}`,
        tooltip: breakdown
          .map((b) => (b.usd !== undefined ? `${b.item} (${formatUsd(b.usd, 4)})` : `${b.item} (${b.note})`))
          .join(' + '),
        hasUnknownInputDuration,
        breakdown
      }
    }

    breakdown.push({ item: 'Audio (duration unknown)', note: `${formatUsd(rate, 3)}/min` })
    return {
      totalUsd: null,
      label: `${formatUsd(rate, 3)}/min`,
      tooltip: `Batch transcription billed at ${formatUsd(rate, 3)}/min (audio duration unknown)`,
      hasUnknownInputDuration: true,
      breakdown
    }
  }

  // 5. Reasoning & Mixed (tokens)
  if (studioMode === 'reasoning' || studioMode === 'mixed' || pricing.unitType === 'tokens') {
    const inRate = pricing.inputPer1MTokens ?? 0
    const outRate = pricing.outputPer1MTokens ?? 0
    const label = `$${inRate} / $${outRate} per 1M`
    const promptTokens = estimateTextTokens(promptText)
    const textAssetBytes = attachedInputs
      .filter((a) => a.modality === 'text' || a.modality === 'json')
      .reduce((sum, a) => sum + (a.sizeBytes ?? 0), 0)
    const assetTokens = Math.ceil(textAssetBytes / 4)
    const totalInputTokens = promptTokens + assetTokens

    if (totalInputTokens > 0) {
      const estInUsd = (totalInputTokens * inRate) / 1_000_000
      breakdown.push({
        item: `~${totalInputTokens} est. input tokens`,
        usd: estInUsd,
        note: 'output billed at output rate'
      })
      return {
        totalUsd: null,
        label,
        tooltip: `${label} · Prompt input ~${totalInputTokens} tokens (~${formatUsd(estInUsd, 5)}); output tokens billed separately at $${outRate}/1M`,
        hasUnknownInputDuration: false,
        breakdown
      }
    }

    breakdown.push({ item: 'Token pricing', note: label })
    return {
      totalUsd: null,
      label,
      tooltip: `Input: $${inRate}/1M tokens · Output & reasoning: $${outRate}/1M tokens`,
      hasUnknownInputDuration: false,
      breakdown
    }
  }

  return null
}
