import { describe, expect, it } from 'vitest'
import {
  calculateCostBreakdown,
  calculateCostUsd,
  roundUsd
} from '../src/main/pricing/costCalculator'
import type { ModelInfo } from '../src/shared/types'

describe('costCalculator', () => {
  describe('roundUsd', () => {
    it('rounds positive finite values to 8 decimal places and clamps invalid/non-positive to 0', () => {
      expect(roundUsd(0.123456789)).toBe(0.12345679)
      expect(roundUsd(-1)).toBe(0)
      expect(roundUsd(NaN)).toBe(0)
      expect(roundUsd(Infinity)).toBe(0)
    })
  })

  describe('reasoning/token models', () => {
    it('computes input, cached input, output, and reasoning tokens for muse-wonder-1.0', () => {
      // Wonder: $4 / $0.20 / $20 per 1M tokens (reasoning billed at output rate)
      const breakdown = calculateCostBreakdown('muse-wonder-1.0', {
        inputTokens: 500_000, // $2.00
        cachedInputTokens: 1_000_000, // $0.20
        outputTokens: 100_000, // $2.00
        reasoningTokens: 50_000 // $1.00
      })

      expect(breakdown.inputCostUsd).toBe(2)
      expect(breakdown.cachedInputCostUsd).toBe(0.2)
      expect(breakdown.outputCostUsd).toBe(2)
      expect(breakdown.reasoningCostUsd).toBe(1)
      expect(breakdown.totalUsd).toBe(5.2)
      expect(
        calculateCostUsd('muse-wonder-1.0', {
          inputTokens: 500_000,
          cachedInputTokens: 1_000_000,
          outputTokens: 100_000,
          reasoningTokens: 50_000
        })
      ).toBe(5.2)
    })

    it('computes costs for muse-spark-1.3 including meta/ gateway prefix normalization', () => {
      // Spark: $1.25 / $0.15 / $4.25 per 1M tokens
      const breakdown = calculateCostBreakdown('meta/muse-spark-1.3', {
        inputTokens: 1_000_000,
        cachedInputTokens: 200_000,
        outputTokens: 100_000,
        reasoningTokens: 100_000
      })

      expect(breakdown.inputCostUsd).toBe(1.25)
      expect(breakdown.cachedInputCostUsd).toBe(0.03)
      expect(breakdown.outputCostUsd).toBe(0.425)
      expect(breakdown.reasoningCostUsd).toBe(0.425)
      expect(breakdown.totalUsd).toBe(2.13)
    })

    it('preserves micro-cent accuracy for muse-ember-1.1', () => {
      // Ember 1.1: $0.07 / $0.002 / $0.35 per 1M tokens
      const breakdown = calculateCostBreakdown('muse-ember-1.1', {
        inputTokens: 10_000, // $0.0007
        cachedInputTokens: 10_000, // $0.00002
        outputTokens: 1_000, // $0.00035
        reasoningTokens: 1_000 // $0.00035
      })

      expect(breakdown.inputCostUsd).toBe(0.0007)
      expect(breakdown.cachedInputCostUsd).toBe(0.00002)
      expect(breakdown.outputCostUsd).toBe(0.00035)
      expect(breakdown.reasoningCostUsd).toBe(0.00035)
      expect(breakdown.totalUsd).toBe(0.00142)
    })
  })

  describe('media, voice, and segmentation models', () => {
    it('computes image generation cost for muse-image-2.0', () => {
      const breakdown = calculateCostBreakdown('muse-image-2.0', { imagesGenerated: 4 })
      expect(breakdown.imageCostUsd).toBe(0.04)
      expect(breakdown.totalUsd).toBe(0.04)
    })

    it('computes video cost including both output and input video seconds for muse-video-2.0', () => {
      const breakdown = calculateCostBreakdown('muse-video-2.0', {
        videoSeconds: 10,
        inputVideoSeconds: 5
      })
      expect(breakdown.videoCostUsd).toBe(1.2)
      expect(breakdown.totalUsd).toBe(1.2)
    })

    it('computes audio duration cost from audioSeconds and audioMinutes', () => {
      // muse-voice-transcribe-1.0: $0.003/min ($0.18/hr)
      const fromSeconds = calculateCostBreakdown('muse-voice-transcribe-1.0', {
        audioSeconds: 120
      })
      expect(fromSeconds.audioCostUsd).toBe(0.006)
      expect(fromSeconds.totalUsd).toBe(0.006)

      // muse-realtime-voice-1.0: $0.02/min
      const fromMinutes = calculateCostBreakdown('muse-realtime-voice-1.0', {
        audioMinutes: 2.5
      })
      expect(fromMinutes.audioCostUsd).toBe(0.05)
      expect(fromMinutes.totalUsd).toBe(0.05)

      // audioMinutes takes precedence over audioSeconds if both are supplied
      const precedence = calculateCostBreakdown('muse-realtime-voice-1.0', {
        audioMinutes: 1,
        audioSeconds: 600
      })
      expect(precedence.audioCostUsd).toBe(0.02)
    })

    it('computes SAM 3.1 image and video frame costs with 50-frame minimum', () => {
      // SAM 3.1: $2.50 / 1K images, $0.20 / 1K video frames (min 50 frames)
      const breakdown = calculateCostBreakdown('sam-3.1', {
        samImages: 20, // $0.05
        samVideoFrames: 500 // $0.10
      })
      expect(breakdown.samImageCostUsd).toBe(0.05)
      expect(breakdown.samVideoCostUsd).toBe(0.1)
      expect(breakdown.totalUsd).toBe(0.15)

      const minFloor = calculateCostBreakdown('sam-3.1', {
        samVideoFrames: 10 // billed at 50 frames = $0.01
      })
      expect(minFloor.samVideoCostUsd).toBe(0.01)
      expect(minFloor.totalUsd).toBe(0.01)
    })

    it('computes web_search query cost at $2.50 per 1K queries', () => {
      const breakdown = calculateCostBreakdown('muse-spark-1.3', {
        webSearchQueries: 4 // $0.01
      })
      expect(breakdown.webSearchCostUsd).toBe(0.01)
      expect(breakdown.totalUsd).toBe(0.01)
    })
  })

  describe('unknown, free, override, and invalid metric handling', () => {
    it('returns zero breakdown for unknown models', () => {
      const breakdown = calculateCostBreakdown('nonexistent-model-xyz', {
        inputTokens: 100_000,
        outputTokens: 50_000,
        imagesGenerated: 3
      })
      expect(breakdown.totalUsd).toBe(0)
      expect(calculateCostUsd('nonexistent-model-xyz', { inputTokens: 100_000 })).toBe(0)
    })

    it('returns zero breakdown for free/open-weight models', () => {
      const breakdown = calculateCostBreakdown('muse-glimmer-1.5', {
        inputTokens: 1_000_000,
        outputTokens: 1_000_000
      })
      expect(breakdown.totalUsd).toBe(0)
    })

    it('uses modelOverride pricing when provided', () => {
      const customModel: ModelInfo = {
        id: 'custom-test-model',
        name: 'Custom Test Model',
        provider: 'meta',
        capability: 'reasoning',
        studioMode: 'reasoning',
        description: 'Custom model override',
        inputModalities: ['text'],
        outputModalities: ['text'],
        endpoints: ['/v1/responses'],
        supportsStreaming: true,
        pricing: {
          unitType: 'tokens',
          inputPer1MTokens: 10,
          outputPer1MTokens: 30
        },
        source: 'live',
        availableInApi: true
      }
      const total = calculateCostUsd(
        'custom-test-model',
        { inputTokens: 100_000, outputTokens: 100_000 },
        customModel
      )
      expect(total).toBe(4)
    })

    it('treats negative, NaN, and Infinity metrics as zero', () => {
      const breakdown = calculateCostBreakdown('muse-wonder-1.0', {
        inputTokens: -500,
        cachedInputTokens: NaN,
        outputTokens: Infinity,
        imagesGenerated: -3
      })
      expect(breakdown.totalUsd).toBe(0)
    })
  })
})
