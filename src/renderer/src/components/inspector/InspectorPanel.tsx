import { useMemo } from 'react'
import { Activity, RefreshCw, SlidersHorizontal, Sparkles } from 'lucide-react'
import type {
  ImageMode,
  ModelInfo,
  ReasoningEffort,
  ReasoningEndpoint,
  StudioMode,
  VoiceMode
} from '@shared/types'
import { ALL_REASONING_EFFORTS } from '@shared/modelCatalog'
import { useAppStore } from '../../store/useAppStore'

const STUDIO_LABELS: Record<StudioMode, string> = {
  reasoning: 'Reasoning & Multimodal',
  image: 'Image Generation & Edit',
  video: 'Video Generation',
  voice: 'Voice & Audio',
  segment: 'Segmentation (SAM 3.1)'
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
  const isRunning = useAppStore((s) => s.isRunning)

  const syncModels = useAppStore((s) => s.syncModels)
  const setSelectedModel = useAppStore((s) => s.setSelectedModel)
  const updateReasoningParams = useAppStore((s) => s.updateReasoningParams)
  const updateImageParams = useAppStore((s) => s.updateImageParams)
  const updateVideoParams = useAppStore((s) => s.updateVideoParams)
  const updateVoiceParams = useAppStore((s) => s.updateVoiceParams)
  const updateSegmentParams = useAppStore((s) => s.updateSegmentParams)

  const activeModelId = selectedModelByStudio[activeStudio]
  const activeModel = useMemo(
    () => models.find((m) => m.id === activeModelId),
    [models, activeModelId]
  )

  const groupedModels = useMemo(() => {
    const groups: Record<StudioMode, ModelInfo[]> = {
      reasoning: [],
      image: [],
      video: [],
      voice: [],
      segment: []
    }
    for (const m of models) {
      if (!m.availableInApi) continue
      const key = m.studioMode ?? 'reasoning'
      groups[key].push(m)
    }
    return groups
  }, [models])

  const activeRun = useMemo(() => {
    if (activeRunId) {
      return runs.find((r) => r.id === activeRunId) ?? null
    }
    return runs.find((r) => r.studioMode === activeStudio) ?? runs[0] ?? null
  }, [runs, activeRunId, activeStudio])

  const attachedImageCount = attachedInputs.filter((a) => a.modality === 'image').length
  const efforts = activeModel?.supportedReasoningEfforts ?? ALL_REASONING_EFFORTS

  return (
    <aside
      className="h-full flex flex-col border-l overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)'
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
            className="block text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--text-secondary)' }}
          >
            Model
          </label>
          <select
            value={activeModelId}
            onChange={(e) => setSelectedModel(activeStudio, e.target.value)}
            className="w-full text-xs font-mono px-2.5 py-2 rounded-lg border outline-none cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)'
            }}
          >
            {(Object.keys(STUDIO_LABELS) as StudioMode[]).map((mode) => {
              const list = groupedModels[mode]
              if (list.length === 0) return null
              return (
                <optgroup key={mode} label={STUDIO_LABELS[mode]}>
                  {list.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.id})
                    </option>
                  ))}
                </optgroup>
              )
            })}
          </select>

          {activeModel && (
            <div
              className="rounded-lg border p-2.5 space-y-1.5"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)'
              }}
            >
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {activeModel.description}
              </p>
              <div className="flex flex-wrap gap-1 pt-0.5">
                {activeModel.contextWindow && (
                  <span
                    className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded"
                    style={{
                      backgroundColor: 'var(--bg-hover)',
                      color: 'var(--text-muted)'
                    }}
                  >
                    {Math.round(activeModel.contextWindow / 1024)}K ctx
                  </span>
                )}
                {activeModel.pricing.unitType === 'tokens' && (
                  <span
                    className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded"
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
                    className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded"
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
                    className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded"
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
                    className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent-sky)'
                    }}
                  >
                    ${activeModel.pricing.perAudioMinute?.toFixed(3)}/min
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

          {activeStudio === 'reasoning' && (
            <div className="space-y-3">
              {/* Endpoint */}
              <div className="space-y-1">
                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  API Endpoint
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['chat_completions', 'responses'] as ReasoningEndpoint[]).map((ep) => {
                    const active = (reasoningParams.endpoint ?? 'chat_completions') === ep
                    return (
                      <button
                        key={ep}
                        type="button"
                        onClick={() => updateReasoningParams({ endpoint: ep })}
                        className="text-[10px] font-mono py-1.5 px-2 rounded-md border cursor-pointer transition-colors"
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

              {/* Reasoning Effort */}
              <div className="space-y-1">
                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Reasoning Effort
                </label>
                <div className="grid grid-cols-3 gap-1">
                  {efforts.map((effort: ReasoningEffort) => {
                    const active = (reasoningParams.reasoningEffort ?? 'medium') === effort
                    return (
                      <button
                        key={effort}
                        type="button"
                        onClick={() => updateReasoningParams({ reasoningEffort: effort })}
                        className="text-[10px] capitalize py-1 rounded border cursor-pointer transition-colors"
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

              {/* Temperature */}
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span style={{ color: 'var(--text-secondary)' }}>Temperature</span>
                  <span className="font-mono tabular-nums" style={{ color: 'var(--text-primary)' }}>
                    {(reasoningParams.temperature ?? 0.7).toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={reasoningParams.temperature ?? 0.7}
                  onChange={(e) =>
                    updateReasoningParams({ temperature: parseFloat(e.target.value) })
                  }
                  className="w-full accent-[#0064E0]"
                />
              </div>

              {/* Max Tokens */}
              <div className="space-y-1">
                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Max Output Tokens
                </label>
                <input
                  type="number"
                  min={64}
                  max={131072}
                  step={256}
                  value={reasoningParams.maxTokens ?? 4096}
                  onChange={(e) =>
                    updateReasoningParams({
                      maxTokens: Math.max(64, parseInt(e.target.value, 10) || 4096)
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

              {/* System Prompt */}
              <div className="space-y-1">
                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  System Prompt
                </label>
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
            </div>
          )}

          {activeStudio === 'image' && (
            <div className="space-y-3">
              {/* Mode */}
              <div className="space-y-1">
                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Mode
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['generate', 'edit'] as ImageMode[]).map((mode) => {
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
                  <p className="text-[10px]" style={{ color: 'var(--accent-sky)' }}>
                    {attachedImageCount} image input(s) attached — edit mode will refine them.
                  </p>
                )}
              </div>

              {/* Size */}
              <div className="space-y-1">
                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Size
                </label>
                <select
                  value={imageParams.size ?? '1024x1024'}
                  onChange={(e) => updateImageParams({ size: e.target.value })}
                  className="w-full text-xs font-mono px-2.5 py-1.5 rounded-lg border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)'
                  }}
                >
                  <option value="1024x1024">1024×1024 (1:1)</option>
                  <option value="1024x1536">1024×1536 (2:3)</option>
                  <option value="1536x1024">1536×1024 (3:2)</option>
                  <option value="1280x720">1280×720 (16:9)</option>
                  <option value="720x1280">720×1280 (9:16)</option>
                </select>
              </div>

              {/* Aspect Ratio */}
              <div className="space-y-1">
                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Aspect Ratio
                </label>
                <div className="grid grid-cols-5 gap-1">
                  {['1:1', '16:9', '9:16', '3:2', '2:3'].map((ratio) => {
                    const active = (imageParams.aspectRatio ?? '1:1') === ratio
                    return (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => updateImageParams({ aspectRatio: ratio })}
                        className="text-[10px] font-mono py-1 rounded border cursor-pointer"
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
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span style={{ color: 'var(--text-secondary)' }}>Image Count</span>
                  <span className="font-mono tabular-nums" style={{ color: 'var(--text-primary)' }}>
                    {imageParams.count ?? 1}
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={4}
                  step={1}
                  value={imageParams.count ?? 1}
                  onChange={(e) => updateImageParams({ count: parseInt(e.target.value, 10) })}
                  className="w-full accent-[#0064E0]"
                />
              </div>

              {/* Quality */}
              <div className="space-y-1">
                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Quality
                </label>
                <select
                  value={imageParams.quality ?? 'auto'}
                  onChange={(e) => updateImageParams({ quality: e.target.value })}
                  className="w-full text-xs px-2.5 py-1.5 rounded-lg border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)'
                  }}
                >
                  <option value="auto">Auto</option>
                  <option value="standard">Standard</option>
                  <option value="high">High</option>
                </select>
              </div>
            </div>
          )}

          {activeStudio === 'video' && (
            <div className="space-y-3">
              {/* Duration */}
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span style={{ color: 'var(--text-secondary)' }}>Duration</span>
                  <span className="font-mono tabular-nums" style={{ color: 'var(--text-primary)' }}>
                    {videoParams.durationSeconds ?? 5}s
                  </span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={30}
                  step={1}
                  value={videoParams.durationSeconds ?? 5}
                  onChange={(e) =>
                    updateVideoParams({ durationSeconds: parseInt(e.target.value, 10) })
                  }
                  className="w-full accent-[#0064E0]"
                />
                <div className="flex justify-between text-[10px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  <span>4s</span>
                  <span>Est. ${((videoParams.durationSeconds ?? 5) * 0.08).toFixed(2)}</span>
                  <span>30s</span>
                </div>
              </div>

              {/* Aspect Ratio */}
              <div className="space-y-1">
                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Aspect Ratio
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {['16:9', '9:16', '1:1'].map((ratio) => {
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
              <div className="space-y-1">
                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Resolution
                </label>
                <select
                  value={videoParams.resolution ?? '720p'}
                  onChange={(e) => updateVideoParams({ resolution: e.target.value })}
                  className="w-full text-xs font-mono px-2.5 py-1.5 rounded-lg border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)'
                  }}
                >
                  <option value="720p">720p (Native Audio)</option>
                  <option value="480p">480p (Fast Preview)</option>
                </select>
              </div>
            </div>
          )}

          {activeStudio === 'voice' && (
            <div className="space-y-3">
              {/* Mode */}
              <div className="space-y-1">
                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Voice Mode
                </label>
                <select
                  value={voiceParams.mode ?? 'batch_transcribe'}
                  onChange={(e) => updateVoiceParams({ mode: e.target.value as VoiceMode })}
                  className="w-full text-xs px-2.5 py-1.5 rounded-lg border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)'
                  }}
                >
                  <option value="batch_transcribe">Batch Transcribe</option>
                  <option value="realtime_asr">Realtime ASR (WebSocket)</option>
                  <option value="realtime_voice">Realtime Voice (Speech-to-Speech)</option>
                </select>
              </div>

              {/* Language */}
              <div className="space-y-1">
                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Language (optional)
                </label>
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

              {/* Diarization */}
              <label className="flex items-center justify-between text-xs cursor-pointer">
                <span style={{ color: 'var(--text-secondary)' }}>Speaker Diarization</span>
                <input
                  type="checkbox"
                  checked={voiceParams.diarize ?? true}
                  onChange={(e) => updateVoiceParams({ diarize: e.target.checked })}
                  className="accent-[#0064E0]"
                />
              </label>

              {/* Delegated Model for Realtime Voice */}
              {voiceParams.mode === 'realtime_voice' && (
                <div className="space-y-1">
                  <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    Delegated Reasoning Model
                  </label>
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

          {activeStudio === 'segment' && (
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Text Prompts (comma-separated)
                </label>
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
              <div className="grid grid-cols-2 gap-2 text-[11px] tabular-nums">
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
                className="w-full text-[11px] py-1.5 rounded-md border cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)'
                }}
              >
                Clear Geometric Prompts
              </button>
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
                  {isRunning && activeRun.id === activeRunId ? activeRun.status : activeRun.status}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span style={{ color: 'var(--text-muted)' }}>Model</span>
                <span className="font-mono text-[10px]" style={{ color: 'var(--text-primary)' }}>
                  {activeRun.modelId}
                </span>
              </div>
              {activeRun.durationMs !== undefined && (
                <div className="flex items-center justify-between">
                  <span style={{ color: 'var(--text-muted)' }}>Elapsed</span>
                  <span className="font-mono tabular-nums" style={{ color: 'var(--text-primary)' }}>
                    {(activeRun.durationMs / 1000).toFixed(2)}s
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span style={{ color: 'var(--text-muted)' }}>Cost</span>
                <span className="font-mono tabular-nums font-semibold" style={{ color: 'var(--status-success)' }}>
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
