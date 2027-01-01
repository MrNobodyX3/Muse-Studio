import { useMemo } from 'react'
import { Activity, FileSignature, RefreshCw, RotateCcw, SlidersHorizontal, Sparkles } from 'lucide-react'
import type {
  ImageMode,
  ModelInfo,
  ReasoningEffort,
  ReasoningEndpoint,
  StudioMode,
  VoiceMode
} from '@shared/types'
import {
  ALL_REASONING_EFFORTS,
  DEFAULT_MODEL_BY_STUDIO,
  getBuiltinModel
} from '@shared/modelCatalog'
import { estimatePreRunCost } from '@shared/costEstimate'
import { useAppStore, resolveOutputName } from '../../store/useAppStore'
import { InfoTooltip } from '../common/InfoTooltip'
import { PromptRecoveryBlock } from '../common/PromptRecoveryBlock'

function ParamLabel({ label, tooltip }: { label: string; tooltip: string }) {
  return (
    <span
      className="inline-flex items-center gap-1 text-xs font-medium"
      style={{ color: 'var(--text-secondary)' }}
    >
      <span>{label}</span>
      <InfoTooltip label={label} text={tooltip} />
    </span>
  )
}

const STUDIO_LABELS: Record<StudioMode, string> = {
  reasoning: 'Reasoning & Multimodal',
  image: 'Image Generation & Edit',
  video: 'Video Generation',
  voice: 'Voice & Audio',
  segment: 'Segmentation (SAM 3.1)',
  mixed: 'Mixed Spark Chat'
}

function formatUsd(amount?: number): string {
  if (amount === undefined || Number.isNaN(amount)) return '$0.0000'
  return amount < 0.01 ? `$${amount.toFixed(5)}` : `$${amount.toFixed(4)}`
}

