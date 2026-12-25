import { describe, expect, it } from 'vitest'
import { estimatePreRunCost } from '../src/shared/costEstimate'
import { getBuiltinModel } from '../src/shared/modelCatalog'
import type { AssetRef } from '../src/shared/types'

function makeAsset(overrides: Partial<AssetRef> = {}): AssetRef {
  return {
    id: 'asset-1',
    projectId: 'proj-1',
    kind: 'reference',
    modality: 'image',
    filename: 'sample.png',
    relativePath: 'references/sample.png',
    mimeType: 'image/png',
    sizeBytes: 1024,
    sha256: 'abc',
    createdAt: '2026-12-25T00:00:00Z',
    url: 'muse-asset://proj-1/asset-1',
    ...overrides
  }
}

describe('estimatePreRunCost', () => {
  it('returns null when model is undefined or free', () => {
    expect(
      estimatePreRunCost({ model: undefined, studioMode: 'reasoning', attachedInputs: [] })
    ).toBeNull()

    const openModel = getBuiltinModel('muse-spark-open')
    expect(
      estimatePreRunCost({ model: openModel, studioMode: 'reasoning', attachedInputs: [] })
    ).toBeNull()
  })

  it('estimates video output cost and known/unknown input video durations', () => {
    const videoModel = getBuiltinModel('muse-video-2.0')

    const outOnly = estimatePreRunCost({
      model: videoModel,
      studioMode: 'video',
      attachedInputs: [],
      videoParams: { durationSeconds: 5 }
    })
    expect(outOnly?.totalUsd).toBeCloseTo(0.4, 5)
    expect(outOnly?.hasUnknownInputDuration).toBe(false)
    expect(outOnly?.label).toBe('~$0.40')

    const withKnownInput = estimatePreRunCost({
      model: videoModel,
      studioMode: 'video',
      attachedInputs: [
        makeAsset({ id: 'v1', modality: 'video', filename: 'clip.mp4', metadata: { durationSec: 5 } })
      ],
      videoParams: { mode: 'extend', extendFromAssetId: 'v1', durationSeconds: 5 }
    })
    expect(withKnownInput?.totalUsd).toBeCloseTo(0.8, 5)
    expect(withKnownInput?.hasUnknownInputDuration).toBe(false)
    expect(withKnownInput?.tooltip).toContain('Extend mode')
    expect(withKnownInput?.label).toBe('~$0.80')

    const withUnknownInput = estimatePreRunCost({
      model: videoModel,
      studioMode: 'video',
      attachedInputs: [makeAsset({ id: 'v2', modality: 'video', filename: 'raw.mp4' })],
      videoParams: { durationSeconds: 5 }
    })
    expect(withUnknownInput?.totalUsd).toBeCloseTo(0.4, 5)
    expect(withUnknownInput?.hasUnknownInputDuration).toBe(true)
    expect(withUnknownInput?.label).toContain('+ input')
    expect(withUnknownInput?.tooltip).toContain('+$0.08/s')
  })

  it('estimates image cost clamped to model maxCount', () => {
    const imageModel = getBuiltinModel('muse-image-2.0')
    const est = estimatePreRunCost({
      model: imageModel,
      studioMode: 'image',
      attachedInputs: [makeAsset({ modality: 'image' })],
      imageParams: { count: 10 } // clamped to maxCount = 4
    })
    expect(est?.totalUsd).toBeCloseTo(0.04, 5)
    expect(est?.label).toBe('~$0.04')
    expect(est?.tooltip).toContain('1 edit reference')
  })

  it('estimates segment cost for multiple images and video (min 50 frames)', () => {
    const samModel = getBuiltinModel('sam-3.1')

    const multiImg = estimatePreRunCost({
      model: samModel,
      studioMode: 'segment',
      attachedInputs: [makeAsset({ id: 'i1' }), makeAsset({ id: 'i2' }), makeAsset({ id: 'i3' })]
    })
    expect(multiImg?.totalUsd).toBeCloseTo(0.0075, 6)
    expect(multiImg?.label).toBe('~$0.0075')

    const unknownVideo = estimatePreRunCost({
      model: samModel,
      studioMode: 'segment',
      attachedInputs: [makeAsset({ id: 'v1', modality: 'video' })]
    })
    expect(unknownVideo?.totalUsd).toBeCloseTo(0.01, 6) // 50 * 0.20 / 1000
    expect(unknownVideo?.hasUnknownInputDuration).toBe(true)
    expect(unknownVideo?.tooltip).toContain('50 frames')

    const knownFrames = estimatePreRunCost({
      model: samModel,
      studioMode: 'segment',
      attachedInputs: [makeAsset({ id: 'v1', modality: 'video' })],
      segmentParams: { frameCount: 200 }
    })
    expect(knownFrames?.totalUsd).toBeCloseTo(0.04, 6) // 200 * 0.20 / 1000
    expect(knownFrames?.hasUnknownInputDuration).toBe(false)
  })

  it('estimates voice realtime and batch transcribe costs', () => {
    const realtimeModel = getBuiltinModel('muse-realtime-voice-1.0')
    const rt = estimatePreRunCost({
      model: realtimeModel,
      studioMode: 'voice',
      attachedInputs: [],
      voiceParams: { mode: 'realtime_voice' }
    })
    expect(rt?.totalUsd).toBeNull()
    expect(rt?.label).toBe('$0.020/min')

    const asrModel = getBuiltinModel('muse-voice-transcribe-1.0')
    const batchKnown = estimatePreRunCost({
      model: asrModel,
      studioMode: 'voice',
      attachedInputs: [makeAsset({ id: 'a1', modality: 'audio', metadata: { durationSec: 120 } })],
      voiceParams: { mode: 'batch_transcribe' }
    })
    expect(batchKnown?.totalUsd).toBeCloseTo(0.006, 6) // 2 min * 0.003
    expect(batchKnown?.hasUnknownInputDuration).toBe(false)

    const batchUnknown = estimatePreRunCost({
      model: asrModel,
      studioMode: 'voice',
      attachedInputs: [makeAsset({ id: 'a2', modality: 'audio' })],
      voiceParams: { mode: 'batch_transcribe' }
    })
    expect(batchUnknown?.totalUsd).toBeNull()
    expect(batchUnknown?.hasUnknownInputDuration).toBe(true)
    expect(batchUnknown?.label).toBe('$0.003/min')
  })

  it('estimates reasoning/mixed token rates with prompt token approximation', () => {
    const spark = getBuiltinModel('muse-spark-1.3')
    const est = estimatePreRunCost({
      model: spark,
      studioMode: 'mixed',
      attachedInputs: [],
      promptText: 'a'.repeat(400) // ~100 tokens
    })
    expect(est?.totalUsd).toBeNull()
    expect(est?.label).toBe('$1.25 / $4.25 per 1M')
    expect(est?.tooltip).toContain('~100 tokens')
  })

  it('adds prompt refinement cost add-on for non-reasoning studios', () => {
    const imageModel = getBuiltinModel('muse-image-2.0')
    const spark = getBuiltinModel('muse-spark-1.3')
    const est = estimatePreRunCost({
      model: imageModel,
      studioMode: 'image',
      attachedInputs: [],
      imageParams: { count: 2 },
      promptText: 'a'.repeat(400),
      promptWithReasoning: true,
      refinementModel: spark
    })
    expect(est?.breakdown.length).toBe(2)
    expect(est?.totalUsd).toBeGreaterThan(0.02)
  })
})
