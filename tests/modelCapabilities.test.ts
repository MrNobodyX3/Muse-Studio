import { describe, expect, it } from 'vitest'
import {
  BUILTIN_MODEL_CATALOG,
  clampRunRequestParamsForModel,
  getBuiltinModel
} from '../src/shared/modelCatalog'
import { ModelInfoSchema } from '../src/shared/ipcSchemas'
import type { RunRequest } from '../src/shared/types'

describe('model parameterCapabilities', () => {
  it('populates valid parameterCapabilities for every built-in model', () => {
    for (const model of BUILTIN_MODEL_CATALOG) {
      expect(() => ModelInfoSchema.parse(model)).not.toThrow()
      expect(model.parameterCapabilities).toBeDefined()
    }
  })

  it('clamps image parameters to muse-image-1.0 capabilities', () => {
    const image1 = getBuiltinModel('muse-image-1.0')
    const req: RunRequest = {
      projectId: 'proj-1',
      studioMode: 'image',
      modelId: 'muse-image-1.0',
      prompt: 'test',
      inputAssetIds: [],
      image: {
        mode: 'generate',
        size: '1280x720', // not supported on 1.0
        aspectRatio: '16:9', // not supported on 1.0
        quality: 'high', // not supported on 1.0
        count: 9 // exceeds maxCount 4
      }
    }

    const clamped = clampRunRequestParamsForModel(req, image1)
    expect(clamped.image).toEqual({
      mode: 'generate',
      size: '1024x1024',
      aspectRatio: '1:1',
      quality: 'auto',
      count: 4
    })
  })

  it('clamps video parameters to muse-video-2.0 capabilities', () => {
    const video2 = getBuiltinModel('muse-video-2.0')
    const req: RunRequest = {
      projectId: 'proj-1',
      studioMode: 'video',
      modelId: 'muse-video-2.0',
      prompt: 'test',
      inputAssetIds: [],
      video: {
        durationSeconds: 60,
        aspectRatio: '5:4',
        resolution: '4k'
      }
    }

    const clamped = clampRunRequestParamsForModel(req, video2)
    expect(clamped.video).toEqual({
      durationSeconds: 30,
      aspectRatio: '16:9',
      resolution: '720p'
    })
  })

  it('clamps voice parameters between transcribe and realtime models', () => {
    const transcribe = getBuiltinModel('muse-voice-transcribe-1.0')
    const realtime = getBuiltinModel('muse-realtime-voice-1.0')

    const req: RunRequest = {
      projectId: 'proj-1',
      studioMode: 'voice',
      modelId: 'muse-realtime-voice-1.0',
      prompt: '',
      inputAssetIds: [],
      voice: {
        mode: 'batch_transcribe',
        diarize: true,
        delegatedModelId: 'muse-ember-1.1'
      }
    }

    const clampedRealtime = clampRunRequestParamsForModel(req, realtime)
    expect(clampedRealtime.voice).toEqual({
      mode: 'realtime_voice',
      diarize: undefined,
      delegatedModelId: 'muse-ember-1.1'
    })

    const clampedTranscribe = clampRunRequestParamsForModel(
      { ...req, modelId: 'muse-voice-transcribe-1.0' },
      transcribe
    )
    expect(clampedTranscribe.voice).toEqual({
      mode: 'batch_transcribe',
      diarize: true,
      delegatedModelId: undefined
    })
  })

  it('clamps reasoning effort and maxTokens to model limits', () => {
    const spark11 = getBuiltinModel('muse-spark-1.1')
    const req: RunRequest = {
      projectId: 'proj-1',
      studioMode: 'reasoning',
      modelId: 'muse-spark-1.1',
      prompt: 'hi',
      inputAssetIds: [],
      reasoning: {
        reasoningEffort: 'max', // not supported on spark 1.1
        temperature: 5,
        maxTokens: 999_999
      }
    }

    const clamped = clampRunRequestParamsForModel(req, spark11)
    expect(clamped.reasoning).toEqual({
      reasoningEffort: 'minimal',
      temperature: 2,
      maxTokens: 131_072
    })
  })

  it('clears unsupported quality parameter on muse-image-2.0', () => {
    const image2 = getBuiltinModel('muse-image-2.0')
    expect(image2?.parameterCapabilities?.image?.qualities).toEqual([])
    const req: RunRequest = {
      projectId: 'proj-1',
      studioMode: 'image',
      modelId: 'muse-image-2.0',
      prompt: 'test',
      inputAssetIds: [],
      image: {
        mode: 'generate',
        size: '1024x1024',
        aspectRatio: '1:1',
        quality: 'high',
        count: 1
      }
    }

    const clamped = clampRunRequestParamsForModel(req, image2)
    expect(clamped.image?.quality).toBeUndefined()
  })
})
