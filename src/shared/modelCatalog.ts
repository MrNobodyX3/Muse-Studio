import type {
  DefaultSubfolder,
  ModelInfo,
  ReasoningEffort,
  RunRequest,
  StudioMode
} from './types'

export const META_API_BASE_URL = 'https://api.meta.ai/v1'
export const META_WS_BASE_URL = 'wss://api.meta.ai/v1'

export const ALL_REASONING_EFFORTS: ReasoningEffort[] = [
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max'
]

export const DEFAULT_SUBFOLDER_BY_STUDIO: Record<StudioMode, DefaultSubfolder> = {
  reasoning: 'text',
  mixed: 'text',
  image: 'images',
  video: 'video',
  voice: 'audio',
  segment: 'segmentation'
}

export const DEFAULT_MODEL_BY_STUDIO: Record<StudioMode, string> = {
  reasoning: 'muse-spark-1.3',
  mixed: 'muse-spark-1.3',
  image: 'muse-image-2.0',
  video: 'muse-video-2.0',
  voice: 'muse-voice-transcribe-1.0',
  segment: 'sam-3.1'
}

/**
 * Built-in Meta Muse model catalog & pricing table.
 * Source: docs/META_API_RESEARCH.md (December 2026).
 *
 * Reasoning tokens count toward output tokens and bill at the output token rate.
 */
