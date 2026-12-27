import { getBuiltinModel } from '@shared/modelCatalog'
import type { ModelInfo, UsageMetrics } from '@shared/types'

export interface CostBreakdown {
  inputCostUsd: number
  cachedInputCostUsd: number
  outputCostUsd: number
  reasoningCostUsd: number
  webSearchCostUsd: number
  imageCostUsd: number
  videoCostUsd: number
  audioCostUsd: number
  samImageCostUsd: number
  samVideoCostUsd: number
  totalUsd: number
}

const ZERO_BREAKDOWN: CostBreakdown = {
  inputCostUsd: 0,
  cachedInputCostUsd: 0,
  outputCostUsd: 0,
  reasoningCostUsd: 0,
  webSearchCostUsd: 0,
  imageCostUsd: 0,
  videoCostUsd: 0,
  audioCostUsd: 0,
  samImageCostUsd: 0,
  samVideoCostUsd: 0,
  totalUsd: 0
}

const SAM_MIN_VIDEO_FRAMES = 50
const WEB_SEARCH_PER_1K_QUERIES_USD = 2.5

/**
 * Rounds a USD value to 8 decimal places to prevent floating-point noise
 * while preserving micro-cent accuracy for low-cost token/frame runs.
 */
export function roundUsd(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) {
    return 0
  }
  return Math.round(amount * 1e8) / 1e8
}

function nonNegative(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0
  }
  return value
}

/**
 * Computes a granular USD cost breakdown from UsageMetrics and model pricing.
 * Reasoning tokens are billed at the output token rate per Meta Model API docs.
 */
export function calculateCostBreakdown(
  modelId: string,
  metrics: UsageMetrics,
  modelOverride?: ModelInfo
): CostBreakdown {
  const model = modelOverride ?? getBuiltinModel(modelId)
  if (!model || model.pricing.unitType === 'free') {
    return { ...ZERO_BREAKDOWN }
  }

  const p = model.pricing

  const inputTokens = nonNegative(metrics.inputTokens)
  const cachedInputTokens = nonNegative(metrics.cachedInputTokens)
  const outputTokens = nonNegative(metrics.outputTokens)
  const reasoningTokens = nonNegative(metrics.reasoningTokens)

  const inputRate = nonNegative(p.inputPer1MTokens)
  const cachedRate = nonNegative(p.cachedInputPer1MTokens)
  const outputRate = nonNegative(p.outputPer1MTokens)

  const inputCostUsd = (inputTokens / 1_000_000) * inputRate
  const cachedInputCostUsd = (cachedInputTokens / 1_000_000) * cachedRate
  const outputCostUsd = (outputTokens / 1_000_000) * outputRate
  // Reasoning tokens always bill at the output token rate.
  const reasoningCostUsd = (reasoningTokens / 1_000_000) * outputRate

  const webSearchQueries = nonNegative(metrics.webSearchQueries)
  const webSearchCostUsd = (webSearchQueries / 1000) * WEB_SEARCH_PER_1K_QUERIES_USD

  const imagesGenerated = nonNegative(metrics.imagesGenerated)
  const imageCostUsd = imagesGenerated * nonNegative(p.perImage)

  const videoSeconds = nonNegative(metrics.videoSeconds)
  const inputVideoSeconds = nonNegative(metrics.inputVideoSeconds)
  const videoCostUsd = (videoSeconds + inputVideoSeconds) * nonNegative(p.perVideoSecond)

  const audioMinutes =
    metrics.audioMinutes !== undefined
      ? nonNegative(metrics.audioMinutes)
      : nonNegative(metrics.audioSeconds) / 60
  const audioCostUsd = audioMinutes * nonNegative(p.perAudioMinute)

  const samImages = nonNegative(metrics.samImages)
  const rawSamVideoFrames = nonNegative(metrics.samVideoFrames)
  const samVideoFrames =
    rawSamVideoFrames > 0 ? Math.max(SAM_MIN_VIDEO_FRAMES, rawSamVideoFrames) : 0
  const samImageCostUsd = (samImages / 1000) * nonNegative(p.per1KSamImages)
  const samVideoCostUsd = (samVideoFrames / 1000) * nonNegative(p.per1KSamVideoFrames)

  const totalUsd =
    inputCostUsd +
    cachedInputCostUsd +
    outputCostUsd +
    reasoningCostUsd +
    webSearchCostUsd +
    imageCostUsd +
    videoCostUsd +
    audioCostUsd +
    samImageCostUsd +
    samVideoCostUsd

  return {
    inputCostUsd: roundUsd(inputCostUsd),
    cachedInputCostUsd: roundUsd(cachedInputCostUsd),
    outputCostUsd: roundUsd(outputCostUsd),
    reasoningCostUsd: roundUsd(reasoningCostUsd),
    webSearchCostUsd: roundUsd(webSearchCostUsd),
    imageCostUsd: roundUsd(imageCostUsd),
    videoCostUsd: roundUsd(videoCostUsd),
    audioCostUsd: roundUsd(audioCostUsd),
    samImageCostUsd: roundUsd(samImageCostUsd),
    samVideoCostUsd: roundUsd(samVideoCostUsd),
    totalUsd: roundUsd(totalUsd)
  }
}

/**
 * Computes total USD cost from UsageMetrics and model pricing.
 */
export function calculateCostUsd(
  modelId: string,
  metrics: UsageMetrics,
  modelOverride?: ModelInfo
): number {
  return calculateCostBreakdown(modelId, metrics, modelOverride).totalUsd
}