export function InspectorPanel() {
  const activeStudio = useAppStore((s) => s.activeStudio)
  const models = useAppStore((s) => s.models)
  const selectedModelByStudio = useAppStore((s) => s.selectedModelByStudio)
  const isSyncingModels = useAppStore((s) => s.isSyncingModels)
  const attachedInputs = useAppStore((s) => s.attachedInputs)

  const reasoningParams = useAppStore((s) => s.reasoningParams)
  const imageParams = useAppStore((s) => s.imageParams)
  const videoParams = useAppStore((s) => s.videoParams)
  const voiceParams = useAppStore((s) => s.voiceParams)
  const segmentParams = useAppStore((s) => s.segmentParams)

  const runs = useAppStore((s) => s.runs)
  const activeRunId = useAppStore((s) => s.activeRunId)
  const activeRefinedPrompt = useAppStore((s) => s.activeRefinedPrompt)
  const isRunning = useAppStore((s) => s.isRunning)
  const outputNameTemplate = useAppStore((s) => s.outputNameTemplate)
  const outputIterationCount = useAppStore((s) => s.outputIterationCount)

  const syncModels = useAppStore((s) => s.syncModels)
  const setSelectedModel = useAppStore((s) => s.setSelectedModel)
  const setOutputNameTemplate = useAppStore((s) => s.setOutputNameTemplate)
  const setOutputIterationCount = useAppStore((s) => s.setOutputIterationCount)
  const resetOutputIterationCount = useAppStore((s) => s.resetOutputIterationCount)
  const updateReasoningParams = useAppStore((s) => s.updateReasoningParams)
  const updateImageParams = useAppStore((s) => s.updateImageParams)
  const updateVideoParams = useAppStore((s) => s.updateVideoParams)
  const updateVoiceParams = useAppStore((s) => s.updateVoiceParams)
  const updateSegmentParams = useAppStore((s) => s.updateSegmentParams)

  const rawActiveModelId = selectedModelByStudio[activeStudio]

  const groupedModels = useMemo(() => {
    const groups: Record<StudioMode, ModelInfo[]> = {
      reasoning: [],
      image: [],
      video: [],
      voice: [],
      segment: [],
      mixed: []
    }
    for (const m of models) {
      if (!m.availableInApi) continue
      const key = m.studioMode ?? 'reasoning'
      groups[key].push(m)
    }
    groups.mixed = groups.reasoning
    return groups
  }, [models])

  const studioModels = groupedModels[activeStudio]

  const activeModel = useMemo(
    () =>
      studioModels.find((m) => m.id === rawActiveModelId) ??
      studioModels[0] ??
      getBuiltinModel(DEFAULT_MODEL_BY_STUDIO[activeStudio]),
    [studioModels, rawActiveModelId, activeStudio]
  )
  const activeModelId = activeModel?.id ?? DEFAULT_MODEL_BY_STUDIO[activeStudio]
  const paramMode = activeStudio === 'mixed' ? 'reasoning' : activeStudio

  const activeRun = useMemo(() => {
    if (activeRunId) {
      return runs.find((r) => r.id === activeRunId) ?? null
    }
    return runs.find((r) => r.studioMode === activeStudio) ?? runs[0] ?? null
  }, [runs, activeRunId, activeStudio])

  const attachedImageCount = attachedInputs.filter((a) => a.modality === 'image').length
  const rCaps = activeModel?.parameterCapabilities?.reasoning
  const iCaps = activeModel?.parameterCapabilities?.image
  const vCaps = activeModel?.parameterCapabilities?.video
  const voCaps = activeModel?.parameterCapabilities?.voice
  const sCaps = activeModel?.parameterCapabilities?.segment

  const endpoints = rCaps?.endpoints ?? (['chat_completions', 'responses'] as ReasoningEndpoint[])
  const efforts = rCaps?.reasoningEfforts ?? activeModel?.supportedReasoningEfforts ?? ALL_REASONING_EFFORTS
  const videoCostEstimate = useMemo(
    () =>
      estimatePreRunCost({
        model: activeModel,
        studioMode: 'video',
        attachedInputs,
        videoParams
      }),
    [activeModel, attachedInputs, videoParams]
  )

  return (
    <aside
      className="h-full flex flex-col overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-surface)'
      }}
    >
      {/* Header */}
      <div
        className="px-3.5 py-2.5 border-b flex items-center justify-between"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-1.5">
          <SlidersHorizontal className="w-3.5 h-3.5" style={{ color: 'var(--accent-sky)' }} />
          <span
            className="text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--text-secondary)' }}
          >
            Inspector
          </span>
        </div>
        <button
          type="button"
          onClick={() => void syncModels()}
          disabled={isSyncingModels}
          className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium border cursor-pointer transition-colors disabled:opacity-50"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)'
          }}
          title="Fetch live models from GET /v1/models"
        >
          <RefreshCw className={`w-3 h-3 ${isSyncingModels ? 'animate-spin' : ''}`} />
          Sync Models
        </button>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-5">
        {/* MODEL PICKER */}
        <section className="space-y-2">
          <label
            htmlFor="inspector-model-select"
            className="block text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--accent-sky)' }}
          >
            {STUDIO_LABELS[activeStudio]} Model
          </label>
          <select
            id="inspector-model-select"
            value={activeModelId}
            onChange={(e) => setSelectedModel(activeStudio, e.target.value)}
            className="w-full text-xs font-mono px-2.5 py-2 rounded-lg border outline-none cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: 'var(--accent-border)',
              color: 'var(--text-primary)'
            }}
          >
            {studioModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({m.id})
              </option>
            ))}
          </select>

          {activeModel && (
            <div
              className="rounded-lg border p-2.5 space-y-1.5"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)'
              }}
            >
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {activeModel.description}
              </p>
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {activeModel.contextWindow && (
                  <span
                    className="text-xs font-mono tabular-nums px-2 py-0.5 rounded"
                    style={{
                      backgroundColor: 'var(--bg-hover)',
                      color: 'var(--text-secondary)'
                    }}
                  >
                    {Math.round(activeModel.contextWindow / 1024)}K ctx
                  </span>
                )}
                {activeModel.pricing.unitType === 'tokens' && (
                  <span
                    className="text-xs font-mono font-semibold tabular-nums px-2 py-0.5 rounded"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent-sky)'
                    }}
                  >
                    ${activeModel.pricing.inputPer1MTokens}/${activeModel.pricing.outputPer1MTokens} per 1M
                  </span>
                )}
                {activeModel.pricing.unitType === 'image' && (
                  <span
                    className="text-xs font-mono font-semibold tabular-nums px-2 py-0.5 rounded"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent-sky)'
                    }}
                  >
                    ${activeModel.pricing.perImage?.toFixed(2)}/img
                  </span>
                )}
                {activeModel.pricing.unitType === 'video_second' && (
                  <span
                    className="text-xs font-mono font-semibold tabular-nums px-2 py-0.5 rounded"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent-sky)'
                    }}
                  >
                    ${activeModel.pricing.perVideoSecond?.toFixed(2)}/sec
                  </span>
                )}
                {activeModel.pricing.unitType === 'audio_minute' && (
                  <span
                    className="text-xs font-mono font-semibold tabular-nums px-2 py-0.5 rounded"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent-sky)'
                    }}
                  >
                    ${activeModel.pricing.perAudioMinute?.toFixed(3)}/min
                  </span>
                )}
                {activeModel.pricing.unitType === 'sam_image' && (
                  <span
                    className="text-xs font-mono font-semibold tabular-nums px-2 py-0.5 rounded"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent-sky)'
                    }}
                  >
                    ${activeModel.pricing.per1KSamImages?.toFixed(2)}/1K imgs
                  </span>
                )}
              </div>
            </div>
          )}
        </section>

        {/* DYNAMIC PARAMETERS */}
        <section className="space-y-3">
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent-sky)' }} />
            <span
              className="text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: 'var(--text-secondary)' }}
            >
              Parameters
            </span>
          </div>

          {paramMode === 'reasoning' && (
            <div className="space-y-3">
              {/* Endpoint */}
              {activeStudio === 'mixed' ? (
                <div className="space-y-1.5">
                  <ParamLabel
                    label="API Endpoint"
                    tooltip="Mixed mode always uses the stateful Meta Responses API (/v1/responses)."
                  />
                  <div
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border text-xs font-mono"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      borderColor: 'var(--accent-border)',
                      color: 'var(--accent-sky)'
                    }}
                  >
                    <span>/responses</span>
                    <span className="text-[10px] font-sans" style={{ color: 'var(--text-muted)' }}>
                      Mixed mode uses the Responses API
                    </span>
                  </div>
                </div>
              ) : (
                endpoints.length > 0 && (
                  <div className="space-y-1.5">
                    <ParamLabel
                      label="API Endpoint"
                      tooltip="Selects the Meta API endpoint used for this reasoning model (/chat/completions for standard chat or /responses for stateful responses)."
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      {endpoints.map((ep) => {
                        const active = (reasoningParams.endpoint ?? endpoints[0]) === ep
                        return (
                          <button
                            key={ep}
                            type="button"
                            onClick={() => updateReasoningParams({ endpoint: ep })}
                            className="text-xs font-mono py-1.5 px-2 rounded-md border cursor-pointer transition-colors"
                            style={{
                              backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                              borderColor: active ? 'var(--accent-border)' : 'var(--border-subtle)',
                              color: active ? 'var(--accent-sky)' : 'var(--text-secondary)'
                            }}
                          >
                            {ep === 'chat_completions' ? '/chat/completions' : '/responses'}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              )}

              {/* Reasoning Effort */}
              {efforts.length > 0 && (
                <div className="space-y-1.5">
                  <ParamLabel
                    label="Reasoning Effort"
                    tooltip="Controls how much internal thinking the model performs before answering. Higher effort improves complex problem-solving but uses more output tokens."
                  />
                  <div className="grid grid-cols-3 gap-1">
                    {efforts.map((effort: ReasoningEffort) => {
                      const active = (reasoningParams.reasoningEffort ?? 'medium') === effort
                      return (
                        <button
                          key={effort}
                          type="button"
                          onClick={() => updateReasoningParams({ reasoningEffort: effort })}
                          className="text-xs capitalize py-1 rounded border cursor-pointer transition-colors"
                          style={{
                            backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                            borderColor: active ? 'var(--accent-border)' : 'var(--border-subtle)',
                            color: active ? 'var(--accent-sky)' : 'var(--text-secondary)'
                          }}
                        >
                          {effort}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Temperature */}
              {rCaps?.supportsTemperature !== false && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <ParamLabel
                      label="Temperature"
                      tooltip="Controls randomness in token sampling. Lower values (0.0–0.3) are more deterministic; higher values (0.8–2.0) are more creative."
                    />
                    <span className="font-mono tabular-nums font-medium" style={{ color: 'var(--text-primary)' }}>
                      {(reasoningParams.temperature ?? rCaps?.defaultTemperature ?? 0.7).toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={rCaps?.minTemperature ?? 0}
                    max={rCaps?.maxTemperature ?? 2}
                    step={0.05}
                    value={reasoningParams.temperature ?? rCaps?.defaultTemperature ?? 0.7}
                    onChange={(e) =>
                      updateReasoningParams({ temperature: parseFloat(e.target.value) })
                    }
                    className="w-full"
                    style={{ accentColor: 'var(--accent-primary)' }}
                  />
                </div>
              )}

              {/* Top P */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <ParamLabel
                    label="Top P"
                    tooltip="Nucleus sampling threshold. Lower values restrict token choices to the most probable candidates (default 1.00)."
                  />
                  <span className="font-mono tabular-nums font-medium" style={{ color: 'var(--text-primary)' }}>
                    {(reasoningParams.topP ?? 1.0).toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={1.0}
                  step={0.05}
                  value={reasoningParams.topP ?? 1.0}
                  onChange={(e) => updateReasoningParams({ topP: parseFloat(e.target.value) })}
                  className="w-full"
                  style={{ accentColor: 'var(--accent-primary)' }}
                />
              </div>

              {/* Seed */}
              <div className="space-y-1.5">
                <ParamLabel
                  label="Seed"
                  tooltip="Optional integer seed for more reproducible sampling. Leave empty for random sampling."
                />
                <input
                  type="number"
                  step={1}
                  placeholder="Random (optional)"
                  value={reasoningParams.seed ?? ''}
                  onChange={(e) => {
                    const raw = e.target.value.trim()
                    if (raw === '') {
                      updateReasoningParams({ seed: undefined })
                    } else {
                      const parsed = parseInt(raw, 10)
                      updateReasoningParams({ seed: Number.isNaN(parsed) ? undefined : parsed })
                    }
                  }}
                  className="w-full text-xs font-mono tabular-nums px-2.5 py-1.5 rounded-lg border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)'
                  }}
                />
              </div>

              {/* Response Format */}
              <div className="space-y-1.5">
                <ParamLabel
                  label="Response Format"
                  tooltip="Auto lets the model respond freely; JSON Object constrains output to valid JSON."
                />
                <select
                  value={
                    reasoningParams.responseFormat?.type === 'json_object' ? 'json_object' : 'auto'
                  }
                  onChange={(e) =>
                    updateReasoningParams({
                      responseFormat:
                        e.target.value === 'json_object' ? { type: 'json_object' } : undefined
                    })
                  }
                  className="w-full text-xs px-2.5 py-1.5 rounded-lg border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)'
                  }}
                >
                  <option value="auto">Auto</option>
                  <option value="json_object">JSON Object</option>
                </select>
              </div>

              {/* Web Search */}
              <div className="flex items-center justify-between gap-2 py-0.5">
                <ParamLabel
                  label="Web Search"
                  tooltip="Enables built-in web search via the /v1/responses API (adds { type: 'web_search' } to tools)."
                />
                {(() => {
                  const hasWebSearch = (reasoningParams.tools ?? []).some(
                    (t) => t?.type === 'web_search'
                  )
                  return (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={hasWebSearch}
                      onClick={() => {
                        const current = reasoningParams.tools ?? []
                        const next = hasWebSearch
                          ? current.filter((t) => t?.type !== 'web_search')
                          : [...current, { type: 'web_search' }]
                        updateReasoningParams({ tools: next.length > 0 ? next : undefined })
                      }}
                      className="text-xs font-medium px-2.5 py-1 rounded-md border cursor-pointer transition-colors"
                      style={{
                        backgroundColor: hasWebSearch ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                        borderColor: hasWebSearch ? 'var(--accent-border)' : 'var(--border-subtle)',
                        color: hasWebSearch ? 'var(--accent-sky)' : 'var(--text-secondary)'
                      }}
                    >
                      {hasWebSearch ? 'On' : 'Off'}
                    </button>
                  )
                })()}
              </div>

              {/* Max Tokens */}
              {rCaps?.supportsMaxTokens !== false && (
                <div className="space-y-1.5">
                  <ParamLabel
                    label="Max Output Tokens"
                    tooltip="Maximum number of tokens the model may generate in a single response, including reasoning tokens."
                  />
                  <input
                    type="number"
                    min={rCaps?.minMaxTokens ?? 64}
                    max={rCaps?.maxMaxTokens ?? activeModel?.maxOutputTokens ?? 131072}
                    step={256}
                    value={reasoningParams.maxTokens ?? rCaps?.defaultMaxTokens ?? 4096}
                    onChange={(e) =>
                      updateReasoningParams({
                        maxTokens: Math.max(
                          rCaps?.minMaxTokens ?? 64,
                          Math.min(
                            rCaps?.maxMaxTokens ?? activeModel?.maxOutputTokens ?? 131072,
                            parseInt(e.target.value, 10) || 4096
                          )
                        )
                      })
                    }
                    className="w-full text-xs font-mono tabular-nums px-2.5 py-1.5 rounded-lg border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)'
                    }}
                  />
                </div>
              )}

              {/* System Prompt */}
              {rCaps?.supportsSystemPrompt !== false && (
                <div className="space-y-1.5">
                  <ParamLabel
                    label="System Prompt"
                    tooltip="Persistent high-priority instructions prepended to the conversation to guide persona, format, or constraints."
                  />
                  <textarea
                    rows={4}
                    value={reasoningParams.systemPrompt ?? ''}
                    onChange={(e) => updateReasoningParams({ systemPrompt: e.target.value })}
                    placeholder="Optional instructions for the model..."
                    className="w-full text-xs px-2.5 py-2 rounded-lg border outline-none resize-y"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)'
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {paramMode === 'image' && (
            <div className="space-y-3">
              {/* Mode */}
              <div className="space-y-1.5">
                <ParamLabel
                  label="Mode"
                  tooltip="Generate creates new images from text; Edit modifies attached reference images according to your prompt."
                />
                <div className="grid grid-cols-2 gap-1.5">
                  {(iCaps?.modes ?? (['generate', 'edit'] as ImageMode[])).map((mode) => {
                    const active = (imageParams.mode ?? 'generate') === mode
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => updateImageParams({ mode })}
                        className="text-xs capitalize py-1.5 rounded-md border cursor-pointer"
                        style={{
                          backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                          borderColor: active ? 'var(--accent-border)' : 'var(--border-subtle)',
                          color: active ? 'var(--accent-sky)' : 'var(--text-secondary)'
                        }}
                      >
                        {mode}
                      </button>
                    )
                  })}
                </div>
                {attachedImageCount > 0 && (
                  <p className="text-xs" style={{ color: 'var(--accent-sky)' }}>
                    {attachedImageCount} image input(s) attached
                    {iCaps?.maxReferenceImages ? ` (max ${iCaps.maxReferenceImages})` : ''}.
                  </p>
                )}
              </div>

              {/* Size */}
              <div className="space-y-1.5">
                <ParamLabel
                  label="Size"
                  tooltip="Pixel dimensions (width × height) supported by the selected image model."
                />
                <select
                  value={imageParams.size ?? iCaps?.sizes[0] ?? '1024x1024'}
                  onChange={(e) => updateImageParams({ size: e.target.value })}
                  className="w-full text-xs font-mono px-2.5 py-1.5 rounded-lg border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)'
                  }}
                >
                  {(
                    iCaps?.sizes ?? [
                      '1024x1024',
                      '1024x1536',
                      '1536x1024',
                      '1280x720',
                      '720x1280'
                    ]
                  ).map((size) => (
                    <option key={size} value={size}>
                      {size.replace('x', '×')}
                    </option>
                  ))}
                </select>
              </div>

              {/* Aspect Ratio */}
              <div className="space-y-1.5">
                <ParamLabel
                  label="Aspect Ratio"
                  tooltip="Target framing proportion for the generated image."
                />
                <div className="grid grid-cols-4 gap-1">
                  {(
                    iCaps?.aspectRatios ?? [
                      '1:1',
                      '16:9',
                      '9:16',
                      '4:3',
                      '3:4',
                      '21:9',
                      '3:2',
                      '2:3'
                    ]
                  ).map((ratio) => {
                    const active = (imageParams.aspectRatio ?? '1:1') === ratio
                    return (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => updateImageParams({ aspectRatio: ratio })}
                        className="text-xs font-mono py-1 rounded border cursor-pointer"
                        style={{
                          backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                          borderColor: active ? 'var(--accent-border)' : 'var(--border-subtle)',
                          color: active ? 'var(--accent-sky)' : 'var(--text-secondary)'
                        }}
                      >
                        {ratio}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Count */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <ParamLabel
                    label="Image Count"
                    tooltip="Number of image variations to generate in a single run. Total cost scales linearly with count."
                  />
                  <span className="font-mono tabular-nums font-medium" style={{ color: 'var(--text-primary)' }}>
                    {imageParams.count ?? iCaps?.minCount ?? 1}
                  </span>
                </div>
                <input
                  type="range"
                  min={iCaps?.minCount ?? 1}
                  max={iCaps?.maxCount ?? 4}
                  step={1}
                  disabled={(iCaps?.minCount ?? 1) === (iCaps?.maxCount ?? 4)}
                  value={imageParams.count ?? iCaps?.minCount ?? 1}
                  onChange={(e) => updateImageParams({ count: parseInt(e.target.value, 10) })}
                  className="w-full"
                  style={{ accentColor: 'var(--accent-primary)' }}
                />
              </div>

              {/* Quality */}
              {(iCaps?.qualities?.length ?? 0) > 0 && (
                <div className="space-y-1.5">
                  <ParamLabel
                    label="Quality"
                    tooltip="Rendering detail level supported by the selected image model."
                  />
                  <select
                    value={imageParams.quality ?? iCaps?.qualities[0] ?? 'auto'}
                    onChange={(e) => updateImageParams({ quality: e.target.value })}
                    className="w-full text-xs capitalize px-2.5 py-1.5 rounded-lg border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)'
                    }}
                  >
                    {(iCaps?.qualities ?? []).map((q) => (
                      <option key={q} value={q}>
                        {q}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Output Format */}
              <div className="space-y-1.5">
                <ParamLabel
                  label="Output Format"
                  tooltip="Image file format returned by the API."
                />
                <select
                  value={imageParams.outputFormat ?? iCaps?.outputFormats?.[0] ?? 'webp'}
                  onChange={(e) =>
                    updateImageParams({
                      outputFormat: e.target.value as 'webp' | 'png' | 'jpeg'
                    })
                  }
                  className="w-full text-xs uppercase font-mono px-2.5 py-1.5 rounded-lg border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)'
                  }}
                >
                  {(iCaps?.outputFormats ?? ['webp', 'png', 'jpeg']).map((fmt) => (
                    <option key={fmt} value={fmt}>
                      {fmt.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>

              {/* Reasoning Strength */}
              {iCaps?.reasoningStrengths && iCaps.reasoningStrengths.length > 0 && (
                <div className="space-y-1.5">
                  <ParamLabel
                    label="Reasoning Strength"
                    tooltip="Controls how much visual reasoning the image model applies before rendering."
                  />
                  <select
                    value={imageParams.reasoningStrength ?? 'auto'}
                    onChange={(e) =>
                      updateImageParams({
                        reasoningStrength:
                          e.target.value === 'auto'
                            ? undefined
                            : (e.target.value as 'low' | 'high')
                      })
                    }
                    className="w-full text-xs capitalize px-2.5 py-1.5 rounded-lg border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)'
                    }}
                  >
                    <option value="auto">Auto</option>
                    {iCaps.reasoningStrengths.map((strength) => (
                      <option key={strength} value={strength}>
                        {strength}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {paramMode === 'video' && (
            <div className="space-y-3">
              {/* Mode: Generate / Extend */}
              <div className="space-y-1.5">
                <ParamLabel
                  label="Mode"
                  tooltip="Generate creates a new video clip; Extend continues seamlessly from the final frame of an attached video using previous_video."
                />
                <div className="grid grid-cols-2 gap-1.5">
                  {(['generate', 'extend'] as const).map((mode) => {
                    const active = (videoParams.mode ?? 'generate') === mode
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() =>
                          updateVideoParams(
                            mode === 'generate'
                              ? { mode: 'generate', extendFromAssetId: undefined }
                              : {
                                  mode: 'extend',
                                  extendFromAssetId:
                                    videoParams.extendFromAssetId ??
                                    attachedInputs.find((a) => a.modality === 'video')?.id
                                }
                          )
                        }
                        className="text-xs capitalize py-1.5 rounded-md border cursor-pointer"
                        style={{
                          backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                          borderColor: active ? 'var(--accent-border)' : 'var(--border-subtle)',
                          color: active ? 'var(--accent-sky)' : 'var(--text-secondary)'
                        }}
                      >
                        {mode}
                      </button>
                    )
                  })}
                </div>
                {(videoParams.mode ?? 'generate') === 'extend' && (
                  (() => {
                    const sourceVideo =
                      attachedInputs.find(
                        (a) => a.modality === 'video' && a.id === videoParams.extendFromAssetId
                      ) ?? attachedInputs.find((a) => a.modality === 'video')
                    return (
                      <div
                        className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-md border text-[11px]"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: sourceVideo ? 'var(--accent-border)' : 'var(--border-subtle)',
                          color: sourceVideo ? 'var(--text-primary)' : 'var(--text-muted)'
                        }}
                      >
                        <span className="truncate">
                          {sourceVideo ? `Source: ${sourceVideo.filename}` : 'Attach a video to extend'}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateVideoParams({ mode: 'generate', extendFromAssetId: undefined })
                          }
                          className="shrink-0 text-[10px] px-1.5 py-0.5 rounded hover:opacity-80 cursor-pointer"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          Clear
                        </button>
                      </div>
                    )
                  })()
                )}
              </div>

              {/* Duration */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <ParamLabel
                    label="Duration"
                    tooltip="Length of the generated video clip in seconds. Cost scales per second of generated video."
                  />
                  <span className="font-mono tabular-nums font-medium" style={{ color: 'var(--text-primary)' }}>
                    {videoParams.durationSeconds ?? vCaps?.defaultDurationSeconds ?? 5}s
                  </span>
                </div>
                <input
                  type="range"
                  min={vCaps?.minDurationSeconds ?? 4}
                  max={vCaps?.maxDurationSeconds ?? 30}
                  step={1}
                  value={videoParams.durationSeconds ?? vCaps?.defaultDurationSeconds ?? 5}
                  onChange={(e) =>
                    updateVideoParams({ durationSeconds: parseInt(e.target.value, 10) })
                  }
                  className="w-full"
                  style={{ accentColor: 'var(--accent-primary)' }}
                />
                <div className="flex justify-between text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  <span>{vCaps?.minDurationSeconds ?? 4}s</span>
                  <span
                    className="font-mono font-semibold"
                    style={{
                      color: videoCostEstimate?.hasUnknownInputDuration
                        ? 'var(--status-warning)'
                        : 'var(--accent-sky)'
                    }}
                    title={videoCostEstimate?.tooltip}
                  >
                    Est. {videoCostEstimate?.label ?? '$0.40'}
                  </span>
                  <span>{vCaps?.maxDurationSeconds ?? 30}s</span>
                </div>
              </div>

              {/* Aspect Ratio */}
              <div className="space-y-1.5">
                <ParamLabel
                  label="Aspect Ratio"
                  tooltip="Video frame orientation (16:9 widescreen, 9:16 vertical, or 1:1 square)."
                />
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    vCaps?.aspectRatios ?? [
                      '16:9',
                      '9:16',
                      '1:1',
                      '4:3',
                      '3:4',
                      '21:9'
                    ]
                  ).map((ratio) => {
                    const active = (videoParams.aspectRatio ?? '16:9') === ratio
                    return (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => updateVideoParams({ aspectRatio: ratio })}
                        className="text-xs font-mono py-1.5 rounded border cursor-pointer"
                        style={{
                          backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                          borderColor: active ? 'var(--accent-border)' : 'var(--border-subtle)',
                          color: active ? 'var(--accent-sky)' : 'var(--text-secondary)'
                        }}
                      >
                        {ratio}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Resolution */}
              <div className="space-y-1.5">
                <ParamLabel
                  label="Resolution"
                  tooltip="Output video resolution supported by the selected video model."
                />
                <select
                  value={videoParams.resolution ?? vCaps?.resolutions[0] ?? '720p'}
                  onChange={(e) => updateVideoParams({ resolution: e.target.value })}
                  className="w-full text-xs font-mono px-2.5 py-1.5 rounded-lg border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)'
                  }}
                >
                  {(vCaps?.resolutions ?? ['720p']).map((res) => (
                    <option key={res} value={res}>
                      {res === '720p' ? '720p (Native Audio)' : res}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {paramMode === 'voice' && (
            <div className="space-y-3">
              {/* Mode */}
              <div className="space-y-1.5">
                <ParamLabel
                  label="Voice Mode"
                  tooltip="Batch Transcribe processes uploaded audio files; Realtime ASR streams live transcription; Realtime Voice enables live speech-to-speech."
                />
                <select
                  value={voiceParams.mode ?? voCaps?.modes[0] ?? 'batch_transcribe'}
                  onChange={(e) => updateVoiceParams({ mode: e.target.value as VoiceMode })}
                  className="w-full text-xs px-2.5 py-1.5 rounded-lg border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)'
                  }}
                >
                  {(voCaps?.modes ?? (['batch_transcribe', 'realtime_asr', 'realtime_voice'] as VoiceMode[])).map((m) => (
                    <option key={m} value={m}>
                      {m === 'batch_transcribe'
                        ? 'Batch Transcribe'
                        : m === 'realtime_asr'
                          ? 'Realtime ASR (WebSocket)'
                          : 'Realtime Voice (Speech-to-Speech)'}
                    </option>
                  ))}
                </select>
              </div>

              {/* Language */}
              {voCaps?.supportsLanguage !== false && (
                <div className="space-y-1.5">
                  <ParamLabel
                    label="Language (optional)"
                    tooltip="ISO language code hint (e.g. en, es, fr) to improve transcription accuracy, or leave blank for auto-detection."
                  />
                  <input
                    type="text"
                    value={voiceParams.language ?? ''}
                    onChange={(e) => updateVoiceParams({ language: e.target.value })}
                    placeholder="auto (e.g. en, es, fr)"
                    className="w-full text-xs px-2.5 py-1.5 rounded-lg border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)'
                    }}
                  />
                </div>
              )}

              {/* Diarization */}
              {voCaps?.supportsDiarize !== false && (
                <div className="flex items-center justify-between text-xs">
                  <ParamLabel
                    label="Speaker Diarization"
                    tooltip="Identifies and separates different speakers in the audio transcript."
                  />
                  <input
                    type="checkbox"
                    checked={voiceParams.diarize ?? true}
                    onChange={(e) => updateVoiceParams({ diarize: e.target.checked })}
                    className="cursor-pointer"
                    style={{ accentColor: 'var(--accent-primary)' }}
                  />
                </div>
              )}

              {/* Sample Rate */}
              {voCaps?.sampleRates && voCaps.sampleRates.length > 0 && (
                <div className="space-y-1.5">
                  <ParamLabel
                    label="Sample Rate"
                    tooltip="Audio sample rate (Hz) used for streaming or transcription."
                  />
                  <select
                    value={voiceParams.sampleRate ?? voCaps.sampleRates[0]}
                    onChange={(e) => updateVoiceParams({ sampleRate: parseInt(e.target.value, 10) })}
                    className="w-full text-xs font-mono px-2.5 py-1.5 rounded-lg border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)'
                    }}
                  >
                    {voCaps.sampleRates.map((sr) => (
                      <option key={sr} value={sr}>
                        {sr.toLocaleString()} Hz
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Delegated Model for Realtime Voice */}
              {(voCaps?.supportsDelegatedModel ?? voiceParams.mode === 'realtime_voice') &&
                voiceParams.mode === 'realtime_voice' && (
                  <div className="space-y-1.5">
                    <ParamLabel
                      label="Delegated Reasoning Model"
                      tooltip="Reasoning model that handles complex tool calls or deep logic delegated from the realtime voice session."
                    />
                    <select
                      value={voiceParams.delegatedModelId ?? 'muse-ember-1.1'}
                      onChange={(e) => updateVoiceParams({ delegatedModelId: e.target.value })}
                      className="w-full text-xs font-mono px-2.5 py-1.5 rounded-lg border outline-none"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)'
                      }}
                    >
                      {groupedModels.reasoning.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
            </div>
          )}

          {paramMode === 'segment' && (
            <div className="space-y-3">
              {sCaps?.supportsTextPrompts !== false && (
                <div className="space-y-1.5">
                  <ParamLabel
                    label="Text Prompts (comma-separated)"
                    tooltip="Comma-separated object labels (e.g. person, chair, mug) to detect and segment in the image or video."
                  />
                  <input
                    type="text"
                    value={(segmentParams.textPrompts ?? []).join(', ')}
                    onChange={(e) =>
                      updateSegmentParams({
                        textPrompts: e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean)
                      })
                    }
                    placeholder="person, chair, mug"
                    className="w-full text-xs px-2.5 py-1.5 rounded-lg border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)'
                    }}
                  />
                </div>
              )}

              {(sCaps?.supportsPoints !== false || sCaps?.supportsBoxes !== false) && (
                <>
                  <div className="flex items-center justify-between">
                    <ParamLabel
                      label="Geometric Prompts"
                      tooltip="Foreground/background click points and bounding boxes drawn directly on the canvas to guide segmentation."
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                    <div
                      className="rounded-lg border p-2 text-center"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)'
                      }}
                    >
                      <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {segmentParams.points?.length ?? 0}
                      </div>
                      <div style={{ color: 'var(--text-muted)' }}>Points</div>
                    </div>
                    <div
                      className="rounded-lg border p-2 text-center"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)'
                      }}
                    >
                      <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {segmentParams.boxes?.length ?? 0}
                      </div>
                      <div style={{ color: 'var(--text-muted)' }}>Boxes</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateSegmentParams({ points: [], boxes: [] })}
                    className="w-full text-xs py-1.5 rounded-md border cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)'
                    }}
                  >
                    Clear Geometric Prompts
                  </button>
                </>
              )}

              {sCaps?.supportsFrameCount && (
                <div className="space-y-1.5">
                  <ParamLabel
                    label="Video Frame Count"
                    tooltip="Maximum number of video frames to track and segment when a video input is attached."
                  />
                  <input
                    type="number"
                    min={1}
                    max={sCaps.maxFrameCount ?? 300}
                    value={segmentParams.frameCount ?? 30}
                    onChange={(e) =>
                      updateSegmentParams({
                        frameCount: Math.max(
                          1,
                          Math.min(sCaps.maxFrameCount ?? 300, parseInt(e.target.value, 10) || 30)
                        )
                      })
                    }
                    className="w-full text-xs font-mono tabular-nums px-2.5 py-1.5 rounded-lg border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)'
                    }}
                  />
                </div>
              )}
            </div>
          )}
        </section>

        {/* OUTPUT NAMING */}
        <section
          className="space-y-2.5 pt-3 border-t"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-1.5">
            <FileSignature className="w-3.5 h-3.5" style={{ color: 'var(--accent-sky)' }} />
            <span
              className="text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: 'var(--text-secondary)' }}
            >
              Output Naming
            </span>
          </div>

          <div className="space-y-1.5">
            <ParamLabel
              label="Base Name"
              tooltip="Optional custom filename for generated outputs. Use {iteration_count} anywhere to place the step counter, or leave it out to append -1, -2, etc."
            />
            <input
              type="text"
              value={outputNameTemplate}
              onChange={(e) => setOutputNameTemplate(e.target.value)}
              placeholder="e.g. hero-shot or shot-{iteration_count}"
              className="w-full text-xs font-mono px-2.5 py-1.5 rounded-lg border outline-none"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)'
              }}
            />
          </div>

          <div className="flex items-end gap-2">
            <div className="flex-1 space-y-1">
              <ParamLabel
                label="Iteration"
                tooltip="Step counter automatically incremented after each run that uses a custom base name."
              />
              <input
                type="number"
                min={1}
                step={1}
                value={outputIterationCount}
                onChange={(e) => {
                  const parsed = parseInt(e.target.value, 10)
                  if (Number.isFinite(parsed) && parsed >= 1) {
                    setOutputIterationCount(parsed)
                  }
                }}
                className="w-full text-xs font-mono tabular-nums px-2.5 py-1.5 rounded-lg border outline-none"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)'
                }}
              />
            </div>
            <button
              type="button"
              onClick={resetOutputIterationCount}
              title="Reset iteration counter to 1"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)'
              }}
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
          </div>

          {outputNameTemplate.trim().length > 0 && (
            <div
              className="text-xs font-mono truncate px-2.5 py-1.5 rounded-lg border"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--accent-sky)'
              }}
              title="Preview of next generated filename"
            >
              Next:{' '}
              {resolveOutputName(outputNameTemplate, outputIterationCount)}.
              {activeStudio === 'image'
                ? 'png'
                : activeStudio === 'video'
                  ? 'mp4'
                  : activeStudio === 'segment'
                    ? 'json'
                    : activeStudio === 'voice'
                      ? 'txt'
                      : 'md'}
            </div>
          )}
        </section>

        {/* RUN TELEMETRY */}
        <section
          className="space-y-2 pt-3 border-t"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5" style={{ color: 'var(--status-streaming)' }} />
            <span
              className="text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: 'var(--text-secondary)' }}
            >
              Run Telemetry
            </span>
          </div>

          {!activeRun ? (
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              No runs yet in this project.
            </p>
          ) : (
            <div
              className="rounded-lg border p-2.5 space-y-2 text-[11px]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)'
              }}
            >
              <div className="flex items-center justify-between">
                <span style={{ color: 'var(--text-muted)' }}>Status</span>
                <span
                  className="font-semibold capitalize"
                  style={{
                    color:
                      activeRun.status === 'completed'
                        ? 'var(--status-success)'
                        : activeRun.status === 'failed'
                          ? 'var(--status-error)'
                          : activeRun.status === 'cancelled'
                            ? 'var(--text-muted)'
                            : 'var(--status-streaming)'
                  }}
                >
                  {activeRun.status}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span style={{ color: 'var(--text-muted)' }}>Model</span>
                <span className="font-mono text-[10px]" style={{ color: 'var(--text-primary)' }}>
                  {activeRun.modelId}
                </span>
              </div>
              {activeRun.promptReasoningModelId && (
                <div className="flex items-center justify-between">
                  <span style={{ color: 'var(--text-muted)' }}>Prompt Enhancer</span>
                  <span className="font-mono text-[10px]" style={{ color: 'var(--accent-sky)' }}>
                    {activeRun.promptReasoningModelId}
                    {activeRun.promptReasoningCostUsd !== undefined
                      ? ` (${formatUsd(activeRun.promptReasoningCostUsd)})`
                      : ''}
                  </span>
                </div>
              )}
              {(activeRun.prompt?.trim() ||
                activeRun.refinedPrompt ||
                (isRunning && activeRun.id === activeRunId && activeRefinedPrompt)) && (
                <div
                  className="pt-1.5 border-t"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <PromptRecoveryBlock
                    originalPrompt={activeRun.prompt}
                    enhancedPrompt={
                      activeRun.refinedPrompt ??
                      (isRunning && activeRun.id === activeRunId
                        ? activeRefinedPrompt ?? undefined
                        : undefined)
                    }
                    enhancerModelId={activeRun.promptReasoningModelId}
                    compact
                  />
                </div>
              )}
              {activeRun.durationMs !== undefined && (
                <div className="flex items-center justify-between">
                  <span style={{ color: 'var(--text-muted)' }}>Elapsed</span>
                  <span className="font-mono tabular-nums" style={{ color: 'var(--text-primary)' }}>
                    {(activeRun.durationMs / 1000).toFixed(2)}s
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Cost</span>
                <span className="text-sm font-mono tabular-nums font-bold" style={{ color: 'var(--status-success)' }}>
                  {formatUsd(activeRun.costUsd)}
                </span>
              </div>
              {activeRun.usage && (
                <div
                  className="grid grid-cols-2 gap-1.5 pt-1.5 border-t font-mono text-[10px] tabular-nums"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                >
                  {activeRun.usage.inputTokens !== undefined && (
                    <div>In: {activeRun.usage.inputTokens.toLocaleString()}</div>
                  )}
                  {activeRun.usage.cachedInputTokens !== undefined && (
                    <div>Cached: {activeRun.usage.cachedInputTokens.toLocaleString()}</div>
                  )}
                  {activeRun.usage.outputTokens !== undefined && (
                    <div>Out: {activeRun.usage.outputTokens.toLocaleString()}</div>
                  )}
                  {activeRun.usage.reasoningTokens !== undefined && (
                    <div>Think: {activeRun.usage.reasoningTokens.toLocaleString()}</div>
                  )}
                </div>
              )}
              {activeRun.error && (
                <p className="text-[10px] pt-1" style={{ color: 'var(--status-error)' }}>
                  {activeRun.error.message}
                </p>
              )}
            </div>
          )}
        </section>
      </div>
    </aside>
  )
}