export const BUILTIN_MODEL_CATALOG: ModelInfo[] = [
  // -------------------------------------------------------------------------
  // Hosted Reasoning & Agentic Models
  // -------------------------------------------------------------------------
  {
    id: 'muse-wonder-1.0',
    name: 'Muse Wonder 1.0',
    provider: 'meta',
    capability: 'reasoning',
    studioMode: 'reasoning',
    description:
      'Frontier model for complex software engineering, long-horizon agent orchestration, parallel tool calls, and native computer use.',
    contextWindow: 1_048_576,
    maxOutputTokens: 131_072,
    inputModalities: ['text', 'image', 'video', 'audio', 'pdf'],
    outputModalities: ['text'],
    endpoints: ['/v1/chat/completions', '/v1/responses', '/v1/messages'],
    supportsReasoningEffort: true,
    supportedReasoningEfforts: ALL_REASONING_EFFORTS,
    supportsStreaming: true,
    parameterCapabilities: {
      reasoning: {
        endpoints: ['chat_completions', 'responses'],
        reasoningEfforts: ALL_REASONING_EFFORTS,
        supportsTemperature: true,
        minTemperature: 0,
        maxTemperature: 2,
        defaultTemperature: 0.7,
        supportsMaxTokens: true,
        minMaxTokens: 64,
        maxMaxTokens: 131_072,
        defaultMaxTokens: 8192,
        supportsSystemPrompt: true
      }
    },
    pricing: {
      unitType: 'tokens',
      inputPer1MTokens: 4.0,
      cachedInputPer1MTokens: 0.2,
      outputPer1MTokens: 20.0,
      notes: 'Reasoning tokens billed at output rate ($20.00/1M).'
    },
    source: 'builtin',
    availableInApi: true
  },
  {
    id: 'muse-spark-1.3',
    name: 'Muse Spark 1.3',
    provider: 'meta',
    capability: 'reasoning',
    studioMode: 'reasoning',
    description:
      'Primary reasoning and coding model for agentic workflows with strong cross-modal perception across UIs, documents, and diagrams.',
    contextWindow: 1_048_576,
    maxOutputTokens: 131_072,
    inputModalities: ['text', 'image', 'video', 'audio', 'pdf'],
    outputModalities: ['text'],
    endpoints: ['/v1/chat/completions', '/v1/responses', '/v1/messages'],
    supportsReasoningEffort: true,
    supportedReasoningEfforts: ALL_REASONING_EFFORTS,
    supportsStreaming: true,
    parameterCapabilities: {
      reasoning: {
        endpoints: ['chat_completions', 'responses'],
        reasoningEfforts: ALL_REASONING_EFFORTS,
        supportsTemperature: true,
        minTemperature: 0,
        maxTemperature: 2,
        defaultTemperature: 0.7,
        supportsMaxTokens: true,
        minMaxTokens: 64,
        maxMaxTokens: 131_072,
        defaultMaxTokens: 4096,
        supportsSystemPrompt: true
      }
    },
    pricing: {
      unitType: 'tokens',
      inputPer1MTokens: 1.25,
      cachedInputPer1MTokens: 0.15,
      outputPer1MTokens: 4.25,
      notes: 'Standard API pricing. Reasoning tokens billed at output rate ($4.25/1M).'
    },
    source: 'builtin',
    availableInApi: true
  },
  {
    id: 'muse-spark-1.2',
    name: 'Muse Spark 1.2',
    provider: 'meta',
    capability: 'reasoning',
    studioMode: 'reasoning',
    description:
      'Muse Spark 1.2 reasoning and coding model (Muse Code default baseline).',
    contextWindow: 1_048_576,
    maxOutputTokens: 131_072,
    inputModalities: ['text', 'image', 'video', 'audio', 'pdf'],
    outputModalities: ['text'],
    endpoints: ['/v1/chat/completions', '/v1/responses', '/v1/messages'],
    supportsReasoningEffort: true,
    supportedReasoningEfforts: ALL_REASONING_EFFORTS,
    supportsStreaming: true,
    parameterCapabilities: {
      reasoning: {
        endpoints: ['chat_completions', 'responses'],
        reasoningEfforts: ALL_REASONING_EFFORTS,
        supportsTemperature: true,
        minTemperature: 0,
        maxTemperature: 2,
        defaultTemperature: 0.7,
        supportsMaxTokens: true,
        minMaxTokens: 64,
        maxMaxTokens: 131_072,
        defaultMaxTokens: 4096,
        supportsSystemPrompt: true
      }
    },
    pricing: {
      unitType: 'tokens',
      inputPer1MTokens: 1.25,
      cachedInputPer1MTokens: 0.15,
      outputPer1MTokens: 4.25,
      notes: 'Uses Muse Spark standard API pricing.'
    },
    source: 'builtin',
    availableInApi: true
  },
  {
    id: 'muse-spark-1.1',
    name: 'Muse Spark 1.1',
    provider: 'meta',
    capability: 'reasoning',
    studioMode: 'reasoning',
    description: 'Earlier Muse Spark 1.1 reasoning and multimodal model.',
    contextWindow: 1_048_576,
    maxOutputTokens: 131_072,
    inputModalities: ['text', 'image', 'video', 'audio', 'pdf'],
    outputModalities: ['text'],
    endpoints: ['/v1/chat/completions', '/v1/responses', '/v1/messages'],
    supportsReasoningEffort: true,
    supportedReasoningEfforts: ['minimal', 'low', 'medium', 'high', 'xhigh'],
    supportsStreaming: true,
    parameterCapabilities: {
      reasoning: {
        endpoints: ['chat_completions', 'responses'],
        reasoningEfforts: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        supportsTemperature: true,
        minTemperature: 0,
        maxTemperature: 2,
        defaultTemperature: 0.7,
        supportsMaxTokens: true,
        minMaxTokens: 64,
        maxMaxTokens: 131_072,
        defaultMaxTokens: 4096,
        supportsSystemPrompt: true
      }
    },
    pricing: {
      unitType: 'tokens',
      inputPer1MTokens: 1.25,
      cachedInputPer1MTokens: 0.15,
      outputPer1MTokens: 4.25,
      notes: 'Uses Muse Spark standard API pricing.'
    },
    source: 'builtin',
    availableInApi: true
  },
  {
    id: 'muse-ember-1.1',
    name: 'Muse Ember 1.1',
    provider: 'meta',
    capability: 'reasoning',
    studioMode: 'reasoning',
    description:
      'Lightweight, high-volume multimodal execution model for sub-agents, extraction, routing, classification, and targeted code subtasks.',
    contextWindow: 1_048_576,
    maxOutputTokens: 131_072,
    inputModalities: ['text', 'image', 'video', 'audio', 'pdf'],
    outputModalities: ['text'],
    endpoints: ['/v1/chat/completions', '/v1/responses', '/v1/messages'],
    supportsReasoningEffort: true,
    supportedReasoningEfforts: ALL_REASONING_EFFORTS,
    supportsStreaming: true,
    parameterCapabilities: {
      reasoning: {
        endpoints: ['chat_completions', 'responses'],
        reasoningEfforts: ALL_REASONING_EFFORTS,
        supportsTemperature: true,
        minTemperature: 0,
        maxTemperature: 2,
        defaultTemperature: 0.7,
        supportsMaxTokens: true,
        minMaxTokens: 64,
        maxMaxTokens: 131_072,
        defaultMaxTokens: 4096,
        supportsSystemPrompt: true
      }
    },
    pricing: {
      unitType: 'tokens',
      inputPer1MTokens: 0.07,
      cachedInputPer1MTokens: 0.002,
      outputPer1MTokens: 0.35,
      notes: 'Reasoning tokens billed at output rate ($0.35/1M).'
    },
    source: 'builtin',
    availableInApi: true
  },
  {
    id: 'muse-ember-1.0',
    name: 'Muse Ember 1.0',
    provider: 'meta',
    capability: 'reasoning',
    studioMode: 'reasoning',
    description:
      'Lightweight multimodal model (v1.0 baseline, up to 512K output tokens).',
    contextWindow: 1_048_576,
    maxOutputTokens: 524_288,
    inputModalities: ['text', 'image', 'video', 'audio', 'pdf'],
    outputModalities: ['text'],
    endpoints: ['/v1/chat/completions', '/v1/responses', '/v1/messages'],
    supportsReasoningEffort: true,
    supportedReasoningEfforts: ['minimal', 'low', 'medium', 'high', 'xhigh'],
    supportsStreaming: true,
    parameterCapabilities: {
      reasoning: {
        endpoints: ['chat_completions', 'responses'],
        reasoningEfforts: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        supportsTemperature: true,
        minTemperature: 0,
        maxTemperature: 2,
        defaultTemperature: 0.7,
        supportsMaxTokens: true,
        minMaxTokens: 64,
        maxMaxTokens: 524_288,
        defaultMaxTokens: 4096,
        supportsSystemPrompt: true
      }
    },
    pricing: {
      unitType: 'tokens',
      inputPer1MTokens: 0.1,
      cachedInputPer1MTokens: 0.004,
      outputPer1MTokens: 0.5,
      notes: 'Legacy v1.0 had >200K context tier; base rate shown.'
    },
    source: 'builtin',
    availableInApi: true
  },

  // -------------------------------------------------------------------------
  // Media Generation Models
  // -------------------------------------------------------------------------
  {
    id: 'muse-image-2.0',
    name: 'Muse Image 2.0',
    provider: 'meta',
    capability: 'image',
    studioMode: 'image',
    description:
      'Agentic image generation and multi-reference editing (up to 10 input images) with strong visual consistency.',
    inputModalities: ['text', 'image'],
    outputModalities: ['image'],
    endpoints: ['/v1/images/generations', '/v1/images/edits'],
    supportsStreaming: false,
    parameterCapabilities: {
      image: {
        modes: ['generate', 'edit'],
        sizes: ['1024x1024', '1024x1536', '1536x1024', '1280x720', '720x1280'],
        aspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4', '21:9', '3:2', '2:3'],
        qualities: [],
        outputFormats: ['webp', 'png', 'jpeg'],
        responseFormats: ['b64_json'],
        reasoningStrengths: ['low', 'high'],
        minCount: 1,
        maxCount: 4,
        maxReferenceImages: 10
      }
    },
    pricing: {
      unitType: 'image',
      perImage: 0.01,
      notes: 'Flat rate per image returned across supported output sizes.'
    },
    source: 'builtin',
    availableInApi: true
  },
  {
    id: 'muse-image-1.0',
    name: 'Muse Image 1.0',
    provider: 'meta',
    capability: 'image',
    studioMode: 'image',
    description: 'First-generation Muse Image synthesis and editing model.',
    inputModalities: ['text', 'image'],
    outputModalities: ['image'],
    endpoints: ['/v1/images/generations', '/v1/images/edits'],
    supportsStreaming: false,
    parameterCapabilities: {
      image: {
        modes: ['generate', 'edit'],
        sizes: ['1024x1024', '1024x1536', '1536x1024'],
        aspectRatios: ['1:1', '3:2', '2:3'],
        qualities: ['auto', 'standard'],
        minCount: 1,
        maxCount: 4,
        maxReferenceImages: 4
      }
    },
    pricing: {
      unitType: 'image',
      perImage: 0.01,
      notes: 'Flat rate per image returned.'
    },
    source: 'builtin',
    availableInApi: true
  },
  {
    id: 'muse-video-2.0',
    name: 'Muse Video 2.0',
    provider: 'meta',
    capability: 'video',
    studioMode: 'video',
    description:
      'Generates 4–30 second 720p MP4 clips with native synchronized audio. Supports image, video, and audio reference inputs.',
    inputModalities: ['text', 'image', 'video', 'audio'],
    outputModalities: ['video', 'audio'],
    endpoints: ['/v1/videos', '/v1/videos/{id}', '/v1/videos/{id}/content'],
    supportsStreaming: false,
    parameterCapabilities: {
      video: {
        minDurationSeconds: 4,
        maxDurationSeconds: 30,
        defaultDurationSeconds: 5,
        aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9', 'auto'],
        resolutions: ['720p'],
        supportsInputAssets: true,
        supportsExtend: true
      }
    },
    pricing: {
      unitType: 'video_second',
      perVideoSecond: 0.08,
      notes: 'Input video for editing/continuation is also billed at $0.08/sec.'
    },
    source: 'builtin',
    availableInApi: true
  },

  // -------------------------------------------------------------------------
  // Voice, Speech & Audio Models
  // -------------------------------------------------------------------------
  {
    id: 'muse-voice-transcribe-1.0',
    name: 'Muse Voice Transcribe 1.0',
    provider: 'meta',
    capability: 'voice_asr',
    studioMode: 'voice',
    description:
      'Batch (WAV/Ogg Opus ≤10 min, 32 MB) and realtime WebSocket speech-to-text transcription with turn boundaries and speaker diarization.',
    inputModalities: ['audio'],
    outputModalities: ['text', 'json'],
    endpoints: ['/v1/asr/transcribe', 'wss://api.meta.ai/v1/asr/realtime'],
    supportsStreaming: true,
    parameterCapabilities: {
      voice: {
        modes: ['batch_transcribe', 'realtime_asr'],
        supportsLanguage: true,
        supportsDiarize: true,
        supportsDelegatedModel: false,
        sampleRates: [16000, 24000]
      }
    },
    pricing: {
      unitType: 'audio_minute',
      perAudioMinute: 0.003,
      notes: '$0.18/hour ($0.003/minute).'
    },
    source: 'builtin',
    availableInApi: true
  },
  {
    id: 'muse-realtime-voice-1.0',
    name: 'Muse Realtime Voice 1.0',
    provider: 'meta',
    capability: 'voice_realtime',
    studioMode: 'voice',
    description:
      'Low-latency conversational speech-to-speech over WebSocket with optional delegation to text models like Muse Ember.',
    inputModalities: ['audio', 'text'],
    outputModalities: ['audio', 'text'],
    endpoints: ['wss://api.meta.ai/v1/voice/realtime'],
    supportsStreaming: true,
    parameterCapabilities: {
      voice: {
        modes: ['realtime_voice'],
        supportsLanguage: true,
        supportsDiarize: false,
        supportsDelegatedModel: true,
        sampleRates: [16000, 24000]
      }
    },
    pricing: {
      unitType: 'audio_minute',
      perAudioMinute: 0.02,
      notes: '$0.02/min ($1.20/hour); delegated text model tokens billed separately.'
    },
    source: 'builtin',
    availableInApi: true
  },

  // -------------------------------------------------------------------------
  // Perception & Segmentation Models
  // -------------------------------------------------------------------------
  {
    id: 'sam-3.1',
    name: 'SAM 3.1',
    provider: 'meta',
    capability: 'segmentation',
    studioMode: 'segment',
    description:
      'Segment Anything Model 3.1: detect, segment, and track objects across images and video via text noun phrases, boxes, or points.',
    inputModalities: ['image', 'video', 'text'],
    outputModalities: ['mask', 'json'],
    endpoints: ['/v1/responses'],
    supportsStreaming: true,
    parameterCapabilities: {
      segment: {
        supportsTextPrompts: true,
        supportsPoints: true,
        supportsBoxes: true,
        supportsFrameCount: true,
        maxFrameCount: 10_000
      }
    },
    pricing: {
      unitType: 'sam_image',
      per1KSamImages: 2.5,
      per1KSamVideoFrames: 0.2,
      notes: '$2.50/1,000 images; $0.20/1,000 video frames (min 50 frames typical).'
    },
    source: 'builtin',
    availableInApi: true
  },

  // -------------------------------------------------------------------------
  // Open-Weight / Local Reference Models (informational)
  // -------------------------------------------------------------------------
  {
    id: 'muse-spark-open',
    name: 'Muse Spark Open',
    provider: 'meta',
    capability: 'reasoning',
    studioMode: 'reasoning',
    description:
      'Open-weight sparse MoE variant of Muse Spark (816B total / 42B active, 1M context). Self-host reference entry.',
    contextWindow: 1_048_576,
    maxOutputTokens: 131_072,
    inputModalities: ['text', 'image', 'video', 'audio', 'pdf'],
    outputModalities: ['text'],
    endpoints: [],
    supportsReasoningEffort: true,
    supportedReasoningEfforts: ALL_REASONING_EFFORTS,
    supportsStreaming: true,
    parameterCapabilities: {
      reasoning: {
        endpoints: ['chat_completions', 'responses'],
        reasoningEfforts: ALL_REASONING_EFFORTS,
        supportsTemperature: true,
        minTemperature: 0,
        maxTemperature: 2,
        defaultTemperature: 0.7,
        supportsMaxTokens: true,
        minMaxTokens: 64,
        maxMaxTokens: 131_072,
        defaultMaxTokens: 4096,
        supportsSystemPrompt: true
      }
    },
    pricing: {
      unitType: 'free',
      notes: 'Open-weight / self-hosted (not billed via Meta Model API).'
    },
    source: 'builtin',
    availableInApi: false,
    isOpenWeight: true,
    license: 'Muse Model License',
    architecture: 'Sparse MoE (816B total / 42B active)'
  },
  {
    id: 'muse-glimmer-1.5',
    name: 'Muse Glimmer 1.5',
    provider: 'meta',
    capability: 'reasoning',
    studioMode: 'reasoning',
    description:
      'Open-weight dense multimodal model (~29.6B, 1M+ context) for local agentic and coding tasks with quantized checkpoints.',
    contextWindow: 1_048_576,
    inputModalities: ['text', 'image', 'video'],
    outputModalities: ['text'],
    endpoints: [],
    supportsStreaming: true,
    parameterCapabilities: {
      reasoning: {
        endpoints: ['chat_completions', 'responses'],
        supportsTemperature: true,
        minTemperature: 0,
        maxTemperature: 2,
        defaultTemperature: 0.7,
        supportsMaxTokens: true,
        minMaxTokens: 64,
        maxMaxTokens: 65_536,
        defaultMaxTokens: 4096,
        supportsSystemPrompt: true
      }
    },
    pricing: {
      unitType: 'free',
      notes: 'Open-weight / self-hosted under Apache 2.0.'
    },
    source: 'builtin',
    availableInApi: false,
    isOpenWeight: true,
    license: 'Apache 2.0',
    architecture: 'Dense Causal Transformer (~29.6B)'
  }
]

const CATALOG_MAP = new Map<string, ModelInfo>(
  BUILTIN_MODEL_CATALOG.map((model) => [model.id, model])
)

/**
 * Looks up a model in the built-in catalog by bare ID (or strips a `meta/` gateway prefix).
 */
export function getBuiltinModel(modelId: string): ModelInfo | undefined {
  const normalized = modelId.startsWith('meta/') ? modelId.slice(5) : modelId
  return CATALOG_MAP.get(normalized)
}

export function getBuiltinModelsByStudio(mode: StudioMode): ModelInfo[] {
  return BUILTIN_MODEL_CATALOG.filter((m) => m.studioMode === mode && m.availableInApi)
}

function clampNumber(value: number, min?: number, max?: number): number {
  let result = value
  if (min !== undefined && result < min) result = min
  if (max !== undefined && result > max) result = max
  return result
}

function pickSupported<T>(value: T | undefined, supported: T[] | undefined): T | undefined {
  if (!supported || supported.length === 0) return value
  if (value !== undefined && supported.includes(value)) return value
  return supported[0]
}

/**
 * Clamps and normalizes RunRequest modality parameters against the chosen model's
 * declared parameterCapabilities.
 */
export function clampRunRequestParamsForModel(
  request: RunRequest,
  model?: ModelInfo
): RunRequest {
  const caps = model?.parameterCapabilities
  if (!caps) return request

  const next: RunRequest = { ...request }

  if (caps.reasoning && request.reasoning) {
    const rCaps = caps.reasoning
    const r = { ...request.reasoning }
    if (r.endpoint && rCaps.endpoints.length > 0 && !rCaps.endpoints.includes(r.endpoint)) {
      r.endpoint = rCaps.endpoints[0]
    }
    if (r.reasoningEffort) {
      r.reasoningEffort = rCaps.reasoningEfforts?.length
        ? pickSupported(r.reasoningEffort, rCaps.reasoningEfforts)
        : undefined
    }
    if (r.temperature !== undefined) {
      r.temperature = rCaps.supportsTemperature
        ? clampNumber(r.temperature, rCaps.minTemperature, rCaps.maxTemperature)
        : undefined
    }
    if (r.maxTokens !== undefined) {
      r.maxTokens = rCaps.supportsMaxTokens
        ? clampNumber(r.maxTokens, rCaps.minMaxTokens, rCaps.maxMaxTokens)
        : undefined
    }
    if (!rCaps.supportsSystemPrompt) {
      r.systemPrompt = undefined
    }
    next.reasoning = r
  }

  if (caps.image && request.image) {
    const iCaps = caps.image
    const img = { ...request.image }
    if (img.mode) img.mode = pickSupported(img.mode, iCaps.modes)
    if (img.size) img.size = pickSupported(img.size, iCaps.sizes)
    if (img.aspectRatio) img.aspectRatio = pickSupported(img.aspectRatio, iCaps.aspectRatios)
    if (img.quality) {
      img.quality =
        iCaps.qualities.length > 0 ? pickSupported(img.quality, iCaps.qualities) : undefined
    }
    if (img.count !== undefined) {
      img.count = clampNumber(img.count, iCaps.minCount, iCaps.maxCount)
    }
    next.image = img
  }

  if (caps.video && request.video) {
    const vCaps = caps.video
    const vid = { ...request.video }
    if (vid.durationSeconds !== undefined) {
      vid.durationSeconds = clampNumber(
        vid.durationSeconds,
        vCaps.minDurationSeconds,
        vCaps.maxDurationSeconds
      )
    }
    if (vid.aspectRatio) vid.aspectRatio = pickSupported(vid.aspectRatio, vCaps.aspectRatios)
    if (vid.resolution) vid.resolution = pickSupported(vid.resolution, vCaps.resolutions)
    next.video = vid
  }

  if (caps.voice && request.voice) {
    const voCaps = caps.voice
    const vo = { ...request.voice }
    if (vo.mode) vo.mode = pickSupported(vo.mode, voCaps.modes)
    if (!voCaps.supportsLanguage) vo.language = undefined
    if (!voCaps.supportsDiarize) vo.diarize = undefined
    if (!voCaps.supportsDelegatedModel) vo.delegatedModelId = undefined
    if (vo.sampleRate !== undefined && voCaps.sampleRates?.length) {
      vo.sampleRate = pickSupported(vo.sampleRate, voCaps.sampleRates)
    }
    next.voice = vo
  }

  if (caps.segment && request.segment) {
    const sCaps = caps.segment
    const seg = { ...request.segment }
    if (!sCaps.supportsTextPrompts) seg.textPrompts = undefined
    if (!sCaps.supportsPoints) seg.points = undefined
    if (!sCaps.supportsBoxes) seg.boxes = undefined
    if (!sCaps.supportsFrameCount) {
      seg.frameCount = undefined
    } else if (seg.frameCount !== undefined) {
      seg.frameCount = clampNumber(seg.frameCount, 1, sCaps.maxFrameCount)
    }
    next.segment = seg
  }

  return next
}
